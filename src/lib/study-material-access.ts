import type { AuthenticatedUser } from "@/lib/auth-guards";
import { getApprovedSubjectIdsForUser } from "@/lib/specialization-guard";
import { Subject } from "@/models/Subject";
import { Topic, type ITopic } from "@/models/Topic";
import type { Types } from "mongoose";

interface StudyMaterialReference {
  subject_id: Types.ObjectId;
  topic_id?: Types.ObjectId | null;
}

type StudyMaterialTopic = Pick<ITopic, "_id" | "subject_id" | "topic_name" | "parent_id" | "is_locked">;

async function loadMaterialTopics(topicIds: string[], includeParents: boolean) {
  const topicsById = new Map<string, StudyMaterialTopic>();
  const requested = new Set<string>();
  let pending = topicIds;

  while (pending.length > 0) {
    for (const id of pending) requested.add(id);
    const topics = await Topic.find({ _id: { $in: pending } })
      .select("topic_name subject_id parent_id is_locked")
      .lean<StudyMaterialTopic[]>();

    for (const topic of topics) topicsById.set(String(topic._id), topic);
    if (!includeParents) break;

    const parents = topics.flatMap(({ parent_id }) => parent_id ? [String(parent_id)] : []);
    pending = [...new Set(parents)].filter((id) => !requested.has(id));
  }

  return topicsById;
}

function isTopicBranchOpen(
  topic: StudyMaterialTopic,
  subjectId: string,
  topicsById: Map<string, StudyMaterialTopic>,
) {
  const visited = new Set<string>();
  let current: StudyMaterialTopic | undefined = topic;

  while (current) {
    const id = String(current._id);
    if (current.is_locked || String(current.subject_id) !== subjectId || visited.has(id)) {
      return false;
    }
    if (!current.parent_id) return true;
    visited.add(id);
    current = topicsById.get(String(current.parent_id));
  }

  return false;
}

export async function getReadableStudyMaterials<T extends StudyMaterialReference>(
  user: Pick<AuthenticatedUser, "id" | "role">,
  materials: T[],
) {
  if (materials.length === 0) return [];

  const approved = user.role === "instructor"
    ? await getApprovedSubjectIdsForUser(user)
    : null;
  const candidates = approved
    ? materials.filter(({ subject_id }) => approved.idSet.has(String(subject_id)))
    : materials;
  if (candidates.length === 0) return [];

  const subjectIds = [...new Set(candidates.map(({ subject_id }) => String(subject_id)))];
  const topicIds = [...new Set(candidates.flatMap(({ topic_id }) => topic_id ? [String(topic_id)] : []))];
  const isStudent = user.role === "student";
  const [subjects, topicsById] = await Promise.all([
    Subject.find({ _id: { $in: subjectIds } }).select("subject_name is_locked").lean(),
    loadMaterialTopics(topicIds, isStudent),
  ]);
  const subjectsById = new Map(subjects.map((subject) => [String(subject._id), subject]));

  return candidates.flatMap((material) => {
    const materialSubjectId = String(material.subject_id);
    const subject = subjectsById.get(materialSubjectId);
    const linkedTopic = material.topic_id ? topicsById.get(String(material.topic_id)) : undefined;
    const topic = linkedTopic && String(linkedTopic.subject_id) === materialSubjectId ? linkedTopic : undefined;

    // Administrators can review orphaned files. Students use the unlocked curriculum library.
    if (user.role !== "admin" && (!subject || (material.topic_id && !topic))) return [];
    if (isStudent && (subject?.is_locked || (topic && !isTopicBranchOpen(topic, materialSubjectId, topicsById)))) {
      return [];
    }

    return [{ material, subject, topic }];
  });
}
