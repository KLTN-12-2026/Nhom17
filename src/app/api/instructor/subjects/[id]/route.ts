import { connectDB } from "@/lib/db";
import { Subject } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { NextResponse } from "next/server";
import mongoose from "mongoose";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * PUT /api/instructor/subjects/[id]
 * Chỉ Quản trị viên (Admin) được cập nhật môn học
 */
export async function PUT(request: Request, context: RouteParams) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse) return errorResponse;

  if (user?.role !== "admin") {
    return NextResponse.json(
      {
        success: false,
        message: "Chỉ Quản trị viên mới có quyền chỉnh sửa thông tin môn học.",
      },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, message: "Mã môn học không hợp lệ" },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const { subject_name, description } = body;

    if (!subject_name || typeof subject_name !== "string" || !subject_name.trim()) {
      return NextResponse.json(
        { success: false, message: "Tên môn học không được để trống" },
        { status: 400 }
      );
    }

    await connectDB();

    const subject = await Subject.findById(id);
    if (!subject) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy môn học cần cập nhật" },
        { status: 404 }
      );
    }

    if (subject.is_locked) {
      return NextResponse.json(
        {
          success: false,
          message: "Môn học này đã bị Admin khóa, không thể chỉnh sửa.",
        },
        { status: 403 }
      );
    }

    // Kiểm tra quyền sở hữu: Chỉ người tạo mới được sửa
    if (
      subject.created_by &&
      subject.created_by.toString() !== user?.id
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Bạn không có quyền chỉnh sửa môn học này vì nó được tạo bởi giáo viên khác.",
        },
        { status: 403 }
      );
    }

    const trimmedName = subject_name.trim();
    const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // Kiểm tra trùng tên môn khác
    const duplicate = await Subject.findOne({
      _id: { $ne: id },
      subject_name: { $regex: new RegExp(`^${escapedName}$`, "i") },
    });
    if (duplicate) {
      return NextResponse.json(
        { success: false, message: "Tên môn học này đã tồn tại trong hệ thống" },
        { status: 400 }
      );
    }

    subject.subject_name = trimmedName;
    if (typeof description === "string") {
      subject.description = description.trim();
    }
    await subject.save();

    return NextResponse.json({
      success: true,
      message: "Cập nhật thông tin môn học thành công!",
      subject,
    });
  } catch (error) {
    console.error("Lỗi khi cập nhật môn học:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi hệ thống khi cập nhật môn học" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/instructor/subjects/[id]
 * Hệ thống không cho phép xóa môn học (chỉ hỗ trợ khóa/mở khóa).
 */
export async function DELETE() {
  const { errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse) return errorResponse;

  return NextResponse.json(
    {
      success: false,
      message:
        "Hệ thống không hỗ trợ xóa môn học. Quản trị viên vui lòng sử dụng chức năng khóa/mở khóa môn học.",
    },
    { status: 403 }
  );
}
