import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { sendRegistrationOtpEmail } from "@/lib/email";
import { validateSubjectExists } from "@/lib/subject-validation";
import { sendRegisterOtpSchema } from "@/lib/validations/auth";
import { EmailVerificationOtp } from "@/models/EmailVerificationOtp";
import { User } from "@/models/User";

export const runtime = "nodejs";

const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;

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
    const data = sendRegisterOtpSchema.parse(body);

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
    const existingOtp = await EmailVerificationOtp.findOne({ email: data.email });
    if (existingOtp) {
      const elapsedMs = now.getTime() - new Date(existingOtp.last_sent_at).getTime();
      if (elapsedMs < OTP_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(1, Math.ceil((OTP_COOLDOWN_MS - elapsedMs) / 1000));
        return NextResponse.json(
          {
            message: `Vui lòng đợi ${retryAfterSeconds} giây trước khi yêu cầu gửi lại mã OTP mới.`,
            retryAfterSeconds,
          },
          { status: 429 },
        );
      }
    }

    const otpCode = randomInt(100000, 1000000).toString();
    const otpHash = createHash("sha256")
      .update(`${data.email}:${otpCode}`)
      .digest("hex");
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

    await EmailVerificationOtp.findOneAndUpdate(
      { email: data.email },
      {
        $set: {
          email: data.email,
          otp_hash: otpHash,
          attempts: 0,
          last_sent_at: now,
          expires_at: expiresAt,
        },
      },
      { upsert: true, new: true },
    );

    try {
      await sendRegistrationOtpEmail(data.email, data.name, otpCode);
    } catch (mailError) {
      await EmailVerificationOtp.deleteOne({ email: data.email }).catch(() => {});
      console.error("Failed to send registration OTP email:", mailError);
      return NextResponse.json(
        {
          message:
            "Không thể gửi email chứa mã OTP. Vui lòng kiểm tra lại địa chỉ email hoặc cấu hình SMTP.",
        },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Đã gửi mã OTP 6 chữ số đến email của bạn. Mã có hiệu lực trong 10 phút.",
        cooldownSeconds: 60,
      },
      { status: 200 },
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
        { message: error.issues[0]?.message ?? "Thông tin đăng ký không hợp lệ." },
        { status: 400 },
      );
    }

    console.error("Send register OTP error:", error);
    return NextResponse.json(
      { message: "Không thể gửi mã OTP lúc này. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}

