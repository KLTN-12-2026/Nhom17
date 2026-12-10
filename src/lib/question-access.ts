import mongoose from "mongoose";
import { getRoadmapContents } from "@/lib/roadmaps";
import { Exam, LearningProgress, Order, Roadmap, Topic } from "@/models";

export interface LinkedRoadmapInfo {
  _id: string;
  title: string;
  price: number;
}

export interface StudentQuestionAccessContext {
  unlockedTopicIds: Set<string>;
  unlockedQuestionIds: Set<string>;
  unlockedTopicRoadmaps: Map<string, LinkedRoadmapInfo[]>;
  lockedTopicRoadmaps: Map<string, LinkedRoadmapInfo[]>;
}

/**
 * Mở rộng đệ quy toàn bộ nhánh topic con từ tập topic gốc trong 1 danh sách topics
 */
export function expandTopicDescendants(
  rootIds: Iterable<string>,
  allTopics: Array<{ _id: unknown; parent_id?: unknown }>,
): Set<string> {
  const childrenMap = new Map<string, string[]>();
  for (const t of allTopics) {
    if (t.parent_id) {
      const pId = String(t.parent_id);
      const list = childrenMap.get(pId) || [];
      list.push(String(t._id));
      childrenMap.set(pId, list);
    }
  }

  const expanded = new Set<string>();
  const queue: string[] = [];
  for (const id of rootIds) {
    if (!expanded.has(id)) {
      expanded.add(id);
      queue.push(id);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const childId of childrenMap.get(curr) || []) {
      if (!expanded.has(childId)) {
        expanded.add(childId);
        queue.push(childId);
      }
    }
  }

  return expanded;
}

/**
 * Xây dựng ngữ cảnh quyền mở khóa ngân hàng câu hỏi độc quyền từ các Lộ trình học viên đã mua/tham gia
 */
export async function getStudentQuestionAccessContext(
  userId: string,
  subjectId?: string,
): Promise<StudentQuestionAccessContext> {
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const roadmapQuery: Record<string, unknown> = { is_published: true, chapter_unlocking: { $ne: true } };
  if (subjectId && mongoose.Types.ObjectId.isValid(subjectId)) {
    roadmapQuery.subject_id = new mongoose.Types.ObjectId(subjectId);
  }

  const [publishedRoadmaps, completedOrders, enrolledProgresses, allTopics] =
    await Promise.all([
      Roadmap.find(roadmapQuery)
        .select("_id title price contents stages")
        .lean(),
      Order.find({ user_id: userObjectId, status: "completed" })
        .select("roadmap_id")
        .lean(),
      LearningProgress.find({ user_id: userObjectId })
        .select("roadmap_id")
        .lean(),
      Topic.find(
        subjectId && mongoose.Types.ObjectId.isValid(subjectId)
          ? { subject_id: new mongoose.Types.ObjectId(subjectId) }
          : {},
      )
        .select("_id parent_id")
        .lean(),
    ]);

  const paidRoadmapIds = new Set(
    completedOrders.map((o) => String(o.roadmap_id)),
  );
  const enrolledRoadmapIds = new Set(
    enrolledProgresses.map((p) => String(p.roadmap_id)),
  );

  // Xây map parent -> children 1 lần để dùng lại cho mọi roadmap
  const unlockedBaseTopics = new Set<string>();
  const unlockedExamIds: mongoose.Types.ObjectId[] = [];
  const unlockedTopicRoadmaps = new Map<string, LinkedRoadmapInfo[]>();
  const lockedTopicRoadmaps = new Map<string, LinkedRoadmapInfo[]>();

  for (const rm of publishedRoadmaps) {
    const rmId = String(rm._id);
    const isUnlocked =
      rm.price > 0
        ? paidRoadmapIds.has(rmId)
        : enrolledRoadmapIds.has(rmId);

    const info: LinkedRoadmapInfo = {
      _id: rmId,
      title: rm.title,
      price: rm.price || 0,
    };

    const contents = getRoadmapContents(rm);
    const rmDirectTopicIds = new Set<string>();
    for (const c of contents) {
      if (c.topic_id) {
        rmDirectTopicIds.add(String(c.topic_id));
      }
      if (isUnlocked && c.content_type === "exam" && c.exam_id) {
        unlockedExamIds.push(c.exam_id);
      }
    }

    const expandedRmTopics = expandTopicDescendants(rmDirectTopicIds, allTopics);
    for (const tid of expandedRmTopics) {
      if (isUnlocked) {
        unlockedBaseTopics.add(tid);
        const list = unlockedTopicRoadmaps.get(tid) || [];
        if (!list.some((item) => item._id === info._id)) list.push(info);
        unlockedTopicRoadmaps.set(tid, list);
      } else {
        const list = lockedTopicRoadmaps.get(tid) || [];
        if (!list.some((item) => item._id === info._id)) list.push(info);
        lockedTopicRoadmaps.set(tid, list);
      }
    }
  }

  const unlockedQuestionIds = new Set<string>();
  if (unlockedExamIds.length > 0) {
    const unlockedExams = await Exam.find({
      _id: { $in: unlockedExamIds },
      is_published: true,
    })
      .select("questions.question_id")
      .lean();
    for (const ex of unlockedExams) {
      for (const q of ex.questions || []) {
        if (q.question_id) unlockedQuestionIds.add(String(q.question_id));
      }
    }
  }

  return {
    unlockedTopicIds: unlockedBaseTopics,
    unlockedQuestionIds,
    unlockedTopicRoadmaps,
    lockedTopicRoadmaps,
  };
}

/**
 * Tạo điều kiện $or trong MongoDB để lọc câu hỏi học viên được phép luyện:
 * - Câu công khai (access_scope != "roadmap_only")
 * - HOẶC câu thuộc chuyên đề / đề thi trong Lộ trình đã mua/mở khóa
 */
export function buildStudentQuestionAccessOrClause(
  context: StudentQuestionAccessContext,
): Record<string, unknown>[] {
  const orClause: Record<string, unknown>[] = [
    { access_scope: { $ne: "roadmap_only" } },
  ];

  if (context.unlockedTopicIds.size > 0) {
    orClause.push({
      source_roadmap_id: null,
      topic_id: {
        $in: [...context.unlockedTopicIds].map(
          (id) => new mongoose.Types.ObjectId(id),
        ),
      },
    });
  }

  if (context.unlockedQuestionIds.size > 0) {
    orClause.push({
      source_roadmap_id: null,
      _id: {
        $in: [...context.unlockedQuestionIds].map(
          (id) => new mongoose.Types.ObjectId(id),
        ),
      },
    });
  }

  return orClause;
}
