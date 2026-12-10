import { redirect } from "next/navigation";
import mongoose from "mongoose";
import { getCurrentUser } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import Link from "next/link";
import { finalizeAllExpiredRooms } from "@/lib/exam-grading";
import { Exam, ExamRoom } from "@/models";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import InstructorAnalyticsView from "@/components/instructor/instructor-analytics-view";

export const dynamic = "force-dynamic";

export default async function InstructorAnalyticsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/auth/login?callbackUrl=/instructor/analytics");
  }
  if (user.role !== "instructor" && user.role !== "admin") {
    redirect("/unauthorized");
  }

  await connectDB();
  await finalizeAllExpiredRooms();

  const examFilter: Record<string, unknown> =
    user.role === "admin"
      ? {}
      : { created_by: new mongoose.Types.ObjectId(user.id) };

  const exams = await Exam.find(examFilter)
    .populate("subject_id", "subject_name")
    .sort({ createdAt: -1 })
    .select("title max_score pass_score subject_id")
    .lean();

  const examIds = exams.map((e) => e._id);
  const roomFilter: Record<string, unknown> =
    user.role === "admin"
      ? { exam_id: { $in: examIds }, status: { $ne: "cancelled" } }
      : {
          teacher_id: new mongoose.Types.ObjectId(user.id),
          exam_id: { $in: examIds },
          status: { $ne: "cancelled" },
        };
  const rooms = examIds.length
    ? await ExamRoom.find(roomFilter)
        .select("_id room_code status exam_id")
        .sort({ createdAt: -1 })
        .lean()
    : [];
  const examTitles = new Map(exams.map((exam) => [String(exam._id), exam.title]));

  return (
    <RoleDashboardShell
      user={user}
      title="Báo Cáo Phổ Điểm & Chẩn Đoán Lớp Học AI"
      subtitle="Tổng hợp phổ điểm, nhận diện mảng kiến thức nhiều học sinh bị sai và xuất bảng điểm Excel"
      actions={
        <Link
          href="/instructor/exams"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
        >
          ← Quản lý đề thi
        </Link>
      }
    >
      <InstructorAnalyticsView
        exams={exams.map((exam) => {
          const subject = exam.subject_id as { subject_name?: string } | null;
          return {
            exam_id: String(exam._id),
            title: exam.title,
            subject_name: subject?.subject_name || "Môn học chung",
          };
        })}
        rooms={rooms
          .filter(
            (room): room is typeof room & { status: "waiting" | "in_progress" | "finished" } =>
              room.status === "waiting" ||
              room.status === "in_progress" ||
              room.status === "finished"
          )
          .map((room) => ({
            room_id: String(room._id),
            room_code: room.room_code,
            status: room.status,
            exam_id: String(room.exam_id),
            exam_title: examTitles.get(String(room.exam_id)) || "Đề thi",
          }))}
      />
    </RoleDashboardShell>
  );
}
