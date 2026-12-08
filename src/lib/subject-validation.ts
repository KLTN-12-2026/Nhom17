import mongoose from "mongoose";
import { Subject, Topic } from "@/models";

/**
 * Kiểm tra định dạng ObjectId và sự tồn tại thực tế của Subject trong MongoDB.
 */
export async function validateSubjectExists(
  subjectId: string,
  label = "Môn học",
): Promise<string | null> {
  const trimmed = subjectId.trim();
  if (!mongoose.Types.ObjectId.isValid(trimmed)) {
    return `ID ${label.toLowerCase()} không hợp lệ.`;
  }

  const exists = await Subject.exists({ _id: trimmed });
  if (!exists) {
    return `${label} không tồn tại trong hệ thống.`;
  }

  return null;
}

/**
 * Kiểm tra danh sách ID môn học (hợp lệ và đều tồn tại trong MongoDB).
 */
export async function validateSubjectIdsExist(
  subjectIds: string[],
): Promise<string | null> {
  const uniqueIds = Array.from(
    new Set(subjectIds.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniqueIds.length === 0) return null;

  for (const id of uniqueIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return "Một hoặc nhiều ID môn học không hợp lệ.";
    }
  }

  const foundCount = await Subject.countDocuments({
    _id: { $in: uniqueIds },
  });
  if (foundCount !== uniqueIds.length) {
    return "Một hoặc nhiều môn học đã chọn không tồn tại trong hệ thống.";
  }

  return null;
}

/**
 * Kiểm tra chuyên đề (Topic) tồn tại và môn học (Subject) cha của nó vẫn tồn tại.
 */
export async function validateTopicAndSubjectExists(
  topicId: string,
): Promise<string | null> {
  const trimmed = topicId.trim();
  if (!mongoose.Types.ObjectId.isValid(trimmed)) {
    return "ID chuyên đề không hợp lệ.";
  }

  const topic = await Topic.findById(trimmed).select("subject_id").lean();
  if (!topic) {
    return "Chuyên đề đã chọn không tồn tại trong hệ thống.";
  }

  const subjectExists = await Subject.exists({ _id: topic.subject_id });
  if (!subjectExists) {
    return "Môn học của chuyên đề này không còn tồn tại trong hệ thống.";
  }

  return null;
}
