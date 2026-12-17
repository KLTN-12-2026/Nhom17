import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { Notification } from "@/models";
import { syncRoomNotifications } from "@/lib/room-notifications";

const NOTIFICATION_SYNC_TTL_MS = 60_000;
const NOTIFICATION_SYNC_MAX_ENTRIES = 2_000;

const globalForNotifSync = globalThis as typeof globalThis & {
  __NOTIF_LAST_SYNC__?: Map<string, number>;
};

function shouldSyncUserNotifications(userId: string): boolean {
  if (!globalForNotifSync.__NOTIF_LAST_SYNC__) {
    globalForNotifSync.__NOTIF_LAST_SYNC__ = new Map();
  }
  const map = globalForNotifSync.__NOTIF_LAST_SYNC__;
  const now = Date.now();
  const lastAt = map.get(userId) ?? 0;
  if (now - lastAt < NOTIFICATION_SYNC_TTL_MS) {
    return false;
  }
  if (map.size >= NOTIFICATION_SYNC_MAX_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(userId, now);
  return true;
}

/**
 * GET /api/notifications
 * Đồng bộ lịch nhắc phòng thi của học viên (throttle 60s) và trả danh sách thông báo chưa bị hủy
 */
export async function GET() {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    await connectDB();

    if (user.role === "student" && shouldSyncUserNotifications(String(user.id))) {
      await syncRoomNotifications(user.id);
    }

    const notifications = await Notification.find({
      user_id: new mongoose.Types.ObjectId(user.id),
      is_cancelled: false,
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return NextResponse.json({
      success: true,
      unread_count: unreadCount,
      notifications,
    });
  } catch (error) {
    console.error("Lỗi tải thông báo:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải thông báo." },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/notifications
 * Đánh dấu đã đọc 1 hoặc tất cả thông báo
 */
export async function PATCH(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    await connectDB();
    const body = await request.json();
    const userObjId = new mongoose.Types.ObjectId(user.id);

    if (body.markAll) {
      await Notification.updateMany(
        { user_id: userObjId, is_read: false, is_cancelled: false },
        { $set: { is_read: true } }
      );
    } else if (
      body.notificationId &&
      mongoose.Types.ObjectId.isValid(body.notificationId)
    ) {
      await Notification.updateOne(
        {
          _id: new mongoose.Types.ObjectId(body.notificationId),
          user_id: userObjId,
        },
        { $set: { is_read: true } }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Lỗi cập nhật thông báo:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật thông báo." },
      { status: 500 }
    );
  }
}
