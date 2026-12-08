import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";
import "@/models/Subject";
import UsersManager, { ManagedUser } from "@/components/admin/users-manager";
import Link from "next/link";

export const dynamic = "force-dynamic";

interface AdminUsersPageProps {
  searchParams?: Promise<{ tab?: string }>;
}

export default async function AdminUsersPage({ searchParams }: AdminUsersPageProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/admin/users");
  }

  if (user.role !== "admin") {
    redirect("/unauthorized");
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const initialTab = resolvedSearchParams.tab === "trash" ? "trash" : "users";

  await connectDB();
  const [rawUsers, approvedSpecs] = await Promise.all([
    User.find({})
      .select(
        "name email phone_number role status is_active is_deleted deleted_at locked_at createdAt",
      )
      .sort({ createdAt: -1 })
      .lean(),
    TeacherSpecialization.find({ status: "approved" })
      .select("user_id subject_id")
      .populate("subject_id", "subject_name")
      .lean(),
  ]);

  const approvedSpecsByUser = new Map<string, string[]>();
  for (const row of approvedSpecs) {
    const uid = String(row.user_id);
    const subj = row.subject_id as { subject_name?: string } | null | undefined;
    const subjName =
      subj && typeof subj === "object" && "subject_name" in subj && subj.subject_name
        ? String(subj.subject_name)
        : "";
    if (!subjName) continue;
    const current = approvedSpecsByUser.get(uid) || [];
    if (!current.includes(subjName)) {
      current.push(subjName);
      approvedSpecsByUser.set(uid, current);
    }
  }

  const activeUsers: ManagedUser[] = [];
  const trashUsers: ManagedUser[] = [];

  for (const u of rawUsers) {
    const specs = approvedSpecsByUser.get(String(u._id)) || [];

    const item: ManagedUser = {
      _id: String(u._id),
      name: u.name,
      email: u.email,
      phone_number: u.phone_number || "",
      role: u.role,
      status: u.status,
      is_active: u.is_active,
      is_deleted: Boolean(u.is_deleted),
      deleted_at: u.deleted_at ? new Date(u.deleted_at).toISOString() : null,
      locked_at: u.locked_at ? new Date(u.locked_at).toISOString() : null,
      specializations: specs,
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : undefined,
    };

    if (item.is_deleted) {
      trashUsers.push(item);
    } else {
      activeUsers.push(item);
    }
  }

  return (
    <RoleDashboardShell
      user={user}
      title="Quản Lý Tài Khoản Người Dùng"
      subtitle="Theo dõi, phân quyền, cấp tài khoản, khóa/mở khóa và quản lý thùng rác"
    >
      {/* Navigation Breadcrumb & Back */}
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/admin"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition"
        >
          ← Quay lại Tổng quan Quản trị
        </Link>
        <span className="text-xs px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          Dữ liệu cập nhật theo thời gian thực
        </span>
      </div>

      {/* Users Manager Client Component */}
      <UsersManager
        initialUsers={activeUsers}
        initialTrashUsers={trashUsers}
        initialTab={initialTab}
        currentAdminId={user.id}
      />
    </RoleDashboardShell>
  );
}
