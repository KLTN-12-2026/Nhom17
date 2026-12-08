import mongoose from "mongoose";
import { NextResponse } from "next/server";
import type { AuthenticatedUser } from "@/lib/auth-guards";
import { Question } from "@/models/Question";
import { Subject } from "@/models/Subject";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";
import { Topic } from "@/models/Topic";

export const NO_SPECIALIZATION_MESSAGE =
  "Bạn chưa được phê duyệt chuyên môn cho môn học này. Vui lòng đăng ký chuyên môn trong Hồ sơ cá nhân.";

export const SUBJECT_LOCKED_MESSAGE =
  "Môn học này đã bị Quản trị viên khóa. Bạn chỉ có thể xem dữ liệu cũ, không thể thêm/sửa/xóa.";

export type SpecializationAccessMode = "read" | "write";

export interface SpecializationAccessOptions {
  mode?: SpecializationAccessMode;
  approved?: ApprovedSubjectsResult | null;
}

export interface ApprovedSubjectsResult {
  ids: mongoose.Types.ObjectId[];
  idSet: Set<string>;
}

/**
 * Lấy danh sách ID môn học đã được Admin phê duyệt cho giáo viên.
 * Trả về null nếu người dùng là admin (toàn quyền).
 */
export async function getApprovedSubjectIdsForUser(
  user: Pick<AuthenticatedUser, "id" | "role">,
): Promise<ApprovedSubjectsResult | null> {
  if (user.role === "admin") {
    return null;
  }

  if (!mongoose.Types.ObjectId.isValid(user.id)) {
    return { ids: [], idSet: new Set() };
  }

  const rows = await TeacherSpecialization.find({
    user_id: new mongoose.Types.ObjectId(user.id),
    status: "approved",
  })
    .select("subject_id")
    .lean();

  const idSet = new Set<string>();
  const ids: mongoose.Types.ObjectId[] = [];
  for (const row of rows) {
    if (row.subject_id) {
      const sid = String(row.subject_id);
      if (!idSet.has(sid) && mongoose.Types.ObjectId.isValid(sid)) {
        idSet.add(sid);
        ids.push(new mongoose.Types.ObjectId(sid));
      }
    }
  }

  return { ids, idSet };
}

/**
 * Lấy danh sách ID chuyên đề (Topic) thuộc các môn đã được phê duyệt của giáo viên.
 * Trả về null nếu là admin.
 */
export async function getAllowedTopicIdsForInstructor(
  user: Pick<AuthenticatedUser, "id" | "role">,
): Promise<mongoose.Types.ObjectId[] | null> {
  const approved = await getApprovedSubjectIdsForUser(user);
  if (approved === null) {
    return null;
  }
  if (approved.ids.length === 0) {
    return [];
  }

  const topics = await Topic.find({ subject_id: { $in: approved.ids } })
    .select("_id")
    .lean();

  return topics.map((t) => new mongoose.Types.ObjectId(String(t._id)));
}

function forbiddenSpecializationResponse(message = NO_SPECIALIZATION_MESSAGE) {
  return NextResponse.json(
    {
      success: false,
      code: "SPECIALIZATION_FORBIDDEN",
      error: message,
      message,
    },
    { status: 403 },
  );
}

function lockedSubjectResponse(message = SUBJECT_LOCKED_MESSAGE) {
  return NextResponse.json(
    {
      success: false,
      code: "SUBJECT_LOCKED",
      error: message,
      message,
    },
    { status: 403 },
  );
}

/**
 * Kiểm tra giáo viên có được phê duyệt toàn bộ các subjectIds truyền vào hay không.
 * Với mode="write", từ chối nếu bất kỳ môn học nào đang bị khóa (is_locked = true).
 * Trả về NextResponse 403 nếu bị từ chối, hoặc null nếu hợp lệ (hoặc là admin).
 */
export async function assertInstructorCanAccessSubjects(
  user: Pick<AuthenticatedUser, "id" | "role">,
  subjectIds: Array<string | mongoose.Types.ObjectId | null | undefined>,
  options?: SpecializationAccessOptions,
): Promise<NextResponse | null> {
  if (user.role === "admin") {
    return null;
  }

  const normalizedIds = Array.from(
    new Set(
      subjectIds
        .map((id) => (id ? String(id).trim() : ""))
        .filter(Boolean),
    ),
  );

  if (normalizedIds.length === 0) {
    return forbiddenSpecializationResponse();
  }

  if (normalizedIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    return NextResponse.json(
      { success: false, message: "Mã môn học không hợp lệ." },
      { status: 400 },
    );
  }

  const approved =
    options?.approved !== undefined
      ? options.approved
      : await getApprovedSubjectIdsForUser(user);
  if (!approved || approved.ids.length === 0) {
    return forbiddenSpecializationResponse();
  }

  for (const sid of normalizedIds) {
    if (!approved.idSet.has(sid)) {
      return forbiddenSpecializationResponse();
    }
  }

  const mode = options?.mode ?? "read";
  if (mode === "write") {
    const lockedCount = await Subject.countDocuments({
      _id: { $in: normalizedIds.map((id) => new mongoose.Types.ObjectId(id)) },
      is_locked: true,
    });
    if (lockedCount > 0) {
      return lockedSubjectResponse();
    }
  }

  return null;
}

