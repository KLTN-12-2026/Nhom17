import { access } from "node:fs/promises";
import path from "node:path";
import { Exam, ExamAttempt, LearningProgress, Order, Question, StudyMaterial, Topic } from "@/models";
import { getReadableStudyMaterials } from "@/lib/study-material-access";
import { canAttachRoadmapUpload, getRoadmapMaterialFilename } from "@/lib/roadmap-files";
import { getRoadmapStages } from "@/lib/roadmaps";
import type { AuthenticatedUser } from "@/lib/auth-guards";
import type { IRoadmap } from "@/models/Roadmap";
import type { IExamQuestion } from "@/models/Exam";
import { Types } from "mongoose";
import { expandTopicDescendants } from "@/lib/question-access";

type ChapterRoadmap = Pick<IRoadmap, "stages" | "contents" | "chapter_unlocking" | "price"> & {
  _id: Types.ObjectId;
};

export const CHAPTER_LOCKED_MESSAGE = "Bạn cần hoàn thành chương trước để mở nội dung này.";

export function chapterQuestionFilter(roadmapId: Types.ObjectId | string) {
  return {
    status: { $ne: "private" },
    $or: [
      { access_scope: { $ne: "roadmap_only" } },
      { access_scope: "roadmap_only", source_roadmap_id: roadmapId },
    ],
  };
}

export function chapterConfigurationKey(roadmap: Pick<IRoadmap, "stages" | "contents">) {
  return JSON.stringify(getRoadmapStages(roadmap).map((stage) => [
    String(stage._id), stage.pass_score ?? 7,
    stage.contents.map((content) => [
      String(content._id), content.content_type, content.required !== false,
      String(content.exam_id ?? ""), String(content.topic_id ?? ""),
      String(content.study_material_id ?? ""), content.resource_url || "",
    ]),
  ]));
}

export async function validateChapterPublication(
  roadmap: Pick<IRoadmap, "stages" | "contents" | "subject_id"> & { _id: Types.ObjectId },
  user: AuthenticatedUser,
) {
  const stages = getRoadmapStages(roadmap);
  const subjectTopics = await Topic.find({ subject_id: roadmap.subject_id }).select("_id parent_id is_locked").lean();
  const ids = new Set<string>();
  for (const stage of stages) {
    const chapter = `Chương «${stage.stage_title}»`;
    const exams = stage.contents.filter((item) => item.content_type === "exam");
    if (exams.length !== 1) return `${chapter} cần đúng một bài test cuối chương.`;
    if (stage.contents.at(-1)?.content_type !== "exam") return `${chapter} cần đặt bài test ở cuối danh sách.`;
    if (!stage.contents.some((item) => item.content_type !== "exam" && item.required !== false)) {
      return `${chapter} cần ít nhất một mục học bắt buộc.`;
    }
    if (!(Number(stage.pass_score ?? 7) > 0 && Number(stage.pass_score ?? 7) <= 10)) {
      return `${chapter} có ngưỡng đạt không hợp lệ.`;
    }
    for (const id of [stage._id, ...stage.contents.map((item) => item._id)]) {
      if (!id || ids.has(String(id))) return `${chapter} có ID chương hoặc nội dung bị trùng.`;
      ids.add(String(id));
    }

    const exam = await Exam.findById(exams[0].exam_id).select("title questions").lean();
    const questions: IExamQuestion[] = exam?.questions || [];
    if (!exam || questions.length === 0) {
      return `${chapter} có bài test chưa có câu hỏi hợp lệ.`;
    }
    const questionIds = [...new Set(questions.map((item) => String(item.question_id)))].filter((id) => Types.ObjectId.isValid(id));
    const sourceQuestions = await Question.find({ _id: { $in: questionIds } })
      .select("status access_scope source_roadmap_id").lean();
    const sourceById = new Map(sourceQuestions.map((item) => [String(item._id), item]));
    const positionById = new Map<string, number>();
    for (const [index, item] of questions.entries()) {
      const id = String(item.question_id);
      const position = index + 1;
      const label = `${chapter}, đề «${exam.title}», câu ${position}`;
      const previousPosition = positionById.get(id);
      if (previousPosition !== undefined) return `${label} trùng với câu ${previousPosition} trong cùng đề.`;
      positionById.set(id, position);

      const source = sourceById.get(id);
      if (!source) return `${label} không tìm thấy câu gốc trong ngân hàng. Hãy gỡ câu này khỏi đề và chọn lại từ ngân hàng.`;
      if (source.status === "private") return `${label} đang ở trạng thái Riêng tư (Chỉ tạo đề). Hãy chọn câu khác hoặc chuyển câu này sang Công khai (Cho tự luyện).`;
      if (source.access_scope === "roadmap_only" && String(source.source_roadmap_id ?? "") !== String(roadmap._id)) {
        return source.source_roadmap_id
          ? `${label} thuộc lộ trình khác. Hãy chọn câu công khai hoặc câu độc quyền của lộ trình này.`
          : `${label} là câu Độc quyền lộ trình chưa gắn Lộ trình nguồn.`;
      }
      if (!item.question_snapshot?.options?.length) {
        return `${label} chưa có đáp án hợp lệ trong đề. Hãy kiểm tra câu hỏi và lưu lại đề.`;
      }
    }

    for (const lesson of stage.contents.filter((item) => item.content_type === "lesson")) {
      if (lesson.study_material_id) {
        const material = await StudyMaterial.findOne({
          _id: lesson.study_material_id, subject_id: roadmap.subject_id,
        }).lean();
        if (!material || !(await getReadableStudyMaterials(user, [material])).length ||
            !(await getReadableStudyMaterials({ id: user.id, role: "student" }, [material])).length) {
          return `${chapter} có tài liệu không thuộc môn hoặc ngoài quyền quản lý.`;
        }
      } else if (lesson.resource_url) {
        const filename = getRoadmapMaterialFilename(lesson.resource_url);
        if (!filename) return `${chapter} cần chọn tài liệu trong kho hoặc tải tệp riêng lên.`;
        if (!canAttachRoadmapUpload(lesson.resource_url, user)) {
          return `${chapter} có tệp riêng chưa được tải lên bằng tài khoản của bạn.`;
        }
        try {
          await access(path.join(process.cwd(), "uploads", "roadmaps", filename));
        } catch {
          return `${chapter} có tệp riêng cần tải lại vào kho lộ trình.`;
        }
      } else {
        return `${chapter} có bài học chưa gắn tài liệu.`;
      }
    }
    for (const practice of stage.contents.filter((item) => item.content_type === "practice" && item.required !== false)) {
      const topic = subjectTopics.find((item) => String(item._id) === String(practice.topic_id));
      const branch = topic && expandTopicDescendants([String(topic._id)], subjectTopics);
      if (!topic || topic.is_locked || !branch || !await Question.exists({
        topic_id: { $in: [...branch] }, ...chapterQuestionFilter(roadmap._id),
      })) return `${chapter} có bài tự luyện bắt buộc chưa có câu hỏi khả dụng.`;
    }
  }
  return null;
}

