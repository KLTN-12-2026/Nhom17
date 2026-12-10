import mongoose from "mongoose";
import { z } from "zod";
import type { AuthenticatedUser } from "@/lib/auth-guards";
import {
  getApprovedSubjectIdsForUser,
  NO_SPECIALIZATION_MESSAGE,
} from "@/lib/specialization-guard";
import { Exam, Subject, Topic } from "@/models";
import type { IRoadmapContent, IRoadmapStage } from "@/models/Roadmap";

const objectIdSchema = z.string().refine(mongoose.Types.ObjectId.isValid, {
  message: "ID tài liệu không hợp lệ",
});

const contentSchema = z
  .object({
    _id: objectIdSchema.optional(),
    content_type: z.enum(["exam", "practice", "lesson"]),
    title: z.string().trim().min(1, "Tên nội dung không được để trống").max(200),
    order: z.coerce.number().int().min(1),
    exam_id: objectIdSchema.nullish().transform((value) => value ?? undefined),
    topic_id: objectIdSchema.nullish().transform((value) => value ?? undefined),
    study_material_id: objectIdSchema.nullish().transform((value) => value ?? undefined),
    required: z.boolean().default(true),
    file_name: z.string().trim().max(255).optional().default(""),
    resource_url: z
      .string()
      .trim()
      .max(2048)
      .refine(
        (value) => !value || value.startsWith("/") || /^https?:\/\//i.test(value),
        "Đường dẫn tài liệu phải là URL http(s) hoặc đường dẫn nội bộ",
      )
      .optional()
      .default(""),
  })
  .superRefine((content, context) => {
    if (content.content_type === "exam" && !content.exam_id) {
      context.addIssue({
        code: "custom",
        message: "Vui lòng chọn đề thi cho nội dung này",
        path: ["exam_id"],
      });
    }
    if (content.content_type === "practice" && !content.topic_id) {
      context.addIssue({
        code: "custom",
        message: "Vui lòng chọn chuyên đề tự luyện",
        path: ["topic_id"],
      });
    }
    if (
      content.content_type === "lesson" &&
      !content.topic_id &&
      !content.study_material_id &&
      !content.resource_url
    ) {
      context.addIssue({
        code: "custom",
        message: "Vui lòng chọn bài học hoặc thêm đường dẫn tài liệu",
        path: ["topic_id"],
      });
    }
  });

const stageSchema = z.object({
  _id: objectIdSchema.optional(),
  stage_title: z.string().trim().min(1, "Tên giai đoạn không được để trống").max(150),
  order: z.coerce.number().int().min(1),
  description: z.string().trim().max(2000).optional().default(""),
  pass_score: z.number().min(0.1).max(10).default(7),
  contents: z.array(contentSchema).default([]),
});

