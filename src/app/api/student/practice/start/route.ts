import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Topic, Question, ExamAttempt, Roadmap } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  buildStudentQuestionAccessOrClause,
  expandTopicDescendants,
  getStudentQuestionAccessContext,
} from "@/lib/question-access";
import { getRoadmapContents } from "@/lib/roadmaps";
import { chapterQuestionFilter, getChapterItemAccess } from "@/lib/roadmap-chapters";
import mongoose from "mongoose";

/**
 * POST /api/student/practice/start
 * Bốc ngẫu nhiên câu hỏi theo Chuyên đề / Dạng bài từ Ngân hàng câu hỏi
 * Tạo phiên tự luyện mới trong ExamAttempt (chế độ tự do không áp lực)
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const {
      topic_id,
      question_count = 10,
      difficulty = "all",
      roadmap_id,
      content_id,
    } = body;

    if (typeof topic_id !== "string" || !mongoose.Types.ObjectId.isValid(topic_id)) {
      return NextResponse.json(
        { success: false, message: "Vui lòng chọn dạng bài hoặc chuyên đề ôn tập" },
        { status: 400 }
      );
    }

    const fromRoadmap = roadmap_id !== undefined || content_id !== undefined;
    if (fromRoadmap && (
      typeof roadmap_id !== "string" || !mongoose.Types.ObjectId.isValid(roadmap_id) ||
      typeof content_id !== "string" || !mongoose.Types.ObjectId.isValid(content_id)
    )) {
      return NextResponse.json(
        { success: false, message: "Thông tin bài tự luyện trong lộ trình không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();

    const topic = await Topic.findById(topic_id).lean();
    if (!topic) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy chuyên đề ôn tập đã chọn" },
        { status: 404 }
      );
    }

    // Xây dựng danh sách topic_id cần lọc (bao gồm đệ quy toàn bộ nhánh chuyên đề con cháu)
    const allSubjectTopics = await Topic.find({ subject_id: topic.subject_id })
      .select("_id parent_id")
      .lean();
    const branchTopicIds = expandTopicDescendants(
      [String(topic._id)],
      allSubjectTopics,
    );

    let chapterRoadmap: mongoose.Types.ObjectId | undefined;
    if (fromRoadmap) {
      const roadmap = await Roadmap.findOne({
        _id: roadmap_id,
        subject_id: topic.subject_id,
        is_published: true,
      }).select("contents stages price chapter_unlocking").lean();
      const content = roadmap && getRoadmapContents(roadmap).find(
        (item) => String(item._id) === content_id && item.content_type === "practice",
      );
      if (
        !content?.topic_id ||
        !expandTopicDescendants([String(content.topic_id)], allSubjectTopics).has(topic_id)
      ) {
        return NextResponse.json(
          { success: false, message: "Không tìm thấy bài tự luyện phù hợp trong lộ trình." },
          { status: 404 },
        );
      }
      if (roadmap?.chapter_unlocking) {
        if (user.role !== "student") return NextResponse.json({ success: false, message: "Chỉ học viên làm bài trong chương." }, { status: 403 });
        const access = await getChapterItemAccess(roadmap, user.id, content_id);
        if ("status" in access) return NextResponse.json({ success: false, message: access.message }, { status: access.status });
        chapterRoadmap = roadmap._id;
      }
    }

    const targetTopicIds: mongoose.Types.ObjectId[] = Array.from(
      branchTopicIds
    ).map((id) => new mongoose.Types.ObjectId(id));

    // Xây dựng query lọc cơ sở
    const baseFilter: Record<string, unknown> = {
      topic_id: { $in: targetTopicIds },
      status: { $ne: "private" },
    };

    const filterByDifficulty = ["easy", "medium", "hard"].includes(difficulty);
    const difficultyFilter = filterByDifficulty ? { difficulty_level: difficulty } : {};

    const matchQuery: Record<string, unknown> = { ...baseFilter };
    if (chapterRoadmap) {
      Object.assign(matchQuery, chapterQuestionFilter(chapterRoadmap));
    } else if (user.role === "student") {
      const accessContext = await getStudentQuestionAccessContext(
        user.id,
        String(topic.subject_id),
      );
      if (fromRoadmap && !accessContext.unlockedTopicRoadmaps.get(topic_id)?.some(
        (roadmap) => roadmap._id === roadmap_id,
      )) {
        return NextResponse.json(
          {
            success: false,
            requires_roadmap: true,
            message: "Vui lòng mua hoặc tham gia lộ trình để mở bài tự luyện này.",
          },
          { status: 403 },
        );
      }
      matchQuery.$or = buildStudentQuestionAccessOrClause(accessContext);
    }

    // Kiểm tra số lượng câu hỏi khả dụng
    const questionFilter = { ...matchQuery, ...difficultyFilter };
    const totalAvailable = await Question.countDocuments(questionFilter);
    if (totalAvailable === 0) {
      if (filterByDifficulty && await Question.exists(matchQuery)) {
        return NextResponse.json(
          { success: false, message: "Dạng bài này chưa có câu hỏi khả dụng ở mức đã chọn. Hãy chọn mức khác hoặc Tất cả mức độ." },
          { status: 400 },
        );
      }
      if (user.role === "student" && !chapterRoadmap) {
        const hasQuestionsInBank = await Question.exists({ ...baseFilter, ...difficultyFilter });
        if (hasQuestionsInBank) {
          return NextResponse.json(
            {
              success: false,
              requires_roadmap: true,
              message:
                "Chuyên đề này hiện có câu hỏi độc quyền. Vui lòng mua hoặc tham gia Lộ trình tương ứng để mở khóa!",
            },
            { status: 403 }
          );
        }
      }
      return NextResponse.json(
        {
          success: false,
          message:
            "Chuyên đề này hiện chưa có câu hỏi nào phù hợp trong ngân hàng câu hỏi. Vui lòng chọn dạng bài khác!",
        },
        { status: 400 }
      );
    }

    // Xác định số lượng câu cần bốc
    const sampleSize = Math.max(
      1,
      Math.min(Number(question_count) || 10, totalAvailable)
    );

    // Bốc ngẫu nhiên câu hỏi bằng aggregate $sample
    const sampledQuestions = await Question.aggregate([
      { $match: questionFilter },
      { $sample: { size: sampleSize } },
    ]);

    if (!sampledQuestions || sampledQuestions.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: "Không thể trích xuất câu hỏi từ ngân hàng câu hỏi",
        },
        { status: 500 }
      );
    }

    // Khởi tạo bản ghi ExamAttempt (attempt_type: "practice")
    const validRoadmapId =
      typeof roadmap_id === "string" && mongoose.Types.ObjectId.isValid(roadmap_id)
        ? new mongoose.Types.ObjectId(roadmap_id)
        : null;
    const validContentId =
      typeof content_id === "string" && mongoose.Types.ObjectId.isValid(content_id)
        ? new mongoose.Types.ObjectId(content_id)
        : null;

    const attempt = await ExamAttempt.create({
      user_id: new mongoose.Types.ObjectId(user.id),
      topic_id: topic._id,
      roadmap_id: validRoadmapId,
      roadmap_content_id: validContentId,
      practice_title: `Ôn tập: ${topic.topic_name}`,
      attempt_type: "practice",
      room_id: null,
      exam_id: null,
      status: "in_progress",
      start_time: new Date(),
      score: 0,
      total_correct: 0,
      total_wrong: 0,
      duration_seconds: 0,
      answers: sampledQuestions.map((q) => ({
        question_id: q._id,
        selected_option_id: null,
        is_correct: null,
      })),
    });

    return NextResponse.json({
      success: true,
      attempt_id: String(attempt._id),
      topic: {
        _id: String(topic._id),
        topic_name: topic.topic_name,
        level: topic.level,
      },
      total_questions: sampledQuestions.length,
      questions: sampledQuestions.map((q) => ({
        _id: String(q._id),
        content: q.content,
        difficulty_level: q.difficulty_level,
        options: (q.options || []).map((opt: { _id: unknown; option_label: string; content: string }) => ({
          _id: String(opt._id),
          option_label: opt.option_label,
          content: opt.content,
        })),
      })),
    });
  } catch (error) {
    console.error("Lỗi khi khởi tạo phiên tự luyện:", error);
    return NextResponse.json(
      { success: false, message: "Không thể khởi tạo phiên tự luyện" },
      { status: 500 }
    );
  }
}
