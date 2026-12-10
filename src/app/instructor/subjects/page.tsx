import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import KnowledgeTreeManager from "@/components/subjects/knowledge-tree-manager";
import { getKnowledgeTreeData } from "@/lib/knowledge-data";
import { getApprovedSubjectIdsForUser } from "@/lib/specialization-guard";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function InstructorSubjectsPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/instructor/subjects");
  }

  if (user.role !== "instructor" && user.role !== "admin") {
    redirect("/unauthorized");
  }

  const approved = await getApprovedSubjectIdsForUser(user);
  const { subjects, topics } = await getKnowledgeTreeData({
    allowedSubjectIds: approved ? Array.from(approved.idSet) : null,
  });

  return (
    <RoleDashboardShell
      user={user}
      title="Chương trình học"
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
