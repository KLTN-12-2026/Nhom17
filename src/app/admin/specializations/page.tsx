import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import SpecializationsReviewPanel, {
  type AdminSpecializationRequestItem,
} from "@/components/admin/specializations-review-panel";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";
import "@/models/Subject";
import "@/models/User";

export const dynamic = "force-dynamic";

export default async function AdminSpecializationsPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/admin/specializations");
  }

  if (user.role !== "admin") {
    redirect("/unauthorized");
  }

  await connectDB();
  const rows = await TeacherSpecialization.find({})
    .populate("user_id", "name email phone_number school_name status is_deleted")
    .populate("subject_id", "subject_name")
    .populate("reviewed_by", "name email")
    .sort({ submitted_at: -1, createdAt: -1 })
    .lean();

  const serializedRequests: AdminSpecializationRequestItem[] = rows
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
        | { _id?: unknown; subject_name?: string }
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
        teacher_status: (teacher?.status === "disabled" ? "disabled" : "active") as
          | "active"
          | "disabled",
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
    .filter((item) => !item.teacher_is_deleted);

  return (
    <RoleDashboardShell
      user={user}
      title="Phê Duyệt Chuyên Môn Giáo Viên"
      subtitle="Xem danh sách yêu cầu đăng ký chuyên môn, duyệt công nhận hoặc từ chối kèm lý do"
    >
      <div className="mb-6 flex items-center justify-between gap-3">
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition"
        >
          ← Quản lý tài khoản &amp; Thùng rác
        </Link>
      </div>

      <SpecializationsReviewPanel initialRequests={serializedRequests} />
    </RoleDashboardShell>
  );
}
