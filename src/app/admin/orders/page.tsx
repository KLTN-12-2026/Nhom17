import Link from "next/link";
import { redirect } from "next/navigation";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import AdminOrdersManager from "@/components/admin/admin-orders-manager";
import { getAdminOrdersPayload } from "@/lib/admin-orders";
import { getCurrentUser } from "@/lib/auth-guards";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/admin/orders");
  }

  if (user.role !== "admin") {
    redirect("/unauthorized");
  }

  const initialData = await getAdminOrdersPayload();

  return (
    <RoleDashboardShell
      user={user}
      title="Quản Lý Giao Dịch & Doanh Thu"
      subtitle="Theo dõi đơn hàng lộ trình, đối soát kích hoạt thủ công và xuất báo cáo tài chính trung tâm"
      actions={
        <Link
          href="/admin"
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          ← Tổng quan quản trị
        </Link>
      }
    >
      <AdminOrdersManager initialData={initialData} />
    </RoleDashboardShell>
  );
}
