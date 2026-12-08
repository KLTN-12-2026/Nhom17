"use client";

import React, { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getAdminUserProfileHref } from "@/lib/admin-links";
import {
  specializationEvidenceHref,
  specializationEvidenceLabels,
  type SpecializationEvidenceKind,
} from "@/lib/specialization-evidence";

export interface AdminSpecializationRequestItem {
  _id: string;
  user_id: string;
  teacher_name: string;
  teacher_email: string;
  teacher_phone?: string;
  teacher_school?: string;
  teacher_status?: "active" | "disabled";
  teacher_is_deleted?: boolean;
  subject_id: string;
  subject_name: string;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  evidence_kind?: SpecializationEvidenceKind;
}

interface SpecializationsReviewPanelProps {
  initialRequests: AdminSpecializationRequestItem[];
  hideTeacherColumn?: boolean;
  onChanged?: () => void;
}

const STATUS_BADGE = {
  pending: {
    label: "Chờ duyệt",
    cls: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  approved: {
    label: "Đã duyệt",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  rejected: {
    label: "Từ chối",
    cls: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
    dot: "bg-rose-500",
  },
};

export default function SpecializationsReviewPanel({
  initialRequests,
  hideTeacherColumn = false,
  onChanged,
}: SpecializationsReviewPanelProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [prevInitialRequests, setPrevInitialRequests] =
    useState<AdminSpecializationRequestItem[]>(initialRequests);
  const [requests, setRequests] =
    useState<AdminSpecializationRequestItem[]>(initialRequests);

  if (initialRequests !== prevInitialRequests) {
    setPrevInitialRequests(initialRequests);
    setRequests(initialRequests);
  }
  const [statusFilter, setStatusFilter] = useState<
    "all" | "pending" | "approved" | "rejected"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingItem, setRejectingItem] =
    useState<AdminSpecializationRequestItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const counts = useMemo(() => {
    const pending = requests.filter((r) => r.status === "pending").length;
    const approved = requests.filter((r) => r.status === "approved").length;
    const rejected = requests.filter((r) => r.status === "rejected").length;
    return { pending, approved, rejected, total: requests.length };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((item) => {
      const matchStatus =
        statusFilter === "all" || item.status === statusFilter;
      const matchSearch =
        !q ||
        item.teacher_name.toLowerCase().includes(q) ||
        item.teacher_email.toLowerCase().includes(q) ||
        item.subject_name.toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });
  }, [requests, statusFilter, searchQuery]);

  async function handleApprove(item: AdminSpecializationRequestItem) {
    setBusyId(item._id);
    try {
      const response = await fetch(`/api/admin/specializations/${item._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });

      const result = (await response.json()) as {
        success: boolean;
        error?: string;
        message?: string;
        request?: {
          status: "approved";
          rejection_reason: string;
          reviewed_at: string | null;
        };
      };

      if (!response.ok || !result.success) {
        throw new Error(result.error ?? "Không thể duyệt yêu cầu chuyên môn.");
      }

      setRequests((prev) =>
        prev.map((row) =>
          row._id === item._id
            ? {
                ...row,
                status: "approved",
                rejection_reason: "",
                reviewed_at: result.request?.reviewed_at || new Date().toISOString(),
              }
            : row,
        ),
      );
      showToast(
        "success",
        result.message ?? `Đã duyệt môn ${item.subject_name} cho ${item.teacher_name}.`,
      );
      onChanged?.();
      startTransition(() => router.refresh());
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Thao tác duyệt thất bại.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectingItem) return;

    const trimmed = rejectionReason.trim();
    if (!trimmed) {
      setModalError("Vui lòng nhập lý do từ chối đăng ký chuyên môn.");
      return;
    }

    setModalError("");
    setBusyId(rejectingItem._id);

    try {
      const response = await fetch(
        `/api/admin/specializations/${rejectingItem._id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "reject",
            rejection_reason: trimmed,
          }),
        },
      );

      const result = (await response.json()) as {
        success: boolean;
        error?: string;
        message?: string;
        request?: {
          status: "rejected";
          rejection_reason: string;
          reviewed_at: string | null;
        };
      };

      if (!response.ok || !result.success) {
        throw new Error(result.error ?? "Không thể từ chối yêu cầu chuyên môn.");
      }

      const rejectedId = rejectingItem._id;
      setRequests((prev) =>
        prev.map((row) =>
          row._id === rejectedId
            ? {
                ...row,
                status: "rejected",
                rejection_reason: trimmed,
                reviewed_at: result.request?.reviewed_at || new Date().toISOString(),
              }
            : row,
        ),
      );
      setRejectingItem(null);
      setRejectionReason("");
      showToast("success", result.message ?? "Đã từ chối đăng ký chuyên môn.");
      onChanged?.();
      startTransition(() => router.refresh());
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Thao tác từ chối thất bại.",
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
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

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {!hideTeacherColumn && (
          <div className="relative flex-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên giáo viên, email hoặc môn học..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: "all", label: `Tất cả (${counts.total})` },
              { key: "pending", label: `Chờ duyệt (${counts.pending})` },
              { key: "approved", label: `Đã duyệt (${counts.approved})` },
              { key: "rejected", label: `Từ chối (${counts.rejected})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                statusFilter === tab.key
                  ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                  : "bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
          {isPending && (
            <span className="text-xs font-medium text-indigo-500 animate-pulse">
              Đang đồng bộ...
            </span>
          )}
        </div>
      </div>

      {/* Requests Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px] font-semibold border-b border-slate-100 dark:border-slate-800">
              <tr>
                {!hideTeacherColumn && <th className="py-3 px-4">Giáo viên</th>}
                <th className="py-3 px-4">Môn đăng ký</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Ngày gửi</th>
                <th className="py-3 px-4">Lý do từ chối / Ghi chú</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td
                    colSpan={hideTeacherColumn ? 5 : 6}
                    className="py-10 text-center text-slate-400"
                  >
                    Không có yêu cầu đăng ký chuyên môn nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((item) => {
                  const badge = STATUS_BADGE[item.status];
                  const isBusy = busyId === item._id;

                  return (
                    <tr
                      key={item._id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30"
                    >
                      {!hideTeacherColumn && (
                        <td className="py-3.5 px-4">
                          <Link
                            href={getAdminUserProfileHref(item.user_id)}
                            className="font-semibold text-sm text-indigo-600 hover:underline dark:text-indigo-400 block"
                          >
                            {item.teacher_name}
                          </Link>
                          <div className="text-[11px] text-slate-500">
                            {item.teacher_email}
                          </div>
                        </td>
                      )}
                      <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white">
                        {item.subject_name}
                        {item.evidence_kind && (
                          <a
                            href={specializationEvidenceHref(item._id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 block text-xs text-indigo-700 underline dark:text-indigo-300"
                          >
                            Xem minh chứng · {specializationEvidenceLabels[item.evidence_kind]}
                          </a>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${badge.dot}`}
                          />
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                        {new Date(item.submitted_at).toLocaleDateString("vi-VN")}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        {item.status === "rejected" ? (
                          <span className="text-rose-600 dark:text-rose-400 font-medium">
                            {item.rejection_reason}
                          </span>
                        ) : item.status === "approved" ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Đã công nhận chuyên môn
                          </span>
                        ) : (
                          <span className="text-slate-400">Đang chờ duyệt</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {item.status === "pending" ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleApprove(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer"
                            >
                              {isBusy ? "Đang xử lý..." : "Duyệt"}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingItem(item);
                                setRejectionReason(item.rejection_reason || "");
                                setModalError("");
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer"
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : item.status === "approved" ? (
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Đã công nhận
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Chờ GV đăng ký lại
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Nhập Lý Do Từ Chối */}
      {rejectingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Từ chối đăng ký chuyên môn
              </h3>
              <button
                type="button"
                onClick={() => setRejectingItem(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Giáo viên:{" "}
              <strong className="text-slate-800 dark:text-slate-200">
                {rejectingItem.teacher_name}
              </strong>{" "}
              • Môn:{" "}
              <strong className="text-slate-800 dark:text-slate-200">
                {rejectingItem.subject_name}
              </strong>
            </p>

            <form onSubmit={handleRejectConfirm} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Lý do từ chối *
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={500}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Ví dụ: Chưa bổ sung bằng cấp / chứng chỉ phù hợp với môn học..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              {modalError && (
                <p className="text-xs font-semibold text-rose-600">
                  ⚠ {modalError}
                </p>
              )}

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRejectingItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busyId === rejectingItem._id}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {busyId === rejectingItem._id
                    ? "Đang lưu..."
                    : "Xác nhận từ chối"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
