import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getInstructorSpecializationsPayload } from "@/lib/specializations";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * DELETE /api/instructor/specializations/[id]
 * Giáo viên rút lại yêu cầu đăng ký chuyên môn khi đang ở trạng thái chờ duyệt
 */
export async function DELETE(_request: Request, context: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor"]);
  if (errorResponse || !user) {
    return errorResponse;
  }

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: "ID yêu cầu chuyên môn không hợp lệ." },
      { status: 400 },
    );
  }

  await connectDB();

  const registration = {
    _id: new mongoose.Types.ObjectId(id),
    user_id: new mongoose.Types.ObjectId(user.id),
  };
  const { deletedCount } = await TeacherSpecialization.deleteOne({
    ...registration,
    status: "pending",
  });

  if (deletedCount === 0) {
    const exists = await TeacherSpecialization.exists(registration);
    return NextResponse.json(
      {
        success: false,
        error: exists
          ? "Chỉ có thể hủy các yêu cầu đang ở trạng thái chờ duyệt."
          : "Không tìm thấy yêu cầu chuyên môn.",
      },
      { status: exists ? 409 : 404 },
    );
  }

  const payload = await getInstructorSpecializationsPayload(user.id);

  return NextResponse.json({
    success: true,
    message: "Đã hủy yêu cầu đăng ký chuyên môn.",
    ...payload,
  });
}
