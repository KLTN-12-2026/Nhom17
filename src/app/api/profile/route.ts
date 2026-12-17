import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { invalidateUserAuthCache } from "@/lib/auth-options";
import { optionalPhoneNumberSchema } from "@/lib/validations/auth";
import { User } from "@/models/User";

const changePasswordSchema = z
  .object({
    current_password: z.string().optional().default(""),
    new_password: z
      .string()
      .min(8, "Mật khẩu mới phải có ít nhất 8 ký tự.")
      .max(100, "Mật khẩu mới tối đa 100 ký tự."),
    confirm_password: z.string().min(1, "Vui lòng xác nhận mật khẩu mới."),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: "Mật khẩu xác nhận không khớp.",
    path: ["confirm_password"],
  });

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự").max(100),
  phone_number: optionalPhoneNumberSchema.optional().default(""),
  school_name: z
    .string()
    .trim()
    .max(150, "Tên trường không được vượt quá 150 ký tự")
    .optional(),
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
      "Ngày sinh không được ở tương lai.",
    )
    .optional()
    .default(""),
});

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

  const updateFields: Record<string, unknown> = {
    name: parsed.data.name,
    phone_number: parsed.data.phone_number,
    date_of_birth: parsed.data.date_of_birth
      ? new Date(`${parsed.data.date_of_birth}T00:00:00.000Z`)
      : null,
  };

  if (user.role !== "admin" && parsed.data.school_name !== undefined) {
    updateFields.school_name = parsed.data.school_name;
  }

  const updatedUser = await User.findByIdAndUpdate(
    user.id,
    {
      $set: updateFields,
    },
    { new: true, runValidators: true }
  ).select("name email phone_number date_of_birth school_name role");

  if (!updatedUser) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy tài khoản của bạn." },
      { status: 404 }
    );
  }

  invalidateUserAuthCache(user.id);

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
      role: updatedUser.role,
    },
  });
}

export async function PATCH(request: Request) {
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
      { status: 400 },
    );
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu đổi mật khẩu không hợp lệ.",
      },
      { status: 400 },
    );
  }

  await connectDB();
  const dbUser = await User.findById(user.id).select("+password");
  if (!dbUser) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy tài khoản của bạn." },
      { status: 404 },
    );
  }

  if (dbUser.password) {
    if (!parsed.data.current_password) {
      return NextResponse.json(
        { success: false, error: "Vui lòng nhập mật khẩu hiện tại." },
        { status: 400 },
      );
    }

    const isCurrentValid = await bcrypt.compare(
      parsed.data.current_password,
      dbUser.password,
    );
    if (!isCurrentValid) {
      return NextResponse.json(
        { success: false, error: "Mật khẩu hiện tại không chính xác." },
        { status: 400 },
      );
    }

    if (parsed.data.current_password === parsed.data.new_password) {
      return NextResponse.json(
        { success: false, error: "Mật khẩu mới không được trùng mật khẩu hiện tại." },
        { status: 400 },
      );
    }
  }

  dbUser.password = await bcrypt.hash(parsed.data.new_password, 10);
  await dbUser.save();

  return NextResponse.json({
    success: true,
    message: "Đổi mật khẩu thành công.",
  });
}
