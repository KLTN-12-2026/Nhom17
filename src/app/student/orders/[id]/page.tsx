import Link from "next/link";
import { redirect } from "next/navigation";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import OrderCheckoutView from "@/components/roadmaps/order-checkout-view";
import { getCurrentUser } from "@/lib/auth-guards";

export const metadata = {
  title: "Thanh Toán Đơn Hàng | AI Quiz App",
  description: "Xem thông tin đơn hàng và thanh toán lộ trình học",
};

export default async function StudentOrderCheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  const { id } = await params;

  if (!user) {
    redirect(
      `/auth/login?callbackUrl=${encodeURIComponent(`/student/orders/${id}`)}`,
    );
  }
  if (user.role === "admin") redirect("/admin");
  if (user.role === "instructor") redirect("/instructor");

  return (
    <RoleDashboardShell
      user={user}
      title="Thanh Toán Đơn Hàng"
      subtitle="Xem thông tin đơn hàng và trạng thái thanh toán."
      actions={
        <Link
          href="/student/orders"
          className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          ← Danh sách đơn hàng
        </Link>
      }
    >
      <OrderCheckoutView orderId={id} />
    </RoleDashboardShell>
  );
}
