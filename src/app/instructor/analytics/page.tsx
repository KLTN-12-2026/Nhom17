import { redirect } from "next/navigation";
import mongoose from "mongoose";
import { getCurrentUser } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { ExamAttempt, ExamRoom } from "@/models";
import { finalizeAllExpiredRooms } from "@/lib/exam-grading";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import InstructorAnalyticsView, {
  type IRoomAnalyticsItem,
} from "@/components/instructor/instructor-analytics-view";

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

  const roomFilter =
    user.role === "admin"
      ? { status: "finished" }
      : {
          teacher_id: new mongoose.Types.ObjectId(user.id),
          status: "finished",
        };

  const rooms = await ExamRoom.find(roomFilter)
    .populate({
      path: "exam_id",
      select: "title total_questions max_score pass_score",
    })
    .sort({ end_time: -1, start_time: -1, createdAt: -1 })
    .lean();

  const roomIds = rooms.map((r) => r._id);
  const attempts =
    roomIds.length > 0
      ? await ExamAttempt.find({
          room_id: { $in: roomIds },
          attempt_type: { $ne: "practice" },
          status: { $in: ["submitted", "timed_out", "revoked"] },
        })
          .populate("user_id", "name email")
          .select(
            "room_id user_id status score total_correct total_wrong duration_seconds submit_time createdAt"
          )
          .sort({ submit_time: -1, createdAt: -1 })
          .lean()
      : [];

  const attemptsByRoom = new Map<
    string,
    Array<{
      attempt_id: string;
      user_id: string;
      student_name: string;
      student_email: string;
      attempt_status: string;
      score: number;
      total_correct: number;
      total_wrong: number;
      duration_seconds: number;
      submit_time: string;
    }>
  >();

  for (const att of attempts) {
    if (!att.room_id) continue;
    const rId = String(att.room_id);
    const list = attemptsByRoom.get(rId) || [];
    const student = att.user_id as {
      _id?: mongoose.Types.ObjectId;
      name?: string;
      email?: string;
    } | null;
    list.push({
      attempt_id: String(att._id),
      user_id: student?._id ? String(student._id) : "",
      student_name: student?.name || "Thí sinh",
      student_email: student?.email || "",
      attempt_status: att.status || "submitted",
      score: typeof att.score === "number" ? att.score : 0,
      total_correct: att.total_correct || 0,
      total_wrong: att.total_wrong || 0,
      duration_seconds: att.duration_seconds || 0,
      submit_time: (att.submit_time || att.createdAt).toISOString(),
    });
    attemptsByRoom.set(rId, list);
  }

  const roomItems: IRoomAnalyticsItem[] = rooms.map((room) => {
    const rId = String(room._id);
    const examObj = room.exam_id as {
      _id?: mongoose.Types.ObjectId;
      title?: string;
      total_questions?: number;
      max_score?: number;
      pass_score?: number;
    } | null;

    const rows = attemptsByRoom.get(rId) || [];
    const maxScore = examObj?.max_score || 10;
    const passScore = examObj?.pass_score || 5;
    const totalSubmissions = rows.length;

    const invitedIds: string[] = Array.isArray(room.invited_students)
      ? room.invited_students.map((id: mongoose.Types.ObjectId) => String(id))
      : [];
    const submittedUserIds = new Set(rows.map((r) => r.user_id).filter(Boolean));
    const absentCount =
      invitedIds.length > 0
        ? invitedIds.filter((id) => !submittedUserIds.has(id)).length
        : 0;

    const avgScore =
      totalSubmissions > 0
        ? Math.round(
            (rows.reduce((sum, r) => sum + r.score, 0) / totalSubmissions) * 10
          ) / 10
        : 0;
    const highestScore =
      totalSubmissions > 0 ? Math.max(...rows.map((r) => r.score)) : 0;
    const lowestScore =
      totalSubmissions > 0 ? Math.min(...rows.map((r) => r.score)) : 0;
    const passRate =
      totalSubmissions > 0
        ? Math.round(
            (rows.filter((r) => r.score >= passScore).length /
              totalSubmissions) *
              100
          )
        : 0;

    return {
      room_id: rId,
      room_code: room.room_code,
      room_status: room.status,
      start_time: room.start_time ? new Date(room.start_time).toISOString() : "",
      end_time: room.end_time ? new Date(room.end_time).toISOString() : "",
      exam_id: examObj?._id ? String(examObj._id) : "",
      exam_title: examObj?.title || "Đề thi đã xóa",
      total_questions: examObj?.total_questions || 0,
      max_score: maxScore,
      pass_score: passScore,
      invited_count: invitedIds.length,
      absent_count: absentCount,
      total_submissions: totalSubmissions,
      average_score: avgScore,
      highest_score: highestScore,
      lowest_score: lowestScore,
      pass_rate: passRate,
      submissions: rows.map(({ user_id: _uid, ...rest }) => rest),
    };
  });

  return (
    <RoleDashboardShell
      user={user}
      title="Báo Cáo & Phổ Điểm"
      hideRoleSubtitle
    >
      <InstructorAnalyticsView rooms={roomItems} />
    </RoleDashboardShell>
  );
}
