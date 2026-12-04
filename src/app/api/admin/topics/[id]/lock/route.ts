import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Topic } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/admin/topics/[id]/lock
 * Admin khóa hoặc mở khóa một chương/chuyên đề
 */
export async function PATCH(request: Request, context: RouteParams) {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, message: "Mã chuyên đề không hợp lệ." },
      { status: 400 }
    );
  }

  try {
    await connectDB();

    const topic = await Topic.findById(id);
    if (!topic) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy chuyên đề." },
        { status: 404 }
      );
    }

    let nextLocked = !Boolean(topic.is_locked);
    try {
      const body = await request.json();
      if (typeof body?.is_locked === "boolean") {
        nextLocked = body.is_locked;
      }
    } catch {
      // Cho phép gọi PATCH không cần body để tự đảo trạng thái khóa
    }

    topic.is_locked = nextLocked;
    await topic.save();

    return NextResponse.json({
      success: true,
      is_locked: nextLocked,
      message: nextLocked
        ? `Đã khóa chuyên đề "${topic.topic_name}".`
        : `Đã mở khóa chuyên đề "${topic.topic_name}".`,
    });
  } catch (error) {
    console.error("Lỗi khi khóa/mở khóa chuyên đề:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi hệ thống khi cập nhật trạng thái khóa chuyên đề." },
      { status: 500 }
    );
  }
}
