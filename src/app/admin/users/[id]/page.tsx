import mongoose from "mongoose";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getInstructorSpecializationsPayload } from "@/lib/specializations";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import AdminUserProfileDetail from "@/components/admin/admin-user-profile-detail";
import type { AdminSpecializationRequestItem } from "@/components/admin/specializations-review-panel";
import { User } from "@/models/User";
import { Question } from "@/models/Question";
import { Exam } from "@/models/Exam";
import { ExamAttempt } from "@/models/ExamAttempt";
import { Roadmap } from "@/models/Roadmap";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function AdminUserDetailPage({ params }: PageProps) {
  const { id } = await params;
  const currentUser = await getCurrentUser();

  if (!currentUser) {
    redirect(`/auth/login?callbackUrl=/admin/users/${encodeURIComponent(id)}`);
  }

  if (currentUser.role !== "admin") {
    redirect("/unauthorized");
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    notFound();
  }

  await connectDB();

  const targetUser = await User.findById(id)
    .select(
      "name email phone_number date_of_birth school_name role status is_active is_deleted deleted_at locked_at createdAt",
    )
    .lean();

  if (!targetUser) {
    notFound();
  }

  const userObjId = new mongoose.Types.ObjectId(id);
  const [questionCount, examCount, roadmapCount, attemptCount, recentQuestions, specPayload] =
    await Promise.all([
      Question.countDocuments({ created_by: userObjId }),
      Exam.countDocuments({ created_by: userObjId }),
      Roadmap.countDocuments({ teacher_id: userObjId }),
      ExamAttempt.countDocuments({ user_id: userObjId }),
      Question.find({ created_by: userObjId })
        .select("content difficulty_level createdAt")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      targetUser.role === "instructor"
        ? getInstructorSpecializationsPayload(id)
        : Promise.resolve(null),
    ]);

  const specializationRequests: AdminSpecializationRequestItem[] = (
    specPayload?.registrations || []
  ).map((reg) => ({
    _id: reg._id,
    user_id: reg.user_id,
    teacher_name: targetUser.name,
    teacher_email: targetUser.email,
    teacher_phone: targetUser.phone_number || "",
    teacher_school: targetUser.school_name || "",
    teacher_status: targetUser.status,
    teacher_is_deleted: Boolean(targetUser.is_deleted),
    subject_id: reg.subject_id,
    subject_name: reg.subject_name,
    status: reg.status,
    rejection_reason: reg.rejection_reason,
    submitted_at: reg.submitted_at,
    reviewed_at: reg.reviewed_at,
    reviewed_by_name: reg.reviewed_by_name,
    evidence_kind: reg.evidence_kind,
  }));

  return (
    <RoleDashboardShell
      user={currentUser}
      title="Hồ Sơ Tài Khoản & Kiểm Tra"
      subtitle="Xem chi tiết thông tin cá nhân, chuyên môn giảng dạy và thao tác khóa/khôi phục tài khoản"
    >
      <AdminUserProfileDetail
        user={{
          _id: String(targetUser._id),
          name: targetUser.name,
          email: targetUser.email,
          phone_number: targetUser.phone_number || "",
          school_name: targetUser.school_name || "",
          date_of_birth: targetUser.date_of_birth
            ? new Date(targetUser.date_of_birth).toISOString().slice(0, 10)
            : "",
          role: targetUser.role,
          status: targetUser.status,
          is_active: Boolean(targetUser.is_active),
          is_deleted: Boolean(targetUser.is_deleted),
          deleted_at: targetUser.deleted_at
            ? new Date(targetUser.deleted_at).toISOString()
            : null,
          locked_at: targetUser.locked_at
            ? new Date(targetUser.locked_at).toISOString()
            : null,
          createdAt: new Date(targetUser.createdAt).toISOString(),
        }}
        currentAdminId={currentUser.id}
        stats={{
          questionCount,
          examCount,
          roadmapCount,
          attemptCount,
        }}
        recentQuestions={recentQuestions.map((q) => ({
          _id: String(q._id),
          content: q.content,
          difficulty_level: q.difficulty_level,
          createdAt: new Date(q.createdAt).toISOString(),
        }))}
        recognizedSpecializations={specPayload?.recognizedSpecializations || []}
        specializationRequests={specializationRequests}
      />
    </RoleDashboardShell>
  );
}
