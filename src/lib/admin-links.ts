export const ADMIN_USERS_LIST_PATH = "/admin/users";
export const ADMIN_SPECIALIZATIONS_PATH = "/admin/specializations";

/**
 * Đường dẫn chuẩn để Admin mở hồ sơ chi tiết của giáo viên/người dùng
 * (phục vụ kiểm tra thông tin, chuyên môn và khóa/khôi phục tài khoản).
 */
export function getAdminUserProfileHref(userId: string): string {
  return `/admin/users/${encodeURIComponent(userId)}`;
}

/**
 * API cập nhật trạng thái khóa/mở khóa hoặc khôi phục tài khoản từ thùng rác.
 */
export function getAdminUserActionApi(userId: string): string {
  return `/api/admin/users/${encodeURIComponent(userId)}`;
}

