import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { syncUserApprovedSpecializations } from "@/lib/specializations";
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

  const existing = await TeacherSpecialization.findById(id);
  if (!existing) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy yêu cầu chuyên môn này." },
      { status: 404 },
    );
  }

  if (existing.status === "approved" && parsed.data.action === "reject") {
    return NextResponse.json(
      {
        success: false,
        error:
          "Chuyên môn đã được phê duyệt không thể thu hồi. Nếu tài khoản giáo viên có vi phạm, vui lòng khóa tài khoản.",
      },
      { status: 400 },
    );
  }

  const now = new Date();
  existing.status = parsed.data.action === "approve" ? "approved" : "rejected";
  existing.rejection_reason =
    parsed.data.action === "reject" ? rejectionReason : "";
  existing.reviewed_by = new mongoose.Types.ObjectId(user.id);
  existing.reviewed_at = now;
  await existing.save();

  await syncUserApprovedSpecializations(existing.user_id);

  return NextResponse.json({
    success: true,
    message:
      parsed.data.action === "approve"
        ? "Đã duyệt chuyên môn cho giáo viên."
        : "Đã từ chối đăng ký chuyên môn kèm lý do.",
    request: {
      _id: String(existing._id),
      user_id: String(existing.user_id),
      subject_id: String(existing.subject_id),
      status: existing.status,
      rejection_reason: existing.rejection_reason || "",
      reviewed_at: existing.reviewed_at?.toISOString() || null,
    },
  });
}

