import crypto from "crypto";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { invalidateUserAuthCache } from "@/lib/auth-options";
import {
  CloudinaryStorageError,
  isCloudinaryStorageConfigured,
  uploadPublicImageToCloudinary,
} from "@/lib/cloudinary-storage";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_INLINE_AVATAR_BYTES = 512 * 1024; // 512 KB fallback when Cloudinary is not configured

function detectImageMimeType(buffer: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    const formData = await request.formData();
    const file = formData.get("avatar");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Vui lòng chọn một tệp hình ảnh hợp lệ." },
        { status: 400 },
      );
    }

    if (file.size <= 0) {
      return NextResponse.json(
        { success: false, error: "Tệp hình ảnh không được rỗng." },
        { status: 400 },
      );
    }

    if (file.size > MAX_AVATAR_BYTES) {
      return NextResponse.json(
        { success: false, error: "Ảnh đại diện không được vượt quá 2 MB." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = detectImageMimeType(buffer);
    if (!mimeType) {
      return NextResponse.json(
        {
          success: false,
          error: "Chỉ hỗ trợ định dạng ảnh PNG, JPG hoặc WebP.",
        },
        { status: 400 },
      );
    }

    let avatarUrl = "";
    if (isCloudinaryStorageConfigured()) {
      avatarUrl = await uploadPublicImageToCloudinary(
        buffer,
        `user-avatars/${user.id}_${crypto.randomUUID()}`,
      );
    } else {
      if (buffer.length > MAX_INLINE_AVATAR_BYTES) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Máy chủ chưa cấu hình Cloudinary; vui lòng chọn ảnh nhỏ hơn 512 KB.",
          },
          { status: 400 },
        );
      }
      avatarUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
    }

    await connectDB();
    await User.findByIdAndUpdate(user.id, { avatar_url: avatarUrl });
    invalidateUserAuthCache(user.id);

    return NextResponse.json({
      success: true,
      avatar_url: avatarUrl,
      message: "Đã cập nhật ảnh đại diện thành công.",
    });
  } catch (error) {
    if (error instanceof CloudinaryStorageError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 502 },
      );
    }
    console.error("POST /api/profile/avatar error:", error);
    return NextResponse.json(
      { success: false, error: "Không thể tải ảnh đại diện. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    await connectDB();
    await User.findByIdAndUpdate(user.id, { avatar_url: "" });
    invalidateUserAuthCache(user.id);

    return NextResponse.json({
      success: true,
      avatar_url: "",
      message: "Đã gỡ ảnh đại diện.",
    });
  } catch (error) {
    console.error("DELETE /api/profile/avatar error:", error);
    return NextResponse.json(
      { success: false, error: "Không thể gỡ ảnh đại diện." },
      { status: 500 },
    );
  }
}

