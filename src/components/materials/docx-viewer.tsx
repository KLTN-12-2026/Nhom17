"use client";

import React from "react";

export default function DocxViewer({ html }: { html: string }) {
  if (!html.trim()) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950">
        (Tài liệu không có nội dung văn bản.)
      </div>
    );
  }

  return (
    <div className="max-h-[72vh] overflow-auto rounded-xl border border-slate-200 bg-slate-100/90 p-3 sm:p-6 dark:border-slate-800 dark:bg-slate-950">
      <div className="mx-auto max-w-[820px] rounded-xl border border-slate-200/90 bg-white px-6 py-7 shadow-sm sm:px-11 sm:py-10 dark:border-slate-800 dark:bg-slate-900">
        <div
          className={[
            "break-words text-slate-800 dark:text-slate-200",
            "[&_h1]:mt-5 [&_h1]:mb-3 [&_h1]:border-b [&_h1]:border-slate-200 [&_h1]:pb-2 [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-slate-900 first:[&_h1]:mt-0 dark:[&_h1]:border-slate-800 dark:[&_h1]:text-white",
            "[&_h2]:mt-5 [&_h2]:mb-2.5 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-slate-900 first:[&_h2]:mt-0 dark:[&_h2]:text-white",
            "[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-slate-900 dark:[&_h3]:text-white",
            "[&_h4]:mt-3 [&_h4]:mb-1.5 [&_h4]:text-sm [&_h4]:font-bold [&_h4]:text-slate-800 dark:[&_h4]:text-slate-100",
            "[&_h5]:mt-3 [&_h5]:mb-1 [&_h5]:text-sm [&_h5]:font-semibold",
            "[&_h6]:mt-2.5 [&_h6]:mb-1 [&_h6]:text-xs [&_h6]:font-semibold [&_h6]:uppercase [&_h6]:tracking-wide [&_h6]:text-slate-500",
            "[&_p]:my-2.5 [&_p]:text-sm [&_p]:leading-7 [&_p]:text-slate-800 first:[&_p]:mt-0 dark:[&_p]:text-slate-200",
            "[&_strong]:font-semibold [&_strong]:text-slate-900 dark:[&_strong]:text-white",
            "[&_b]:font-semibold [&_b]:text-slate-900 dark:[&_b]:text-white",
            "[&_a]:font-medium [&_a]:text-indigo-600 [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-indigo-700 dark:[&_a]:text-indigo-400",
            "[&_ul]:my-2.5 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6 [&_ul]:text-sm [&_ul]:text-slate-800 dark:[&_ul]:text-slate-200",
            "[&_ol]:my-2.5 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-6 [&_ol]:text-sm [&_ol]:text-slate-800 dark:[&_ol]:text-slate-200",
            "[&_li]:leading-7",
            "[&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs sm:[&_table]:text-sm",
            "[&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-slate-900 dark:[&_th]:border-slate-700 dark:[&_th]:bg-slate-800 dark:[&_th]:text-white",
            "[&_td]:border [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_td]:text-slate-800 dark:[&_td]:border-slate-700 dark:[&_td]:text-slate-200 [&_td_p]:my-1",
            "[&_img]:my-3 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg",
            "[&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-400 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-slate-600 dark:[&_blockquote]:text-slate-300",
            "[&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-slate-900 [&_pre]:p-3 [&_pre]:text-xs [&_pre]:text-slate-100",
            "[&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs dark:[&_code]:bg-slate-800",
            "[&_hr]:my-4 [&_hr]:border-slate-200 dark:[&_hr]:border-slate-800",
          ].join(" ")}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}

