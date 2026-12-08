//src\app\api\auth\register\route.ts
import { createHash, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { validateSubjectExists } from "@/lib/subject-validation";
import { registerSchema } from "@/lib/validations/auth";
import { EmailVerificationOtp } from "@/models/EmailVerificationOtp";
import { User } from "@/models/User";

export const runtime = "nodejs";

const MAX_OTP_ATTEMPTS = 5;

function isValidInstructorKey(providedKey: string | undefined, expectedKey: string): boolean {
  const normalizedProvided = Buffer.from((providedKey ?? "").trim().toUpperCase(), "utf8");
  const normalizedExpected = Buffer.from(expectedKey.trim().toUpperCase(), "utf8");
  if (normalizedProvided.length === 0 || normalizedProvided.length !== normalizedExpected.length) {
    return false;
  }
  return timingSafeEqual(normalizedProvided, normalizedExpected);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const data = registerSchema.parse(body);

    if (data.role === "instructor") {
      const configuredKey = process.env.INSTRUCTOR_SECRET_KEY?.trim() || "";
      if (!configuredKey) {
        return NextResponse.json(
          { message: "Hệ thống chưa cấu hình mã xác thực Giảng viên." },
          { status: 503 },
        );
      }
      if (!isValidInstructorKey(data.teacherSecretCode, configuredKey)) {
        return NextResponse.json(
          {
            message:
              "Mã xác thực Giảng viên không chính xác. Vui lòng kiểm tra lại mã do ban quản trị cấp.",
          },
          { status: 400 },
        );
      }
    }

    await connectDB();

    if (data.role === "instructor" && data.specialtySubjectId) {
      const subjectError = await validateSubjectExists(
        data.specialtySubjectId,
        "Môn chuyên môn",
      );
      if (subjectError) {
        return NextResponse.json({ message: subjectError }, { status: 400 });
      }
    }

    const existingUser = await User.findOne({ email: data.email }).select("_id").lean();
    if (existingUser) {
      return NextResponse.json(
        {
          message: "Email này đã được đăng ký. Vui lòng đăng nhập hoặc sử dụng email khác.",
        },
        { status: 409 },
      );
    }

    const now = new Date();
    const otpDoc = await EmailVerificationOtp.findOne({ email: data.email });
    if (!otpDoc || otpDoc.expires_at.getTime() <= now.getTime()) {
      if (otpDoc) {
        await EmailVerificationOtp.deleteOne({ _id: otpDoc._id }).catch(() => {});
      }
      return NextResponse.json(
        {
          message:
            "Mã xác thực OTP không tồn tại hoặc đã hết hạn. Vui lòng yêu cầu gửi mã mới.",
        },
        { status: 400 },
      );
    }

    if (otpDoc.attempts >= MAX_OTP_ATTEMPTS) {
      await EmailVerificationOtp.deleteOne({ _id: otpDoc._id }).catch(() => {});
      return NextResponse.json(
        {
          message: "Bạn đã nhập sai OTP quá 5 lần. Vui lòng bấm gửi lại mã mới.",
        },
        { status: 429 },
      );
    }

    const expectedHash = createHash("sha256")
      .update(`${data.email}:${data.otp}`)
      .digest("hex");
    const providedBuf = Buffer.from(expectedHash, "hex");
    const storedBuf = Buffer.from(otpDoc.otp_hash, "hex");
    const isOtpMatched =
      providedBuf.length === storedBuf.length && timingSafeEqual(providedBuf, storedBuf);

    if (!isOtpMatched) {
      const nextAttempts = otpDoc.attempts + 1;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await EmailVerificationOtp.deleteOne({ _id: otpDoc._id }).catch(() => {});
        return NextResponse.json(
          {
            message: "Bạn đã nhập sai OTP quá 5 lần. Vui lòng bấm gửi lại mã mới.",
          },
          { status: 429 },
        );
      }

      otpDoc.attempts = nextAttempts;
      await otpDoc.save();
      const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
      return NextResponse.json(
        {
          message: `Mã OTP không chính xác. Bạn còn ${remaining} lần thử.`,
        },
        { status: 400 },
      );
    }

    await EmailVerificationOtp.deleteOne({ _id: otpDoc._id });

    const hashedPassword = await bcrypt.hash(data.password, 12);
    await User.create({
      name: data.name,
      email: data.email,
      password: hashedPassword,
      role: data.role,
      specialty_subject_id:
        data.role === "instructor" && data.specialtySubjectId
          ? new mongoose.Types.ObjectId(data.specialtySubjectId)
          : null,
      status: "active",
      is_active: true,
      email_verified_at: now,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Xác thực email và đăng ký tài khoản thành công!",
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { message: "Dữ liệu gửi lên không hợp lệ." },
        { status: 400 },
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { message: error.issues[0]?.message ?? "Dữ liệu đăng ký không hợp lệ." },
        { status: 400 },
      );
    }

    console.error("Registration error:", error);
    return NextResponse.json(
      {
        message: "Đã xảy ra lỗi khi tạo tài khoản. Vui lòng thử lại sau.",
      },
      { status: 500 },
    );
  }
}
