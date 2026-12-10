import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Subject, Topic, Question, ExamAttempt, Roadmap } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  getStudentQuestionAccessContext,
  expandTopicDescendants,
  type LinkedRoadmapInfo,
} from "@/lib/question-access";
import mongoose from "mongoose";
import { getRoadmapContents } from "@/lib/roadmaps";
import { chapterQuestionFilter, getChapterItemAccess } from "@/lib/roadmap-chapters";

/**
 * GET /api/student/practice/topics
 * Trả về danh sách môn học, cây chuyên đề 2 cấp và số lượng câu hỏi trong ngân hàng
 * Kèm thống kê tiến độ tự học của học viên hiện tại
 */
export async function GET(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    await connectDB();

    const { searchParams } = new URL(request.url);
    const requestedSubjectId = searchParams.get("subject_id");
    const requestedTopicId = searchParams.get("topic_id");
    const roadmapId = searchParams.get("roadmap_id");
    const contentId = searchParams.get("content_id");

    // Lấy danh sách môn học
    const subjects = await Subject.find().sort({ subject_name: 1 }).lean();
    if (subjects.length === 0) {
      return NextResponse.json({
        success: true,
        subjects: [],
        selected_subject_id: null,
        chapters: [],
        stats: { totalQuestions: 0, totalPracticed: 0 },
      });
    }

    // Nếu truyền topic_id -> tra cứu môn học tương ứng
    let resolvedSubjectId = requestedSubjectId?.trim() || "";
    if (!resolvedSubjectId && requestedTopicId && mongoose.Types.ObjectId.isValid(requestedTopicId)) {
      const targetTopic = await Topic.findById(requestedTopicId)
        .select("subject_id")
        .lean();
      if (targetTopic?.subject_id) {
        resolvedSubjectId = String(targetTopic.subject_id);
      }
    }

    // Chọn môn học mục tiêu
    let activeSubject = subjects[0];
    if (resolvedSubjectId) {
      const found = subjects.find((s) => String(s._id) === resolvedSubjectId);
      if (found) activeSubject = found;
    }

    // Lấy toàn bộ topics của môn học này
    const topics = await Topic.find({ subject_id: activeSubject._id })
      .sort({ level: 1, createdAt: 1 })
      .lean();

    const isStudent = user.role === "student";
    let chapterRoadmap: mongoose.Types.ObjectId | undefined;
    let chapterTopics: Set<string> | undefined;
    if (roadmapId || contentId) {
      if (!roadmapId || !contentId || !mongoose.Types.ObjectId.isValid(roadmapId) || !mongoose.Types.ObjectId.isValid(contentId)) {
        return NextResponse.json({ success: false, message: "Bài tự luyện trong lộ trình không hợp lệ." }, { status: 400 });
      }
      const roadmap = await Roadmap.findOne({ _id: roadmapId, subject_id: activeSubject._id, is_published: true }).lean();
      const item = roadmap && getRoadmapContents(roadmap).find((entry) => entry.content_type === "practice" && String(entry._id) === contentId);
      if (!roadmap || !item?.topic_id) return NextResponse.json({ success: false, message: "Không tìm thấy bài tự luyện trong lộ trình." }, { status: 404 });
      if (roadmap.chapter_unlocking) {
        if (!isStudent) return NextResponse.json({ success: false, message: "Chỉ học viên truy cập nội dung chương." }, { status: 403 });
        const access = await getChapterItemAccess(roadmap, user.id, contentId);
        if ("status" in access) return NextResponse.json({ success: false, message: access.message }, { status: access.status });
        chapterRoadmap = roadmap._id;
        chapterTopics = expandTopicDescendants([String(item.topic_id)], topics);
        if (!requestedTopicId || !chapterTopics.has(requestedTopicId)) {
          return NextResponse.json({ success: false, message: "Chuyên đề không thuộc bài tự luyện này." }, { status: 404 });
        }
      }
    }
    const accessContext = isStudent && !chapterRoadmap
      ? await getStudentQuestionAccessContext(
          user.id,
          String(activeSubject._id),
        )
      : null;

    const topicObjectIds = topics.filter((topic) => !chapterTopics || chapterTopics.has(String(topic._id))).map((t) => t._id);
    const unlockedTopicObjIds = accessContext
      ? [...accessContext.unlockedTopicIds].map(
          (id) => new mongoose.Types.ObjectId(id),
        )
      : [];
    const unlockedQuestionObjIds = accessContext
      ? [...accessContext.unlockedQuestionIds].map(
          (id) => new mongoose.Types.ObjectId(id),
        )
      : [];

    const isPublicExpr = { $ne: ["$access_scope", "roadmap_only"] };
    const isRoadmapOnlyExpr = { $eq: ["$access_scope", "roadmap_only"] };
    const isUnlockedByRoadmapExpr = chapterRoadmap ? { $eq: ["$source_roadmap_id", chapterRoadmap] } : {
      $and: [{ $eq: [{ $ifNull: ["$source_roadmap_id", null] }, null] }, { $or: [
        { $in: ["$topic_id", unlockedTopicObjIds] },
        { $in: ["$_id", unlockedQuestionObjIds] },
      ] }],
    };
    const isAccessibleExpr = isStudent
      ? { $or: [isPublicExpr, isUnlockedByRoadmapExpr] }
      : true;

    // Đếm số lượng câu hỏi thực tế trong Question theo từng topic_id (tách Public vs Unlocked vs Locked)
    const questionCounts = await Question.aggregate([
      {
        $match: {
          topic_id: { $in: topicObjectIds },
          status: { $ne: "private" },
          ...(chapterRoadmap && chapterQuestionFilter(chapterRoadmap)),
        },
      },
      {
        $group: {
          _id: "$topic_id",
          total: isStudent
            ? { $sum: { $cond: [isAccessibleExpr, 1, 0] } }
            : { $sum: 1 },
          public_count: {
            $sum: { $cond: [isPublicExpr, 1, 0] },
          },
          unlocked_roadmap_count: isStudent
            ? {
                $sum: {
                  $cond: [
                    { $and: [isRoadmapOnlyExpr, isUnlockedByRoadmapExpr] },
                    1,
                    0,
                  ],
                },
              }
            : {
                $sum: { $cond: [isRoadmapOnlyExpr, 1, 0] },
              },
          locked_roadmap_count: isStudent
            ? {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        isRoadmapOnlyExpr,
                        { $not: [isUnlockedByRoadmapExpr] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              }
            : { $sum: 0 },
          easy: {
            $sum: {
              $cond: [
                isStudent
                  ? {
                      $and: [
                        isAccessibleExpr,
                        { $eq: ["$difficulty_level", "easy"] },
                      ],
                    }
                  : { $eq: ["$difficulty_level", "easy"] },
                1,
                0,
              ],
            },
          },
          medium: {
            $sum: {
              $cond: [
                isStudent
                  ? {
                      $and: [
                        isAccessibleExpr,
                        { $eq: ["$difficulty_level", "medium"] },
                      ],
                    }
                  : { $eq: ["$difficulty_level", "medium"] },
                1,
                0,
              ],
            },
          },
          hard: {
            $sum: {
              $cond: [
                isStudent
                  ? {
                      $and: [
                        isAccessibleExpr,
                        { $eq: ["$difficulty_level", "hard"] },
                      ],
                    }
                  : { $eq: ["$difficulty_level", "hard"] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]);

    const countMap = new Map<
      string,
      {
        total: number;
        public_count: number;
        unlocked_roadmap_count: number;
        locked_roadmap_count: number;
        easy: number;
        medium: number;
        hard: number;
      }
    >();
    for (const item of questionCounts) {
      if (item._id) {
        countMap.set(String(item._id), {
          total: item.total || 0,
          public_count: item.public_count || 0,
          unlocked_roadmap_count: item.unlocked_roadmap_count || 0,
          locked_roadmap_count: item.locked_roadmap_count || 0,
          easy: item.easy || 0,
          medium: item.medium || 0,
          hard: item.hard || 0,
        });
      }
    }

    // Lấy lịch sử làm bài của học viên hiện tại để tính huy hiệu & điểm cao nhất
    const userAttempts = await ExamAttempt.find({
      user_id: new mongoose.Types.ObjectId(user.id),
      attempt_type: "practice",
      status: "submitted",
    })
      .select("topic_id score total_correct total_wrong duration_seconds createdAt")
      .lean();

    const progressMap = new Map<
      string,
      { attemptsCount: number; highestScore: number; lastScore: number }
    >();

    for (const att of userAttempts) {
      if (att.topic_id) {
        const tid = String(att.topic_id);
        const current = progressMap.get(tid) || {
          attemptsCount: 0,
          highestScore: 0,
          lastScore: 0,
        };
        current.attemptsCount += 1;
        if (typeof att.score === "number" && att.score > current.highestScore) {
          current.highestScore = att.score;
        }
        current.lastScore = att.score;
        progressMap.set(tid, current);
      }
    }

    // Phân tách cây 2 cấp hiển thị: Chuyên đề lớn (level 1) -> Dạng bài (level 2),
    // đồng thời cộng dồn câu hỏi từ tất cả nhánh con cháu (level >= 3 nếu có)
    const childrenMap = new Map<string, string[]>();
    for (const t of topics) {
      if (t.parent_id) {
        const pId = String(t.parent_id);
        const list = childrenMap.get(pId) || [];
        list.push(String(t._id));
        childrenMap.set(pId, list);
      }
    }

    const getBranchStats = (rootId: string) => {
      const visited = new Set<string>([rootId]);
      const queue = [rootId];
      const stats = {
        total: 0,
        public_count: 0,
        unlocked_roadmap_count: 0,
        locked_roadmap_count: 0,
        easy: 0,
        medium: 0,
        hard: 0,
      };
      const linkedRoadmapsMap = new Map<string, LinkedRoadmapInfo>();
      const unlockedRoadmapsMap = new Map<string, LinkedRoadmapInfo>();

      while (queue.length > 0) {
        const curr = queue.shift()!;
        const c = countMap.get(curr);
        if (c) {
          stats.total += c.total;
          stats.public_count += c.public_count;
          stats.unlocked_roadmap_count += c.unlocked_roadmap_count;
          stats.locked_roadmap_count += c.locked_roadmap_count;
          stats.easy += c.easy;
          stats.medium += c.medium;
          stats.hard += c.hard;
        }
        if (accessContext) {
          for (const rm of accessContext.lockedTopicRoadmaps.get(curr) || []) {
            if (!linkedRoadmapsMap.has(rm._id)) {
              linkedRoadmapsMap.set(rm._id, rm);
            }
          }
          for (const rm of accessContext.unlockedTopicRoadmaps.get(curr) || []) {
            if (!unlockedRoadmapsMap.has(rm._id)) {
              unlockedRoadmapsMap.set(rm._id, rm);
            }
          }
        }
        const kids = childrenMap.get(curr) || [];
        for (const k of kids) {
          if (!visited.has(k)) {
            visited.add(k);
            queue.push(k);
          }
        }
      }
      return {
        ...stats,
        linked_roadmaps: [...linkedRoadmapsMap.values()],
        unlocked_roadmaps: [...unlockedRoadmapsMap.values()],
      };
    };

    const level1List = topics.filter((t) => Number(t.level) === 1 || !t.parent_id);
    const level2List = topics.filter((t) => Number(t.level) === 2 && t.parent_id);

    const getPracticeTopic = (topic: (typeof topics)[number]) => {
      const id = String(topic._id);
      const stats = getBranchStats(id);
      const progress = progressMap.get(id) ?? { attemptsCount: 0, highestScore: 0, lastScore: 0 };
      const status = progress.attemptsCount === 0
        ? "not_started"
        : progress.highestScore >= 8 ? "mastered" : "in_progress";

      return {
        _id: id,
        topic_name: topic.topic_name,
        description: topic.description || "",
        level: topic.level,
        question_count: stats.total,
        public_count: stats.public_count,
        unlocked_roadmap_count: stats.unlocked_roadmap_count,
        locked_roadmap_count: stats.locked_roadmap_count,
        linked_roadmaps: stats.linked_roadmaps,
        unlocked_roadmaps: stats.unlocked_roadmaps,
        difficulty_breakdown: {
          easy: stats.easy,
          medium: stats.medium,
          hard: stats.hard,
        },
        progress: {
          attempts_count: progress.attemptsCount,
          highest_score: progress.highestScore,
          last_score: progress.lastScore,
          status,
        },
      };
    };

    let subjectTotalQuestions = 0;
    let subjectTotalLockedQuestions = 0;

    const chapters = level1List.map((chapter) => {
      const chapterIdStr = String(chapter._id);
      const subtopics = level2List
        .filter((sub) => String(sub.parent_id) === chapterIdStr)
        .map(getPracticeTopic);

      // Số câu hỏi trực tiếp thuộc chapter (nếu có) + các dạng bài con
      const directQStats = countMap.get(chapterIdStr) || {
        total: 0,
        public_count: 0,
        unlocked_roadmap_count: 0,
        locked_roadmap_count: 0,
        easy: 0,
        medium: 0,
        hard: 0,
      };
      const totalChapterQuestions =
        directQStats.total +
        subtopics.reduce((acc, curr) => acc + curr.question_count, 0);
      const totalChapterLocked =
        directQStats.locked_roadmap_count +
        subtopics.reduce((acc, curr) => acc + curr.locked_roadmap_count, 0);
      subjectTotalQuestions += totalChapterQuestions;
      subjectTotalLockedQuestions += totalChapterLocked;

      const chapterProg = progressMap.get(chapterIdStr) || { attemptsCount: 0, highestScore: 0, lastScore: 0 };

      return {
        _id: chapterIdStr,
        topic_name: chapter.topic_name,
        description: chapter.description || "",
        level: 1,
        total_questions: totalChapterQuestions,
        locked_questions: totalChapterLocked,
        subtopics,
        practice_topic: subtopics.length === 0 ? getPracticeTopic(chapter) : null,
        progress: {
          attempts_count: chapterProg.attemptsCount,
          highest_score: chapterProg.highestScore,
        },
      };
    });

    const requestedTopic = topics.find((topic) => String(topic._id) === requestedTopicId);

    return NextResponse.json({
      success: true,
      subjects: subjects.map((s) => ({
        _id: String(s._id),
        subject_name: s.subject_name,
        description: s.description || "",
      })),
      selected_subject_id: String(activeSubject._id),
      chapters,
      requested_topic: requestedTopic ? getPracticeTopic(requestedTopic) : null,
      stats: {
        totalQuestions: subjectTotalQuestions,
        totalLockedQuestions: subjectTotalLockedQuestions,
        totalPracticedAttempts: userAttempts.length,
      },
    });
  } catch (error) {
    console.error("Lỗi khi tải danh sách chủ đề tự luyện:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách chủ đề tự luyện" },
      { status: 500 }
    );
  }
}
