import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { ExamAttempt, Question } from "@/models";

interface RouteContext {
  params: Promise<{ attemptId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const { attemptId } = await context.params;
    if (!attemptId || !mongoose.Types.ObjectId.isValid(attemptId)) {
      return NextResponse.json(
        { success: false, message: "Mã bài làm không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();

    const attempt = await ExamAttempt.findById(attemptId)
      .select(
        "user_id exam_id room_id score total_correct total_wrong duration_seconds status submit_time createdAt answers violations.violation_type violations.review_status",
      )
      .populate("user_id", "name email")
      .populate("exam_id", "title max_score created_by questions")
      .populate("room_id", "room_code teacher_id")
      .lean();

    if (!attempt) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy bài làm." },
        { status: 404 },
      );
    }

    const examObj = attempt.exam_id as {
      _id?: mongoose.Types.ObjectId;
      title?: string;
      max_score?: number;
      created_by?: mongoose.Types.ObjectId;
      questions?: Array<{
        question_id: mongoose.Types.ObjectId;
        order?: number;
        points?: number;
      }>;
    } | null;

    const roomObj = attempt.room_id as {
      _id?: mongoose.Types.ObjectId;
      room_code?: string;
      teacher_id?: mongoose.Types.ObjectId;
    } | null;

    if (user.role !== "admin") {
      const isRoomTeacher =
        roomObj?.teacher_id && String(roomObj.teacher_id) === user.id;
      const isExamOwner =
        examObj?.created_by && String(examObj.created_by) === user.id;
      if (!isRoomTeacher && !isExamOwner) {
        return NextResponse.json(
          { success: false, message: "Bạn không có quyền xem bài làm này." },
          { status: 403 },
        );
      }
    }

    const answerList = Array.isArray(attempt.answers) ? attempt.answers : [];
    const answerByQuestionId = new Map<
      string,
      { selected_option_id: string | null; is_correct: boolean }
    >();
    for (const ans of answerList) {
      if (!ans?.question_id) continue;
      answerByQuestionId.set(String(ans.question_id), {
        selected_option_id: ans.selected_option_id
          ? String(ans.selected_option_id)
          : null,
        is_correct: Boolean(ans.is_correct),
      });
    }

    const orderedExamQuestions = Array.isArray(examObj?.questions)
      ? [...examObj.questions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      : [];

    const orderedQuestionIds: string[] = [];
    const seenIds = new Set<string>();
    for (const q of orderedExamQuestions) {
      const qid = String(q.question_id);
      if (!seenIds.has(qid)) {
        seenIds.add(qid);
        orderedQuestionIds.push(qid);
      }
    }
    for (const qid of answerByQuestionId.keys()) {
      if (!seenIds.has(qid)) {
        seenIds.add(qid);
        orderedQuestionIds.push(qid);
      }
    }

    const validObjectIds = orderedQuestionIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const questionDocs =
      validObjectIds.length > 0
        ? await Question.find({ _id: { $in: validObjectIds } })
            .select("content options explanation difficulty_level")
            .lean()
        : [];

    const questionMap = new Map(
      questionDocs.map((doc) => [String(doc._id), doc]),
    );

    const items = orderedQuestionIds.map((qid, index) => {
      const qDoc = questionMap.get(qid);
      const ans = answerByQuestionId.get(qid);
      const options = Array.isArray(qDoc?.options)
        ? qDoc.options.map(
            (opt: {
              _id?: mongoose.Types.ObjectId;
              option_label?: string;
              content?: string;
              is_correct?: boolean;
            }) => ({
              _id: opt._id ? String(opt._id) : "",
              option_label: opt.option_label || "",
              content: opt.content || "",
              is_correct: Boolean(opt.is_correct),
            }),
          )
        : [];

      return {
        order: index + 1,
        question_id: qid,
        content: qDoc?.content || "Câu hỏi đã bị xóa khỏi ngân hàng",
        difficulty_level: qDoc?.difficulty_level || "medium",
        explanation: qDoc?.explanation || "",
        options,
        selected_option_id: ans?.selected_option_id ?? null,
        is_correct: ans ? ans.is_correct : false,
        answered: Boolean(ans?.selected_option_id),
      };
    });

    const studentObj = attempt.user_id as {
      name?: string;
      email?: string;
    } | null;

    const violations = Array.isArray(attempt.violations)
      ? attempt.violations
      : [];

    return NextResponse.json({
      success: true,
      attempt: {
        attempt_id: String(attempt._id),
        student_name: studentObj?.name || "Thí sinh",
        student_email: studentObj?.email || "",
        room_code: roomObj?.room_code || "",
        exam_title: examObj?.title || "Đề thi",
        score: typeof attempt.score === "number" ? attempt.score : 0,
        max_score: examObj?.max_score || 10,
        total_correct: attempt.total_correct || 0,
        total_wrong: attempt.total_wrong || 0,
        duration_seconds: attempt.duration_seconds || 0,
        status: attempt.status,
        submit_time: (attempt.submit_time || attempt.createdAt).toISOString(),
        violation_count: violations.filter(
          (v: { review_status?: string }) => v.review_status !== "false_positive",
        ).length,
        items,
      },
    });
  } catch (error) {
    console.error("GET /api/instructor/analytics/attempt/[attemptId] error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải chi tiết bài làm của thí sinh." },
      { status: 500 },
    );
  }
}
