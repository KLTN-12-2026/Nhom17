import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { Question } from "@/models/Question";
import { Exam } from "@/models/Exam";
import { ExamAttempt } from "@/models/ExamAttempt";
import { Roadmap } from "@/models/Roadmap";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { invalidateUserAuthCache } from "@/lib/auth-options";
import { getInstructorSpecializationsPayload } from "@/lib/specializations";
import { adminUpdateUserSchema } from "@/lib/validations/auth";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/admin/users/[id]
 * Lấy hồ sơ chi tiết tài khoản (kể cả khi đang trong thùng rác), chuyên môn và thống kê dữ liệu liên quan
 */
export async function GET(_req: Request, context: RouteContext) {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) {
    return errorResponse;
  }

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: "ID người dùng không hợp lệ." },
      { status: 400 },
    );
  }

  await connectDB();

  const userDoc = await User.findById(id)
    .select(
      "name email phone_number date_of_birth school_name avatar_url role status is_active is_deleted deleted_at deleted_by locked_at createdAt updatedAt",
    )
    .lean();

  if (!userDoc) {
    return NextResponse.json(
      { success: false, error: "Không tìm thấy người dùng này trong hệ thống!" },
      { status: 404 },
    );
  }

  const userObjId = new mongoose.Types.ObjectId(id);
  const [questionCount, examCount, roadmapCount, attemptCount, recentQuestions, specializations] =
    await Promise.all([
      Question.countDocuments({ created_by: userObjId }),
      Exam.countDocuments({ created_by: userObjId }),
      Roadmap.countDocuments({ teacher_id: userObjId }),
      ExamAttempt.countDocuments({ user_id: userObjId }),
      Question.find({ created_by: userObjId })
        .select("content difficulty_level createdAt")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      userDoc.role === "instructor"
        ? getInstructorSpecializationsPayload(id)
        : Promise.resolve(null),
    ]);

  return NextResponse.json({
    success: true,
    user: {
      ...userDoc,
      _id: String(userDoc._id),
      specializations: (specializations?.recognizedSpecializations ?? []).map(
        ({ _id, subject_name }) => ({ _id, subject_name }),
      ),
    },
    stats: {
      questionCount,
      examCount,
      roadmapCount,
      attemptCount,
    },
    recentQuestions,
    specializations,
  });
}

/**
 * PATCH /api/admin/users/[id]
 * - Cập nhật thông tin cơ bản của người dùng (họ tên, số điện thoại, mật khẩu)
 * - Phân quyền và thay đổi vai trò (admin, instructor, student)
 * - Khóa hoặc mở khóa trạng thái tài khoản
 * - Khôi phục tài khoản từ thùng rác (action: "restore", unlock?: boolean)
 */
