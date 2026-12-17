import { connectDB } from "@/lib/db";
import { Subject, Topic, Question } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { getApprovedSubjectIdsForUser } from "@/lib/specialization-guard";
import { NextResponse } from "next/server";

/**
 * GET /api/instructor/subjects
 * Lấy danh sách các môn học và chủ đề kèm số lượng câu hỏi (Giáo viên chỉ thấy các môn đã được phê duyệt chuyên môn)
 */
export async function GET() {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse || !user) return errorResponse;

  await connectDB();

  const approved = await getApprovedSubjectIdsForUser(user);
  if (approved && approved.ids.length === 0) {
    return NextResponse.json({
      success: true,
      subjects: [],
      topics: [],
    });
  }

  const subjectFilter = approved ? { _id: { $in: approved.ids } } : {};
  const topicFilter = approved ? { subject_id: { $in: approved.ids } } : {};

  const subjects = await Subject.find(subjectFilter)
    .populate("created_by", "name email")
    .sort({ subject_name: 1 })
    .lean();
  const topics = await Topic.find(topicFilter)
    .populate("created_by", "name email")
    .sort({ level: 1, topic_name: 1 })
    .lean();

  // Đếm số lượng câu hỏi theo từng topic_id
  const questionCounts = await Question.aggregate([
    {
      $group: {
        _id: "$topic_id",
        total: { $sum: 1 },
        easy: { $sum: { $cond: [{ $eq: ["$difficulty_level", "easy"] }, 1, 0] } },
        medium: { $sum: { $cond: [{ $eq: ["$difficulty_level", "medium"] }, 1, 0] } },
        hard: { $sum: { $cond: [{ $eq: ["$difficulty_level", "hard"] }, 1, 0] } },
        aiCount: { $sum: { $cond: [{ $eq: ["$is_ai_generated", true] }, 1, 0] } },
        publicCount: { $sum: { $cond: [{ $ne: ["$status", "private"] }, 1, 0] } },
        privateCount: { $sum: { $cond: [{ $eq: ["$status", "private"] }, 1, 0] } },
      },
    },
  ]);

  const countMap = new Map<
    string,
    {
      total: number;
      easy: number;
      medium: number;
      hard: number;
      aiCount: number;
      publicCount: number;
      privateCount: number;
    }
  >();
  questionCounts.forEach((c) => {
    if (c._id) {
      countMap.set(String(c._id), {
        total: c.total || 0,
        easy: c.easy || 0,
        medium: c.medium || 0,
        hard: c.hard || 0,
        aiCount: c.aiCount || 0,
        publicCount: c.publicCount || 0,
        privateCount: c.privateCount || 0,
      });
    }
  });

  // Gắn counts vào topics
  const topicsWithCounts = topics.map((t) => {
    const c = countMap.get(String(t._id)) || {
      total: 0,
      easy: 0,
      medium: 0,
      hard: 0,
      aiCount: 0,
      publicCount: 0,
      privateCount: 0,
    };
    return {
      ...t,
      parent_id: t.parent_id ? String(t.parent_id) : null,
      is_locked: Boolean(t.is_locked),
      questionCount: c.total,
      stats: c,
    };
  });

  // Gắn counts vào subjects
  const subjectsWithCounts = subjects.map((s) => {
    const subTopics = topicsWithCounts.filter((t) => String(t.subject_id) === String(s._id));
    const totalQ = subTopics.reduce((sum, t) => sum + (t.questionCount || 0), 0);
    const totalAiQ = subTopics.reduce((sum, t) => sum + (t.stats?.aiCount || 0), 0);
    return {
      ...s,
      is_locked: Boolean(s.is_locked),
      topicCount: subTopics.length,
      questionCount: totalQ,
      aiQuestionCount: totalAiQ,
    };
  });

  return NextResponse.json({
    success: true,
    subjects: subjectsWithCounts,
    topics: topicsWithCounts,
  });
}

/**
 * POST /api/instructor/subjects
 * Chỉ Quản trị viên (Admin) được tạo môn học mới
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse) return errorResponse;

  if (user?.role !== "admin") {
    return NextResponse.json(
      {
        success: false,
        message:
          "Chỉ Quản trị viên mới có quyền tạo môn học mới. Giáo viên vui lòng đăng ký chuyên môn trong Hồ sơ cá nhân.",
      },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { subject_name, description } = body;

    if (!subject_name || typeof subject_name !== "string" || !subject_name.trim()) {
      return NextResponse.json(
        { success: false, message: "Tên môn học không được để trống" },
        { status: 400 }
      );
    }

    await connectDB();

    const trimmedName = subject_name.trim();
    const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // Kiểm tra trùng tên môn
    const existing = await Subject.findOne({
      subject_name: { $regex: new RegExp(`^${escapedName}$`, "i") },
    });
    if (existing) {
      return NextResponse.json(
        { success: false, message: "Môn học này đã tồn tại trong hệ thống" },
        { status: 400 }
      );
    }

    const newSubject = await Subject.create({
      subject_name: subject_name.trim(),
      description: description?.trim() || "",
      created_by: user?.id,
    });

    return NextResponse.json({
      success: true,
      message: "Tạo môn học mới thành công!",
      subject: newSubject,
    });
  } catch (error) {
    console.error("Lỗi khi tạo môn học:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi hệ thống khi tạo môn học" },
      { status: 500 }
    );
  }
}
