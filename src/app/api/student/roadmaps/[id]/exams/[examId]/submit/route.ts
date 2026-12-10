import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getCompletableRoadmapContents, getRoadmapContents } from "@/lib/roadmaps";
import { getAccessibleRoadmapExam } from "@/lib/student-roadmap-exam";
import { ExamAttempt, LearningProgress } from "@/models";
import type { IExamQuestion } from "@/models/Exam";
import type { IExamAttempt } from "@/models/ExamAttempt";
import { recordChapterProgress } from "@/lib/roadmap-chapters";

type RouteContext = {
  params: Promise<{ id: string; examId: string }>;
};

const submitSchema = z.object({
  attempt_id: z.string().refine(mongoose.Types.ObjectId.isValid),
  answers: z
    .array(
      z.object({
        question_id: z.string().refine(mongoose.Types.ObjectId.isValid),
        selected_option_id: z
          .string()
          .refine(mongoose.Types.ObjectId.isValid)
          .nullable(),
      }),
    )
    .max(100),
});

export async function POST(request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  try {
    const { id, examId } = await params;
    const body: unknown = await request.json();
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.error.issues[0]?.message || "Thông tin nộp bài không hợp lệ.",
        },
        { status: 400 },
      );
    }

    await connectDB();
    const contentId = new URL(request.url).searchParams.get("content_id");
    const access = await getAccessibleRoadmapExam(id, examId, user.id, contentId);
    if ("error" in access && access.error) {
      return NextResponse.json(
        { success: false, message: access.error.message },
        { status: access.error.status },
      );
    }

    const attemptFilter = {
      _id: parsed.data.attempt_id,
      user_id: user.id,
      exam_id: examId,
      attempt_type: "official",
      room_id: null,
      ...(access.chapter ? {
        roadmap_id: access.roadmap._id, roadmap_stage_id: access.chapter.stageId, roadmap_content_id: access.chapter.contentId,
      } : { roadmap_stage_id: null }),
    };
    const attempt = await ExamAttempt.findOne(attemptFilter).select("+roadmap_exam_snapshot");
    if (!attempt) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy lượt làm đề thi." },
        { status: 404 },
      );
    }
    const exam = attempt.roadmap_exam_snapshot ?? access.exam;
    const examMaxScore = exam.max_score || 10;
    const passScore = attempt.roadmap_pass_score ?? access.exam.pass_score;
    const chapterResult = async (graded: Pick<IExamAttempt, "score" | "total_correct" | "total_wrong" | "status" | "duration_seconds" | "roadmap_passed">) => {
      await recordChapterProgress(access.roadmap, user.id);
      return NextResponse.json({
        success: true, score: graded.score, max_score: examMaxScore,
        total_correct: graded.total_correct, total_wrong: graded.total_wrong,
        total_questions: exam.questions.length, pass_score: passScore, pass_score_out_of: 10,
        passed: graded.roadmap_passed === true, timed_out: graded.status === "timed_out",
        duration_seconds: graded.duration_seconds,
      });
    };
    if (attempt.status !== "in_progress") {
      if (access.chapter && (attempt.status === "submitted" || attempt.status === "timed_out")) {
        return await chapterResult(attempt);
      }
      return NextResponse.json(
        { success: false, message: "Lượt làm đề thi này đã được nộp." },
        { status: 409 },
      );
    }

    const questions = new Map<string, IExamQuestion>(
      exam.questions.map((question: IExamQuestion) => [
        String(question.question_id),
        question,
      ]),
    );
    const submittedAnswers = new Map<string, string | null>();
    for (const answer of parsed.data.answers) {
      if (
        submittedAnswers.has(answer.question_id) ||
        !questions.has(answer.question_id)
      ) {
        return NextResponse.json(
          { success: false, message: "Danh sách câu trả lời không khớp đề thi." },
          { status: 400 },
        );
      }
      submittedAnswers.set(answer.question_id, answer.selected_option_id);
    }

    if (questions.size === 0) {
      return NextResponse.json(
        { success: false, message: "Đề thi chưa có câu hỏi để chấm." },
        { status: 409 },
      );
    }

    for (const [questionId, selectedOptionId] of submittedAnswers) {
      if (
        selectedOptionId &&
        !questions
          .get(questionId)
          ?.question_snapshot?.options.some(
            (option) => String(option.option_id) === selectedOptionId,
          )
      ) {
        return NextResponse.json(
          { success: false, message: "Một câu trả lời không thuộc đề thi." },
          { status: 400 },
        );
      }
    }

    const totalQuestions = questions.size;
    const defaultQuestionScore =
      totalQuestions > 0 ? examMaxScore / totalQuestions : 0;

    let totalCorrect = 0;
    let earnedScore = 0;
    const gradedAnswers = [...questions.entries()].map(
      ([questionId, question]) => {
        const selectedOptionId = submittedAnswers.get(questionId) || null;
        const options = question.question_snapshot?.options || [];
        const selectedOption = selectedOptionId
          ? options.find(
                (option) => String(option.option_id) === selectedOptionId,
            )
          : null;
        const isCorrect = Boolean(selectedOption?.is_correct);
        if (isCorrect) {
          totalCorrect += 1;
          earnedScore +=
            typeof question.question_score === "number" &&
            question.question_score > 0
              ? question.question_score
              : defaultQuestionScore;
        }
        return {
          question_id: new mongoose.Types.ObjectId(questionId),
          selected_option_id: selectedOptionId
            ? new mongoose.Types.ObjectId(selectedOptionId)
            : null,
          is_correct: isCorrect,
          answered_at: new Date(),
        };
      },
    );

    const score = Math.min(examMaxScore, access.chapter ? earnedScore : Math.round(earnedScore * 10) / 10);
    const durationSeconds = Math.max(
      0,
      Math.floor((Date.now() - attempt.start_time.getTime()) / 1000),
    );
    const timedOut =
      durationSeconds > exam.duration_minutes * 60;

    if (access.chapter) {
      const settled = await ExamAttempt.findOneAndUpdate(
        { ...attemptFilter, status: "in_progress" },
        { $set: {
          answers: gradedAnswers, total_correct: totalCorrect, total_wrong: totalQuestions - totalCorrect,
          score, duration_seconds: durationSeconds, submit_time: new Date(),
          status: timedOut ? "timed_out" : "submitted",
          roadmap_passed: !timedOut && score >= (passScore * examMaxScore) / 10,
        } },
        { returnDocument: "after" },
      ).lean() ?? await ExamAttempt.findOne(attemptFilter).lean();
      if (!settled || (settled.status !== "submitted" && settled.status !== "timed_out")) {
        return NextResponse.json({ success: false, message: "Lượt thi không còn khả dụng." }, { status: 409 });
      }
      return await chapterResult(settled);
    }

    attempt.answers = gradedAnswers;
    attempt.total_correct = totalCorrect;
    attempt.total_wrong = totalQuestions - totalCorrect;
    attempt.score = score;
    attempt.duration_seconds = durationSeconds;
    attempt.submit_time = new Date();
    attempt.status = timedOut ? "timed_out" : "submitted";
    await attempt.save();

    const legacyPassed = !timedOut && score >= access.exam.pass_score;

    // Tự động đánh dấu hoàn thành đề thi tương ứng trong tiến độ lộ trình khi đạt điểm chuẩn
    const roadmapContents = getRoadmapContents(access.roadmap);
    const matchingExamContentIds = legacyPassed
      ? roadmapContents
          .filter(
            (c) =>
              c.content_type === "exam" &&
              c.exam_id &&
              String(c.exam_id) === examId &&
              c._id,
          )
          .map((c) => c._id as mongoose.Types.ObjectId)
      : [];

    if (matchingExamContentIds.length > 0) {
      const completableIds = new Set(
        getCompletableRoadmapContents(roadmapContents).map((c) => String(c._id)),
      );
      const updatedProgress = await LearningProgress.findOneAndUpdate(
        {
          user_id: new mongoose.Types.ObjectId(user.id),
          roadmap_id: access.roadmap._id,
        },
        {
          $addToSet: {
            completed_content_ids: { $each: matchingExamContentIds },
          },
          $set: { last_activity_at: new Date() },
        },
        { new: true, upsert: true },
      );

      if (updatedProgress && completableIds.size > 0) {
        const doneCount = new Set(
          (updatedProgress.completed_content_ids || [])
            .map(String)
            .filter((cid: string) => completableIds.has(cid)),
        ).size;
        updatedProgress.completion_percentage = Math.round(
          (doneCount / completableIds.size) * 100,
        );
        await updatedProgress.save();
      }
    }

    return NextResponse.json({
      success: true,
      score,
      max_score: examMaxScore,
      total_correct: totalCorrect,
      total_wrong: totalQuestions - totalCorrect,
      total_questions: totalQuestions,
      pass_score: access.exam.pass_score,
      passed: legacyPassed,
      timed_out: timedOut,
      duration_seconds: durationSeconds,
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { success: false, message: "Nội dung gửi lên không phải JSON hợp lệ." },
        { status: 400 },
      );
    }
    console.error("Lỗi khi nộp đề thi trong lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể nộp đề thi." },
      { status: 500 },
    );
  }
}
