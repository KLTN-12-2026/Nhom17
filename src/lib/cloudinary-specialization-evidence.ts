import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { isCloudinaryStorageConfigured } from "@/lib/cloudinary-storage";
import {
  specializationEvidenceMaxBytes,
  type SpecializationEvidenceKind,
} from "@/lib/specialization-evidence";

export interface SpecializationEvidenceFile {
  kind: SpecializationEvidenceKind;
  public_id: string;
  resource_type: "image";
  format: "pdf" | "jpg" | "png" | "webp";
}

export function isSpecializationEvidenceStorageConfigured() {
  return isCloudinaryStorageConfigured();
}

export function detectSpecializationEvidenceFormat(bytes: Buffer) {
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "pdf";
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

export async function uploadSpecializationEvidence(
  bytes: Buffer,
  kind: SpecializationEvidenceKind,
  format: SpecializationEvidenceFile["format"],
): Promise<SpecializationEvidenceFile> {
  if (!isCloudinaryStorageConfigured()) {
    throw new Error("Cloudinary storage is not configured");
  }
  if (bytes.length > specializationEvidenceMaxBytes) {
    throw new Error("Specialization evidence exceeds upload limit");
  }

  const publicId = `specialization-evidence/${randomUUID()}`;
  const uploaded = await new Promise<SpecializationEvidenceFile>((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        resource_type: "image",
        type: "authenticated",
        allowed_formats: [format],
        overwrite: false,
        timeout: 25_000,
      },
      (error, result) => {
        if (error || !result ||
          result.public_id !== publicId ||
          result.type !== "authenticated" ||
          result.resource_type !== "image" ||
          result.format !== format) {
          reject(new Error("Cloudinary did not confirm an authenticated evidence upload"));
          return;
        }
        resolve({ kind, public_id: publicId, resource_type: "image", format });
      },
    ).end(bytes);
  });
  return uploaded;
}

export async function discardUnlinkedSpecializationEvidence(evidence: SpecializationEvidenceFile) {
  if (!isCloudinaryStorageConfigured()) return;
  try {
    await cloudinary.uploader.destroy(evidence.public_id, {
      resource_type: evidence.resource_type,
      type: "authenticated",
    });
  } catch {
    console.warn("Could not remove an unlinked specialization evidence upload");
  }
}

export function signSpecializationEvidenceDownload(evidence: SpecializationEvidenceFile) {
  isCloudinaryStorageConfigured();
  return cloudinary.utils.private_download_url(evidence.public_id, evidence.format, {
    resource_type: evidence.resource_type,
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + 300,
  });
}
