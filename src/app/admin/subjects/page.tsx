import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import KnowledgeTreeManager from "@/components/subjects/knowledge-tree-manager";
import { getKnowledgeTreeData } from "@/lib/knowledge-data";

export const dynamic = "force-dynamic";

export default async function AdminSubjectsPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/admin/subjects");
  }

  if (user.role !== "admin") {
    redirect("/unauthorized");
  }

  const { subjects, topics } = await getKnowledgeTreeData();

  return (
    <RoleDashboardShell
      user={user}
      title="Danh Mục Môn Học & Chương Trình Học"
      hideRoleSubtitle
    >
      <KnowledgeTreeManager
        initialSubjects={subjects}
        initialTopics={topics}
        currentUser={{
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        }}
      />
    </RoleDashboardShell>
  );
}