const roadmapInputBaseSchema = z.object({
  subject_id: objectIdSchema,
  title: z.string().trim().min(3, "Tên lộ trình phải có ít nhất 3 ký tự").max(200),
  description: z.string().trim().max(5000).optional().default(""),
  price: z.coerce.number().min(0, "Giá lộ trình không thể âm").max(1_000_000_000),
  cover_image: z
    .string()
    .trim()
    .max(2048)
    .refine(
      (value) =>
        !value ||
        ((value.startsWith("/") || /^https?:\/\//i.test(value)) &&
          !/["'();<>]/.test(value)),
      "Ảnh bìa phải là URL http(s) hoặc đường dẫn nội bộ hợp lệ",
    )
    .optional()
    .default(""),
  is_published: z.boolean().optional().default(false),
  chapter_unlocking: z.boolean().optional(),
  contents: z.array(contentSchema).optional(),
  stages: z.array(stageSchema).optional(),
});

export const roadmapInputSchema = roadmapInputBaseSchema.transform(
  ({ stages = [], contents, ...roadmap }) => {
    const orderedStages =
      stages.length > 0
        ? [...stages]
            .sort((left, right) => left.order - right.order)
            .map((stage, stageIdx) => ({
              ...stage,
              order: stageIdx + 1,
              contents: [...stage.contents]
                .sort((left, right) => left.order - right.order)
                .map((content, contentIdx) => ({
                  ...content,
                  order: contentIdx + 1,
                })),
            }))
        : contents && contents.length > 0
          ? [
              {
                stage_title: "Giai đoạn 1: Nội dung chính",
                order: 1,
                description: "",
                pass_score: 7,
                contents: [...contents]
                  .sort((left, right) => left.order - right.order)
                  .map((content, idx) => ({ ...content, order: idx + 1 })),
              },
            ]
          : [];

    const normalizedStages = orderedStages.map((stage) => ({
      ...stage,
      _id: ("_id" in stage ? stage._id : undefined) ?? new mongoose.Types.ObjectId().toHexString(),
      contents: stage.contents.map((content) => ({
        ...content,
        _id: content._id ?? new mongoose.Types.ObjectId().toHexString(),
      })),
    }));

    const flattenedContents =
      normalizedStages.length > 0
        ? normalizedStages
            .flatMap((stage) => stage.contents.map((content) => ({ ...content })))
            .map((content, index) => ({ ...content, order: index + 1 }))
        : (contents ?? [])
            .sort((left, right) => left.order - right.order)
            .map((content, index) => ({ ...content, order: index + 1 }));

    return {
      ...roadmap,
      stages: normalizedStages,
      contents: flattenedContents,
    };
  },
);

export type RoadmapInput = z.infer<typeof roadmapInputSchema>;

export function getRoadmapStages(roadmap: {
  contents?: IRoadmapContent[];
  stages?: IRoadmapStage[];
}): IRoadmapStage[] {
  if (roadmap.stages?.length) {
    return [...roadmap.stages]
      .sort((left, right) => left.order - right.order)
      .map((stage) => ({
        ...stage,
        contents: [...(stage.contents || [])].sort(
          (left, right) => left.order - right.order,
        ),
      }));
  }

  if (roadmap.contents?.length) {
    const sorted = [...roadmap.contents].sort(
      (left, right) => left.order - right.order,
    );
    return [
      {
        stage_title: "Giai đoạn 1: Nội dung chính",
        order: 1,
        description: "",
        contents: sorted,
      },
    ];
  }

  return [];
}

export function getRoadmapContents(roadmap: {
  contents?: IRoadmapContent[];
  stages?: IRoadmapStage[];
}) {
  if (roadmap.stages?.length) {
    return [...roadmap.stages]
      .sort((left, right) => left.order - right.order)
      .flatMap((stage) =>
        [...(stage.contents || [])]
          .sort((left, right) => left.order - right.order)
          .map((content) => ({ ...content })),
      )
      .map((content, index) => ({ ...content, order: index + 1 }));
  }

  if (roadmap.contents?.length) {
    return [...roadmap.contents].sort((left, right) => left.order - right.order);
  }

  return [];
}

export function getCompletableRoadmapContents(contents: IRoadmapContent[]) {
  return contents.filter((content) => content.content_type !== "lesson");
}

export function toRoadmapContents(contents: RoadmapInput["contents"]) {
  return contents.map((content) => ({
    ...(content._id ? { _id: new mongoose.Types.ObjectId(content._id) } : {}),
    content_type: content.content_type,
    title: content.title,
    order: content.order,
    exam_id: content.exam_id
      ? new mongoose.Types.ObjectId(content.exam_id)
      : null,
    topic_id: content.topic_id
      ? new mongoose.Types.ObjectId(content.topic_id)
      : null,
    study_material_id: content.study_material_id ? new mongoose.Types.ObjectId(content.study_material_id) : null,
    required: content.required,
    resource_url: content.resource_url,
    file_name: content.file_name,
  }));
}

export function toRoadmapStages(stages: RoadmapInput["stages"]) {
  return stages.map((stage) => ({
    ...(stage._id ? { _id: new mongoose.Types.ObjectId(stage._id) } : {}),
    stage_title: stage.stage_title,
    order: stage.order,
    description: stage.description || "",
    pass_score: stage.pass_score,
    contents: toRoadmapContents(stage.contents),
  }));
}

export async function validateRoadmapReferences(
  contents: RoadmapInput["contents"],
  user: AuthenticatedUser,
  requirePublishable: boolean,
  subjectId: string,
  stageCount?: number,
): Promise<string | null> {
  const subjectExists = await Subject.exists({ _id: subjectId });
  if (!subjectExists) {
    return "Môn học của lộ trình không còn tồn tại.";
  }

  if (user.role !== "admin") {
    const approved = await getApprovedSubjectIdsForUser(user);
    if (!approved || !approved.idSet.has(String(subjectId))) {
      return NO_SPECIALIZATION_MESSAGE;
    }
  }

  if (requirePublishable && stageCount !== undefined && stageCount === 0) {
    return "Lộ trình cần có ít nhất một giai đoạn trước khi xuất bản.";
  }

  if (requirePublishable && contents.length === 0) {
    return "Lộ trình cần có ít nhất một nội dung bài học hoặc đề thi trước khi xuất bản.";
  }

  const examIds = [
    ...new Set(
      contents
        .filter((content) => content.content_type === "exam")
        .map((content) => content.exam_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const topicIds = [
    ...new Set(
      contents
        .filter(
          (content) =>
            content.content_type === "practice" ||
            content.content_type === "lesson",
        )
        .map((content) => content.topic_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  if (examIds.length > 0) {
    const examFilter: Record<string, unknown> = {
      _id: { $in: examIds },
      $or: [{ subject_id: subjectId }, { subject_ids: subjectId }],
    };
    if (user.role !== "admin") {
      examFilter.created_by = user.id;
    }
    if (requirePublishable) {
      examFilter.is_published = true;
    }
    const availableExams = await Exam.find(examFilter).select("_id").lean();
    if (availableExams.length !== examIds.length) {
      return requirePublishable
        ? "Mỗi đề thi trong lộ trình phải tồn tại, thuộc quyền quản lý của bạn và đã được xuất bản."
        : "Một hoặc nhiều đề thi không tồn tại hoặc bạn không có quyền sử dụng.";
    }
  }

  if (topicIds.length > 0) {
    const availableTopics = await Topic.countDocuments({
      _id: { $in: topicIds },
      subject_id: subjectId,
    });
    if (availableTopics !== topicIds.length) {
      return "Bài học hoặc chuyên đề trong lộ trình phải thuộc môn học đã chọn.";
    }
  }

  return null;
}
