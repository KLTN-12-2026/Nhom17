import mongoose from "mongoose";
import { ExamRoom, LearningProgress, Notification, Order } from "@/models";

function formatVietnamTime(date: Date): string {
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * Gom danh sách học viên nhận thông báo của phòng thi từ:
 * 1) Danh sách học viên được mời trực tiếp (`invited_students`)
 * 2) Học viên đã đăng ký lộ trình luyện thi gắn với phòng (`roadmap_id`)
 */
export async function getRoomRecipientIds(room: {
  invited_students?: unknown[];
  roadmap_id?: unknown;
}): Promise<mongoose.Types.ObjectId[]> {
  const recipientIdSet = new Set<string>();

  if (Array.isArray(room.invited_students)) {
    for (const rawId of room.invited_students) {
      const idStr =
        rawId && typeof rawId === "object" && "_id" in rawId
          ? String((rawId as { _id: unknown })._id)
          : String(rawId || "");
      if (mongoose.Types.ObjectId.isValid(idStr)) {
        recipientIdSet.add(idStr);
      }
    }
  }

  const rawRoadmapId =
    room.roadmap_id && typeof room.roadmap_id === "object" && "_id" in room.roadmap_id
      ? String((room.roadmap_id as { _id: unknown })._id)
      : room.roadmap_id
        ? String(room.roadmap_id)
        : "";

  if (mongoose.Types.ObjectId.isValid(rawRoadmapId)) {
    const roadmapObjId = new mongoose.Types.ObjectId(rawRoadmapId);
    const [enrollments, completedOrders] = await Promise.all([
      LearningProgress.find({ roadmap_id: roadmapObjId })
        .select("user_id")
        .lean(),
      Order.find({ roadmap_id: roadmapObjId, status: "completed" })
        .select("user_id")
        .lean(),
    ]);
    for (const entry of [...enrollments, ...completedOrders]) {
      const uid = String(entry.user_id || "");
      if (mongoose.Types.ObjectId.isValid(uid)) {
        recipientIdSet.add(uid);
      }
    }
  }

  return Array.from(recipientIdSet).map((id) => new mongoose.Types.ObjectId(id));
}

/**
 * Đồng bộ thông báo lịch thi (đặt lịch mới, nhắc trước 15 phút & lúc phòng mở) ở phía máy chủ.
 * Gửi cho học viên thuộc `invited_students` hoặc đã đăng ký `roadmap_id`, chống gửi trùng bằng `dedup_key`.
 */
