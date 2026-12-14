import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";
import "@/models/Subject";
import "@/models/User";

/**
 * GET /api/admin/specializations
 * Admin xem toàn bộ danh sách yêu cầu đăng ký chuyên môn của giáo viên
 */
export async function GET(request: Request) {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) {
    return errorResponse;
  }

  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get("status")?.trim() || "";
  const userIdFilter = searchParams.get("user_id")?.trim() || "";
  const search = searchParams.get("search")?.trim().toLowerCase() || "";

  await connectDB();

  const query: Record<string, unknown> = {};
  if (statusFilter && ["pending", "approved", "rejected"].includes(statusFilter)) {
    query.status = statusFilter;
  }
  if (userIdFilter) {
    if (!mongoose.Types.ObjectId.isValid(userIdFilter)) {
      return NextResponse.json(
        { success: false, error: "ID giáo viên không hợp lệ." },
        { status: 400 },
      );
    }
    query.user_id = new mongoose.Types.ObjectId(userIdFilter);
  }

  const rows = await TeacherSpecialization.find(query)
    .populate(
      "user_id",
      "name email phone_number school_name status is_deleted",
    )
    .populate("subject_id", "subject_name description")
    .populate("reviewed_by", "name email")
    .sort({ submitted_at: -1, createdAt: -1 })
    .lean();

  const items = rows
    .filter((row) => row.user_id)
    .map((row) => {
      const teacher = row.user_id as
        | {
            _id?: unknown;
            name?: string;
            email?: string;
            phone_number?: string;
            school_name?: string;
            status?: string;
            is_deleted?: boolean;
          }
        | null;
      const subject = row.subject_id as
        | { _id?: unknown; subject_name?: string; description?: string }
        | null;
      const reviewer = row.reviewed_by as
        | { name?: string; email?: string }
        | null;

      return {
        _id: String(row._id),
        user_id: teacher?._id ? String(teacher._id) : String(row.user_id),
        teacher_name: teacher?.name || "Giáo viên",
        teacher_email: teacher?.email || "",
        teacher_phone: teacher?.phone_number || "",
        teacher_school: teacher?.school_name || "",
        teacher_status: teacher?.status === "disabled" ? "disabled" : "active",
        teacher_is_deleted: Boolean(teacher?.is_deleted),
        subject_id: subject?._id ? String(subject._id) : String(row.subject_id),
        subject_name: subject?.subject_name || "Môn học đã bị xóa",
        status: row.status as "pending" | "approved" | "rejected",
        rejection_reason: row.rejection_reason || "",
        submitted_at: new Date(row.submitted_at || row.createdAt).toISOString(),
        reviewed_at: row.reviewed_at
          ? new Date(row.reviewed_at).toISOString()
          : null,
        reviewed_by_name: reviewer?.name || null,
        evidence_kind: row.evidence?.kind,
      };
    })
    .filter((item) => {
      if (!userIdFilter && item.teacher_is_deleted) return false;
      if (!search) return true;
      return (
        item.teacher_name.toLowerCase().includes(search) ||
        item.teacher_email.toLowerCase().includes(search) ||
        item.subject_name.toLowerCase().includes(search)
      );
    });

  return NextResponse.json({
    success: true,
    total: items.length,
    requests: items,
  });
}