export async function PATCH(req: Request, context: RouteContext) {
  const { user: currentUser, errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) {
    return errorResponse;
  }

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: "ID người dùng không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    const body = await req.json();
    const data = adminUpdateUserSchema.parse(body);

    await connectDB();

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy người dùng này trong hệ thống!" },
        { status: 404 },
      );
    }

    // RÀNG BUỘC 1: Admin không thể tự khóa tài khoản của chính mình
    if (currentUser?.id === id && data.status === "disabled") {
      return NextResponse.json(
        { success: false, error: "Bạn không thể tự khóa tài khoản của chính mình!" },
        { status: 400 },
      );
    }

    // RÀNG BUỘC 2: Không được hạ quyền hoặc khóa Admin hoạt động cuối cùng
    const willDemoteAdmin =
      targetUser.role === "admin" && data.role && data.role !== "admin";
    const willDisableAdmin =
      targetUser.role === "admin" &&
      data.status === "disabled" &&
      targetUser.status === "active";

    if (willDemoteAdmin || willDisableAdmin) {
      const otherActiveAdmins = await User.countDocuments({
        role: "admin",
        is_deleted: { $ne: true },
        status: "active",
        _id: { $ne: targetUser._id },
      });
      if (otherActiveAdmins === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Hệ thống phải duy trì ít nhất một Quản trị viên đang hoạt động!",
          },
          { status: 400 },
        );
      }
    }

    const updatePayload: Record<string, unknown> = {};
    const now = new Date();

    if (data.action === "restore") {
      updatePayload.is_deleted = false;
      updatePayload.deleted_at = null;
      updatePayload.deleted_by = null;

      if (data.unlock !== false) {
        updatePayload.status = "active";
        updatePayload.is_active = true;
        updatePayload.locked_at = null;
      } else {
        updatePayload.status = "disabled";
        updatePayload.is_active = false;
        if (!targetUser.locked_at) {
          updatePayload.locked_at = now;
        }
      }
    }

    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.phone_number !== undefined) updatePayload.phone_number = data.phone_number;
    if (data.role !== undefined) updatePayload.role = data.role;

    if (data.status !== undefined) {
      if (targetUser.is_deleted && data.action !== "restore" && data.status === "active") {
        return NextResponse.json(
          {
            success: false,
            error: "Tài khoản đang nằm trong thùng rác. Vui lòng khôi phục trước khi mở khóa!",
          },
          { status: 400 },
        );
      }

      updatePayload.status = data.status;
      updatePayload.is_active = data.status === "active";
      updatePayload.locked_at = data.status === "disabled" ? now : null;
    }

    if (data.password && data.password.trim().length > 0) {
      updatePayload.password = await bcrypt.hash(data.password, 12);
    }

    const updatedUser = await User.findOneAndUpdate(
      {
        _id: id,
        is_deleted: targetUser.is_deleted ? true : { $ne: true },
      },
      {
        $set: updatePayload,
        ...(updatePayload.status === "disabled" && {
          $inc: { session_version: 1 },
        }),
      },
      { returnDocument: "after" },
    )
      .select(
        "name email phone_number role status is_active is_deleted deleted_at locked_at createdAt updatedAt",
      )
      .lean();

    if (!updatedUser) {
      return NextResponse.json(
        { success: false, error: "Trạng thái tài khoản đã thay đổi. Vui lòng tải lại." },
        { status: 409 },
      );
    }

    const successMessage =
      data.action === "restore"
        ? data.unlock !== false
          ? `Đã khôi phục và mở khóa tài khoản [${targetUser.name}] thành công!`
          : `Đã khôi phục tài khoản [${targetUser.name}] (vẫn giữ trạng thái khóa).`
        : "Cập nhật tài khoản thành công!";

    if (data.action === "restore") {
      revalidatePath("/admin/users");
    }
    invalidateUserAuthCache(id);

    return NextResponse.json({
      success: true,
      message: successMessage,
      user: updatedUser,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          success: false,
          error: error.issues[0]?.message ?? "Dữ liệu cập nhật không hợp lệ",
        },
        { status: 400 },
      );
    }

    console.error("Admin Update User Error:", error);
    return NextResponse.json(
      { success: false, error: "Đã có lỗi xảy ra khi cập nhật tài khoản." },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/admin/users/[id]
 * Chuyển tài khoản vào thùng rác. Với permanent=true, chỉ xóa tài khoản đang trong thùng rác.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const { user: currentUser, errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) {
    return errorResponse;
  }

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: "ID người dùng không hợp lệ." },
      { status: 400 },
    );
  }

  const permanent = new URL(request.url).searchParams.get("permanent") === "true";
  const targetId = new mongoose.Types.ObjectId(id);

  try {
    await connectDB();

    if (targetId.equals(currentUser.id)) {
      return NextResponse.json(
        {
          success: false,
          error: "Bạn không thể xóa tài khoản của chính mình.",
        },
        { status: 400 },
      );
    }

    const targetUser = await User.findById(targetId);
    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy người dùng!" },
        { status: 404 },
      );
    }

    if (permanent) {
      if (!targetUser.is_deleted) {
        return NextResponse.json(
          { success: false, error: "Hãy chuyển tài khoản vào thùng rác trước khi xóa vĩnh viễn." },
          { status: 409 },
        );
      }

      const { deletedCount } = await User.deleteOne({
        _id: targetId,
        is_deleted: true,
        deleted_at: targetUser.deleted_at ?? null,
      });
      if (deletedCount !== 1) {
        return NextResponse.json(
          { success: false, error: "Trạng thái tài khoản đã thay đổi. Vui lòng tải lại." },
          { status: 409 },
        );
      }

      revalidatePath("/admin/users");
      return NextResponse.json({
        success: true,
        deletedId: targetId.toString(),
        message: `Đã xóa vĩnh viễn tài khoản [${targetUser.name}].`,
      });
    }

    if (targetUser.is_deleted) {
      return NextResponse.json(
        {
          success: false,
          error: "Tài khoản này đã nằm trong thùng rác và đang bị khóa.",
        },
        { status: 400 },
      );
    }

    if (targetUser.role === "admin") {
      const otherActiveAdmins = await User.countDocuments({
        role: "admin",
        is_deleted: { $ne: true },
        status: "active",
        _id: { $ne: targetUser._id },
      });
      if (otherActiveAdmins === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Không thể chuyển Quản trị viên hoạt động duy nhất vào thùng rác!",
          },
          { status: 400 },
        );
      }
    }

    const now = new Date();
    const updatedUser = await User.findOneAndUpdate(
      { _id: id, is_deleted: { $ne: true } },
      {
        $set: {
          is_deleted: true,
          deleted_at: now,
          deleted_by: currentUser?.id
            ? new mongoose.Types.ObjectId(currentUser.id)
            : null,
          status: "disabled",
          is_active: false,
          locked_at: now,
        },
        $inc: { session_version: 1 },
      },
      { returnDocument: "after" },
    )
      .select("name email role status is_active is_deleted deleted_at locked_at updatedAt")
      .lean();

    if (!updatedUser) {
      return NextResponse.json(
        { success: false, error: "Trạng thái tài khoản đã thay đổi. Vui lòng tải lại." },
        { status: 409 },
      );
    }

    revalidatePath("/admin/users");
    invalidateUserAuthCache(id);
    return NextResponse.json({
      success: true,
      message: `Đã chuyển tài khoản [${targetUser.name}] vào thùng rác và khóa quyền truy cập!`,
      user: updatedUser,
    });
  } catch (error) {
    console.error("Admin Delete User Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: permanent ? "Không thể xóa vĩnh viễn tài khoản." : "Không thể chuyển tài khoản vào thùng rác.",
      },
      { status: 500 },
    );
  }
}
