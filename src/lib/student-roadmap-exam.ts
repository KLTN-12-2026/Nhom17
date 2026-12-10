import mongoose from "mongoose";
import { Exam, LearningProgress, Order, Roadmap } from "@/models";
import { getRoadmapContents } from "@/lib/roadmaps";
import { getChapterItemAccess } from "@/lib/roadmap-chapters";

export async function getAccessibleRoadmapExam(
  roadmapId: string,
  examId: string,
  userId: string,
  contentId?: string | null,
) {
  if (
    !mongoose.Types.ObjectId.isValid(roadmapId) ||
    !mongoose.Types.ObjectId.isValid(examId)
  ) {
    return {
      error: { status: 400, message: "Lộ trình hoặc đề thi không hợp lệ." },
    } as const;
  }

  const roadmap = await Roadmap.findOne({
    _id: roadmapId,
    is_published: true,
  }).lean();
  const content = roadmap && getRoadmapContents(roadmap).find(
      (content) =>
        content.content_type === "exam" &&
        String(content.exam_id) === examId &&
        (!roadmap.chapter_unlocking || String(content._id) === contentId),
  );
  if (!roadmap || !content) {
    return {
      error: { status: 404, message: "Không tìm thấy đề thi trong lộ trình." },
    } as const;
  }

  const chapterAccess = roadmap.chapter_unlocking
    ? await getChapterItemAccess(roadmap, userId, String(content._id))
    : null;
  if (chapterAccess && "status" in chapterAccess) return { error: chapterAccess } as const;

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const [progress, completedOrder] = await Promise.all([
    !chapterAccess && roadmap.price === 0
      ? LearningProgress.exists({
          roadmap_id: roadmap._id,
          user_id: userObjectId,
        })
      : Promise.resolve(null),
    !chapterAccess && roadmap.price > 0
      ? Order.exists({
          roadmap_id: roadmap._id,
          user_id: userObjectId,
          status: "completed",
        })
      : Promise.resolve(null),
  ]);
  if (
    !chapterAccess && ((roadmap.price === 0 && !progress) ||
    (roadmap.price > 0 && !completedOrder))
  ) {
    return {
      error: {
        status: 403,
        message: "Bạn chưa có quyền truy cập đề thi trong lộ trình này.",
      },
    } as const;
  }

  const exam = await Exam.findOne({
    _id: examId,
    is_published: true,
  }).lean();
  if (!exam) {
    return {
      error: { status: 404, message: "Đề thi không tồn tại hoặc chưa xuất bản." },
    } as const;
  }

  const chapter = chapterAccess?.state && { ...chapterAccess.state, contentId: content._id! };
  return { roadmap, exam, chapter } as const;
}
