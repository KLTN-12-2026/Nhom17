import { redirect } from "next/navigation";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import StudentOrdersView from "@/components/roadmaps/student-orders-view";
import { getCurrentUser } from "@/lib/auth-guards";

export const metadata = {
  title: "Đơn Hàng Lộ Trình | AI Quiz App",
  description: "Theo dõi trạng thái mua và thanh toán các lộ trình học",
};

export default async function StudentOrdersPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/auth/login?callbackUrl=/student/orders");
  }
  if (user.role === "admin") redirect("/admin");
  if (user.role === "instructor") redirect("/instructor");

  return (
    <RoleDashboardShell
      user={user}
      title="Đơn Hàng Lộ Trình"
      subtitle="Theo dõi trạng thái mua và thanh toán các lộ trình học tập."
    >
      <StudentOrdersView />
    </RoleDashboardShell>
  );
}
