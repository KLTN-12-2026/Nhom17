import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  assertInstructorCanAccessSubjects,
  getApprovedSubjectIdsForUser,
} from "@/lib/specialization-guard";
import {
  getRoadmapContents,
  roadmapInputSchema,
  toRoadmapContents,
  toRoadmapStages,
  validateRoadmapReferences,
} from "@/lib/roadmaps";
import { canAttachRoadmapUpload, safeDeleteRoadmapFile } from "@/lib/roadmap-files";
import { LearningProgress, Order, Roadmap } from "@/models";
import { chapterConfigurationKey, validateChapterPublication } from "@/lib/roadmap-chapters";

type RouteContext = { params: Promise<{ id: string }> };

async function findRoadmap(id: string, userId: string, isAdmin: boolean) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const filter: Record<string, unknown> = { _id: id };
  if (!isAdmin) filter.teacher_id = userId;
  return Roadmap.findOne(filter);
}

export async function PUT(request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "ID lộ trình không hợp lệ." },
        { status: 400 },
      );
    }
    const body: unknown = await request.json();
    const parsed = roadmapInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Dữ liệu lộ trình không hợp lệ" },
        { status: 400 },
      );
    }

    await connectDB();
    const roadmap = await findRoadmap(id, user.id, user.role === "admin");
    if (!roadmap) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy lộ trình hoặc bạn không có quyền chỉnh sửa." },
        { status: 404 },
      );
    }

    const approved = await getApprovedSubjectIdsForUser(user);
    const currentSpecError = await assertInstructorCanAccessSubjects(
      user,
      [String(roadmap.subject_id)],
      { mode: "write", approved },
    );
    if (currentSpecError) return currentSpecError;

    const targetSpecError = await assertInstructorCanAccessSubjects(
      user,
      [parsed.data.subject_id],
      { mode: "write", approved },
    );
    if (targetSpecError) return targetSpecError;

    const referenceError = await validateRoadmapReferences(
      parsed.data.contents,
      user,
      parsed.data.is_published,
      parsed.data.subject_id,
      parsed.data.stages.length,
    );
    if (referenceError) {
      return NextResponse.json(
        { success: false, message: referenceError },
        { status: 400 },
      );
    }

    const previousCover = roadmap.cover_image || "";
    if (
      parsed.data.cover_image &&
      parsed.data.cover_image !== previousCover &&
      parsed.data.cover_image.startsWith("/uploads/roadmaps/") &&
      !canAttachRoadmapUpload(parsed.data.cover_image, user)
    ) {
      return NextResponse.json(
        { success: false, message: "Hãy tải ảnh bìa lộ trình lên bằng tài khoản của bạn." },
        { status: 400 },
      );
    }

    const previousFileUrls = new Set(
      getRoadmapContents(roadmap).map((content) => content.resource_url || "").filter(Boolean),
    );
    const nextSubjectId = new mongoose.Types.ObjectId(parsed.data.subject_id);
    const nextStages = toRoadmapStages(parsed.data.stages);
    const nextContents = toRoadmapContents(parsed.data.contents);

    const hasUnauthorizedUpload = nextContents.some(
      (item) =>
        item.resource_url &&
        item.resource_url.startsWith("/uploads/roadmaps/") &&
        (parsed.data.is_published || !previousFileUrls.has(item.resource_url)) &&
        !canAttachRoadmapUpload(item.resource_url, user),
    );
    if (hasUnauthorizedUpload) {
      return NextResponse.json(
        { success: false, message: "Hãy tải tệp lộ trình lên bằng tài khoản của bạn." },
        { status: 400 },
      );
    }

    const [hasLearners, hasOrders] = await Promise.all([
      LearningProgress.exists({ roadmap_id: roadmap._id }),
      Order.exists({
        roadmap_id: roadmap._id,
        status: { $in: ["pending", "completed"] },
      }),
    ]);
    const hasActiveEngagement = Boolean(hasLearners || hasOrders);

    const enablingChapters = !roadmap.chapter_unlocking && parsed.data.chapter_unlocking === true;
    if (enablingChapters) {
      if (roadmap.is_published || hasActiveEngagement) {
        return NextResponse.json(
          { success: false, message: "Chỉ có thể bật học theo chương cho bản nháp chưa có học viên hoặc đơn hàng." },
          { status: 409 },
        );
      }
    }
    if (roadmap.chapter_unlocking || enablingChapters) {
      if (nextContents.some((item) =>
        item.resource_url &&
        (parsed.data.is_published || !previousFileUrls.has(item.resource_url)) &&
        !canAttachRoadmapUpload(item.resource_url, user)
      )) {
        return NextResponse.json({ success: false, message: "Hãy tải tệp lộ trình lên bằng tài khoản của bạn." }, { status: 400 });
      }
      const nextRoadmap = { _id: roadmap._id, subject_id: nextSubjectId, stages: nextStages, contents: nextContents };
      if (roadmap.chapter_config_locked && (
        String(roadmap.subject_id) !== String(nextSubjectId) ||
        roadmap.price !== parsed.data.price ||
        chapterConfigurationKey(roadmap.toObject()) !== chapterConfigurationKey(nextRoadmap)
      )) {
        return NextResponse.json({ success: false, message: "Cấu hình đã xuất bản. Hãy tạo lộ trình mới để đổi môn, giá, nội dung hoặc điểm đạt." }, { status: 409 });
      }
      if (parsed.data.is_published) {
        const error = await validateChapterPublication(nextRoadmap, user);
        if (error) return NextResponse.json({ success: false, message: error }, { status: 400 });
        roadmap.chapter_config_locked = true;
      }
      roadmap.chapter_unlocking = true;
    } else if (hasActiveEngagement) {
      if (roadmap.is_published && !parsed.data.is_published) {
        return NextResponse.json(
          { success: false, message: "Không thể chuyển lộ trình về bản nháp khi đã có học viên hoặc đơn hàng." },
          { status: 409 },
        );
      }
      const nextRoadmap = { _id: roadmap._id, subject_id: nextSubjectId, stages: nextStages, contents: nextContents };
      if (
        String(roadmap.subject_id) !== String(nextSubjectId) ||
        roadmap.price !== parsed.data.price ||
        chapterConfigurationKey(roadmap.toObject()) !== chapterConfigurationKey(nextRoadmap)
      ) {
        return NextResponse.json(
          { success: false, message: "Lộ trình đã có học viên hoặc đơn hàng, không thể đổi môn, giá hoặc cấu trúc nội dung." },
          { status: 409 },
        );
      }
    }

    const nextFileUrls = new Set(
      parsed.data.contents.map((c) => c.resource_url || "").filter(Boolean),
    );

    roadmap.title = parsed.data.title;
    roadmap.subject_id = nextSubjectId;
    roadmap.description = parsed.data.description;
    roadmap.price = parsed.data.price;
    roadmap.cover_image = parsed.data.cover_image;
    roadmap.is_published = parsed.data.is_published;
    roadmap.contents = nextContents;
    roadmap.stages = nextStages;
    roadmap.$where = { updatedAt: roadmap.updatedAt };
    await roadmap.save();
    const roadmapData = roadmap.toObject();

    // Dọn dẹp file ảnh bìa hoặc tài liệu cũ không còn được sử dụng (chỉ xóa vật lý khi chưa có học viên/đơn hàng)
    if (previousCover && previousCover !== parsed.data.cover_image) {
      await safeDeleteRoadmapFile(previousCover);
    }
    if (!hasActiveEngagement) {
      for (const oldUrl of previousFileUrls) {
        if (!nextFileUrls.has(oldUrl)) {
          await safeDeleteRoadmapFile(oldUrl);
        }
      }
    }

    return NextResponse.json({
      success: true,
      roadmap: roadmapData,
      message: "Đã cập nhật lộ trình.",
    });
  } catch (error) {
    if (error instanceof mongoose.Error.DocumentNotFoundError) {
      return NextResponse.json({ success: false, message: "Lộ trình vừa được cập nhật. Vui lòng mở lại để lưu." }, { status: 409 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { success: false, message: "Nội dung gửi lên không phải JSON hợp lệ." },
        { status: 400 },
      );
    }
    console.error("Lỗi khi cập nhật lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật lộ trình." },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "ID lộ trình không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();
    const roadmap = await findRoadmap(id, user.id, user.role === "admin");
    if (!roadmap) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy lộ trình hoặc bạn không có quyền xóa." },
        { status: 404 },
      );
    }

    const specError = await assertInstructorCanAccessSubjects(
      user,
      [String(roadmap.subject_id)],
      { mode: "write" },
    );
    if (specError) return specError;

    const [learnerCount, orderCount] = await Promise.all([
      LearningProgress.countDocuments({ roadmap_id: roadmap._id }),
      Order.countDocuments({ roadmap_id: roadmap._id }),
    ]);
    if (learnerCount > 0 || orderCount > 0) {
      return NextResponse.json(
        { success: false, message: "Không thể xóa lộ trình đã có học viên hoặc đơn hàng. Hãy chuyển lộ trình sang bản nháp." },
        { status: 409 },
      );
    }

    const fileUrlsToDelete = [
      roadmap.cover_image || "",
      ...getRoadmapContents(roadmap).map((c) => c.resource_url || ""),
    ].filter(Boolean);

    await roadmap.deleteOne();
    await Promise.all(fileUrlsToDelete.map((url) => safeDeleteRoadmapFile(url)));
    return NextResponse.json({ success: true, message: "Đã xóa lộ trình." });
  } catch (error) {
    console.error("Lỗi khi xóa lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể xóa lộ trình." },
      { status: 500 },
    );
  }
}
