import mongoose from "mongoose";
import { ExamRoom, Notification } from "@/models";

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
 * Đồng bộ thông báo nhắc lịch thi (trước 15 phút & lúc phòng mở) ở phía máy chủ.
 * Chỉ gửi cho học viên thuộc danh sách `invited_students`, chống gửi trùng bằng `dedup_key`.
 */
export async function syncRoomNotifications(targetUserId?: string) {
  const now = new Date();
  const nowMs = now.getTime();
  const fifteenMinsLater = new Date(nowMs + 15 * 60 * 1000);

  const query: Record<string, unknown> = {
    status: { $in: ["waiting", "in_progress"] },
    "invited_students.0": { $exists: true },
    start_time: { $lte: fifteenMinsLater },
    end_time: { $gt: now },
  };

  if (targetUserId && mongoose.Types.ObjectId.isValid(targetUserId)) {
    query.invited_students = new mongoose.Types.ObjectId(targetUserId);
  }

  const rooms = await ExamRoom.find(query)
    .populate("exam_id", "title")
    .select("room_code exam_id start_time end_time invited_students status")
    .lean();

  for (const room of rooms) {
    if (!room.start_time || !room.end_time) continue;
    const startMs = new Date(room.start_time).getTime();
    const endMs = new Date(room.end_time).getTime();
    const examTitle =
      (room.exam_id as { title?: string } | null)?.title || "Bài kiểm tra";
    const scheduleTag = String(startMs);
    const actionUrl = `/student/join-room?code=${encodeURIComponent(room.room_code)}`;

    const recipients: mongoose.Types.ObjectId[] = Array.isArray(room.invited_students)
      ? room.invited_students
      : [];

    for (const studentId of recipients) {
      if (targetUserId && String(studentId) !== String(targetUserId)) {
        continue;
      }

      // 1. Nhắc trước 15 phút
      if (nowMs >= startMs - 15 * 60 * 1000 && nowMs < startMs) {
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
      }

      // 2. Báo lúc phòng mở
      if (nowMs >= startMs && nowMs < endMs) {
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
      type: { $in: ["room_reminder_15m", "room_opened"] },
      is_cancelled: false,
    },
    { $set: { is_cancelled: true } }
  );
}
