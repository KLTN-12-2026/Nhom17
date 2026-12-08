"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

export interface SubjectComboboxOption {
  _id: string;
  subject_name: string;
  description?: string;
  topicCount?: number;
  questionCount?: number;
  is_locked?: boolean;
}

interface SubjectComboboxProps {
  subjects: SubjectComboboxOption[];
  value: string;
  onChange: (subjectId: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowClear?: boolean;
  clearLabel?: string;
  showMetaCounts?: boolean;
  ariaLabel?: string;
  className?: string;
}

export default function SubjectCombobox({
  subjects,
  value,
  onChange,
  placeholder = "Chọn môn học...",
  searchPlaceholder = "Tìm tên môn học...",
  emptyText = "Không tìm thấy môn học phù hợp.",
  disabled = false,
  allowClear = false,
  clearLabel = "Bỏ chọn môn học",
  showMetaCounts = false,
  ariaLabel = "Chọn môn học",
  className = "",
}: SubjectComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedSubject = useMemo(
    () => subjects.find((s) => s._id === value) || null,
    [subjects, value],
  );

  const filteredSubjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.subject_name.toLowerCase().includes(q) ||
        (s.description && s.description.toLowerCase().includes(q)),
    );
  }, [subjects, query]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  };

  const handleSelect = (subjectId: string) => {
    onChange(subjectId);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={handleToggle}
        className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/80 px-3.5 py-2.5 text-left text-sm font-medium text-slate-900 dark:text-white outline-none transition hover:border-slate-400 dark:hover:border-slate-600 focus:border-slate-900 dark:focus:border-slate-400 focus:ring-2 focus:ring-slate-900/10 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {selectedSubject ? (
            <>
              <span className="truncate font-semibold">
                {selectedSubject.subject_name}
              </span>
              {showMetaCounts && (
                <span className="hidden sm:inline shrink-0 text-xs font-normal text-slate-500 dark:text-slate-400">
                  ({selectedSubject.topicCount || 0} chủ đề ·{" "}
                  {selectedSubject.questionCount || 0} câu)
                </span>
              )}
              {selectedSubject.is_locked && (
                <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                  Đã khóa
                </span>
              )}
            </>
          ) : (
            <span className="truncate text-slate-400 dark:text-slate-500">
              {placeholder}
            </span>
          )}
        </span>

        <svg
          className={`w-4 h-4 shrink-0 text-slate-500 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 p-2">
            <div className="relative">
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white outline-none focus:border-slate-400 dark:focus:border-slate-500"
              />
              <svg
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto py-1">
            {allowClear && value && (
              <button
                type="button"
                onClick={() => handleSelect("")}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 cursor-pointer"
              >
                {clearLabel}
              </button>
            )}

            {filteredSubjects.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {emptyText}
              </div>
            ) : (
              filteredSubjects.map((sub) => {
                const isSelected = sub._id === value;
                return (
                  <button
                    key={sub._id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(sub._id)}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition cursor-pointer ${
                      isSelected
                        ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate">{sub.subject_name}</span>
                        {sub.is_locked && (
                          <span className="shrink-0 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:bg-rose-950/60 dark:text-rose-300">
                            Đã khóa
                          </span>
                        )}
                      </div>
                      {showMetaCounts ? (
                        <p className="mt-0.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          {sub.topicCount || 0} chủ đề · {sub.questionCount || 0} câu hỏi
                        </p>
                      ) : (
                        sub.description && (
                          <p className="mt-0.5 truncate text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {sub.description}
                          </p>
                        )
                      )}
                    </div>

                    {isSelected && (
                      <svg
                        className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2.5"
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
