import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { finalizeAllExpiredRooms, finalizeRoomAndPendingAttempts } from "@/lib/exam-grading";
import { buildScoreDistribution } from "@/lib/score-distribution";
import { Exam, ExamAttempt, ExamRoom, LearningProgress, Roadmap, User } from "@/models";

type ReportAttempt = {
  _id: mongoose.Types.ObjectId;
  user_id: mongoose.Types.ObjectId;
  room_id?: mongoose.Types.ObjectId | null;
  status: "in_progress" | "submitted" | "revoked" | "timed_out";
  score: number;
  total_correct: number;
  total_wrong: number;
  duration_seconds: number;
  submit_time?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type ReportExam = {
  _id: mongoose.Types.ObjectId;
  title: string;
  created_by: mongoose.Types.ObjectId;
  max_score: number;
  pass_score: number;
};

type ReportRoom = {
  _id: mongoose.Types.ObjectId;
  room_code: string;
  status: "waiting" | "in_progress" | "finished" | "cancelled";
  candidates: Array<{ user_id: mongoose.Types.ObjectId }>;
  invited_students?: Array<string | mongoose.Types.ObjectId>;
  roadmap_id?: mongoose.Types.ObjectId | null;
  exam_id: mongoose.Types.ObjectId;
  teacher_id: mongoose.Types.ObjectId;
};

type ParticipantStatus =
  | "scored"
  | "ungraded"
  | "awaiting_room_close"
  | "revoked"
  | "attended_without_attempt"
  | "absent"
  | "not_yet_determined";

function getUserId(attempt: ReportAttempt): string {
  return String(attempt.user_id);
}

function getAttemptTime(attempt: ReportAttempt): number {
  return new Date(attempt.submit_time || attempt.updatedAt || attempt.createdAt).getTime();
}

export async function GET(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope");
    const id = searchParams.get("id");
    if ((scope !== "exam" && scope !== "room") || !id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "Phạm vi hoặc mã báo cáo không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();

    const objectId = new mongoose.Types.ObjectId(id);
    let exam: ReportExam | null = null;
    let targetRoom: ReportRoom | null = null;
    let rooms: ReportRoom[] = [];

    if (scope === "room") {
      targetRoom = await ExamRoom.findById(objectId).lean<ReportRoom | null>();
      if (!targetRoom) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy phòng thi." },
          { status: 404 },
        );
      }
      if (user.role !== "admin" && String(targetRoom.teacher_id) !== user.id) {
        return NextResponse.json(
          { success: false, message: "Bạn không có quyền xem báo cáo phòng thi này." },
          { status: 403 },
        );
      }

      const roomDocument = await ExamRoom.findById(targetRoom._id);
      if (roomDocument) await finalizeRoomAndPendingAttempts(roomDocument);
      targetRoom = await ExamRoom.findById(objectId).lean<ReportRoom | null>();
      if (!targetRoom) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy phòng thi." },
          { status: 404 },
        );
      }
      rooms = [targetRoom];
      exam = await Exam.findById(targetRoom.exam_id)
        .select("_id title created_by max_score pass_score")
        .lean<ReportExam | null>();
    } else {
      const examFilter: Record<string, unknown> = { _id: objectId };
      if (user.role !== "admin") {
        examFilter.created_by = new mongoose.Types.ObjectId(user.id);
      }
      exam = await Exam.findOne(examFilter)
        .select("_id title created_by max_score pass_score")
        .lean<ReportExam | null>();
      if (!exam) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy đề thi hoặc bạn không có quyền xem." },
          { status: 404 },
        );
      }
      await finalizeAllExpiredRooms({ exam_id: exam._id });
      rooms = await ExamRoom.find({ exam_id: exam._id, status: { $ne: "cancelled" } })
        .select("_id room_code status candidates invited_students roadmap_id exam_id teacher_id")
        .lean<ReportRoom[]>();
    }

    if (!exam) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy đề thi của phòng." },
        { status: 404 },
      );
    }

    const roadmapFilter: Record<string, unknown> = {
      teacher_id: exam.created_by,
      $or: [
        { contents: { $elemMatch: { content_type: "exam", exam_id: exam._id } } },
        {
          stages: {
            $elemMatch: {
              contents: { $elemMatch: { content_type: "exam", exam_id: exam._id } },
            },
          },
        },
      ],
    };
    const roadmaps = await Roadmap.find(roadmapFilter).select("_id").lean();
    const roadmapIds = roadmaps.map((roadmap) => roadmap._id);
    const roomRoadmapEnrollments =
      scope === "room" && targetRoom?.roadmap_id
        ? await LearningProgress.find({ roadmap_id: targetRoom.roadmap_id })
            .select("user_id")
            .lean()
        : [];
    const invitedRosterIds =
      scope === "room"
        ? [
            ...new Set([
              ...(Array.isArray(targetRoom?.invited_students)
                ? targetRoom.invited_students.map((studentId) => String(studentId))
                : []),
              ...roomRoadmapEnrollments.map((entry) => String(entry.user_id)),
            ]),
          ]
        : [];
    const enrollments =
      invitedRosterIds.length === 0 && roadmapIds.length
        ? await LearningProgress.find({ roadmap_id: { $in: roadmapIds } })
            .select("user_id")
            .lean()
        : [];
    const rosterIds =
      invitedRosterIds.length > 0
        ? invitedRosterIds
        : [...new Set(enrollments.map((entry) => String(entry.user_id)))];
    const hasRoster = invitedRosterIds.length > 0 || roadmaps.length > 0;
    const completedRoomIds = rooms
      .filter((room) => room.status === "finished")
      .map((room) => room._id);

    const attemptFilter: Record<string, unknown> = {
      exam_id: exam._id,
      attempt_type: "official",
      status: { $in: ["in_progress", "submitted", "timed_out", "revoked"] },
    };
    if (scope === "room") {
      attemptFilter.room_id = targetRoom?._id;
    } else {
      attemptFilter.$or = [
        { room_id: null },
        { room_id: { $in: completedRoomIds } },
        { room_id: { $exists: false } },
        { room_id: { $in: rooms.filter((room) => room.status !== "finished").map((room) => room._id) } },
      ];
    }

    const attempts = await ExamAttempt.find(attemptFilter)
      .select("user_id room_id status score total_correct total_wrong duration_seconds submit_time createdAt updatedAt")
      .lean<ReportAttempt[]>();
    const roomsById = new Map(rooms.map((room) => [String(room._id), room]));

    const scoreAttempts = attempts
      .filter((attempt) => {
        if (attempt.status !== "submitted" && attempt.status !== "timed_out") return false;
        if (!attempt.room_id) return scope === "exam";
        return roomsById.get(String(attempt.room_id))?.status === "finished";
      })
      .sort(
        (a, b) =>
          getAttemptTime(b) - getAttemptTime(a) ||
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );

    const finalizedByStudent = new Map<string, ReportAttempt>();
    for (const attempt of scoreAttempts) {
      const studentId = getUserId(attempt);
      if (!finalizedByStudent.has(studentId)) finalizedByStudent.set(studentId, attempt);
    }

    const latestAttemptByStudent = new Map<string, ReportAttempt>();
    for (const attempt of [...attempts].sort(
      (a, b) =>
        getAttemptTime(b) - getAttemptTime(a) ||
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    )) {
      const studentId = getUserId(attempt);
      if (!latestAttemptByStudent.has(studentId)) {
        latestAttemptByStudent.set(studentId, attempt);
      }
    }

    const pendingStudentIds = new Set(
      [...latestAttemptByStudent.entries()]
        .filter(
          ([studentId, attempt]) =>
            attempt.status === "in_progress" && !finalizedByStudent.has(studentId),
        )
        .map(([studentId]) => studentId),
    );
    const presentStudentIds = new Set(
      rooms.flatMap((room) =>
        (room.candidates || []).map((candidate) => String(candidate.user_id)),
      ),
    );
    for (const attempt of attempts) {
      presentStudentIds.add(getUserId(attempt));
    }

    const attendanceComplete =
      rooms.length > 0 && rooms.every((room) => room.status === "finished");
    const absentees = attendanceComplete && hasRoster
      ? Math.max(0, rosterIds.filter((studentId) => !presentStudentIds.has(studentId)).length)
      : null;
    const participantIds = new Set([
      ...rosterIds,
      ...presentStudentIds,
      ...latestAttemptByStudent.keys(),
    ]);
    const participantUsers = participantIds.size
      ? await User.find({
          _id: {
            $in: [...participantIds].map(
              (studentId) => new mongoose.Types.ObjectId(studentId),
            ),
          },
        })
          .select("name email")
          .lean()
      : [];
    const usersById = new Map(
      participantUsers.map((participant) => [String(participant._id), participant]),
    );
    const participants = [...participantIds].map((studentId) => {
      const finalAttempt = finalizedByStudent.get(studentId);
      const latestAttempt = latestAttemptByStudent.get(studentId);
      let status: ParticipantStatus = "not_yet_determined";
      if (finalAttempt) status = "scored";
      else if (latestAttempt?.status === "in_progress") status = "ungraded";
      else if (latestAttempt?.status === "revoked") status = "revoked";
      else if (
        latestAttempt?.room_id &&
        roomsById.get(String(latestAttempt.room_id))?.status !== "finished"
      ) {
        status = "awaiting_room_close";
      } else if (presentStudentIds.has(studentId)) {
        status = "attended_without_attempt";
      } else if (attendanceComplete && rosterIds.includes(studentId)) {
        status = "absent";
      }

      const student = usersById.get(studentId);
      return {
        student_id: studentId,
        student_name: student?.name || "Thí sinh",
        student_email: student?.email || "",
        status,
        score: finalAttempt ? Number(finalAttempt.score) || 0 : null,
        attempt_id: finalAttempt ? String(finalAttempt._id) : null,
        total_correct: finalAttempt ? Number(finalAttempt.total_correct) || 0 : null,
        total_wrong: finalAttempt ? Number(finalAttempt.total_wrong) || 0 : null,
      };
    });
    const submissions = [...finalizedByStudent.values()].map((attempt) => {
      const student = usersById.get(getUserId(attempt));
      return {
        attempt_id: String(attempt._id),
        student_name: student?.name || "Thí sinh",
        student_email: student?.email || "",
        score: Number(attempt.score) || 0,
        total_correct: Number(attempt.total_correct) || 0,
        total_wrong: Number(attempt.total_wrong) || 0,
        duration_seconds: Number(attempt.duration_seconds) || 0,
        submit_time: new Date(attempt.submit_time || attempt.updatedAt).toISOString(),
      };
    });

    const scores = submissions.map((submission) => submission.score);
    const scoreCount = scores.length;
    const averageScore = scoreCount
      ? Math.round((scores.reduce((sum, score) => sum + score, 0) / scoreCount) * 100) / 100
      : 0;
    const maxScore =
      typeof exam.max_score === "number" && exam.max_score > 0
        ? exam.max_score
        : 10;
    const passScore = typeof exam.pass_score === "number" ? exam.pass_score : 5;
    const passedCount = submissions.filter((submission) => submission.score >= passScore).length;
    const distribution = buildScoreDistribution(scores, maxScore);

    return NextResponse.json({
      success: true,
      report: {
        scope,
        id,
        title: scope === "room" && targetRoom
          ? `${exam.title} — Phòng ${targetRoom.room_code}`
          : exam.title,
        exam_title: exam.title,
        exam_id: String(exam._id),
        room_id: targetRoom ? String(targetRoom._id) : null,
        room_status: targetRoom?.status ?? null,
        max_score: maxScore,
        pass_score: passScore,
        roster_available: hasRoster,
        roster_size: rosterIds.length,
        roster_roadmap_count: invitedRosterIds.length > 0 ? 0 : roadmaps.length,
        denominator: {
          registered: hasRoster ? rosterIds.length : null,
          scored: scoreCount,
          ungraded: pendingStudentIds.size,
          absent: absentees,
        },
        summary: {
          total_graded: scoreCount,
          average_score: averageScore,
          lowest_score: scoreCount ? Math.min(...scores) : 0,
          highest_score: scoreCount ? Math.max(...scores) : 0,
          absent: absentees,
          ungraded: pendingStudentIds.size,
          pass_rate: scoreCount ? Math.round((passedCount / scoreCount) * 100) : 0,
        },
        distribution,
        submissions,
        participants,
      },
    });
  } catch (error) {
    console.error("Lỗi khi tải báo cáo phổ điểm:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải báo cáo phổ điểm." },
      { status: 500 },
    );
  }
}
