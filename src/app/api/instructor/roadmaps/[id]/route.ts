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
import { safeDeleteRoadmapFile } from "@/lib/roadmap-files";
import { LearningProgress, Order, Roadmap } from "@/models";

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
    const previousFileUrls = new Set(
      getRoadmapContents(roadmap)
        .map((c) => c.resource_url || "")
        .filter(Boolean),
    );
    const nextFileUrls = new Set(
      parsed.data.contents.map((c) => c.resource_url || "").filter(Boolean),
    );

    roadmap.title = parsed.data.title;
    roadmap.subject_id = new mongoose.Types.ObjectId(parsed.data.subject_id);
    roadmap.description = parsed.data.description;
    roadmap.price = parsed.data.price;
    roadmap.cover_image = parsed.data.cover_image;
    roadmap.is_published = parsed.data.is_published;
    roadmap.contents = toRoadmapContents(parsed.data.contents);
    roadmap.stages = toRoadmapStages(parsed.data.stages);
    await roadmap.save();
    const roadmapData = roadmap.toObject();

    // Dọn dẹp file ảnh bìa hoặc tài liệu cũ không còn được sử dụng
    if (previousCover && previousCover !== parsed.data.cover_image) {
      await safeDeleteRoadmapFile(previousCover);
    }
    for (const oldUrl of previousFileUrls) {
      if (!nextFileUrls.has(oldUrl)) {
        await safeDeleteRoadmapFile(oldUrl);
      }
    }

    return NextResponse.json({
      success: true,
      roadmap: roadmapData,
      message: "Đã cập nhật lộ trình.",
    });
  } catch (error) {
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