/**
 * Kiểm tra giáo viên có quyền truy cập chuyên đề (Topic) theo chuyên môn đã duyệt.
 */
export async function assertInstructorCanAccessTopic(
  user: Pick<AuthenticatedUser, "id" | "role">,
  topicId: string,
  options?: SpecializationAccessOptions,
): Promise<NextResponse | null> {
  if (user.role === "admin") {
    return null;
  }

  if (!topicId || !mongoose.Types.ObjectId.isValid(topicId)) {
    return NextResponse.json(
      { success: false, message: "Mã chuyên đề không hợp lệ." },
      { status: 400 },
    );
  }

  const topic = await Topic.findById(topicId).select("subject_id").lean();
  if (!topic) {
    return NextResponse.json(
      { success: false, message: "Không tìm thấy chuyên đề tương ứng." },
      { status: 404 },
    );
  }

  return assertInstructorCanAccessSubjects(
    user,
    [String(topic.subject_id)],
    options,
  );
}

/**
 * Kiểm tra giáo viên có quyền truy cập toàn bộ danh sách câu hỏi theo chuyên môn đã duyệt.
 */
export async function assertInstructorCanAccessQuestions(
  user: Pick<AuthenticatedUser, "id" | "role">,
  questionIds: Array<string | mongoose.Types.ObjectId>,
  options?: SpecializationAccessOptions,
): Promise<NextResponse | null> {
  if (user.role === "admin") {
    return null;
  }

  const normalizedQIds = Array.from(
    new Set(
      questionIds
        .map((id) => (id ? String(id).trim() : ""))
        .filter(Boolean),
    ),
  );

  if (normalizedQIds.length === 0) {
    return NextResponse.json(
      { success: false, message: "Chưa chọn câu hỏi nào." },
      { status: 400 },
    );
  }

  if (normalizedQIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    return NextResponse.json(
      { success: false, message: "Mã câu hỏi không hợp lệ." },
      { status: 400 },
    );
  }

  const questions = await Question.find({
    _id: { $in: normalizedQIds.map((id) => new mongoose.Types.ObjectId(id)) },
  })
    .select("topic_id")
    .lean();

  if (questions.length !== normalizedQIds.length) {
    return NextResponse.json(
      { success: false, message: "Một hoặc nhiều câu hỏi không còn tồn tại." },
      { status: 404 },
    );
  }

  const topicIds = Array.from(
    new Set(questions.map((q) => String(q.topic_id)).filter(Boolean)),
  );
  const topics = await Topic.find({
    _id: { $in: topicIds.map((id) => new mongoose.Types.ObjectId(id)) },
  })
    .select("subject_id")
    .lean();

  if (topics.length !== topicIds.length) {
    return forbiddenSpecializationResponse();
  }

  const subjectIds = topics.map((t) => String(t.subject_id));
  return assertInstructorCanAccessSubjects(user, subjectIds, options);
}

/**
 * Kiểm tra giáo viên có quyền truy cập đề thi dựa trên subject_id và subject_ids của đề.
 */
export async function assertInstructorCanAccessExam(
  user: Pick<AuthenticatedUser, "id" | "role">,
  exam: { subject_id?: unknown; subject_ids?: unknown[] } | null | undefined,
  options?: SpecializationAccessOptions,
): Promise<NextResponse | null> {
  if (user.role === "admin") {
    return null;
  }

  if (!exam) {
    return forbiddenSpecializationResponse();
  }

  const ids: string[] = [];
  if (exam.subject_id) {
    if (
      typeof exam.subject_id === "object" &&
      exam.subject_id !== null &&
      "_id" in exam.subject_id
    ) {
      ids.push(String((exam.subject_id as { _id: unknown })._id));
    } else {
      ids.push(String(exam.subject_id));
    }
  }

  if (Array.isArray(exam.subject_ids)) {
    for (const s of exam.subject_ids) {
      if (!s) continue;
      if (typeof s === "object" && s !== null && "_id" in s) {
        ids.push(String((s as { _id: unknown })._id));
      } else {
        ids.push(String(s));
      }
    }
  }

  return assertInstructorCanAccessSubjects(user, ids, options);
}

