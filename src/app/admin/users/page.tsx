import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import UsersManager, { ManagedUser } from "@/components/admin/users-manager";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/admin/users");
  }

  if (user.role !== "admin") {
    redirect("/unauthorized");
  }

  await connectDB();
  const rawUsers = await User.find({})
    .select("name email phone_number role status is_active createdAt")
    .sort({ createdAt: -1 })
    .lean();

  // Chuẩn hóa dữ liệu an toàn để truyền cho Client Component
  const serializedUsers: ManagedUser[] = rawUsers.map((u) => ({
    _id: String(u._id),
    name: u.name,
    email: u.email,
    phone_number: u.phone_number || "",
    role: u.role,
    status: u.status,
    is_active: u.is_active,
    createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : undefined,
  }));

  return (
    <RoleDashboardShell
      user={user}
      title="Quản Lý Tài Khoản Người Dùng"
      hideRoleSubtitle
    >
      {/* Users Manager Client Component */}
      <UsersManager initialUsers={serializedUsers} currentAdminId={user.id} />
    </RoleDashboardShell>
  );
}
