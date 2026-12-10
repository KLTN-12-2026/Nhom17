import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import InstructorRoomsManager from "@/components/rooms/instructor-rooms-manager";

export const metadata = {
  title: "Quản lý phòng thi | PQP AI-Quizz",
  description:
    "Quản lý, phát hành mã phòng thi và điều phối thí sinh theo thời gian thực",
};

export default async function InstructorRoomsPage({
  searchParams,
}: {
  searchParams: Promise<{
    examId?: string | string[];
    roadmapId?: string | string[];
  }>;
}) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/instructor/rooms");
  }

  if (user.role !== "instructor" && user.role !== "admin") {
    redirect("/unauthorized");
  }

  const params = await searchParams;
  const examId = typeof params.examId === "string" ? params.examId : "";
  const roadmapId = typeof params.roadmapId === "string" ? params.roadmapId : "";

  return (
    <RoleDashboardShell
      user={user}
      title="Quản lý phòng thi"
      hideRoleSubtitle
    >
      <InstructorRoomsManager initialExamId={examId} initialRoadmapId={roadmapId} />
    </RoleDashboardShell>
  );
}