export async function getChapterProgress(
  roadmap: ChapterRoadmap,
  userId: string | Types.ObjectId,
  completed?: Types.ObjectId[],
) {
  const [progress, passedTests] = await Promise.all([
    completed === undefined
      ? LearningProgress.findOne({ roadmap_id: roadmap._id, user_id: userId }).select("completed_content_ids").lean()
      : null,
    ExamAttempt.find({
      roadmap_id: roadmap._id, user_id: userId, attempt_type: "official",
      status: "submitted", roadmap_passed: true,
    }).select("roadmap_stage_id roadmap_content_id").lean(),
  ]);
  const completedIds = new Set((completed ?? progress?.completed_content_ids ?? []).map(String));
  const passed = new Set(passedTests.map((test) => `${test.roadmap_stage_id}:${test.roadmap_content_id}`));
  const byContent = new Map<string, { stageId: Types.ObjectId | undefined; locked: boolean; passScore: number }>();
  let locked = false;
  let total = 0;
  let done = 0;
  const stages = getRoadmapStages(roadmap).map((stage) => {
    const required = stage.contents.filter((item) => item.content_type === "exam" || item.required !== false);
    const stageLocked = locked;
    for (const item of stage.contents) {
      const id = String(item._id);
      byContent.set(id, { stageId: stage._id, locked: stageLocked, passScore: stage.pass_score ?? 7 });
      if (item.content_type === "exam") {
        completedIds.delete(id);
        if (passed.has(`${stage._id}:${item._id}`)) completedIds.add(id);
      }
    }
    const stageDone = stageLocked ? 0 : required.filter((item) => completedIds.has(String(item._id))).length;
    const stageCompleted = !stageLocked && required.length > 0 && stageDone === required.length;
    total += required.length;
    done += stageDone;
    locked = !stageCompleted;
    return { stage, locked: stageLocked, completed: stageCompleted };
  });
  return { stages, byContent, completedIds, total, done, percentage: total ? Math.round(done * 100 / total) : 0 };
}

export async function getChapterItemAccess(roadmap: ChapterRoadmap, userId: string | Types.ObjectId, contentId: string) {
  const scope = { roadmap_id: roadmap._id, user_id: userId };
  const [progress, paid] = await Promise.all([
    LearningProgress.findOne(scope).select("completed_content_ids").lean(),
    roadmap.price > 0 ? Order.exists({ ...scope, status: "completed" }) : null,
  ]);
  if (roadmap.price > 0 ? !paid : !progress) {
    return { status: 403, message: "Bạn cần tham gia hoặc mua lộ trình trước." } as const;
  }
  const states = await getChapterProgress(roadmap, userId, progress?.completed_content_ids ?? []);
  const state = states.byContent.get(contentId);
  if (!state) return { status: 404, message: "Không tìm thấy nội dung trong chương." } as const;
  if (state.locked) return { status: 403, message: CHAPTER_LOCKED_MESSAGE } as const;
  return { state } as const;
}

export async function recordChapterProgress(roadmap: ChapterRoadmap, userId: string | Types.ObjectId, contentId?: Types.ObjectId) {
  const scope = { roadmap_id: roadmap._id, user_id: userId };
  if (contentId) {
    await LearningProgress.updateOne(scope, { $addToSet: { completed_content_ids: contentId } }, { upsert: true });
  }
  const progress = await getChapterProgress(roadmap, userId);
  await LearningProgress.updateOne(scope, {
    $max: { completion_percentage: progress.percentage },
    $set: { last_activity_at: new Date() },
  }, { upsert: true });
  return progress;
}
