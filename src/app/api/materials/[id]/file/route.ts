import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  canInlinePreview,
  readStudyMaterialFile,
  StudyMaterialFileError,
} from "@/lib/material-files";
import { buildMaterialPreviewPayload } from "@/lib/material-preview";
import { StudyMaterial } from "@/models/StudyMaterial";
import { getReadableStudyMaterials } from "@/lib/study-material-access";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, message: "ID tài liệu không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    await connectDB();
    const storedMaterial = await StudyMaterial.findById(id).lean();
    const [readable] = storedMaterial ? await getReadableStudyMaterials(user, [storedMaterial]) : [];
    if (!readable) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy tài liệu." },
        { status: 404 },
      );
    }

    const { material } = readable;
    const buffer = await readStudyMaterialFile(material.stored_name);
    const { searchParams } = new URL(request.url);
    if (searchParams.get("preview") === "1") {
      const payload = await buildMaterialPreviewPayload(
        buffer,
        material.file_name,
      );
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const forceDownload = searchParams.get("download") === "1";
    const disposition =
      !forceDownload && canInlinePreview(material.file_name)
        ? "inline"
        : "attachment";

    const safeFileName = encodeURIComponent(material.file_name);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": material.mime_type || "application/octet-stream",
        "Content-Disposition": `${disposition}; filename*=UTF-8''${safeFileName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "ENOENT") {
      return NextResponse.json(
        {
          success: false,
          message:
            "Không tìm thấy tệp tài liệu trên Cloudinary hoặc máy chủ cục bộ.",
        },
        { status: 404 },
      );
    }
    if (error instanceof StudyMaterialFileError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 400 },
      );
    }
    console.error("GET /api/materials/[id]/file error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể mở tệp tài liệu." },
      { status: 500 },
    );
  }
}
