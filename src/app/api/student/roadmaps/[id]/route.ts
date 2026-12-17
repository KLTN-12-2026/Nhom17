import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getRoadmapMaterialFilename } from "@/lib/roadmap-files";
import {
  getCompletableRoadmapContents,
  getRoadmapContents,
  getRoadmapStages,
} from "@/lib/roadmaps";
import { Exam, ExamAttempt, ExamRoom, LearningProgress, Order, Roadmap, Subject, Topic } from "@/models";
import { CHAPTER_LOCKED_MESSAGE, getChapterProgress, recordChapterProgress } from "@/lib/roadmap-chapters";

type RouteContext = { params: Promise<{ id: string }> };

const progressUpdateSchema = z.object({
  content_id: z.string().refine(mongoose.Types.ObjectId.isValid, {
    message: "Nội dung lộ trình không hợp lệ.",
  }),
  completed: z.boolean(),
});

export async function GET(_request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "Lộ trình không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();
    const roadmap = await Roadmap.findOne({
      _id: id,
      is_published: true,
    }).lean();
    if (!roadmap) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy lộ trình đang xuất bản." },
        { status: 404 },
      );
    }

    const userId = new mongoose.Types.ObjectId(user.id);
    const [progress, completedOrder, subject] = await Promise.all([
      LearningProgress.findOne({
        roadmap_id: roadmap._id,
        user_id: userId,
      }).lean(),
      roadmap.price > 0
        ? Order.exists({
            roadmap_id: roadmap._id,
            user_id: userId,
            status: "completed",
          })
        : Promise.resolve(null),
      Subject.findById(roadmap.subject_id).select("subject_name").lean(),
    ]);

    if (roadmap.price === 0 && !progress) {
      return NextResponse.json(
        {
          success: false,
          code: "ENROLLMENT_REQUIRED",
          message: "Đăng ký lộ trình miễn phí để xem nội dung học.",
          roadmap: {
            _id: String(roadmap._id),
            title: roadmap.title,
            price: roadmap.price,
            cover_image: roadmap.cover_image || "",
          },
        },
        { status: 403 },
      );
    }
    if (roadmap.price > 0 && !completedOrder) {
      const pendingOrder = await Order.findOne({
        roadmap_id: roadmap._id,
        user_id: userId,
        status: "pending",
      })
        .select("_id")
        .lean();

      return NextResponse.json(
        {
          success: false,
          code: "PAYMENT_REQUIRED",
          message: "Cần có đơn hàng thanh toán thành công để mở nội dung lộ trình.",
          roadmap: {
            _id: String(roadmap._id),
            title: roadmap.title,
            price: roadmap.price,
            cover_image: roadmap.cover_image || "",
            pending_order_id: pendingOrder ? String(pendingOrder._id) : null,
          },
        },
        { status: 403 },
      );
    }

    // Tự động ghi nhận LearningProgress nếu học viên đã thanh toán lộ trình trả phí nhưng vào thẳng trang chi tiết
    if (roadmap.price > 0 && completedOrder && !progress) {
      await LearningProgress.findOneAndUpdate(
        {
          user_id: new mongoose.Types.ObjectId(user.id),
          roadmap_id: roadmap._id,
        },
        {
          $setOnInsert: {
            completed_content_ids: [],
            completion_percentage: 0,
            last_activity_at: new Date(),
          },
        },
        { upsert: true },
      );
    }

    const roadmapStages = getRoadmapStages(roadmap);
    const chapterProgress = roadmap.chapter_unlocking
      ? await getChapterProgress(roadmap, userId, progress?.completed_content_ids ?? [])
      : null;
    const roadmapContents = getRoadmapContents(roadmap);
    const examIds = roadmapContents
      .filter((content) => content.content_type === "exam" && content.exam_id)
      .map((content) => content.exam_id);
    const topicIds = roadmapContents
      .filter((content) => content.topic_id)
      .map((content) => content.topic_id);
    const [exams, topics] = await Promise.all([
      examIds.length
        ? Exam.find({ _id: { $in: examIds }, is_published: true })
            .select("title")
            .lean()
        : Promise.resolve([]),
      topicIds.length
        ? Topic.find({ _id: { $in: topicIds } })
            .select("topic_name")
            .lean()
        : Promise.resolve([]),
    ]);
    const examNames = new Map(
      exams.map((exam) => [String(exam._id), exam.title]),
    );
    const topicNames = new Map(
      topics.map((topic) => [String(topic._id), topic.topic_name]),
    );
    const completableContents =
      getCompletableRoadmapContents(roadmapContents);
    const completableContentIds = new Set(
      completableContents.map((content) => String(content._id)),
    );
    const completedContentIds = new Set(
      (progress?.completed_content_ids || [])
        .map(String)
        .filter((contentId: string) => completableContentIds.has(contentId)),
    );
    const progressContentCount = completableContents.length;
    const completedContentCount = completedContentIds.size;
    const completionPercentage =
      progressContentCount > 0
        ? Math.round((completedContentCount / progressContentCount) * 100)
        : 0;

    const serializeContent = (
      content: (typeof roadmapContents)[number],
      orderOverride?: number,
    ) => ({
      _id: String(content._id),
      content_type: content.content_type,
      title: content.title,
      order: orderOverride ?? content.order,
      exam_id: content.exam_id ? String(content.exam_id) : null,
      topic_id: content.topic_id ? String(content.topic_id) : null,
      topic_name: content.topic_id
        ? topicNames.get(String(content.topic_id)) || ""
        : "",
      exam_name: content.exam_id
        ? examNames.get(String(content.exam_id)) || content.title
        : "",
      resource_url:
        content.content_type !== "lesson"
          ? ""
          : content.study_material_id || getRoadmapMaterialFilename(content.resource_url || "")
            ? `/api/student/roadmaps/${roadmap._id}/materials/${content._id}`
            : content.resource_url || "",
      file_name:
        content.content_type === "lesson" ? content.file_name || "" : "",
      completed:
        chapterProgress?.completedIds.has(String(content._id)) ??
        (content.content_type !== "lesson" && completedContentIds.has(String(content._id))),
      required: content.content_type === "exam" || content.required !== false,
    });

    const stages = roadmapStages.map((stage, stageIndex) => ({
      _id: stage._id ? String(stage._id) : `stage-${stageIndex + 1}`,
      stage_title: stage.stage_title,
      order: stage.order,
      description: chapterProgress?.stages[stageIndex].locked ? "" : stage.description || "",
      locked: chapterProgress?.stages[stageIndex].locked ?? false,
      completed: chapterProgress?.stages[stageIndex].completed ?? false,
      lock_reason: chapterProgress?.stages[stageIndex].locked ? CHAPTER_LOCKED_MESSAGE : "",
      pass_score: stage.pass_score ?? 7,
      contents: (chapterProgress?.stages[stageIndex].locked ? [] : stage.contents).map((content, idx) =>
        serializeContent(content, idx + 1),
      ),
    }));
    const contents = chapterProgress ? stages.flatMap((stage) => stage.contents) : roadmapContents.map((content) => serializeContent(content));

    const upcomingRooms = await ExamRoom.find({
      roadmap_id: roadmap._id,
      status: { $in: ["waiting", "in_progress"] },
      end_time: { $gt: new Date() },
    })
      .populate("exam_id", "title")
      .sort({ start_time: 1 })
      .select("_id room_code exam_id start_time end_time status")
      .lean();

    // Bảng xếp hạng học viên trong lộ trình (PB24 — ẩn email/SĐT)
    const [allEnrollments, roadmapAttempts] = await Promise.all([
      LearningProgress.find({ roadmap_id: roadmap._id })
        .select("user_id completion_percentage updatedAt")
        .populate("user_id", "name")
        .lean(),
      ExamAttempt.find({
        roadmap_id: roadmap._id,
        status: { $in: ["submitted", "timed_out"] },
      })
        .select("user_id score roadmap_exam_snapshot.max_score")
        .lean(),
    ]);

    const scoreSumByUser = new Map<string, { sum: number; count: number }>();
    for (const att of roadmapAttempts) {
      const uid = String(att.user_id);
      const maxSc =
        att.roadmap_exam_snapshot &&
        typeof att.roadmap_exam_snapshot.max_score === "number" &&
        att.roadmap_exam_snapshot.max_score > 0
          ? att.roadmap_exam_snapshot.max_score
          : 10;
      const normScore =
        typeof att.score === "number"
          ? Math.max(0, Math.min(10, (att.score / maxSc) * 10))
          : 0;
      const prev = scoreSumByUser.get(uid) || { sum: 0, count: 0 };
      prev.sum += normScore;
      prev.count += 1;
      scoreSumByUser.set(uid, prev);
    }

    const leaderboard = allEnrollments
      .map((entry) => {
        const uObj = entry.user_id as {
          _id?: mongoose.Types.ObjectId;
          name?: string;
        } | null;
        const uid = uObj?._id ? String(uObj._id) : String(entry.user_id);
        const scoreAgg = scoreSumByUser.get(uid);
        const avgScore =
          scoreAgg && scoreAgg.count > 0
            ? Math.round((scoreAgg.sum / scoreAgg.count) * 10) / 10
            : null;
        const pct = Math.max(
          0,
          Math.min(100, Math.round(Number(entry.completion_percentage) || 0)),
        );
        return {
          uid,
          student_name: uObj?.name || "Học viên",
          completion_percentage: pct,
          avg_score: avgScore,
          updated_at: entry.updatedAt ? new Date(entry.updatedAt).getTime() : 0,
        };
      })
      .sort(
        (a, b) =>
          b.completion_percentage - a.completion_percentage ||
          (b.avg_score ?? -1) - (a.avg_score ?? -1) ||
          a.updated_at - b.updated_at,
      )
      .slice(0, 10)
      .map((row, idx) => ({
        rank: idx + 1,
        student_name: row.student_name,
        completion_percentage: row.completion_percentage,
        avg_score: row.avg_score,
        is_current_user: row.uid === user.id,
      }));

    return NextResponse.json({
      success: true,
      roadmap: {
        _id: String(roadmap._id),
        chapter_unlocking: Boolean(chapterProgress),
        title: roadmap.title,
        subject_id: String(roadmap.subject_id),
        subject_name: subject?.subject_name || "",
        description: roadmap.description || "",
        price: roadmap.price,
        cover_image: roadmap.cover_image || "",
        stages,
        contents,
        stage_count: stages.length,
        content_count: contents.length,
        progress_content_count: chapterProgress?.total ?? progressContentCount,
        completed_content_count: chapterProgress?.done,
        completion_percentage: chapterProgress?.percentage ?? completionPercentage,
        upcoming_rooms: upcomingRooms.map((room) => ({
          _id: String(room._id),
          room_code: room.room_code,
          exam_title:
            (room.exam_id as { title?: string } | null)?.title || "Bài kiểm tra",
          start_time: room.start_time
            ? new Date(room.start_time).toISOString()
            : "",
          end_time: room.end_time ? new Date(room.end_time).toISOString() : "",
          status: room.status,
        })),
        leaderboard,
      },
    });
  } catch (error) {
    console.error("Lỗi khi tải nội dung lộ trình học viên:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải nội dung lộ trình." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "Lộ trình không hợp lệ." },
        { status: 400 },
      );
    }
    const body: unknown = await request.json();
    const parsedBody = progressUpdateSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          success: false,
          message:
            parsedBody.error.issues[0]?.message ||
            "Thông tin cập nhật tiến độ không hợp lệ.",
        },
        { status: 400 },
      );
    }
    const { content_id, completed } = parsedBody.data;

    await connectDB();
    const roadmap = await Roadmap.findOne({
      _id: id,
      is_published: true,
    }).lean();
    if (!roadmap) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy lộ trình đang xuất bản." },
        { status: 404 },
      );
    }

    const userId = new mongoose.Types.ObjectId(user.id);
    const [progress, completedOrder] = await Promise.all([
      LearningProgress.findOne({
        roadmap_id: roadmap._id,
        user_id: userId,
      }),
      roadmap.price > 0
        ? Order.exists({
            roadmap_id: roadmap._id,
            user_id: userId,
            status: "completed",
          })
        : Promise.resolve(null),
    ]);
    if (
      (roadmap.price === 0 && !progress) ||
      (roadmap.price > 0 && !completedOrder)
    ) {
      return NextResponse.json(
        { success: false, message: "Bạn chưa có quyền truy cập lộ trình này." },
        { status: 403 },
      );
    }

    const roadmapContents = getRoadmapContents(roadmap);
    const content = roadmapContents.find(
      (item) => String(item._id) === content_id,
    );
    if (!content) {
      return NextResponse.json(
        { success: false, message: "Nội dung không thuộc lộ trình này." },
        { status: 404 },
      );
    }
    if (roadmap.chapter_unlocking) {
      const state = await getChapterProgress(roadmap, userId, progress?.completed_content_ids ?? []);
      if (state.byContent.get(content_id)?.locked !== false) {
        return NextResponse.json({ success: false, message: CHAPTER_LOCKED_MESSAGE }, { status: 403 });
      }
      if (content.content_type !== "lesson" || !completed) {
        return NextResponse.json({ success: false, message: "Chỉ có thể đánh dấu tài liệu đã học. Bài luyện và bài test được máy chủ ghi nhận." }, { status: 400 });
      }
      const updated = await recordChapterProgress(roadmap, userId, content._id);
      return NextResponse.json({ success: true, completion_percentage: updated.percentage, completed_content_ids: [...updated.completedIds] });
    }
    if (content.content_type === "lesson") {
      return NextResponse.json(
        { success: false, message: "Tài liệu không cần đánh dấu hoàn thành." },
        { status: 400 },
      );
    }
    if (content.content_type === "exam") {
      return NextResponse.json(
        {
          success: false,
          message:
            "Đề thi trong lộ trình chỉ được hệ thống tự động ghi nhận hoàn thành khi bạn nộp bài và đạt điểm chuẩn.",
        },
        { status: 400 },
      );
    }

    const progressRecord =
      progress ||
      (await LearningProgress.create({
        user_id: userId,
        roadmap_id: roadmap._id,
      }));
    const completableContents =
      getCompletableRoadmapContents(roadmapContents);
    const completableContentIds = new Set(
      completableContents.map((item) => String(item._id)),
    );
    const completedIds = new Set<string>(
      Array.from(progressRecord.completed_content_ids, String).filter((id) =>
        completableContentIds.has(id),
      ),
    );
    if (completed) {
      completedIds.add(content_id);
    } else {
      completedIds.delete(content_id);
    }
    progressRecord.completed_content_ids = Array.from(completedIds).map(
      (contentId) => new mongoose.Types.ObjectId(contentId),
    );
    const contentCount = completableContents.length;
    progressRecord.completion_percentage =
      contentCount > 0
        ? Math.round((completedIds.size / contentCount) * 100)
        : 100;
    progressRecord.last_activity_at = new Date();
    await progressRecord.save();

    return NextResponse.json({
      success: true,
      completion_percentage: progressRecord.completion_percentage,
      completed_content_ids: progressRecord.completed_content_ids.map(String),
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { success: false, message: "Nội dung gửi lên không phải JSON hợp lệ." },
        { status: 400 },
      );
    }
    console.error("Lỗi khi cập nhật tiến độ lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật tiến độ lộ trình." },
      { status: 500 },
    );
  }
}
