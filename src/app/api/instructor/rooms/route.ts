import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  assertInstructorCanAccessExam,
  getApprovedSubjectIdsForUser,
} from "@/lib/specialization-guard";
import { Exam, ExamAttempt, ExamRoom, Roadmap } from "@/models";
import { finalizeAllExpiredRooms } from "@/lib/exam-grading";
import { syncRoomNotifications } from "@/lib/room-notifications";

const createRoomSchema = z.object({
  exam_id: z.string().min(1, "Vui lòng chọn đề thi"),
  room_code: z
    .string()
    .trim()
    .max(20, "Mã phòng thi tối đa 20 ký tự")
    .optional(),
  duration_minutes: z.coerce.number().int().min(1).max(480).optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  roadmap_id: z.string().nullable().optional(),
  invited_students: z.array(z.string()).optional(),
  require_camera: z.boolean().optional(),
  camera_required: z.boolean().optional(),
  demo_mode: z.boolean().default(false),
});

function generateRandomRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 3; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `PQP${suffix}`;
}

/**
 * GET /api/instructor/rooms
 * Lấy danh sách phòng thi của giảng viên (Admin xem tất cả) kèm thống kê
 */
export async function GET(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    await connectDB();

    const teacherFilter: Record<string, unknown> =
      user.role === "admin"
        ? {}
        : { teacher_id: new mongoose.Types.ObjectId(user.id) };

    // Tự động đóng các phòng đã quá thời gian kết thúc
    await finalizeAllExpiredRooms(teacherFilter);

    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get("status");

    const queryFilter: Record<string, unknown> = { ...teacherFilter };
    if (
      statusFilter &&
      ["waiting", "in_progress", "finished", "cancelled"].includes(statusFilter)
    ) {
      queryFilter.status = statusFilter;
    }

    const rooms = await ExamRoom.find(queryFilter)
      .populate({
        path: "exam_id",
        select:
          "title duration_minutes total_questions max_score pass_score subject_id subject_ids",
        populate: {
          path: "subject_id",
          select: "subject_name code is_locked",
        },
      })
      .populate({ path: "roadmap_id", select: "title", strictPopulate: false })
      .populate("teacher_id", "name email")
      .sort({ createdAt: -1 })
      .lean();

    let visibleRooms = rooms;
    if (user.role === "instructor") {
      const approved = await getApprovedSubjectIdsForUser(user);
      visibleRooms =
        approved && approved.ids.length > 0
          ? rooms.filter((room) => {
              const examObj = room.exam_id as
                | { subject_id?: { _id?: unknown } | unknown; subject_ids?: unknown[] }
                | null;
              if (!examObj) return false;
              const sId =
                examObj.subject_id &&
                typeof examObj.subject_id === "object" &&
                "_id" in examObj.subject_id
                  ? String((examObj.subject_id as { _id: unknown })._id)
                  : examObj.subject_id
                    ? String(examObj.subject_id)
                    : "";
              return Boolean(sId && approved.idSet.has(sId));
            })
          : [];
    }

    // Lấy số bài đã nộp cho mỗi phòng
    const roomIds = visibleRooms.map((r) => r._id);
    const submittedCounts = await ExamAttempt.aggregate([
      {
        $match: {
          room_id: { $in: roomIds },
          status: { $in: ["submitted", "timed_out", "revoked"] },
        },
      },
      { $group: { _id: "$room_id", count: { $sum: 1 } } },
    ]);

    const submittedMap = new Map<string, number>();
    for (const item of submittedCounts) {
      submittedMap.set(String(item._id), item.count);
    }

    const formattedRooms = visibleRooms.map((room) => {
      const invitedIds: string[] = Array.isArray(room.invited_students)
        ? room.invited_students.map((id: mongoose.Types.ObjectId) => String(id))
        : [];
      const uniqueCandidateIds = new Set(
        (Array.isArray(room.candidates) ? room.candidates : [])
          .map((c: { user_id?: mongoose.Types.ObjectId }) =>
            c.user_id ? String(c.user_id) : ""
          )
          .filter(Boolean)
      );
      const candidatesCount =
        invitedIds.length > 0
          ? invitedIds.filter((id) => uniqueCandidateIds.has(id)).length
          : uniqueCandidateIds.size;

      const roadmapObj = room.roadmap_id as
        | { _id?: mongoose.Types.ObjectId; title?: string }
        | mongoose.Types.ObjectId
        | null;
      const roadmapIdStr =
        roadmapObj && typeof roadmapObj === "object" && "_id" in roadmapObj
          ? String(roadmapObj._id)
          : roadmapObj
            ? String(roadmapObj)
            : null;
      const roadmapTitle =
        roadmapObj && typeof roadmapObj === "object" && "title" in roadmapObj
          ? roadmapObj.title || ""
          : "";

      return {
        ...room,
        _id: String(room._id),
        roadmap_id: roadmapIdStr,
        roadmap_title: roadmapTitle,
        candidates_count: candidatesCount,
        invited_count: invitedIds.length,
        invited_students: invitedIds,
        require_camera: room.require_camera ?? room.camera_required ?? true,
        camera_required: room.camera_required ?? room.require_camera ?? true,
        demo_mode: Boolean(room.demo_mode),
        submitted_count: submittedMap.get(String(room._id)) || 0,
      };
    });

    const allRoomsForStats =
      user.role === "instructor"
        ? visibleRooms
        : statusFilter && statusFilter !== "all"
          ? await ExamRoom.find(teacherFilter).select("status").lean()
          : visibleRooms;

    const stats = {
      total: allRoomsForStats.length,
      waiting: allRoomsForStats.filter((r) => r.status === "waiting").length,
      in_progress: allRoomsForStats.filter((r) => r.status === "in_progress")
        .length,
      finished: allRoomsForStats.filter((r) => r.status === "finished").length,
    };

    return NextResponse.json({
      success: true,
      rooms: formattedRooms,
      stats,
    });
  } catch (error) {
    console.error("Lỗi khi tải danh sách phòng thi:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách phòng thi" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/instructor/rooms
 * Tạo phòng thi trực tuyến mới từ đề thi đã xuất bản
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    await connectDB();
    const body = await request.json();
    const parsed = createRoomSchema.parse(body);

    if (!mongoose.Types.ObjectId.isValid(parsed.exam_id)) {
      return NextResponse.json(
        { success: false, message: "Mã đề thi không hợp lệ" },
        { status: 400 }
      );
    }

    const exam = await Exam.findById(parsed.exam_id).lean();
    if (!exam) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy đề thi đã chọn" },
        { status: 404 }
      );
    }

    if (
      user.role !== "admin" &&
      String(exam.created_by) !== String(user.id)
    ) {
      return NextResponse.json(
        { success: false, message: "Bạn không có quyền mở phòng cho đề thi này" },
        { status: 403 }
      );
    }

    const specError = await assertInstructorCanAccessExam(user, exam, {
      mode: "write",
    });
    if (specError) return specError;

    if (!exam.is_published) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Đề thi đang ở trạng thái Bản nháp. Vui lòng xuất bản đề thi trước khi mở phòng thi.",
        },
        { status: 400 }
      );
    }

    if (!exam.questions || exam.questions.length === 0) {
      return NextResponse.json(
        { success: false, message: "Đề thi chưa có câu hỏi nào" },
        { status: 400 }
      );
    }

    let finalRoomCode = parsed.room_code
      ? parsed.room_code.trim().toUpperCase()
      : "";

    if (finalRoomCode) {
      if (!/^[A-Z0-9]{6}$/.test(finalRoomCode)) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Mã phòng phải gồm đúng 6 ký tự chữ in hoa và số (VD: PQP839)",
          },
          { status: 400 }
        );
      }

      const duplicate = await ExamRoom.findOne({ room_code: finalRoomCode }).lean();
      if (duplicate) {
        return NextResponse.json(
          {
            success: false,
            message: `Mã phòng "${finalRoomCode}" đã tồn tại. Vui lòng chọn mã khác.`,
          },
          { status: 409 }
        );
      }
    } else {
      // Tự sinh mã phòng không trùng
      let attempts = 0;
      do {
        finalRoomCode = generateRandomRoomCode();
        const exists = await ExamRoom.exists({ room_code: finalRoomCode });
        if (!exists) break;
        attempts += 1;
      } while (attempts < 10);
    }

    const durationMinutes = parsed.duration_minutes || exam.duration_minutes || 45;
    const now = new Date();
    let startTime = now;
    let endTime = new Date(now.getTime() + durationMinutes * 60 * 1000);

    if (parsed.start_time) {
      startTime = new Date(parsed.start_time);
      if (Number.isNaN(startTime.getTime())) {
        return NextResponse.json(
          { success: false, message: "Định dạng ngày giờ bắt đầu không hợp lệ." },
          { status: 400 }
        );
      }

      if (parsed.end_time) {
        endTime = new Date(parsed.end_time);
        if (Number.isNaN(endTime.getTime())) {
          return NextResponse.json(
            { success: false, message: "Định dạng ngày giờ kết thúc không hợp lệ." },
            { status: 400 }
          );
        }
      } else {
        endTime = new Date(startTime.getTime() + durationMinutes * 60 * 1000);
      }

      if (endTime.getTime() <= startTime.getTime()) {
        return NextResponse.json(
          { success: false, message: "Giờ kết thúc phải sau giờ bắt đầu." },
          { status: 400 }
        );
      }

      const openMinutes = (endTime.getTime() - startTime.getTime()) / 60000;
      if (openMinutes < durationMinutes) {
        return NextResponse.json(
          {
            success: false,
            message: `Thời gian mở phòng (${Math.floor(openMinutes)} phút) phải lớn hơn hoặc bằng thời lượng đề thi (${durationMinutes} phút).`,
          },
          { status: 400 }
        );
      }
    }

    let validRoadmapId: mongoose.Types.ObjectId | null = null;
    if (parsed.roadmap_id && parsed.roadmap_id.trim()) {
      if (!mongoose.Types.ObjectId.isValid(parsed.roadmap_id)) {
        return NextResponse.json(
          { success: false, message: "Mã lộ trình không hợp lệ." },
          { status: 400 }
        );
      }
      const roadmapDoc = await Roadmap.findById(parsed.roadmap_id)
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
      validRoadmapId = new mongoose.Types.ObjectId(parsed.roadmap_id);
    }

    const validInvitedIds = (parsed.invited_students || [])
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const resolvedCameraRequired = parsed.demo_mode
      ? false
      : (parsed.camera_required ?? parsed.require_camera ?? true);

    const newRoom = await ExamRoom.create({
      room_code: finalRoomCode,
      exam_id: exam._id,
      teacher_id: new mongoose.Types.ObjectId(user.id),
      start_time: startTime,
      end_time: endTime,
      status: "waiting",
      roadmap_id: validRoadmapId,
      invited_students: validInvitedIds,
      require_camera: resolvedCameraRequired,
      candidates: [],
      camera_required: resolvedCameraRequired,
      demo_mode: Boolean(parsed.demo_mode),
    });

    if (validInvitedIds.length > 0 || validRoadmapId) {
      try {
        await syncRoomNotifications();
      } catch (syncErr) {
        console.error("Lỗi đồng bộ thông báo khi tạo phòng:", syncErr);
      }
    }

    const populatedRoom = await ExamRoom.findById(newRoom._id)
      .populate({
        path: "exam_id",
        select:
          "title duration_minutes total_questions max_score pass_score subject_id",
        populate: {
          path: "subject_id",
          select: "subject_name code is_locked",
        },
      })
      .populate({ path: "roadmap_id", select: "title", strictPopulate: false })
      .populate("teacher_id", "name email")
      .lean();

    return NextResponse.json(
      {
        success: true,
        message: `Đã tạo phòng thi với mã ${finalRoomCode}!`,
        room: populatedRoom,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          success: false,
          message: error.issues[0]?.message || "Dữ liệu tạo phòng không hợp lệ",
        },
        { status: 400 }
      );
    }
    console.error("Lỗi khi tạo phòng thi:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tạo phòng thi. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
