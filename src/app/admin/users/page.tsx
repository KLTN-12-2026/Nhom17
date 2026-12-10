import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getApprovedSpecializationsByUser } from "@/lib/specializations";
import UsersManager, { ManagedUser } from "@/components/admin/users-manager";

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
  const rawUsers = await User.find({})
    .select(
      "name email phone_number role status is_active is_deleted deleted_at locked_at createdAt updatedAt",
    )
    .sort({ createdAt: -1 })
    .lean();
  const approvedSpecsByUser = await getApprovedSpecializationsByUser(
    rawUsers.filter(({ role }) => role === "instructor").map(({ _id }) => _id),
  );

  const activeUsers: ManagedUser[] = [];
  const trashUsers: ManagedUser[] = [];

  for (const u of rawUsers) {
    const specs = approvedSpecsByUser.get(String(u._id)) ?? [];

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
      specializations: [...new Set(specs.map(({ subject_name }) => subject_name))],
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : undefined,
      updatedAt: u.updatedAt ? new Date(u.updatedAt).toISOString() : undefined,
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
      hideRoleSubtitle
    >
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
