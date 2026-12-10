import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import {
  CloudinaryStorageError,
  deleteRawFileFromCloudinary,
  downloadRawFileFromCloudinary,
  isCloudinaryStorageConfigured,
  uploadRawFileToCloudinary,
} from "@/lib/cloudinary-storage";

export class StudyMaterialFileError extends Error {}

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".xlsx",
  ".xls",
  ".csv",
  ".txt",
  ".md",
]);

const MAX_MATERIAL_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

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

const STORED_NAME_PATTERN =
  /^[0-9a-f-]+\.(?:pdf|docx|xlsx|xls|csv|txt|md)$/i;

function isValidFileSignature(extension: string, buffer: Buffer): boolean {
  if (extension === ".pdf") {
    return buffer.toString("ascii", 0, 5) === "%PDF-";
  }
  if (extension === ".docx" || extension === ".xlsx") {
    return buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  if (extension === ".xls") {
    return buffer
      .subarray(0, 8)
      .equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  }
  return true;
}

function getMaterialsDirectory(): string {
  return path.join(process.cwd(), "uploads", "materials");
}

export async function saveStudyMaterialFile(file: File) {
  if (!file.size) {
    throw new StudyMaterialFileError("Tệp tải lên đang trống.");
  }
  if (file.size > MAX_MATERIAL_SIZE_BYTES) {
    throw new StudyMaterialFileError(
      "Kích thước tệp vượt quá giới hạn tối đa 20 MB.",
    );
  }
  if (file.name.length > 255) {
    throw new StudyMaterialFileError("Tên tệp không được vượt quá 255 ký tự.");
  }

  const extension = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new StudyMaterialFileError(
      "Chỉ hỗ trợ tài liệu định dạng PDF, DOCX, XLSX, XLS, CSV, TXT hoặc MD.",
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!isValidFileSignature(extension, buffer)) {
    throw new StudyMaterialFileError(
      "Nội dung tệp không khớp với phần mở rộng đã chọn.",
    );
  }

  const storedName = `${randomUUID()}${extension}`;

  if (!isCloudinaryStorageConfigured()) {
    throw new StudyMaterialFileError(
      "Máy chủ chưa cấu hình Cloudinary để lưu tài liệu học tập.",
    );
  }

  try {
    await uploadRawFileToCloudinary(buffer, `study-materials/${storedName}`);
  } catch (err) {
    if (err instanceof CloudinaryStorageError) {
      throw new StudyMaterialFileError(err.message);
    }
    throw err;
  }

  return {
    stored_name: storedName,
    file_name: path.basename(file.name).replace(/[\r\n]/g, ""),
    file_size: file.size,
    mime_type: MIME_BY_EXT[extension] || "application/octet-stream",
  };
}

export async function readStudyMaterialFile(storedName: string) {
  if (!STORED_NAME_PATTERN.test(storedName)) {
    throw new StudyMaterialFileError("Tên tệp lưu trữ không hợp lệ.");
  }

  if (isCloudinaryStorageConfigured()) {
    try {
      const cloudBuffer = await downloadRawFileFromCloudinary(
        `study-materials/${storedName}`,
      );
      if (cloudBuffer) {
        return cloudBuffer;
      }
    } catch (err) {
      if (err instanceof CloudinaryStorageError) {
        throw new StudyMaterialFileError(err.message);
      }
      throw err;
    }
  }

  const filePath = path.join(getMaterialsDirectory(), storedName);
  return readFile(filePath);
}

export async function safeDeleteStudyMaterialFile(storedName: string) {
  if (!STORED_NAME_PATTERN.test(storedName)) return;
  if (isCloudinaryStorageConfigured()) {
    await deleteRawFileFromCloudinary(`study-materials/${storedName}`);
  }
  try {
    await unlink(path.join(getMaterialsDirectory(), storedName));
  } catch {
    // Bỏ qua nếu tệp đã bị xóa trước đó
  }
}

export function canInlinePreview(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return ext === ".pdf" || ext === ".txt" || ext === ".md" || ext === ".csv";
}
