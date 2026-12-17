import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { Notification, Subject } from "@/models";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const reviewSpecializationSchema = z.object({
  action: z.enum(["approve", "reject"]),
  rejection_reason: z.string().trim().max(500, "Lý do từ chối tối đa 500 ký tự").optional(),
});

/**
 * PATCH /api/admin/specializations/[id]
 * Admin duyệt hoặc từ chối (kèm lý do) yêu cầu chuyên môn của giáo viên
 */
export async function PATCH(request: Request, context: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization(["admin"]);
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = reviewSpecializationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu xét duyệt không hợp lệ.",
      },
      { status: 400 },
    );
  }

  const rejectionReason = (parsed.data.rejection_reason ?? "").trim();
  if (parsed.data.action === "reject" && !rejectionReason) {
    return NextResponse.json(
      {
        success: false,
        error: "Vui lòng nhập lý do từ chối đăng ký chuyên môn.",
      },
      { status: 400 },
    );
  }

  await connectDB();

  const reviewed = await TeacherSpecialization.findOneAndUpdate(
    { _id: id, status: "pending" },
    {
      $set: {
        status: parsed.data.action === "approve" ? "approved" : "rejected",
        rejection_reason: parsed.data.action === "reject" ? rejectionReason : "",
        reviewed_by: new mongoose.Types.ObjectId(user.id),
        reviewed_at: new Date(),
      },
    },
    { returnDocument: "after" },
  );
  if (!reviewed) {
    const exists = await TeacherSpecialization.exists({ _id: id });
    return NextResponse.json(
      {
        success: false,
        error: exists
          ? "Yêu cầu chuyên môn không còn chờ duyệt. Vui lòng tải lại."
          : "Không tìm thấy yêu cầu chuyên môn này.",
      },
      { status: exists ? 409 : 404 },
    );
  }

  try {
    const subjectDoc = await Subject.findById(reviewed.subject_id)
      .select("subject_name")
      .lean();
    const subjectName = subjectDoc?.subject_name || "môn học";
    const isApproved = parsed.data.action === "approve";
    await Notification.create({
      user_id: reviewed.user_id,
      type: "specialization_reviewed",
      title: isApproved
        ? `Chuyên môn ${subjectName} đã được phê duyệt`
        : `Yêu cầu chuyên môn ${subjectName} bị từ chối`,
      message: isApproved
        ? `Quản trị viên đã phê duyệt yêu cầu đăng ký chuyên môn "${subjectName}". Bạn đã có thể soạn câu hỏi, tạo đề thi và lộ trình cho môn học này.`
        : `Yêu cầu đăng ký chuyên môn "${subjectName}" đã bị từ chối.${
            reviewed.rejection_reason
              ? ` Lý do: ${reviewed.rejection_reason}`
              : ""
          }`,
      action_url: "/instructor/profile",
    });
  } catch (notifyError) {
    console.error("Không thể tạo thông báo duyệt chuyên môn:", notifyError);
  }

  return NextResponse.json({
    success: true,
    message:
      parsed.data.action === "approve"
        ? "Đã duyệt chuyên môn cho giáo viên."
        : "Đã từ chối đăng ký chuyên môn kèm lý do.",
    request: {
      _id: String(reviewed._id),
      user_id: String(reviewed.user_id),
      subject_id: String(reviewed.subject_id),
      status: reviewed.status,
      rejection_reason: reviewed.rejection_reason || "",
      reviewed_at: reviewed.reviewed_at?.toISOString() || null,
    },
  });
}
