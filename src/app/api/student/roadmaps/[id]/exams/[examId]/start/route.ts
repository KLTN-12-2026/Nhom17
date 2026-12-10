import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getAccessibleRoadmapExam } from "@/lib/student-roadmap-exam";
import { ExamAttempt, Question } from "@/models";
import { chapterExamQuestionFilter } from "@/lib/roadmap-chapters";
import { getBoundRoadmapIds } from "@/lib/roadmap-question-source";
import type { IExamOptionSnapshot, IExamQuestion } from "@/models/Exam";

type RouteContext = {
  params: Promise<{ id: string; examId: string }>;
};

export async function POST(request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  try {
    const { id, examId } = await params;
    await connectDB();
    const contentId = new URL(request.url).searchParams.get("content_id");
    const access = await getAccessibleRoadmapExam(id, examId, user.id, contentId);
    if ("error" in access && access.error) {
      return NextResponse.json(
        { success: false, message: access.error.message },
        { status: access.error.status },
      );
    }

    const examQuestions = [...access.exam.questions].sort(
      (left, right) => left.question_order - right.question_order,
    );
    const distinctQuestionIds = new Set(
      examQuestions.map((question) => String(question.question_id)),
    );
    if (
      examQuestions.length === 0 ||
      distinctQuestionIds.size !== examQuestions.length ||
      examQuestions.some(
        (question) => !question.question_snapshot?.options?.length,
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Đề thi chưa có câu hỏi hợp lệ." },
        { status: 409 },
      );
    }
    if (!access.chapter) {
      const boundIds = await getBoundRoadmapIds(
        examQuestions.map((question) => question.question_id),
      );
      if (boundIds.some((rid) => rid !== String(access.roadmap._id))) {
        return NextResponse.json(
          {
            success: false,
            message: "Đề thi có câu hỏi độc quyền thuộc một lộ trình khác.",
          },
          { status: 409 },
        );
      }
    }

    const durationMs = Math.max(1, access.exam.duration_minutes) * 60 * 1000;
    const attemptFilter = {
      user_id: new mongoose.Types.ObjectId(user.id),
      exam_id: new mongoose.Types.ObjectId(examId),
      attempt_type: "official",
      room_id: null,
      status: "in_progress",
      ...(access.chapter ? {
        roadmap_id: access.roadmap._id, roadmap_stage_id: access.chapter.stageId, roadmap_content_id: access.chapter.contentId,
      } : { roadmap_stage_id: null, start_time: { $gte: new Date(Date.now() - durationMs) } }),
    };
    let attempt = await ExamAttempt.findOne(attemptFilter)
      .sort({ start_time: -1 })
      .select("+roadmap_exam_snapshot")
      .lean();

    const snapshot = {
      title: access.exam.title, duration_minutes: access.exam.duration_minutes,
      max_score: access.exam.max_score || 10, questions: examQuestions,
    };
    if (!attempt) {
      if (
        access.chapter &&
        (await Question.countDocuments({
          _id: { $in: [...distinctQuestionIds] },
          ...chapterExamQuestionFilter(access.roadmap._id),
        })) !== distinctQuestionIds.size
      ) {
        return NextResponse.json({ success: false, message: "Bài test có câu hỏi ngoài phạm vi lộ trình." }, { status: 409 });
      }
      try {
        const created = await ExamAttempt.create({
          user_id: new mongoose.Types.ObjectId(user.id),
          exam_id: new mongoose.Types.ObjectId(examId),
          topic_id: null,
          practice_title: access.exam.title,
          attempt_type: "official",
          room_id: null,
          status: "in_progress",
          start_time: new Date(),
          score: 0,
          total_correct: 0,
          total_wrong: 0,
          duration_seconds: 0,
          ...(access.chapter && {
            roadmap_id: access.roadmap._id, roadmap_stage_id: access.chapter.stageId,
            roadmap_content_id: access.chapter.contentId, roadmap_pass_score: access.chapter.passScore,
            roadmap_exam_snapshot: snapshot,
          }),
          answers: examQuestions.map((question) => ({
            question_id: question.question_id,
            selected_option_id: null,
          })),
        });
        attempt = created.toObject();
      } catch (error) {
        if (!access.chapter || typeof error !== "object" || error === null || !("code" in error) || error.code !== 11000) throw error;
        attempt = await ExamAttempt.findOne(attemptFilter).select("+roadmap_exam_snapshot").lean();
        if (!attempt) return NextResponse.json({ success: false, message: "Lượt thi vừa kết thúc. Vui lòng mở lại bài test." }, { status: 409 });
      }
    }
    const exam = attempt.roadmap_exam_snapshot ?? snapshot;

    const elapsedSec = Math.floor(
      (Date.now() - new Date(attempt.start_time).getTime()) / 1000,
    );
    const remainingSeconds = Math.max(
      1,
      exam.duration_minutes * 60 - elapsedSec,
    );

    return NextResponse.json({
      success: true,
      attempt_id: String(attempt._id),
      remaining_seconds: remainingSeconds,
      exam: {
        title: exam.title,
        duration_minutes: exam.duration_minutes,
        pass_score: attempt.roadmap_pass_score ?? access.exam.pass_score,
        pass_score_out_of: access.chapter ? 10 : exam.max_score,
      },
      questions: exam.questions.map((question: IExamQuestion) => ({
        _id: String(question.question_id),
        content: question.question_snapshot?.content || "",
        options: (question.question_snapshot?.options || []).map(
          (option: IExamOptionSnapshot) => ({
          _id: String(option.option_id),
          option_label: option.option_label,
          content: option.content,
          }),
        ),
      })),
    });
  } catch (error) {
    console.error("Lỗi khi bắt đầu đề thi trong lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể bắt đầu đề thi." },
      { status: 500 },
    );
  }
}
