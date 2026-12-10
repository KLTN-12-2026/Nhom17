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
  emptyMessage?: string;
  showCounts?: boolean;
  disabled?: boolean;
  className?: string;
}

export default function SubjectCombobox({
  subjects,
  value,
  onChange,
  placeholder = "Chọn môn học...",
  searchPlaceholder = "Tìm kiếm môn học...",
  emptyMessage = "Không tìm thấy môn học phù hợp.",
  showCounts = false,
  disabled = false,
  className = "",
}: SubjectComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedSubject = useMemo(
    () => subjects.find((s) => String(s._id) === String(value)) || null,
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

    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);

    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleSelect(subjectId: string) {
    onChange(subjectId);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
        className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/80 px-3.5 py-2.5 text-left text-sm font-semibold text-slate-900 dark:text-white outline-none hover:border-slate-400 focus:border-slate-900 dark:focus:border-slate-400 focus:ring-2 focus:ring-slate-900/10 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selectedSubject ? (
            <>
              <span className="truncate">{selectedSubject.subject_name}</span>
              {showCounts && (
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  ({selectedSubject.topicCount || 0} chủ đề ·{" "}
                  {selectedSubject.questionCount || 0} câu)
                </span>
              )}
              {selectedSubject.is_locked && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 shrink-0">
                  Đã khóa
                </span>
              )}
            </>
          ) : (
            <span className="font-normal text-slate-400">{placeholder}</span>
          )}
        </span>
        <svg
          className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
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
        <div className="absolute z-40 mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 dark:border-slate-800">
            <div className="relative">
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white outline-none focus:border-slate-400 dark:focus:border-slate-500"
              />
              <svg
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none"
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

          <ul
            role="listbox"
            className="max-h-64 overflow-y-auto py-1 divide-y divide-slate-100/60 dark:divide-slate-800/60"
          >
            {filteredSubjects.length === 0 ? (
              <li className="px-3.5 py-4 text-center text-xs text-slate-500">
                {emptyMessage}
              </li>
            ) : (
              filteredSubjects.map((sub) => {
                const isSelected = String(sub._id) === String(value);
                return (
                  <li key={sub._id} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      onClick={() => handleSelect(sub._id)}
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition cursor-pointer ${
                        isSelected
                          ? "bg-indigo-50/80 text-indigo-700 font-semibold dark:bg-indigo-950/50 dark:text-indigo-300"
                          : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">
                            {sub.subject_name}
                          </span>
                          {sub.is_locked && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 shrink-0">
                              Đã khóa
                            </span>
                          )}
                        </div>
                        {showCounts && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {sub.topicCount || 0} chủ đề ·{" "}
                            {sub.questionCount || 0} câu hỏi
                          </p>
                        )}
                      </div>
                      {isSelected && (
                        <svg
                          className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0"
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
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

