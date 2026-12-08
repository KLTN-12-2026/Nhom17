import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getInstructorSpecializationsPayload } from "@/lib/specializations";
import { Subject } from "@/models/Subject";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";

const registerSpecializationSchema = z.object({
  subject_ids: z
    .array(z.string().trim().min(1))
    .min(1, "Vui lòng chọn ít nhất một môn học để đăng ký chuyên môn."),
});

/**
 * GET /api/instructor/specializations
 * Giáo viên xem danh sách môn học có sẵn, các môn chuyên môn đã được công nhận và lịch sử đăng ký
 */
export async function GET() {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) {
    return errorResponse;
  }

  await connectDB();
  const payload = await getInstructorSpecializationsPayload(user.id);

  return NextResponse.json({
    success: true,
    ...payload,
  });
}

/**
 * POST /api/instructor/specializations
 * Giáo viên chọn một hoặc nhiều môn học từ danh sách có sẵn để gửi yêu cầu duyệt chuyên môn
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor"]);
  if (errorResponse || !user) {
    return errorResponse;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = registerSpecializationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error:
          parsed.error.issues[0]?.message ??
          "Danh sách môn chuyên môn không hợp lệ.",
      },
      { status: 400 },
    );
  }

  const uniqueSubjectIds = Array.from(new Set(parsed.data.subject_ids));
  const invalidId = uniqueSubjectIds.find(
    (id) => !mongoose.Types.ObjectId.isValid(id),
  );
  if (invalidId) {
    return NextResponse.json(
      { success: false, error: "Mã môn học không hợp lệ." },
      { status: 400 },
    );
  }

  await connectDB();

  const subjectObjectIds = uniqueSubjectIds.map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const existingSubjects = await Subject.find({
    _id: { $in: subjectObjectIds },
  })
    .select("_id is_locked subject_name")
    .lean();

  if (existingSubjects.length !== subjectObjectIds.length) {
    return NextResponse.json(
      {
        success: false,
        error: "Một hoặc nhiều môn học không tồn tại trong hệ thống.",
      },
      { status: 404 },
    );
  }

  const lockedSubject = existingSubjects.find((s) => Boolean(s.is_locked));
  if (lockedSubject) {
    return NextResponse.json(
      {
        success: false,
        code: "SUBJECT_LOCKED",
        error: "Không thể đăng ký chuyên môn cho môn học đang bị khóa.",
      },
      { status: 403 },
    );
  }

  const userObjId = new mongoose.Types.ObjectId(user.id);
  const existingSpecs = await TeacherSpecialization.find({
    user_id: userObjId,
    subject_id: { $in: subjectObjectIds },
  }).lean();

  const existingBySubject = new Map(
    existingSpecs.map((item) => [String(item.subject_id), item]),
  );

  const now = new Date();
  let createdOrResubmittedCount = 0;

  for (const subjectObjId of subjectObjectIds) {
    const key = String(subjectObjId);
    const current = existingBySubject.get(key);

    if (!current) {
      await TeacherSpecialization.create({
        user_id: userObjId,
        subject_id: subjectObjId,
        status: "pending",
        rejection_reason: "",
        submitted_at: now,
        reviewed_by: null,
        reviewed_at: null,
      });
      createdOrResubmittedCount += 1;
    } else if (current.status === "rejected") {
      await TeacherSpecialization.updateOne(
        { _id: current._id },
        {
          $set: {
            status: "pending",
            rejection_reason: "",
            submitted_at: now,
            reviewed_by: null,
            reviewed_at: null,
          },
        },
      );
      createdOrResubmittedCount += 1;
    }
  }

  if (createdOrResubmittedCount === 0) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Các môn bạn chọn hiện đã được công nhận hoặc đang chờ Admin duyệt.",
      },
      { status: 400 },
    );
  }

  const payload = await getInstructorSpecializationsPayload(user.id);

  return NextResponse.json(
    {
      success: true,
      message: `Đã gửi đăng ký ${createdOrResubmittedCount} môn chuyên môn. Vui lòng chờ Admin phê duyệt.`,
      ...payload,
    },
    { status: 201 },
  );
}

