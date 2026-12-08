export function getAdminUserProfileHref(userId: string): string {
  return `/admin/users/${encodeURIComponent(userId)}`;
}

