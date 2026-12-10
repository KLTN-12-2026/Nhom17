import { v2 as cloudinary } from "cloudinary";

export class CloudinaryStorageError extends Error {}

export function isCloudinaryStorageConfigured(): boolean {
  const current = cloudinary.config();
  if (current.cloud_name && current.api_key && current.api_secret) {
    return true;
  }

  if (
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  ) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }

  const resolved = cloudinary.config();
  return Boolean(resolved.cloud_name && resolved.api_key && resolved.api_secret);
}

export async function uploadRawFileToCloudinary(
  buffer: Buffer,
  publicId: string,
): Promise<void> {
  if (!isCloudinaryStorageConfigured()) {
    throw new CloudinaryStorageError(
      "Máy chủ chưa cấu hình thông tin kết nối Cloudinary.",
    );
  }

  await new Promise<void>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          public_id: publicId,
          resource_type: "raw",
          type: "authenticated",
          overwrite: false,
          timeout: 30_000,
        },
        (error, result) => {
          if (error || !result || result.public_id !== publicId) {
            const msg = error?.message || "";
            if (/file size too large|maximum is/i.test(msg)) {
              reject(
                new CloudinaryStorageError(
                  "Dung lượng tệp vượt quá giới hạn gói Cloudinary hiện tại (gói Free tối đa 10 MB/tệp).",
                ),
              );
              return;
            }
            reject(
              new CloudinaryStorageError(
                msg
                  ? `Không thể tải tệp lên Cloudinary: ${msg}`
                  : "Cloudinary không xác nhận được quá trình tải lên.",
              ),
            );
            return;
          }
          resolve();
        },
      )
      .end(buffer);
  });
}

export async function downloadRawFileFromCloudinary(
  publicId: string,
): Promise<Buffer | null> {
  if (!isCloudinaryStorageConfigured()) {
    return null;
  }

  const signedUrl = cloudinary.utils.private_download_url(publicId, "", {
    resource_type: "raw",
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + 300,
  });

  const response = await fetch(signedUrl, { cache: "no-store" });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new CloudinaryStorageError(
      `Không thể tải tệp từ Cloudinary (HTTP ${response.status}).`,
    );
  }

  return Buffer.from(await response.arrayBuffer());
}

export async function deleteRawFileFromCloudinary(
  publicId: string,
): Promise<void> {
  if (!isCloudinaryStorageConfigured()) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: "raw",
      type: "authenticated",
    });
  } catch {
    console.warn(`Không thể xóa tệp ${publicId} trên Cloudinary.`);
  }
}

export async function rawFileExistsInCloudinary(
  publicId: string,
): Promise<boolean> {
  if (!isCloudinaryStorageConfigured()) {
    return false;
  }

  try {
    await cloudinary.api.resource(publicId, {
      resource_type: "raw",
      type: "authenticated",
    });
    return true;
  } catch (error: unknown) {
    const errObj = error as
      | { http_code?: number; error?: { http_code?: number } }
      | undefined;
    const status = errObj?.http_code ?? errObj?.error?.http_code;
    if (status !== 404) {
      console.warn(
        `Không thể kiểm tra tệp ${publicId} trên Cloudinary:`,
        error,
      );
    }
    return false;
  }
}

export async function uploadPublicImageToCloudinary(
  buffer: Buffer,
  publicId: string,
): Promise<string> {
  if (!isCloudinaryStorageConfigured()) {
    throw new CloudinaryStorageError(
      "Máy chủ chưa cấu hình thông tin kết nối Cloudinary.",
    );
  }

  return new Promise<string>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          public_id: publicId,
          resource_type: "image",
          type: "upload",
          overwrite: false,
          timeout: 30_000,
        },
        (error, result) => {
          if (error || !result?.secure_url) {
            const msg = error?.message || "";
            if (/file size too large|maximum is/i.test(msg)) {
              reject(
                new CloudinaryStorageError(
                  "Dung lượng ảnh vượt quá giới hạn gói Cloudinary hiện tại (gói Free tối đa 10 MB/tệp).",
                ),
              );
              return;
            }
            reject(
              new CloudinaryStorageError(
                msg
                  ? `Không thể tải ảnh lên Cloudinary: ${msg}`
                  : "Cloudinary không xác nhận được quá trình tải ảnh lên.",
              ),
            );
            return;
          }
          resolve(result.secure_url);
        },
      )
      .end(buffer);
  });
}

export async function deletePublicImageFromCloudinary(
  publicId: string,
): Promise<void> {
  if (!isCloudinaryStorageConfigured()) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      type: "upload",
    });
  } catch {
    console.warn(`Không thể xóa ảnh ${publicId} trên Cloudinary.`);
  }
}

const CLOUDINARY_COVER_URL_PATTERN =
  /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/(?:v\d+\/)?(roadmap-covers\/[a-zA-Z0-9_-]+)(?:\.[a-z0-9]+)?(?:\?.*)?$/i;

export function extractCloudinaryCoverPublicId(url: string): string | null {
  return CLOUDINARY_COVER_URL_PATTERN.exec(url)?.[1] || null;
}

