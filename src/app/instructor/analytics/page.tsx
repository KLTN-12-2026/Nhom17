import { redirect } from "next/navigation";
import mongoose from "mongoose";
import { getCurrentUser } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { ExamAttempt, ExamRoom, LearningProgress, Question } from "@/models";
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
      select: "title total_questions max_score pass_score questions",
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
          .populate({
            path: "user_id",
            select: "name email",
            transform: (user, id) => user ?? { _id: id },
          })
          .select(
            "room_id user_id status score total_correct total_wrong duration_seconds submit_time createdAt answers.question_id answers.is_correct"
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

  const seenByRoom = new Map<string, Set<string>>();
  const questionStatsByRoom = new Map<
    string,
    Map<string, { total: number; correct: number; wrong: number }>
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
    const studentId = student?._id ? String(student._id) : "";
    if (studentId) {
      let seen = seenByRoom.get(rId);
      if (!seen) {
        seen = new Set<string>();
        seenByRoom.set(rId, seen);
      }
      if (seen.has(studentId)) continue;
      seen.add(studentId);
    }

    const ansList = Array.isArray(att.answers) ? att.answers : [];
    if (ansList.length > 0) {
      let qMap = questionStatsByRoom.get(rId);
      if (!qMap) {
        qMap = new Map();
        questionStatsByRoom.set(rId, qMap);
      }
      for (const ans of ansList) {
        if (!ans?.question_id) continue;
        const qid = String(ans.question_id);
        const cur = qMap.get(qid) || { total: 0, correct: 0, wrong: 0 };
        cur.total += 1;
        if (ans.is_correct) cur.correct += 1;
        else cur.wrong += 1;
        qMap.set(qid, cur);
      }
    }

    list.push({
      attempt_id: String(att._id),
      user_id: studentId,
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

  const roadmapIds = [
    ...new Set(
      rooms
        .map((room) => (room.roadmap_id ? String(room.roadmap_id) : ""))
        .filter((rid) => mongoose.Types.ObjectId.isValid(rid))
    ),
  ];
  const roadmapEnrollments =
    roadmapIds.length > 0
      ? await LearningProgress.find({
          roadmap_id: { $in: roadmapIds.map((rid) => new mongoose.Types.ObjectId(rid)) },
        })
          .select("roadmap_id user_id")
          .lean()
      : [];
  const learnersByRoadmap = new Map<string, string[]>();
  for (const entry of roadmapEnrollments) {
    const rid = String(entry.roadmap_id);
    const uid = String(entry.user_id);
    const list = learnersByRoadmap.get(rid) || [];
    list.push(uid);
    learnersByRoadmap.set(rid, list);
  }

  const allQuestionIdSet = new Set<string>();
  for (const room of rooms) {
    const examObj = room.exam_id as {
      questions?: Array<{ question_id?: mongoose.Types.ObjectId }>;
    } | null;
    if (Array.isArray(examObj?.questions)) {
      for (const q of examObj.questions) {
        if (q?.question_id) allQuestionIdSet.add(String(q.question_id));
      }
    }
  }
  for (const qMap of questionStatsByRoom.values()) {
    for (const qid of qMap.keys()) {
      allQuestionIdSet.add(qid);
    }
  }
  const validQuestionObjectIds = [...allQuestionIdSet]
    .filter((qid) => mongoose.Types.ObjectId.isValid(qid))
    .map((qid) => new mongoose.Types.ObjectId(qid));
  const questionDocs =
    validQuestionObjectIds.length > 0
      ? await Question.find({ _id: { $in: validQuestionObjectIds } })
          .select("content difficulty_level")
          .lean()
      : [];
  const questionInfoMap = new Map(
    questionDocs.map((q) => [
      String(q._id),
      { content: q.content || "", difficulty_level: q.difficulty_level || "medium" },
    ]),
  );

  const roomItems: IRoomAnalyticsItem[] = rooms.map((room) => {
    const rId = String(room._id);
    const examObj = room.exam_id as {
      _id?: mongoose.Types.ObjectId;
      title?: string;
      total_questions?: number;
      max_score?: number;
      pass_score?: number;
      questions?: Array<{ question_id?: mongoose.Types.ObjectId; order?: number }>;
    } | null;

    const rows = attemptsByRoom.get(rId) || [];
    const maxScore = examObj?.max_score || 10;
    const passScore = examObj?.pass_score || 5;
    const totalSubmissions = rows.length;

    const directInvitedIds = Array.isArray(room.invited_students)
      ? room.invited_students.map((id: mongoose.Types.ObjectId) => String(id))
      : [];
    const roadmapLearnerIds = room.roadmap_id
      ? learnersByRoadmap.get(String(room.roadmap_id)) || []
      : [];
    const invitedIds = [...new Set([...directInvitedIds, ...roadmapLearnerIds])];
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

    const roomQMap = questionStatsByRoom.get(rId);
    const orderedQIds: string[] = [];
    const seenQ = new Set<string>();
    if (Array.isArray(examObj?.questions)) {
      const sortedExamQs = [...examObj.questions].sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0),
      );
      for (const q of sortedExamQs) {
        if (!q?.question_id) continue;
        const qid = String(q.question_id);
        if (!seenQ.has(qid)) {
          seenQ.add(qid);
          orderedQIds.push(qid);
        }
      }
    }
    if (roomQMap) {
      for (const qid of roomQMap.keys()) {
        if (!seenQ.has(qid)) {
          seenQ.add(qid);
          orderedQIds.push(qid);
        }
      }
    }
    const questionStats = orderedQIds.map((qid, idx) => {
      const counts = roomQMap?.get(qid) || { total: 0, correct: 0, wrong: 0 };
      const info = questionInfoMap.get(qid);
      const correctRate =
        counts.total > 0 ? Math.round((counts.correct / counts.total) * 100) : 0;
      return {
        question_id: qid,
        order: idx + 1,
        content: info?.content || `Câu hỏi #${idx + 1}`,
        difficulty_level: info?.difficulty_level || "medium",
        total_answered: counts.total,
        correct_count: counts.correct,
        wrong_count: counts.wrong,
        correct_rate: correctRate,
        wrong_rate: counts.total > 0 ? 100 - correctRate : 0,
      };
    });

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
      submissions: rows.map((row) => ({
        attempt_id: row.attempt_id,
        student_name: row.student_name,
        student_email: row.student_email,
        attempt_status: row.attempt_status,
        score: row.score,
        total_correct: row.total_correct,
        total_wrong: row.total_wrong,
        duration_seconds: row.duration_seconds,
        submit_time: row.submit_time,
      })),
      question_stats: questionStats,
    };
  });

  return (
    <RoleDashboardShell
      user={user}
      title="Báo Cáo Kết Quả Thi"
      hideRoleSubtitle
    >
      <InstructorAnalyticsView rooms={roomItems} />
    </RoleDashboardShell>
  );
}
