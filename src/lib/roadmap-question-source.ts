import mongoose from "mongoose";
import { NextResponse } from "next/server";
import type { AuthenticatedUser } from "@/lib/auth-guards";
import { Question, Roadmap, Topic } from "@/models";
import type { Types } from "mongoose";

export function hasBoundRoadmapQuestions(questionIds: Types.ObjectId[]) {
  return Question.exists({
    _id: { $in: questionIds }, access_scope: "roadmap_only", source_roadmap_id: { $type: "objectId" },
  });
}

export async function getBoundRoadmapIds(questionIds: Types.ObjectId[]): Promise<string[]> {
  if (!questionIds.length) return [];
  const rows = await Question.find({
    _id: { $in: questionIds },
    access_scope: "roadmap_only",
    source_roadmap_id: { $type: "objectId" },
  })
    .select("source_roadmap_id")
    .lean();

  return [
    ...new Set(
      rows
        .map((row) => (row.source_roadmap_id ? String(row.source_roadmap_id) : ""))
        .filter((id) => mongoose.Types.ObjectId.isValid(id)),
    ),
  ];
}

export async function resolveRoadmapQuestionSource(user: AuthenticatedUser, source: unknown, topicIds: string[]) {
  if (
    source === null ||
    source === undefined ||
    (typeof source === "string" && !source.trim())
  ) {
    return { sourceId: null } as const;
  }
  if (typeof source !== "string" || !mongoose.Types.ObjectId.isValid(source)) {
    return { error: NextResponse.json({ success: false, message: "Hãy chọn lộ trình nguồn hợp lệ cho câu hỏi độc quyền." }, { status: 400 }) } as const;
  }
  const roadmap = await Roadmap.findOne({
    _id: source,
    ...(user.role === "admin" ? {} : { teacher_id: user.id }),
  }).select("subject_id").lean();
  if (!roadmap) return { error: NextResponse.json({ success: false, message: "Bạn không có quyền quản lý lộ trình nguồn." }, { status: 403 }) } as const;

  const uniqueTopics = [...new Set(topicIds)];
  if (uniqueTopics.some((id) => !mongoose.Types.ObjectId.isValid(id)) ||
      await Topic.countDocuments({ _id: { $in: uniqueTopics }, subject_id: roadmap.subject_id, is_locked: { $ne: true } }) !== uniqueTopics.length) {
    return { error: NextResponse.json({ success: false, message: "Chuyên đề phải đang mở và thuộc môn của lộ trình nguồn." }, { status: 400 }) } as const;
  }
  return { sourceId: roadmap._id } as const;
}
