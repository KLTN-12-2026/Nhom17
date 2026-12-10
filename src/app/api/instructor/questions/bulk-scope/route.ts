import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { assertInstructorCanAccessQuestions } from "@/lib/specialization-guard";
import { connectDB } from "@/lib/db";
import { Question } from "@/models";
import { resolveRoadmapQuestionSource } from "@/lib/roadmap-question-source";

/**
 * PATCH /api/instructor/questions/bulk-scope
 * Cập nhật hàng loạt phạm vi (public | roadmap_only) cho danh sách câu hỏi thuộc quyền sở hữu của giáo viên
 */
export async function PATCH(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await request.json();
    const questionIds: unknown = body?.question_ids;
    const accessScope = body?.access_scope;

    if (
      !Array.isArray(questionIds) ||
      questionIds.length === 0 ||
      questionIds.some(
        (id) => typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id),
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Danh sách mã câu hỏi không hợp lệ." },
        { status: 400 },
      );
    }

    if (accessScope !== "public" && accessScope !== "roadmap_only") {
      return NextResponse.json(
        { success: false, message: "Phạm vi hiển thị không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();

    const specError = await assertInstructorCanAccessQuestions(
      user,
      questionIds as string[],
      { mode: "write" },
    );
    if (specError) return specError;

    const filter: Record<string, unknown> = {
      _id: {
        $in: questionIds.map((id) => new mongoose.Types.ObjectId(id)),
      },
    };
    if (user?.role !== "admin") {
      filter.created_by = new mongoose.Types.ObjectId(user.id);
    }

    const targets = accessScope === "roadmap_only" ? await Question.find(filter).select("topic_id").lean() : [];
    const source = accessScope === "roadmap_only"
      ? await resolveRoadmapQuestionSource(user, body.source_roadmap_id, targets.map((question) => String(question.topic_id)))
      : null;
    if (source?.error) return source.error;
    const result = await Question.updateMany(filter, {
      $set: { access_scope: accessScope, source_roadmap_id: source?.sourceId ?? null },
    });

    return NextResponse.json({
      success: true,
      modifiedCount: result.modifiedCount,
      access_scope: accessScope,
      message:
        accessScope === "roadmap_only"
          ? `Đã chuyển ${result.modifiedCount} câu hỏi sang Độc quyền Lộ trình.`
          : `Đã chuyển ${result.modifiedCount} câu hỏi sang Công khai (Demo / Tự luyện).`,
    });
  } catch (error) {
    console.error("Lỗi cập nhật phạm vi hàng loạt:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật phạm vi câu hỏi." },
      { status: 500 },
    );
  }
}