export async function syncRoomNotifications(targetUserId?: string) {
  const now = new Date();
  const nowMs = now.getTime();

  const query: Record<string, unknown> = {
    status: { $in: ["waiting", "in_progress"] },
    end_time: { $gt: now },
  };

  if (targetUserId && mongoose.Types.ObjectId.isValid(targetUserId)) {
    const targetObjId = new mongoose.Types.ObjectId(targetUserId);
    const [enrolledProgress, completedOrders] = await Promise.all([
      LearningProgress.find({ user_id: targetObjId })
        .select("roadmap_id")
        .lean(),
      Order.find({ user_id: targetObjId, status: "completed" })
        .select("roadmap_id")
        .lean(),
    ]);
    const enrolledRoadmapIds = [
      ...enrolledProgress.map((entry) => entry.roadmap_id),
      ...completedOrders.map((entry) => entry.roadmap_id),
    ].filter((rid): rid is mongoose.Types.ObjectId => Boolean(rid));

    const recipientOr: Record<string, unknown>[] = [
      { invited_students: targetObjId },
    ];
    if (enrolledRoadmapIds.length > 0) {
      recipientOr.push({ roadmap_id: { $in: enrolledRoadmapIds } });
    }
    query.$or = recipientOr;
  } else {
    query.$or = [
      { "invited_students.0": { $exists: true } },
      { roadmap_id: { $ne: null } },
    ];
  }

  const rooms = await ExamRoom.find(query)
    .populate("exam_id", "title")
    .select("room_code exam_id start_time end_time invited_students roadmap_id status")
    .lean();

  for (const room of rooms) {
    if (!room.start_time || !room.end_time) continue;
    const startMs = new Date(room.start_time).getTime();
    const endMs = new Date(room.end_time).getTime();
    const examTitle =
      (room.exam_id as { title?: string } | null)?.title || "Bài kiểm tra";
    const scheduleTag = String(startMs);
    const actionUrl = `/student/join-room?code=${encodeURIComponent(room.room_code)}`;

    const recipients = await getRoomRecipientIds(room);

    for (const studentId of recipients) {
      if (targetUserId && String(studentId) !== String(targetUserId)) {
        continue;
      }

      // 1. Báo lúc phòng mở (hoặc khi giáo viên bấm Phát đề sớm)
      if ((nowMs >= startMs || room.status === "in_progress") && nowMs < endMs) {
        const dedupKey = `${room._id}_${studentId}_room_opened_${scheduleTag}`;
        await Notification.updateOne(
          { dedup_key: dedupKey },
          {
            $setOnInsert: {
              user_id: studentId,
              room_id: room._id,
              room_code: room.room_code,
              type: "room_opened",
              title: `Phòng thi đã mở: ${examTitle}`,
              message: `Phòng thi ${room.room_code} đã bắt đầu. Bấm "Vào phòng" để làm bài trước ${formatVietnamTime(new Date(endMs))}.`,
              action_url: actionUrl,
              is_read: false,
              is_cancelled: false,
              dedup_key: dedupKey,
            },
          },
          { upsert: true }
        );
      } else if (nowMs >= startMs - 15 * 60 * 1000 && nowMs < startMs) {
        // 2. Nhắc trước 15 phút
        const dedupKey = `${room._id}_${studentId}_room_reminder_15m_${scheduleTag}`;
        await Notification.updateOne(
          { dedup_key: dedupKey },
          {
            $setOnInsert: {
              user_id: studentId,
              room_id: room._id,
              room_code: room.room_code,
              type: "room_reminder_15m",
              title: `Sắp đến giờ thi: ${examTitle}`,
              message: `Phòng thi ${room.room_code} sẽ mở lúc ${formatVietnamTime(new Date(startMs))}. Hãy chuẩn bị sẵn sàng.`,
              action_url: actionUrl,
              is_read: false,
              is_cancelled: false,
              dedup_key: dedupKey,
            },
          },
          { upsert: true }
        );
      } else if (nowMs < startMs - 15 * 60 * 1000) {
        // 3. Thông báo lịch thi mới khi còn > 15 phút
        const dedupKey = `${room._id}_${studentId}_room_scheduled_${scheduleTag}`;
        await Notification.updateOne(
          { dedup_key: dedupKey },
          {
            $setOnInsert: {
              user_id: studentId,
              room_id: room._id,
              room_code: room.room_code,
              type: "room_scheduled",
              title: `Lịch thi mới: ${examTitle}`,
              message: `Phòng thi ${room.room_code} dự kiến mở lúc ${formatVietnamTime(new Date(startMs))}.`,
              action_url: actionUrl,
              is_read: false,
              is_cancelled: false,
              dedup_key: dedupKey,
            },
          },
          { upsert: true }
        );
      }
    }
  }
}

/**
 * Hủy các thông báo nhắc lịch cũ khi đổi lịch hoặc hủy phòng thi.
 */
export async function cancelRoomNotifications(roomId: string) {
  if (!mongoose.Types.ObjectId.isValid(roomId)) return;
  await Notification.updateMany(
    {
      room_id: new mongoose.Types.ObjectId(roomId),
      type: { $in: ["room_scheduled", "room_reminder_15m", "room_opened"] },
      is_cancelled: false,
    },
    { $set: { is_cancelled: true } }
  );
}
