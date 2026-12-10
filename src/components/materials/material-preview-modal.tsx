"use client";

import React, { useEffect, useState } from "react";
import DocxViewer from "./docx-viewer";
import MarkdownViewer from "./markdown-viewer";

export interface MaterialPreviewTarget {
  title: string;
  fileName: string;
  fileUrl: string;
}

type MaterialPreviewResponse = {
  success?: boolean;
  message?: string;
  preview_type?: "pdf" | "markdown" | "docx" | "text" | "spreadsheet" | "unsupported";
  file_name?: string;
  text?: string;
  html?: string;
  sheets?: Array<{ name: string; rows: string[][] }>;
};

export const MODAL_PREVIEWABLE_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".xlsx",
  ".xls",
  ".csv",
  ".txt",
  ".md",
]);

export function canPreviewMaterialInModal(fileName?: string): boolean {
  const clean = (fileName || "").split("?")[0].trim().toLowerCase();
  if (!clean) return false;
  for (const ext of MODAL_PREVIEWABLE_EXTENSIONS) {
    if (clean.endsWith(ext)) return true;
  }
  return false;
}

function appendQueryParam(url: string, key: string, value: string): string {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}${key}=${encodeURIComponent(value)}`;
}

interface MaterialPreviewModalProps {
  target: MaterialPreviewTarget | null;
  onClose: () => void;
}

export default function MaterialPreviewModal({
  target,
  onClose,
}: MaterialPreviewModalProps) {
  if (!target) return null;
  return (
    <MaterialPreviewDialog
      key={`${target.fileUrl}::${target.fileName}`}
      target={target}
      onClose={onClose}
    />
  );
}

function MaterialPreviewDialog({
  target,
  onClose,
}: {
  target: MaterialPreviewTarget;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [previewData, setPreviewData] = useState<MaterialPreviewResponse | null>(
    null,
  );
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [showRawMarkdown, setShowRawMarkdown] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    let previewUrl = appendQueryParam(target.fileUrl, "preview", "1");
    if (
      target.fileName &&
      target.fileUrl.includes("/api/instructor/roadmaps/materials/file")
    ) {
      previewUrl = appendQueryParam(previewUrl, "name", target.fileName);
    }

    fetch(previewUrl, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json()) as MaterialPreviewResponse;
        if (!res.ok || !data.success) {
          throw new Error(data.message || "Không thể đọc nội dung tài liệu.");
        }
        return data;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setPreviewData(data);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Không thể tải nội dung xem trước.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [target]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const downloadHref = appendQueryParam(target.fileUrl, "download", "1");

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h4 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {target.title}
            </h4>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {target.fileName}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!loading && !error && previewData?.preview_type === "markdown" && (
              <button
                type="button"
                onClick={() => setShowRawMarkdown((prev) => !prev)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                {showRawMarkdown ? "Xem định dạng" : "Xem mã gốc"}
              </button>
            )}
            {previewData?.preview_type === "pdf" && (
              <a
                href={target.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Mở tab mới
              </a>
            )}
            <a
              href={downloadHref}
              download={target.fileName}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Tải xuống
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng xem trước tài liệu"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {loading && (
            <div className="py-16 text-center text-sm text-slate-500">
              Đang tải nội dung tài liệu...
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-center text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 space-y-3">
              <p>{error}</p>
              <a
                href={downloadHref}
                download={target.fileName}
                className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Tải xuống để mở trên máy
              </a>
            </div>
          )}

          {!loading && !error && previewData?.preview_type === "pdf" && (
            <iframe
              src={target.fileUrl}
              title={target.title}
              className="h-[72vh] w-full rounded-xl border border-slate-200 dark:border-slate-700"
            />
          )}

          {!loading && !error && previewData?.preview_type === "markdown" && (
            showRawMarkdown ? (
              <div className="max-h-[72vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                {previewData.text || "(Tài liệu không có nội dung văn bản.)"}
              </div>
            ) : (
              <div className="max-h-[72vh] overflow-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-950">
                <MarkdownViewer content={previewData.text || ""} />
              </div>
            )
          )}

          {!loading && !error && previewData?.preview_type === "docx" && (
            <DocxViewer html={previewData.html || ""} />
          )}

          {!loading && !error && previewData?.preview_type === "text" && (
            <div className="max-h-[72vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
              {previewData.text || "(Tài liệu không có nội dung văn bản.)"}
            </div>
          )}

          {!loading && !error && previewData?.preview_type === "spreadsheet" && (
            <div className="space-y-3">
              {previewData.sheets && previewData.sheets.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {previewData.sheets.map((sheet, idx) => (
                    <button
                      key={sheet.name}
                      type="button"
                      onClick={() => setActiveSheetIdx(idx)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        activeSheetIdx === idx
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {sheet.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="max-h-[66vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full border-collapse text-left text-xs">
                  <tbody>
                    {(previewData.sheets?.[activeSheetIdx]?.rows || []).map(
                      (row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            rIdx === 0
                              ? "bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white"
                              : "border-t border-slate-100 dark:border-slate-800"
                          }
                        >
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="border-r border-slate-100 px-3 py-2 whitespace-nowrap dark:border-slate-800"
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!loading && !error && previewData?.preview_type === "unsupported" && (
            <div className="py-12 text-center text-sm text-slate-500 space-y-3">
              <p>Định dạng tệp này chưa hỗ trợ xem trực tiếp trên trình duyệt.</p>
              <a
                href={downloadHref}
                download={target.fileName}
                className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Tải xuống để mở trên máy
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

