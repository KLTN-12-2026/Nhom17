"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import MathText from "@/components/common/math-text";
import SpecializationsReviewPanel, {
  type AdminSpecializationRequestItem,
} from "@/components/admin/specializations-review-panel";
import type { SerializedSubjectOption } from "@/lib/specializations";
import DeleteUserDialog from "./delete-user-dialog";

export interface AdminUserDetailData {
  _id: string;
  name: string;
  email: string;
  phone_number: string;
  school_name: string;
  date_of_birth: string;
  role: "admin" | "instructor" | "student";
  status: "active" | "disabled";
  is_active: boolean;
  is_deleted: boolean;
  deleted_at: string | null;
  locked_at: string | null;
  createdAt: string;
}

interface AdminUserProfileDetailProps {
  user: AdminUserDetailData;
  currentAdminId: string;
  stats: {
    questionCount: number;
    examCount: number;
    roadmapCount: number;
    attemptCount: number;
  };
  recentQuestions: Array<{
    _id: string;
    content: string;
    difficulty_level: string;
    createdAt: string;
  }>;
  recognizedSpecializations: SerializedSubjectOption[];
  specializationRequests: AdminSpecializationRequestItem[];
}

export default function AdminUserProfileDetail({
  user: initialUser,
  currentAdminId,
  stats,
  recentQuestions,
  recognizedSpecializations,
  specializationRequests,
}: AdminUserProfileDetailProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [prevInitialUser, setPrevInitialUser] =
    useState<AdminUserDetailData>(initialUser);
  const [user, setUser] = useState<AdminUserDetailData>(initialUser);

  if (initialUser !== prevInitialUser) {
    setPrevInitialUser(initialUser);
    setUser(initialUser);
  }
  const [isBusy, setIsBusy] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const isSelf = user._id === currentAdminId;

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  async function handleToggleLock() {
    if (isSelf && user.status === "active") {
      showToast("error", "Bạn không thể tự khóa tài khoản của chính mình!");
      return;
    }

    const nextStatus = user.status === "active" ? "disabled" : "active";
    setIsBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${user._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể cập nhật trạng thái tài khoản.");
      }

      setUser((prev) => ({
        ...prev,
        status: nextStatus,
        is_active: nextStatus === "active",
        locked_at: nextStatus === "disabled" ? new Date().toISOString() : null,
      }));
      showToast(
        "success",
        nextStatus === "disabled"
          ? `Đã khóa tài khoản [${user.name}] và chặn mọi phiên đăng nhập.`
          : `Đã mở khóa tài khoản [${user.name}].`,
      );
      startTransition(() => router.refresh());
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Thao tác thất bại.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleMoveToTrash() {
    if (isBusy || isSelf || user.is_deleted) return;

    setIsBusy(true);
    setDeleteError("");
    try {
      const res = await fetch(`/api/admin/users/${user._id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể chuyển vào thùng rác.");
      }
      if (data.user?._id !== user._id || data.user.is_deleted !== true) {
        throw new Error("Máy chủ chưa xác nhận chuyển tài khoản vào thùng rác.");
      }

      setUser((prev) => ({
        ...prev,
        is_deleted: true,
        deleted_at: data.user.deleted_at,
        status: data.user.status,
        is_active: data.user.is_active,
        locked_at: data.user.locked_at,
      }));
      setIsDeleteDialogOpen(false);
      showToast("success", data.message || "Đã chuyển vào thùng rác và khóa quyền truy cập.");
      startTransition(() => router.refresh());
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Thao tác thất bại.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRestore(unlock: boolean) {
    setIsBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${user._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", unlock }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể khôi phục tài khoản.");
      }

      setUser((prev) => ({
        ...prev,
        is_deleted: false,
        deleted_at: null,
        status: unlock ? "active" : "disabled",
        is_active: unlock,
        locked_at: unlock ? null : prev.locked_at,
      }));
      showToast("success", data.message || "Đã khôi phục tài khoản thành công.");
      startTransition(() => router.refresh());
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Thao tác thất bại.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  const roleLabels = {
    admin: "Admin",
    instructor: "Giáo viên",
    student: "Học viên",
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-xl text-xs font-bold text-white bg-slate-900">
          <span
            className={`px-2 py-0.5 rounded ${
              toast.type === "success" ? "bg-emerald-600" : "bg-rose-600"
            }`}
          >
            {toast.type === "success" ? "✓" : "⚠"}
          </span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={user.is_deleted ? "/admin/users?tab=trash" : "/admin/users"}
            prefetch={false}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition"
          >
            {user.is_deleted ? "← Mở thùng rác" : "← Quay lại Quản lý tài khoản"}
          </Link>
          {isPending && (
            <span className="text-xs font-medium text-indigo-500 animate-pulse">
              Đang đồng bộ...
            </span>
          )}
        </div>
        <span className="text-xs font-mono text-slate-400">
          ID: {user._id}
        </span>
      </div>

      {/* Header Card + Quick Admin Security Actions */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-600 text-white font-black text-xl flex items-center justify-center shrink-0">
              {user.name?.charAt(0).toUpperCase() || "U"}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  {user.name}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
                  {roleLabels[user.role]}
                </span>
                {user.is_deleted ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
                    Trong thùng rác • Đã khóa
                  </span>
                ) : user.status === "disabled" ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                    Đã bị khóa
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    Đang hoạt động
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {user.email}
                {user.phone_number ? ` • ${user.phone_number}` : ""}
              </p>
              {user.deleted_at && (
                <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                  Đã chuyển vào thùng rác lúc:{" "}
                  {new Date(user.deleted_at).toLocaleString("vi-VN")}
                </p>
              )}
            </div>
          </div>

          {!isSelf && (
            <div className="flex flex-wrap items-center gap-2.5">
              {user.is_deleted ? (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRestore(true)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                  >
                    Khôi phục &amp; Mở khóa
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRestore(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                  >
                    Khôi phục (Giữ khóa)
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleToggleLock}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition disabled:opacity-50 cursor-pointer ${
                      user.status === "active"
                        ? "bg-amber-600 hover:bg-amber-700 text-white"
                        : "bg-emerald-600 hover:bg-emerald-700 text-white"
                    }`}
                  >
                    {user.status === "active"
                      ? "Khóa tài khoản"
                      : "Mở khóa tài khoản"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setDeleteError("");
                      setIsDeleteDialogOpen(true);
                    }}
                    className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                  >
                    Chuyển vào thùng rác
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Profile Info & Activity Metrics */}
        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-400 block mb-1">Ngày sinh</span>
            <strong className="text-slate-800 dark:text-slate-200">
              {user.date_of_birth || "Chưa cập nhật"}
            </strong>
          </div>
          {user.role !== "admin" && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
              <span className="text-slate-400 block mb-1">Đơn vị trường học</span>
              <strong className="text-slate-800 dark:text-slate-200">
                {user.school_name || "Chưa cập nhật"}
              </strong>
            </div>
          )}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-400 block mb-1">Câu hỏi đã tạo</span>
            <strong className="text-slate-800 dark:text-slate-200">
              {stats.questionCount} câu hỏi
            </strong>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
            <span className="text-slate-400 block mb-1">Đề thi / Lộ trình / Lượt thi</span>
            <strong className="text-slate-800 dark:text-slate-200">
              {stats.examCount} đề • {stats.roadmapCount} lộ trình • {stats.attemptCount} lượt
            </strong>
          </div>
        </div>
      </section>

      {/* Teacher Specializations Section */}
      {user.role === "instructor" && (
        <section className="space-y-4">
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              Chuyên môn được công nhận ({recognizedSpecializations.length})
            </h3>
            {recognizedSpecializations.length === 0 ? (
              <p className="text-xs text-slate-500">
                Giáo viên này chưa có môn chuyên môn nào được công nhận.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {recognizedSpecializations.map((spec) => (
                  <span
                    key={spec._id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {spec.subject_name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              Lịch sử đăng ký chuyên môn của giáo viên
            </h3>
            <SpecializationsReviewPanel
              initialRequests={specializationRequests}
              hideTeacherColumn
            />
          </div>
        </section>
      )}

      {/* Recent Authored Questions */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
          Câu hỏi đã đóng góp gần đây ({stats.questionCount})
        </h3>
        {recentQuestions.length === 0 ? (
          <p className="text-xs text-slate-500">
            Tài khoản này chưa tạo câu hỏi nào.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentQuestions.map((q) => (
              <li key={q._id} className="py-3 flex items-start justify-between gap-4 text-xs">
                <span className="text-slate-800 dark:text-slate-200 line-clamp-2">
                  <MathText text={q.content} />
                </span>
                <span className="shrink-0 text-slate-400">
                  {new Date(q.createdAt).toLocaleDateString("vi-VN")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isDeleteDialogOpen && (
        <DeleteUserDialog
          user={user}
          isDeleting={isBusy}
          error={deleteError}
          onCancel={() => setIsDeleteDialogOpen(false)}
          onConfirm={handleMoveToTrash}
        />
      )}
    </div>
  );
}
