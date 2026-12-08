import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { validateSubjectExists } from "@/lib/subject-validation";
import { optionalPhoneNumberSchema } from "@/lib/validations/auth";
import { User } from "@/models/User";

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự").max(100),
    phone_number: optionalPhoneNumberSchema,
    school_name: z
      .string()
      .trim()
      .max(150, "Tên trường không được vượt quá 150 ký tự"),
    date_of_birth: z
      .string()
      .trim()
      .refine((value) => {
        if (!value) return true;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

        const parsedDate = new Date(`${value}T00:00:00.000Z`);
        return (
          !Number.isNaN(parsedDate.getTime()) &&
          parsedDate.toISOString().slice(0, 10) === value
        );
      }, "Ngày sinh không hợp lệ.")
      .refine(
        (value) => !value || value <= new Date().toISOString().slice(0, 10),
        "Ngày sinh không được ở tương lai."
      ),
    specialty_subject_id: z.string().trim().optional(),
  })
  .strict();

export async function PUT(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) {
    return errorResponse;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Dữ liệu gửi lên không phải JSON hợp lệ." },
      { status: 400 }
    );
  }

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Thông tin cá nhân không hợp lệ.",
      },
      { status: 400 }
    );
  }

  await connectDB();

  const updateSet: Record<string, unknown> = {
    name: parsed.data.name,
    phone_number: parsed.data.phone_number,
    school_name: parsed.data.school_name,
    date_of_birth: parsed.data.date_of_birth
      ? new Date(`${parsed.data.date_of_birth}T00:00:00.000Z`)
      : null,
  };

  if (
    user.role === "instructor" &&
    parsed.data.specialty_subject_id !== undefined
  ) {
    const rawSubjectId = parsed.data.specialty_subject_id;
    if (!rawSubjectId) {
      updateSet.specialty_subject_id = null;
    } else {
      const subjectError = await validateSubjectExists(
        rawSubjectId,
        "Môn chuyên môn",
      );
      if (subjectError) {
        return NextResponse.json(
          { success: false, error: subjectError },
          { status: 400 },
        );
      }
      updateSet.specialty_subject_id = new mongoose.Types.ObjectId(rawSubjectId);
    }
  }

  const updatedUser = await User.findByIdAndUpdate(
    user.id,
    {
      $set: updateSet,
    },
    { new: true, runValidators: true }
  ).select("name email phone_number date_of_birth school_name specialty_subject_id role");

  if (!updatedUser) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy tài khoản của bạn." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    message: "Thông tin cá nhân đã được cập nhật.",
    profile: {
      name: updatedUser.name,
      email: updatedUser.email,
      phone_number: updatedUser.phone_number ?? "",
      school_name: updatedUser.school_name ?? "",
      date_of_birth: updatedUser.date_of_birth
        ? updatedUser.date_of_birth.toISOString().slice(0, 10)
        : "",
      specialty_subject_id: updatedUser.specialty_subject_id
        ? String(updatedUser.specialty_subject_id)
        : "",
      role: updatedUser.role,
    },
  });
}
