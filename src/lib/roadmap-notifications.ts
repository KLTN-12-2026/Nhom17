import mongoose from "mongoose";
import { Notification, Roadmap, User } from "@/models";

export async function notifyRoadmapEnrollment(params: {
  userId: mongoose.Types.ObjectId | string;
  roadmapId: mongoose.Types.ObjectId | string;
  orderCode?: string | null;
  amount?: number | null;
}) {
  try {
    const userIdStr = String(params.userId || "");
    const roadmapIdStr = String(params.roadmapId || "");
    if (
      !mongoose.Types.ObjectId.isValid(userIdStr) ||
      !mongoose.Types.ObjectId.isValid(roadmapIdStr)
    ) {
      return;
    }

    const userObjId = new mongoose.Types.ObjectId(userIdStr);
    const roadmapObjId = new mongoose.Types.ObjectId(roadmapIdStr);

    const [roadmap, student] = await Promise.all([
      Roadmap.findById(roadmapObjId).select("title teacher_id").lean(),
      User.findById(userObjId).select("name email").lean(),
    ]);

    if (!roadmap) {
      return;
    }

    const studentDedupKey = `roadmap_enrolled_${roadmap._id}_${userObjId}`;
    const studentMessage = params.orderCode
      ? `Thanh toán đơn ${params.orderCode} thành công! Lộ trình "${roadmap.title}" đã được mở khóa cho tài khoản của bạn.`
      : `Bạn đã đăng ký thành công lộ trình "${roadmap.title}". Bấm "Vào học ngay" để bắt đầu học tập!`;

    await Notification.updateOne(
      { dedup_key: studentDedupKey },
      {
        $setOnInsert: {
          user_id: userObjId,
          type: "roadmap_enrolled",
          title: `Đăng ký khóa học thành công: ${roadmap.title}`,
          message: studentMessage,
          action_url: `/student/roadmaps/${roadmap._id}`,
          is_read: false,
          is_cancelled: false,
          dedup_key: studentDedupKey,
        },
      },
      { upsert: true },
    );

    if (
      roadmap.teacher_id &&
      String(roadmap.teacher_id) !== String(userObjId)
    ) {
      const studentName = student?.name || student?.email || "Một học viên";
      const teacherDedupKey = `roadmap_enrolled_teacher_${roadmap._id}_${userObjId}`;
      const teacherMessage = `${studentName} vừa đăng ký thành công lộ trình "${roadmap.title}"${
        params.orderCode ? ` (đơn ${params.orderCode})` : ""
      }.`;

      await Notification.updateOne(
        { dedup_key: teacherDedupKey },
        {
          $setOnInsert: {
            user_id: roadmap.teacher_id,
            type: "roadmap_enrolled",
            title: `Học viên mới đăng ký: ${roadmap.title}`,
            message: teacherMessage,
            action_url: "/instructor/roadmaps",
            is_read: false,
            is_cancelled: false,
            dedup_key: teacherDedupKey,
          },
        },
        { upsert: true },
      );
    }
  } catch (error) {
    console.error("Lỗi tạo thông báo đăng ký khóa học:", error);
  }
}

