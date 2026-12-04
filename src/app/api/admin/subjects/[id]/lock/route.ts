import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Subject } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/admin/subjects/[id]/lock
 * Admin khóa hoặc mở khóa một môn học
 */
export async function PATCH(request: Request, context: RouteParams) {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, message: "Mã môn học không hợp lệ." },
      { status: 400 }
    );
  }

  try {
    await connectDB();

    const subject = await Subject.findById(id);
    if (!subject) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy môn học." },
        { status: 404 }
      );
    }

    let nextLocked = !Boolean(subject.is_locked);
    try {
      const body = await request.json();
      if (typeof body?.is_locked === "boolean") {
        nextLocked = body.is_locked;
      }
    } catch {
      // Cho phép gọi PATCH không cần body để tự đảo trạng thái khóa
    }

    subject.is_locked = nextLocked;
    await subject.save();

    return NextResponse.json({
      success: true,
      is_locked: nextLocked,
      message: nextLocked
        ? `Đã khóa danh mục môn "${subject.subject_name}".`
        : `Đã mở khóa danh mục môn "${subject.subject_name}".`,
    });
  } catch (error) {
    console.error("Lỗi khi khóa/mở khóa môn học:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi hệ thống khi cập nhật trạng thái khóa môn học." },
      { status: 500 }
    );
  }
}
