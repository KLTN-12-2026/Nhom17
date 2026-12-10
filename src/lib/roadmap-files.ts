import { randomUUID } from "node:crypto";
import { access, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import {
  CloudinaryStorageError,
  deletePublicImageFromCloudinary,
  deleteRawFileFromCloudinary,
  downloadRawFileFromCloudinary,
  extractCloudinaryCoverPublicId,
  isCloudinaryStorageConfigured,
  rawFileExistsInCloudinary,
  uploadPublicImageToCloudinary,
  uploadRawFileToCloudinary,
} from "@/lib/cloudinary-storage";

export type RoadmapUploadKind = "cover" | "assessment" | "material";

export class RoadmapUploadError extends Error {}

const extensionSets: Record<RoadmapUploadKind, Set<string>> = {
  cover: new Set([".jpg", ".jpeg", ".png", ".webp"]),
  assessment: new Set([".xlsx", ".xls", ".csv", ".docx", ".txt", ".md"]),
  material: new Set([".pdf", ".docx", ".xlsx", ".xls", ".csv", ".txt", ".md"]),
};

const sizeLimits: Record<RoadmapUploadKind, number> = {
  cover: 5 * 1024 * 1024,
  assessment: 15 * 1024 * 1024,
  material: 20 * 1024 * 1024,
};

const roadmapUploadFilenamePattern =
  /^\/uploads\/roadmaps\/([0-9a-f-]+\.(?:jpg|jpeg|png|webp|xlsx|xls|csv|docx|pdf|txt|md))$/i;

export function getRoadmapUploadFilename(url: string) {
  return roadmapUploadFilenamePattern.exec(url)?.[1] || null;
}

export function getRoadmapMaterialFilename(url: string) {
  const filename = getRoadmapUploadFilename(url);
  if (!filename || !/\.(?:xlsx|xls|csv|docx|pdf|txt|md)$/i.test(filename)) {
    return null;
  }
  return filename;
}

export function canAttachRoadmapUpload(url: string, user: { id: string; role: string }) {
  const filename = getRoadmapUploadFilename(url);
  return Boolean(filename && (user.role === "admin" || filename.startsWith(`${user.id}-`)));
}

function isValidFileSignature(extension: string, buffer: Buffer) {
  if (extension === ".png") {
    return buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  }
  if (extension === ".jpg" || extension === ".jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (extension === ".webp") {
    return (
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    );
  }
  if (extension === ".pdf") {
    return buffer.toString("ascii", 0, 5) === "%PDF-";
  }
  if ([".xlsx", ".docx"].includes(extension)) {
    return buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  if (extension === ".xls") {
    return buffer
      .subarray(0, 8)
      .equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  }
  return true;
}

export async function saveRoadmapFile(file: File, kind: RoadmapUploadKind, ownerId?: string) {
  if (!file.size) {
    throw new RoadmapUploadError("Tệp tải lên đang trống.");
  }
  if (file.size > sizeLimits[kind]) {
    throw new RoadmapUploadError(
      `Kích thước tệp vượt quá giới hạn ${Math.round(sizeLimits[kind] / 1024 / 1024)} MB.`,
    );
  }
  if (file.name.length > 255) {
    throw new RoadmapUploadError("Tên tệp không được vượt quá 255 ký tự.");
  }

  const extension = path.extname(file.name).toLowerCase();
  if (!extensionSets[kind].has(extension)) {
    throw new RoadmapUploadError(
      kind === "cover"
        ? "Ảnh bìa chỉ hỗ trợ JPG, PNG hoặc WebP."
        : kind === "assessment"
          ? "File câu hỏi chỉ hỗ trợ XLSX, XLS, CSV, DOCX, TXT hoặc MD."
          : "Tài liệu chỉ hỗ trợ PDF, XLSX, XLS, CSV, DOCX, TXT hoặc MD.",
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!isValidFileSignature(extension, buffer)) {
    throw new RoadmapUploadError("Định dạng nội dung tệp không khớp với phần mở rộng.");
  }

  if (ownerId && !/^[a-f\d]{24}$/i.test(ownerId)) throw new RoadmapUploadError("Mã người tải tệp không hợp lệ.");

  if (!isCloudinaryStorageConfigured()) {
    throw new RoadmapUploadError(
      "Máy chủ chưa cấu hình Cloudinary để lưu tệp lộ trình.",
    );
  }

  const cleanFileName = path.basename(file.name).replace(/[\r\n]/g, "");

  if (kind === "cover") {
    const coverPublicId = `roadmap-covers/${ownerId ? `${ownerId}-` : ""}${randomUUID()}`;
    try {
      const secureUrl = await uploadPublicImageToCloudinary(
        buffer,
        coverPublicId,
      );
      return {
        url: secureUrl,
        file_name: cleanFileName,
      };
    } catch (err) {
      if (err instanceof CloudinaryStorageError) {
        throw new RoadmapUploadError(err.message);
      }
      throw err;
    }
  }

  const ownerPrefix = ownerId ? `${ownerId}-` : "";
  const storedName = `${ownerPrefix}${randomUUID()}${extension}`;

  try {
    await uploadRawFileToCloudinary(buffer, `roadmap-materials/${storedName}`);
  } catch (err) {
    if (err instanceof CloudinaryStorageError) {
      throw new RoadmapUploadError(err.message);
    }
    throw err;
  }

  return {
    url: `/uploads/roadmaps/${storedName}`,
    file_name: cleanFileName,
  };
}

export async function roadmapMaterialFileExists(
  filename: string,
): Promise<boolean> {
  if (!getRoadmapMaterialFilename(`/uploads/roadmaps/${filename}`)) {
    return false;
  }

  if (
    isCloudinaryStorageConfigured() &&
    (await rawFileExistsInCloudinary(`roadmap-materials/${filename}`))
  ) {
    return true;
  }

  try {
    await access(path.join(process.cwd(), "uploads", "roadmaps", filename));
    return true;
  } catch {
    return false;
  }
}

export async function readRoadmapMaterialFile(
  filename: string,
  privateOnly = false,
): Promise<Buffer> {
  if (!getRoadmapMaterialFilename(`/uploads/roadmaps/${filename}`)) {
    throw new RoadmapUploadError("Đường dẫn tệp tải lên không hợp lệ.");
  }

  if (isCloudinaryStorageConfigured()) {
    try {
      const cloudBuffer = await downloadRawFileFromCloudinary(
        `roadmap-materials/${filename}`,
      );
      if (cloudBuffer) {
        return cloudBuffer;
      }
    } catch (err) {
      if (err instanceof CloudinaryStorageError) {
        throw new RoadmapUploadError(err.message);
      }
      throw err;
    }
  }

  const privatePath = path.join(process.cwd(), "uploads", "roadmaps", filename);
  try {
    return await readFile(privatePath);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (privateOnly || code !== "ENOENT") {
      throw error;
    }
  }

  return readFile(
    path.join(process.cwd(), "public", "uploads", "roadmaps", filename),
  );
}

export async function deleteRoadmapFile(url: string) {
  const cloudCoverPublicId = extractCloudinaryCoverPublicId(url);
  if (cloudCoverPublicId) {
    await deletePublicImageFromCloudinary(cloudCoverPublicId);
    return;
  }

  const filename = getRoadmapUploadFilename(url);
  if (!filename) {
    throw new RoadmapUploadError("Đường dẫn tệp tải lên không hợp lệ.");
  }

  if (getRoadmapMaterialFilename(url) && isCloudinaryStorageConfigured()) {
    await deleteRawFileFromCloudinary(`roadmap-materials/${filename}`);
  }

  const candidatePaths = [
    path.join(process.cwd(), "uploads", "roadmaps", filename),
    path.join(process.cwd(), "public", "uploads", "roadmaps", filename),
  ];

  let deleted = false;
  for (const filePath of candidatePaths) {
    try {
      await unlink(filePath);
      deleted = true;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code !== "ENOENT") {
        throw err;
      }
    }
  }

  if (!deleted && !isCloudinaryStorageConfigured()) {
    throw new RoadmapUploadError("Không tìm thấy tệp để xóa.");
  }
}

export async function safeDeleteRoadmapFile(url: string) {
  if (
    !url ||
    (!getRoadmapUploadFilename(url) && !extractCloudinaryCoverPublicId(url))
  ) {
    return;
  }
  try {
    await deleteRoadmapFile(url);
  } catch {
    // Bỏ qua nếu tệp đã bị xóa trước đó
  }
}
