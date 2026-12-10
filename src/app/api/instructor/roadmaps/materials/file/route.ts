import path from "node:path";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  canAttachRoadmapUpload,
  getRoadmapMaterialFilename,
  readRoadmapMaterialFile,
  RoadmapUploadError,
} from "@/lib/roadmap-files";
import { canInlinePreview } from "@/lib/material-files";
import { buildMaterialPreviewPayload } from "@/lib/material-preview";
import { Roadmap } from "@/models";

export const runtime = "nodejs";

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

export async function GET(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get("url")?.trim() || "";
  const forceDownload = searchParams.get("download") === "1";

  const filename = getRoadmapMaterialFilename(rawUrl);
  if (!filename) {
    return NextResponse.json(
      { success: false, message: "Đường dẫn tệp tài liệu không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    await connectDB();

    if (!canAttachRoadmapUpload(rawUrl, user)) {
      const ownedByRoadmap = await Roadmap.exists({
        ...(user.role === "admin" ? {} : { teacher_id: user.id }),
        $or: [
          { "contents.resource_url": rawUrl },
          { "stages.contents.resource_url": rawUrl },
        ],
      });
      if (!ownedByRoadmap) {
        return NextResponse.json(
          { success: false, message: "Bạn không có quyền truy cập tệp tài liệu này." },
          { status: 403 },
        );
      }
    }

    let buffer: Buffer;
    try {
      buffer = await readRoadmapMaterialFile(filename, false);
    } catch (readErr: unknown) {
      if ((readErr as { code?: string })?.code === "ENOENT") {
        return NextResponse.json(
          {
            success: false,
            message:
              "Không tìm thấy tệp vật lý trên Cloudinary hoặc máy chủ cục bộ.",
          },
          { status: 404 },
        );
      }
      if (readErr instanceof RoadmapUploadError) {
        return NextResponse.json(
          { success: false, message: readErr.message },
          { status: 400 },
        );
      }
      throw readErr;
    }

    const ext = path.extname(filename).toLowerCase();
    if (searchParams.get("preview") === "1") {
      const displayName = searchParams.get("name")?.trim() || filename;
      const resolvedName = path.extname(displayName) ? displayName : filename;
      const payload = await buildMaterialPreviewPayload(buffer, resolvedName);
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const disposition =
      !forceDownload && canInlinePreview(filename) ? "inline" : "attachment";
    const safeFileName = encodeURIComponent(filename);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": MIME_BY_EXT[ext] || "application/octet-stream",
        "Content-Disposition": `${disposition}; filename*=UTF-8''${safeFileName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/instructor/roadmaps/materials/file error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể mở tệp tài liệu." },
      { status: 500 },
    );
  }
}

