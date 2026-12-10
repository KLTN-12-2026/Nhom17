import { connectDB } from "@/lib/db";
import { Question, Topic, Subject } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  assertInstructorCanAccessSubjects,
  assertInstructorCanAccessTopic,
  getAllowedTopicIdsForInstructor,
} from "@/lib/specialization-guard";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { resolveRoadmapQuestionSource } from "@/lib/roadmap-question-source";

const optionSchema = z.object({
  option_label: z.string().trim().min(1).max(5),
  content: z.string().trim().min(1, "Nội dung đáp án không được để trống"),
  is_correct: z.boolean(),
});

const createQuestionSchema = z.object({
  topic_id: z.string().min(1, "Vui lòng chọn chủ đề"),
  content: z.string().trim().min(5, "Nội dung câu hỏi phải có ít nhất 5 ký tự"),
  difficulty_level: z.enum(["easy", "medium", "hard"]).default("medium"),
  status: z.enum(["public", "private"]).default("public"),
  is_ai_generated: z.boolean().default(false),
  access_scope: z.enum(["public", "roadmap_only"]).default("public"),
  source_roadmap_id: z.string().optional(),
  explanation: z.string().trim().optional().default(""),
  options: z.array(optionSchema).length(4, "Mỗi câu hỏi bắt buộc phải có đúng 4 phương án lựa chọn (A, B, C, D)"),
});

/**
 * GET /api/instructor/questions
 * Lấy danh sách câu hỏi kèm bộ lọc (chủ đề, môn học, độ khó, tìm kiếm từ khóa)
 */
export async function GET(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse || !user) return errorResponse;

  await connectDB();

  const { searchParams } = new URL(request.url);
  const topicId = searchParams.get("topic_id");
  const subjectId = searchParams.get("subject_id");
  const difficulty = searchParams.get("difficulty");
  const status = searchParams.get("status");
  const isAi = searchParams.get("is_ai_generated");
  const authorId = searchParams.get("author_id")?.trim();
  const accessScope = searchParams.get("access_scope");
  const search = searchParams.get("search") || searchParams.get("q");

  // Xây dựng query filter
  const filter: Record<string, unknown> = {};

  if (authorId && mongoose.Types.ObjectId.isValid(authorId)) {
    filter.created_by = new mongoose.Types.ObjectId(authorId);
  }

  if (difficulty && ["easy", "medium", "hard"].includes(difficulty)) {
    filter.difficulty_level = difficulty;
  }

  if (status === "private") {
    filter.status = "private";
  } else if (status === "public") {
    filter.status = { $ne: "private" };
  }

  if (isAi !== null && isAi !== undefined && isAi !== "") {
    filter.is_ai_generated = isAi === "true";
  }

  if (accessScope === "public") {
    filter.access_scope = { $ne: "roadmap_only" };
  } else if (accessScope === "roadmap_only") {
    filter.access_scope = "roadmap_only";
  }

  if (topicId) {
    const specError = await assertInstructorCanAccessTopic(user, topicId);
    if (specError) return specError;

    // Bao gồm cả các câu hỏi thuộc nhánh chuyên đề con của topicId (nếu topicId là Chương / chủ đề cha)
    const rootTopic = await Topic.findById(topicId).select("_id subject_id").lean();
    if (rootTopic) {
      const subjectTopics = await Topic.find({ subject_id: rootTopic.subject_id })
        .select("_id parent_id")
        .lean();
      const childrenMap = new Map<string, string[]>();
      for (const t of subjectTopics) {
        if (t.parent_id) {
          const pId = String(t.parent_id);
          if (!childrenMap.has(pId)) childrenMap.set(pId, []);
          childrenMap.get(pId)!.push(String(t._id));
        }
      }
      const branchIds: string[] = [String(topicId)];
      const queue: string[] = [String(topicId)];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        const kids = childrenMap.get(curr) || [];
        for (const k of kids) {
          branchIds.push(k);
          queue.push(k);
        }
      }
      filter.topic_id = { $in: branchIds };
    } else {
      filter.topic_id = topicId;
    }
  } else if (subjectId) {
    const specError = await assertInstructorCanAccessSubjects(user, [subjectId]);
    if (specError) return specError;

    // Nếu lọc theo môn học, tìm tất cả topic thuộc môn học đó
    const topics = await Topic.find({ subject_id: subjectId }).select("_id").lean();
    const topicIds = topics.map((t) => t._id);
    filter.topic_id = { $in: topicIds };
  } else if (user.role === "instructor") {
    const allowedTopicIds = await getAllowedTopicIdsForInstructor(user);
    if (allowedTopicIds && allowedTopicIds.length === 0) {
      return NextResponse.json({
        success: true,
        total: 0,
        questions: [],
      });
    }
    if (allowedTopicIds) {
      filter.topic_id = { $in: allowedTopicIds };
    }
  }

  if (search && search.trim()) {
    const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.content = { $regex: escapedSearch, $options: "i" };
  }

  const questions = await Question.find(filter)
    .populate({
      path: "topic_id",
      select: "topic_name subject_id level",
      populate: {
        path: "subject_id",
        select: "subject_name",
        model: Subject,
      },
      model: Topic,
    })
    .populate("created_by", "name email")
    .sort({ createdAt: -1 })
    .lean();

  return NextResponse.json({
    success: true,
    total: questions.length,
    questions,
  });
}

/**
 * POST /api/instructor/questions
 * Thêm một câu hỏi trắc nghiệm mới vào ngân hàng câu hỏi
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await request.json();
    const validatedData = createQuestionSchema.parse(body);

    // Kiểm tra xem có ít nhất 1 đáp án đúng không
    const hasCorrectOption = validatedData.options.some((opt) => opt.is_correct);
    if (!hasCorrectOption) {
      return NextResponse.json(
        { success: false, message: "Phải có ít nhất một phương án là đáp án đúng" },
        { status: 400 }
      );
    }

    await connectDB();

    const specError = await assertInstructorCanAccessTopic(
      user,
      validatedData.topic_id,
      { mode: "write" },
    );
    if (specError) return specError;

    const source = validatedData.access_scope === "roadmap_only"
      ? await resolveRoadmapQuestionSource(user, validatedData.source_roadmap_id, [validatedData.topic_id])
      : null;
    if (source?.error) return source.error;
    const newQuestion = await Question.create({
      ...validatedData,
      source_roadmap_id: source?.sourceId ?? null,
      created_by: user?.id,
    });

    await newQuestion.populate("created_by", "name email");

    return NextResponse.json(
      {
        success: true,
        message: "Tạo câu hỏi thành công!",
        question: newQuestion,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, message: error.issues[0]?.message ?? "Dữ liệu câu hỏi không hợp lệ" },
        { status: 400 }
      );
    }

    console.error("Lỗi tạo câu hỏi:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi hệ thống khi lưu câu hỏi" },
      { status: 500 }
    );
  }
}
