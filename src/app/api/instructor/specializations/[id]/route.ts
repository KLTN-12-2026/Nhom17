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

  const spec = await TeacherSpecialization.findOne({
    _id: new mongoose.Types.ObjectId(id),
    user_id: new mongoose.Types.ObjectId(user.id),
  });

  if (!spec) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy yêu cầu chuyên môn." },
      { status: 404 },
    );
  }

  if (spec.status !== "pending") {
    return NextResponse.json(
      {
        success: false,
        error: "Chỉ có thể hủy các yêu cầu đang ở trạng thái chờ duyệt.",
      },
      { status: 400 },
    );
  }

  await TeacherSpecialization.deleteOne({ _id: spec._id });
  const payload = await getInstructorSpecializationsPayload(user.id);

  return NextResponse.json({
    success: true,
    message: "Đã hủy yêu cầu đăng ký chuyên môn.",
    ...payload,
  });
}

