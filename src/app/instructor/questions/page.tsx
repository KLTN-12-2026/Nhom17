import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import QuestionBankManager from "@/components/questions/question-bank-manager";
import Link from "next/link";

interface InstructorQuestionsPageProps {
  searchParams?: Promise<{
    subjectId?: string;
    topicId?: string;
    authorId?: string;
  }>;
}

export default async function InstructorQuestionsPage({
  searchParams,
}: InstructorQuestionsPageProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/instructor/questions");
  }

  if (user.role !== "instructor" && user.role !== "admin") {
    redirect("/unauthorized");
  }

  const resolvedParams = searchParams ? await searchParams : {};

  return (
    <RoleDashboardShell
      user={user}
      title="Ngân hàng câu hỏi"
      hideRoleSubtitle
    >
      <QuestionBankManager
        currentUser={user}
        initialSubjectId={resolvedParams.subjectId}
        initialTopicId={resolvedParams.topicId}
        initialAuthorId={resolvedParams.authorId}
      />
    </RoleDashboardShell>
  );
}
