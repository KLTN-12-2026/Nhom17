"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getAdminUserProfileHref } from "@/lib/admin-links";
import MaterialPreviewModal, {
  canPreviewMaterialInModal,
  type MaterialPreviewTarget,
} from "./material-preview-modal";

export interface StudyMaterialTopicOption {
  _id: string;
  topic_name: string;
  is_locked?: boolean;
  canUpload?: boolean;
}

export interface StudyMaterialItem {
  _id: string;
  title: string;
  subject_id: string;
  subject_name?: string;
  topic_id?: string | null;
  topic_name?: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  uploaded_by?: {
    _id: string;
    name?: string;
  } | null;
  createdAt: string;
}

interface StudyMaterialsPanelProps {
  subjectId: string;
  subjectName: string;
  isSubjectLocked?: boolean;
  topics: StudyMaterialTopicOption[];
  currentUser?: {
    id: string;
    role: "admin" | "instructor" | "student";
  } | null;
  canUpload?: boolean;
  filterTopicId?: string;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StudyMaterialsPanel({
  subjectId,
  subjectName,
  isSubjectLocked = false,
  topics,
  currentUser = null,
  canUpload = false,
  filterTopicId = "all",
}: StudyMaterialsPanelProps) {
  const [materials, setMaterials] = useState<StudyMaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTopicFilter, setSelectedTopicFilter] =
    useState<string>(filterTopicId);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Upload form state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadTopicId, setUploadTopicId] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] =
    useState<MaterialPreviewTarget | null>(null);

  const [prevResetKey, setPrevResetKey] = useState(
    `${subjectId}_${filterTopicId}`,
  );
  const currentResetKey = `${subjectId}_${filterTopicId}`;
  if (prevResetKey !== currentResetKey) {
    setPrevResetKey(currentResetKey);
    setSelectedTopicFilter(filterTopicId || "all");
    setLoading(Boolean(subjectId));
    if (!subjectId) {
      setMaterials([]);
    }
  }

  const refreshMaterials = useCallback(async () => {
    if (!subjectId) return;
    try {
      const res = await fetch(
        `/api/materials?subjectId=${encodeURIComponent(subjectId)}`,
        { cache: "no-store" },
      );
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.materials)) {
        setMaterials(data.materials);
      } else {
        setErrorMsg(data.message || "Không thể tải danh sách tài liệu.");
      }
    } catch {
      setErrorMsg("Lỗi kết nối khi tải danh sách tài liệu.");
    }
  }, [subjectId]);

  useEffect(() => {
    if (!subjectId) return;

    let ignore = false;
    fetch(`/api/materials?subjectId=${encodeURIComponent(subjectId)}`, {
      cache: "no-store",
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (ignore) return;
        if (ok && data.success && Array.isArray(data.materials)) {
          setMaterials(data.materials);
          setErrorMsg("");
        } else {
          setErrorMsg(data.message || "Không thể tải danh sách tài liệu.");
        }
      })
      .catch(() => {
        if (!ignore) {
          setErrorMsg("Lỗi kết nối khi tải danh sách tài liệu.");
        }
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [subjectId]);

  const filteredMaterials = useMemo(() => {
    if (selectedTopicFilter === "all") return materials;
    if (selectedTopicFilter === "__subject_only__") {
      return materials.filter((m) => !m.topic_id);
    }
    return materials.filter((m) => String(m.topic_id) === selectedTopicFilter);
  }, [materials, selectedTopicFilter]);

  const topicLockedMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const t of topics) {
      map.set(String(t._id), Boolean(t.is_locked));
    }
    return map;
  }, [topics]);

  const uploadableTopics = useMemo(
    () => topics.filter((topic) => !topic.is_locked && topic.canUpload),
    [topics],
  );

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!uploadFile) {
      setErrorMsg("Vui lòng chọn tệp tài liệu cần tải lên.");
      return;
    }

    if (uploadFile.size > MAX_UPLOAD_BYTES) {
      setErrorMsg("Kích thước tệp vượt quá giới hạn tối đa 20 MB.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("title", uploadTitle.trim());
      formData.append("subject_id", subjectId);
      if (uploadTopicId) {
        formData.append("topic_id", uploadTopicId);
      }

      const res = await fetch("/api/instructor/materials", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể tải tài liệu lên.");
        return;
      }

      setSuccessMsg(data.message || "Tải lên tài liệu thành công!");
      setUploadTitle("");
      setUploadTopicId("");
      setUploadFile(null);
      setShowUploadForm(false);
      await refreshMaterials();
    } catch {
      setErrorMsg("Lỗi kết nối máy chủ khi tải tài liệu lên.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(materialId: string, title: string) {
    if (!window.confirm(`Xác nhận xóa tài liệu "${title}"?`)) return;

    setDeletingId(materialId);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`/api/instructor/materials/${materialId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể xóa tài liệu.");
        return;
      }
      setSuccessMsg(data.message || "Đã xóa tài liệu thành công!");
      setMaterials((prev) => prev.filter((m) => m._id !== materialId));
    } catch {
      setErrorMsg("Lỗi kết nối khi xóa tài liệu.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Tài Liệu Học Tập — {subjectName}
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium">
              {materials.length} tài liệu
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tài liệu đính kèm theo môn học hoặc từng chuyên đề (hỗ trợ PDF, DOCX, XLSX, XLS, CSV, TXT, MD tối đa 20 MB)
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <select
            aria-label="Lọc tài liệu theo chuyên đề"
            value={selectedTopicFilter}
            onChange={(e) => setSelectedTopicFilter(e.target.value)}
            className="text-xs py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none"
          >
            <option value="all">Tất cả chuyên đề ({materials.length})</option>
            <option value="__subject_only__">Tài liệu chung môn học</option>
            {topics.map((t) => (
              <option key={t._id} value={t._id}>
                {t.topic_name}
              </option>
            ))}
          </select>

          {canUpload && !isSubjectLocked && (
            <button
              type="button"
              onClick={() => {
                setShowUploadForm((prev) => !prev);
                setErrorMsg("");
                setSuccessMsg("");
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-medium transition cursor-pointer"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
              <span>{showUploadForm ? "Đóng form tải lên" : "Tải lên tài liệu"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback alerts */}
      {(errorMsg || successMsg) && (
        <div className="px-4 sm:px-5 pt-3">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
              {successMsg}
            </div>
          )}
        </div>
      )}

      {/* Upload form */}
      {canUpload && !isSubjectLocked && showUploadForm && (
        <form
          onSubmit={handleUploadSubmit}
          className="m-4 sm:m-5 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tiêu đề tài liệu (tùy chọn)
              </label>
              <input
                type="text"
                maxLength={200}
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="VD: Đề cương ôn tập Chương 1"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Gắn với chuyên đề (tùy chọn)
              </label>
              <select
                value={uploadTopicId}
                onChange={(e) => setUploadTopicId(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:border-slate-400"
              >
                <option value="">Tài liệu chung của môn học</option>
                {uploadableTopics.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.topic_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              type="file"
              accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 dark:file:bg-indigo-950/60 dark:file:text-indigo-300 cursor-pointer"
            />
            <button
              type="submit"
              disabled={uploading || !uploadFile}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer shrink-0"
            >
              {uploading ? "Đang tải lên..." : "Lưu tài liệu"}
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="p-4 sm:p-5">
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Đang tải danh sách tài liệu...
          </div>
        ) : filteredMaterials.length === 0 ? (
          <div className="py-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            Chưa có tài liệu nào cho phạm vi đã chọn.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredMaterials.map((m) => {
              const previewable = canPreviewMaterialInModal(m.file_name);
              const isTopicLocked = m.topic_id
                ? Boolean(topicLockedMap.get(String(m.topic_id)))
                : false;
              const canDeleteMaterial =
                Boolean(currentUser) &&
                !isSubjectLocked &&
                !isTopicLocked &&
                (currentUser?.role === "admin" || canUpload);
              const uploaderName = m.uploaded_by?.name || "";

              return (
                <div
                  key={m._id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {m.title}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                        {m.topic_name || "Chung môn học"}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {formatBytes(m.file_size)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                      {m.file_name && m.file_name !== m.title && (
                        <>
                          <span className="truncate max-w-[240px]">
                            {m.file_name}
                          </span>
                          {uploaderName && <span>•</span>}
                        </>
                      )}
                      {uploaderName && (
                        <>
                          {currentUser?.role === "admin" &&
                          m.uploaded_by?._id ? (
                            <Link
                              href={getAdminUserProfileHref(m.uploaded_by._id)}
                              className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                            >
                              GV: {uploaderName}
                            </Link>
                          ) : (
                            <span>GV: {uploaderName}</span>
                          )}
                        </>
                      )}
                      {m.createdAt && (
                        <>
                          <span>•</span>
                          <span>
                            {new Date(m.createdAt).toLocaleDateString("vi-VN")}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {previewable && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewTarget({
                            title: m.title,
                            fileName: m.file_name,
                            fileUrl: `/api/materials/${m._id}/file`,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                      >
                        Xem
                      </button>
                    )}
                    <a
                      href={`/api/materials/${m._id}/file?download=1`}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 text-xs font-medium transition"
                    >
                      Tải xuống
                    </a>
                    {canDeleteMaterial && (
                      <button
                        type="button"
                        disabled={deletingId === m._id}
                        onClick={() => void handleDelete(m._id, m.title)}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 transition cursor-pointer"
                      >
                        {deletingId === m._id ? "Đang xóa..." : "Xóa"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <MaterialPreviewModal
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
