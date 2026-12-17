import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { assertInstructorCanAccessExam } from "@/lib/specialization-guard";
import { Exam, ExamAttempt, ExamRoom, Notification, Roadmap } from "@/models";
import {
  finalizeRoomAndPendingAttempts,
  syncCandidatesConnectionStatus,
} from "@/lib/exam-grading";
import { dispatchTeacherAction } from "@/lib/proctor-live-bus";
import {
  cancelRoomNotifications,
  getRoomRecipientIds,
  syncRoomNotifications,
} from "@/lib/room-notifications";

const patchRoomSchema = z.object({
  action: z.enum([
    "start",
    "finish",
    "warn_candidate",
    "revoke_candidate",
    "reschedule",
    "cancel",
    "update_invited",
    "review_violation",
  ]),
  candidate_id: z.string().optional(),
  attempt_id: z.string().optional(),
  violation_id: z.string().optional(),
  review_status: z.enum(["confirmed", "false_positive"]).optional(),
  message: z.string().optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  require_camera: z.boolean().optional(),
  camera_required: z.boolean().optional(),
  roadmap_id: z.string().nullable().optional(),
  invited_students: z.array(z.string()).optional(),
});

/**
 * GET /api/instructor/rooms/[id]
 * Lấy chi tiết phòng thi, danh sách thí sinh và tiến độ làm bài thời gian thực
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "Mã phòng thi không hợp lệ" },
        { status: 400 }
      );
    }

    await connectDB();

    const roomDoc = await ExamRoom.findById(id);
    if (!roomDoc) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy phòng thi" },
        { status: 404 }
      );
    }

    if (
      user.role !== "admin" &&
      String(roomDoc.teacher_id) !== String(user.id)
    ) {
      return NextResponse.json(
        { success: false, message: "Bạn không có quyền xem phòng thi này" },
        { status: 403 }
      );
    }

    if (user.role === "instructor") {
      const roomExam = await Exam.findById(roomDoc.exam_id)
        .select("subject_id subject_ids")
        .lean();
      const specError = await assertInstructorCanAccessExam(user, roomExam);
      if (specError) return specError;
    }

    // Tải ảnh bằng chứng vi phạm theo yêu cầu (tránh nhồi base64 vào payload poll 4s)
    const { searchParams } = new URL(request.url);
    const evidenceAttemptId = searchParams.get("evidenceAttemptId");
    const violationId = searchParams.get("violationId");
    if (evidenceAttemptId && violationId) {
      if (
        !mongoose.Types.ObjectId.isValid(evidenceAttemptId) ||
        !mongoose.Types.ObjectId.isValid(violationId)
      ) {
        return NextResponse.json(
          { success: false, message: "ID bằng chứng không hợp lệ" },
          { status: 400 }
        );
      }

      const attemptWithViolation = await ExamAttempt.findOne(
        {
          _id: new mongoose.Types.ObjectId(evidenceAttemptId),
          room_id: roomDoc._id,
        },
        {
          violations: {
            $elemMatch: { _id: new mongoose.Types.ObjectId(violationId) },
          },
        }
      ).lean();

      const matchedViolation = attemptWithViolation?.violations?.[0] as
        | { evidence_detail?: string }
        | undefined;
      return NextResponse.json({
        success: true,
        evidence_detail: matchedViolation?.evidence_detail || "",
      });
    }

    // Tự động chốt phòng & chấm bài nếu đã quá giờ
    await finalizeRoomAndPendingAttempts(roomDoc);
    // Đánh dấu thí sinh mất kết nối nếu quá 12 giây không có tín hiệu
    await syncCandidatesConnectionStatus(roomDoc);

    const populatedRoom = await ExamRoom.findById(id)
      .populate({
        path: "exam_id",
        select:
          "title duration_minutes total_questions max_score pass_score subject_id shuffle_questions shuffle_options allow_view_result_immediately",
        populate: {
          path: "subject_id",
          select: "subject_name code",
        },
      })
      .populate("teacher_id", "name email")
      .populate({
        path: "candidates.user_id",
        select: "name email",
        transform: (user, id) => user ?? { _id: id },
      })
      .lean();

    interface AggregatedAttemptRow {
      _id: mongoose.Types.ObjectId;
      user_id: mongoose.Types.ObjectId;
      status: string;
      answered_count: number;
      total_questions: number;
      score: number;
      total_correct: number;
      total_wrong: number;
      start_time: Date;
      submit_time: Date | null;
      duration_seconds: number;
      violations_count: number;
      violations: unknown[];
    }

    const attempts = await ExamAttempt.aggregate<AggregatedAttemptRow>([
      { $match: { room_id: roomDoc._id } },
      {
        $project: {
          user_id: 1,
          status: 1,
          score: { $ifNull: ["$score", 0] },
          total_correct: { $ifNull: ["$total_correct", 0] },
          total_wrong: { $ifNull: ["$total_wrong", 0] },
          start_time: 1,
          submit_time: { $ifNull: ["$submit_time", null] },
          duration_seconds: { $ifNull: ["$duration_seconds", 0] },
          total_questions: { $size: { $ifNull: ["$answers", []] } },
          answered_count: {
            $size: {
              $filter: {
                input: { $ifNull: ["$answers", []] },
                as: "ans",
                cond: { $ne: [{ $ifNull: ["$$ans.selected_option_id", null] }, null] },
              },
            },
          },
          violations_count: { $size: { $ifNull: ["$violations", []] } },
          violations: {
            $map: {
              input: { $ifNull: ["$violations", []] },
              as: "v",
              in: {
                _id: "$$v._id",
                violation_type: "$$v.violation_type",
                violation_time: "$$v.violation_time",
                violation_count: "$$v.violation_count",
                description: "$$v.description",
                review_status: "$$v.review_status",
                reviewed_at: "$$v.reviewed_at",
                reviewed_by: "$$v.reviewed_by",
                has_evidence: {
                  $gt: [
                    { $strLenCP: { $ifNull: ["$$v.evidence_detail", ""] } },
                    0,
                  ],
                },
              },
            },
          },
        },
      },
    ]);

    const attemptsByStudent: Record<
      string,
      {
        attempt_id: string;
        status: string;
        answered_count: number;
        total_questions: number;
        score: number;
        total_correct: number;
        total_wrong: number;
        start_time: Date;
        submit_time: Date | null;
        duration_seconds: number;
        violations_count: number;
        violations: unknown[];
      }
    > = {};

    for (const att of attempts) {
      attemptsByStudent[String(att.user_id)] = {
        attempt_id: String(att._id),
        status: att.status,
        answered_count: att.answered_count,
        total_questions: att.total_questions,
        score: att.score,
        total_correct: att.total_correct,
        total_wrong: att.total_wrong,
        start_time: att.start_time,
        submit_time: att.submit_time,
        duration_seconds: att.duration_seconds,
        violations_count: att.violations_count,
        violations: att.violations || [],
      };
    }

    return NextResponse.json({
      success: true,
      room: populatedRoom
        ? {
            ...populatedRoom,
            require_camera:
              populatedRoom.require_camera ??
              populatedRoom.camera_required ??
              true,
            camera_required:
              populatedRoom.camera_required ??
              populatedRoom.require_camera ??
              true,
            demo_mode: Boolean(populatedRoom.demo_mode),
          }
        : null,
      attemptsByStudent,
      server_now: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Lỗi khi tải chi tiết phòng thi:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải chi tiết phòng thi" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/instructor/rooms/[id]
 * Điều phối trạng thái phòng thi: "start" (Bắt đầu làm bài) | "finish" (Thu bài & Kết thúc)
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "ID phòng thi không hợp lệ" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { action } = patchRoomSchema.parse(body);

    await connectDB();

    const room = await ExamRoom.findById(id);
    if (!room) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy phòng thi" },
        { status: 404 }
      );
    }

    if (
      user.role !== "admin" &&
      String(room.teacher_id) !== String(user.id)
    ) {
      return NextResponse.json(
        { success: false, message: "Bạn không có quyền điều khiển phòng thi này" },
        { status: 403 }
      );
    }

    if (user.role === "instructor") {
      const roomExam = await Exam.findById(room.exam_id)
        .select("subject_id subject_ids")
        .lean();
      const specError = await assertInstructorCanAccessExam(user, roomExam, {
        mode: action === "start" ? "write" : "read",
      });
      if (specError) return specError;
    }

    if (action === "start") {
      if (room.status === "finished") {
        return NextResponse.json(
          { success: false, message: "Ca thi này đã kết thúc, không thể bắt đầu lại." },
          { status: 400 }
        );
      }
      if (room.status === "in_progress") {
        return NextResponse.json({
          success: true,
          message: "Phòng thi đang diễn ra.",
          room,
        });
      }

      const exam = await Exam.findById(room.exam_id)
        .select("duration_minutes")
        .lean();
      const configuredDurationMs = Math.max(
        60_000,
        new Date(room.end_time).getTime() - new Date(room.start_time).getTime()
      );
      const fallbackDurationMs = ((exam?.duration_minutes as number) || 45) * 60 * 1000;
      const durationMs =
        Number.isFinite(configuredDurationMs) && configuredDurationMs >= 60_000
          ? configuredDurationMs
          : fallbackDurationMs;

      const now = new Date();
      room.status = "in_progress";
      room.start_time = now;
      room.end_time = new Date(now.getTime() + durationMs);
      await room.save();

      await cancelRoomNotifications(String(room._id));
      await syncRoomNotifications();

      return NextResponse.json({
        success: true,
        message: "Đã phát đề thi và bắt đầu tính giờ!",
        room,
        server_now: now.toISOString(),
      });
    }

    if (action === "revoke_candidate") {
      const candidateId = body.candidate_id;
      const attemptId = body.attempt_id;
      if (!candidateId && !attemptId) {
        return NextResponse.json(
          { success: false, message: "Thiếu ID thí sinh hoặc ID bài thi để đình chỉ." },
          { status: 400 }
        );
      }

      const query: Record<string, unknown> = { room_id: room._id };
      if (attemptId && mongoose.Types.ObjectId.isValid(attemptId)) {
        query._id = attemptId;
      } else if (candidateId && mongoose.Types.ObjectId.isValid(candidateId)) {
        query.user_id = candidateId;
      } else {
        return NextResponse.json(
          { success: false, message: "ID thí sinh hoặc bài thi không hợp lệ." },
          { status: 400 }
        );
      }

      const attempt = await ExamAttempt.findOne(query);
      if (!attempt) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy bài thi của thí sinh này." },
          { status: 404 }
        );
      }

      attempt.status = "revoked";
      attempt.submit_time = new Date();
      await attempt.save();

      const cIdx = room.candidates.findIndex(
        (c: { user_id: mongoose.Types.ObjectId }) =>
          String(c.user_id) === String(attempt.user_id)
      );
      if (cIdx >= 0) {
        room.candidates[cIdx].connection_status = "submitted";
        await room.save();
      }

      dispatchTeacherAction({
        action_id: "act_" + Date.now(),
        attempt_id: String(attempt._id),
        candidate_id: String(attempt.user_id),
        action_type: "revoke",
        message: body.message || "Giám thị đã đình chỉ thi do phát hiện gian lận nghiêm trọng.",
        timestamp: new Date().toISOString(),
      });

      return NextResponse.json({
        success: true,
        message: "Đã đình chỉ bài thi của thí sinh thành công.",
      });
    }

    if (action === "warn_candidate") {
      const candidateId = body.candidate_id;
      const attemptId = body.attempt_id;
      dispatchTeacherAction({
        action_id: "act_" + Date.now(),
        attempt_id: attemptId || "",
        candidate_id: candidateId || "",
        action_type: "warn",
        message: body.message || "Cảnh cáo: Thí sinh vui lòng tập trung vào màn hình làm bài thi!",
        timestamp: new Date().toISOString(),
      });

      return NextResponse.json({
        success: true,
        message: "Đã gửi cảnh cáo tới thí sinh.",
      });
    }

    if (action === "review_violation") {
      const attemptId = body.attempt_id;
      const violationId = body.violation_id;
      const reviewStatus = body.review_status;
      if (
        !attemptId ||
        !mongoose.Types.ObjectId.isValid(attemptId) ||
        !violationId ||
        !mongoose.Types.ObjectId.isValid(violationId) ||
        !reviewStatus
      ) {
        return NextResponse.json(
          { success: false, message: "Thông tin rà soát cảnh báo không hợp lệ." },
          { status: 400 }
        );
      }

      const attempt = await ExamAttempt.findOne({
        _id: attemptId,
        room_id: room._id,
      });
      if (!attempt) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy bài thi trong phòng này." },
          { status: 404 }
        );
      }

      const violation = attempt.violations.id(violationId);
      if (!violation) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy cảnh báo cần rà soát." },
          { status: 404 }
        );
      }

      violation.review_status = reviewStatus;
      violation.reviewed_at = new Date();
      violation.reviewed_by = new mongoose.Types.ObjectId(user.id);
      await attempt.save();

      return NextResponse.json({
        success: true,
        message:
          reviewStatus === "false_positive"
            ? "Đã đánh dấu cảnh báo là nhận diện nhầm."
            : "Đã xác nhận cảnh báo.",
      });
    }

    // action === "reschedule"
    if (action === "reschedule") {
      if (room.status !== "waiting") {
        return NextResponse.json(
          { success: false, message: "Chỉ có thể đổi lịch khi phòng thi đang ở trạng thái chờ." },
          { status: 400 }
        );
      }
      if (!body.start_time || !body.end_time) {
        return NextResponse.json(
          { success: false, message: "Vui lòng nhập đầy đủ thời gian bắt đầu và kết thúc mới." },
          { status: 400 }
        );
      }

      const newStart = new Date(body.start_time);
      const newEnd = new Date(body.end_time);
      if (Number.isNaN(newStart.getTime()) || Number.isNaN(newEnd.getTime())) {
        return NextResponse.json(
          { success: false, message: "Định dạng ngày giờ không hợp lệ." },
          { status: 400 }
        );
      }
      if (newEnd.getTime() <= newStart.getTime()) {
        return NextResponse.json(
          { success: false, message: "Giờ kết thúc phải sau giờ bắt đầu." },
          { status: 400 }
        );
      }

      const examDoc = await Exam.findById(room.exam_id).select("title duration_minutes").lean();
      const durationMin = examDoc?.duration_minutes || 45;
      const openMinutes = (newEnd.getTime() - newStart.getTime()) / 60000;
      if (openMinutes < durationMin) {
        return NextResponse.json(
          {
            success: false,
            message: `Thời gian mở phòng (${Math.floor(openMinutes)} phút) phải lớn hơn hoặc bằng thời lượng đề thi (${durationMin} phút).`,
          },
          { status: 400 }
        );
      }

      room.start_time = newStart;
      room.end_time = newEnd;
      const updatedCameraFlag =
        typeof body.require_camera === "boolean"
          ? body.require_camera
          : typeof body.camera_required === "boolean"
            ? body.camera_required
            : undefined;
      if (typeof updatedCameraFlag === "boolean") {
        room.require_camera = updatedCameraFlag;
        room.camera_required = updatedCameraFlag;
      }
      await room.save();

      await cancelRoomNotifications(id);
      const recipients = await getRoomRecipientIds(room);
      if (recipients.length > 0) {
        const vnTime = newStart.toLocaleString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });
        await Notification.insertMany(
          recipients.map((uid) => ({
            user_id: uid,
            room_id: room._id,
            room_code: room.room_code,
            type: "room_rescheduled",
            title: `Đổi lịch thi: ${examDoc?.title || room.room_code}`,
            message: `Phòng thi ${room.room_code} đã được dời lịch sang ${vnTime}.`,
            action_url: `/student/join-room?code=${encodeURIComponent(room.room_code)}`,
            is_read: false,
            is_cancelled: false,
          }))
        );
      }

      await syncRoomNotifications();

      return NextResponse.json({
        success: true,
        message: "Đã cập nhật lịch phòng thi và thông báo cho học viên.",
        room,
      });
    }

    // action === "update_invited"
    if (action === "update_invited") {
      if (room.status === "finished" || room.status === "cancelled") {
        return NextResponse.json(
          { success: false, message: "Không thể cập nhật danh sách mời cho phòng đã kết thúc hoặc đã hủy." },
          { status: 400 }
        );
      }
      const validIds = (body.invited_students || [])
        .filter((sid: string) => mongoose.Types.ObjectId.isValid(sid))
        .map((sid: string) => new mongoose.Types.ObjectId(sid));

      if (body.roadmap_id !== undefined) {
        if (!body.roadmap_id) {
          room.roadmap_id = null;
        } else {
          if (!mongoose.Types.ObjectId.isValid(body.roadmap_id)) {
            return NextResponse.json(
              { success: false, message: "Mã lộ trình không hợp lệ." },
              { status: 400 }
            );
          }
          const roadmapDoc = await Roadmap.findById(body.roadmap_id)
            .select("teacher_id")
            .lean();
          if (!roadmapDoc) {
            return NextResponse.json(
              { success: false, message: "Không tìm thấy lộ trình đã chọn." },
              { status: 404 }
            );
          }
          if (
            user.role !== "admin" &&
            String(roadmapDoc.teacher_id) !== String(user.id)
          ) {
            return NextResponse.json(
              { success: false, message: "Bạn không có quyền gắn phòng thi vào lộ trình này." },
              { status: 403 }
            );
          }
          room.roadmap_id = new mongoose.Types.ObjectId(body.roadmap_id);
        }
      }

      room.invited_students = validIds;
      await room.save();

      if (validIds.length > 0 || room.roadmap_id) {
        await syncRoomNotifications();
      }

      return NextResponse.json({
        success: true,
        message: `Đã cập nhật danh sách dự thi (${validIds.length} học viên mời trực tiếp).`,
        room,
      });
    }

    // action === "cancel"
    if (action === "cancel") {
      if (room.status !== "waiting") {
        return NextResponse.json(
          { success: false, message: "Chỉ có thể hủy phòng thi đang ở trạng thái chờ." },
          { status: 400 }
        );
      }
      room.status = "cancelled";
      await room.save();

      await cancelRoomNotifications(id);
      const examDoc = await Exam.findById(room.exam_id).select("title").lean();
      const recipients = await getRoomRecipientIds(room);
      if (recipients.length > 0) {
        await Notification.insertMany(
          recipients.map((uid) => ({
            user_id: uid,
            room_id: room._id,
            room_code: room.room_code,
            type: "room_cancelled",
            title: `Hủy phòng thi: ${examDoc?.title || room.room_code}`,
            message: `Phòng thi ${room.room_code} đã bị hủy bởi giảng viên.`,
            is_read: false,
            is_cancelled: false,
          }))
        );
      }

      return NextResponse.json({
        success: true,
        message: "Đã hủy phòng thi và hủy các lịch nhắc cũ.",
        room,
      });
    }

    // action === "finish"
    if (room.status === "finished") {
      return NextResponse.json({
        success: true,
        message: "Ca thi đã kết thúc trước đó.",
        room,
      });
    }

    await finalizeRoomAndPendingAttempts(room, { forceFinish: true });

    return NextResponse.json({
      success: true,
      message: "Đã thu bài toàn bộ thí sinh và kết thúc ca thi!",
      room,
      server_now: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, message: "Hành động điều khiển phòng thi không hợp lệ" },
        { status: 400 }
      );
    }
    console.error("Lỗi khi điều khiển phòng thi:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật trạng thái phòng thi" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/instructor/rooms/[id]
 * Xóa phòng thi (nếu chưa diễn ra hoặc đã kết thúc)
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "ID phòng thi không hợp lệ" },
        { status: 400 }
      );
    }

    await connectDB();

    const room = await ExamRoom.findById(id);
    if (!room) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy phòng thi" },
        { status: 404 }
      );
    }

    if (
      user.role !== "admin" &&
      String(room.teacher_id) !== String(user.id)
    ) {
      return NextResponse.json(
        { success: false, message: "Bạn không có quyền xóa phòng thi này" },
        { status: 403 }
      );
    }

    if (user.role === "instructor") {
      const roomExam = await Exam.findById(room.exam_id)
        .select("subject_id subject_ids")
        .lean();
      const specError = await assertInstructorCanAccessExam(user, roomExam, {
        mode: "write",
      });
      if (specError) return specError;
    }

    if (room.status === "in_progress") {
      return NextResponse.json(
        {
          success: false,
          message:
            "Phòng thi đang diễn ra. Vui lòng kết thúc ca thi trước khi xóa.",
        },
        { status: 400 }
      );
    }

    // Xóa toàn bộ lượt làm bài và dữ liệu giám sát của phòng thi này
    await ExamAttempt.deleteMany({ room_id: room._id });
    await ExamRoom.findByIdAndDelete(id);

    return NextResponse.json({
      success: true,
      message: "Đã xóa phòng thi và toàn bộ dữ liệu liên quan thành công.",
    });
  } catch (error) {
    console.error("Lỗi khi xóa phòng thi:", error);
    return NextResponse.json(
      { success: false, message: "Không thể xóa phòng thi" },
      { status: 500 }
    );
  }
}
