"use client";

import React, { useState, useEffect } from "react";
import { ExamDataToEdit } from "./exam-creator-modal";
import MathText from "@/components/common/math-text";

interface ExamDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: ExamDataToEdit | null;
  onStartPractice?: (exam: ExamDataToEdit) => void;
  onEditExam?: (exam: ExamDataToEdit) => void;
  onViewAiAnalytics?: (exam: ExamDataToEdit) => void;
}

export default function ExamDetailsModal({
  isOpen,
  onClose,
  exam,
  onStartPractice,
  onEditExam,
  onViewAiAnalytics,
}: ExamDetailsModalProps) {
  const [filterDifficulty, setFilterDifficulty] = useState<string>("all");
  const [showOnlyAnswers, setShowOnlyAnswers] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !exam) return null;

  const subjectName = typeof exam.subject_id === "object"
    ? exam.subject_id?.subject_name
    : "Chung";

  const questions = exam.questions || [];

  // Thống kê độ khó
  let easyCount = 0;
  let mediumCount = 0;
  let hardCount = 0;
  let totalScore = 0;

  questions.forEach((q) => {
    totalScore += q.question_score || 0;
    const diff = q.question_snapshot?.difficulty_level;
    if (diff === "easy") easyCount++;
    else if (diff === "hard") hardCount++;
    else mediumCount++;
  });

  const filteredQuestions = questions.filter((q) => {
    if (filterDifficulty !== "all" && q.question_snapshot?.difficulty_level !== filterDifficulty) {
      return false;
    }
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-4 md:p-6 bg-slate-950/75 backdrop-blur-xs font-sans overflow-hidden">
      <div className="bg-white dark:bg-slate-900 border-0 sm:border border-slate-200 dark:border-slate-800 w-full max-w-4xl h-full sm:h-auto max-h-[100dvh] sm:max-h-[92dvh] rounded-none sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-fade-in">
        {/* ========================================================================= */}
        {/* HEADER MODAL */}
        {/* ========================================================================= */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between bg-slate-50/90 dark:bg-slate-900/90 backdrop-blur-xs shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-white leading-tight truncate sm:whitespace-normal">
                  {exam.title}
                </h2>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0 ${exam.is_published
                      ? "bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/60 dark:border-emerald-800"
                      : "bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                >
                  {exam.is_published ? "Đã Xuất Bản" : "Bản Nháp"}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1 sm:line-clamp-none">
                Ngân hàng môn: <strong className="text-blue-600 dark:text-blue-400">{subjectName}</strong> • {questions.length} câu hỏi • {exam.duration_minutes} phút
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center justify-center transition cursor-pointer shrink-0 ml-2"
          >
            ✕
          </button>
        </div>

        {/* ========================================================================= */}
        {/* DANH SÁCH CHI TIẾT TỪNG CÂU HỎI */}
        {/* ========================================================================= */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-4 overscroll-contain">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Danh Sách Câu Hỏi Trong Đề ({filteredQuestions.length} / {questions.length})
            </h3>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={filterDifficulty}
                onChange={(e) => setFilterDifficulty(e.target.value)}
                className="text-xs py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
              >
                <option value="all">Mọi độ khó</option>
                <option value="easy">🟢 Mức Dễ</option>
                <option value="medium">🟡 Mức Vừa</option>
                <option value="hard">🔴 Mức Khó</option>
              </select>
            </div>
          </div>

          <div className="space-y-4">
            {filteredQuestions.map((q, idx) => {
              const snap = q.question_snapshot;
              if (!snap) return null;

              return (
                <div
                  key={idx}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-bold text-xs flex items-center justify-center">
                        {q.question_order || idx + 1}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${snap.difficulty_level === "easy"
                            ? "bg-emerald-50 text-emerald-600"
                            : snap.difficulty_level === "hard"
                              ? "bg-rose-50 text-rose-600"
                              : "bg-amber-50 text-amber-600"
                          }`}
                      >
                        {snap.difficulty_level === "easy" ? "Dễ" : snap.difficulty_level === "hard" ? "Khó" : "Vừa"}
                      </span>
                    </div>

                    <span className="text-xs font-bold text-blue-600 bg-blue-50 dark:bg-blue-950 px-2.5 py-0.5 rounded-md">
                      {q.question_score || 1} điểm
                    </span>
                  </div>

                  <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                    <MathText text={snap.content} />
                  </div>

                  {/* 4 đáp án */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {snap.options.map((opt, oIdx) => (
                      <div
                        key={oIdx}
                        className={`p-2.5 rounded-xl border flex items-center gap-2.5 transition ${opt.is_correct
                            ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold"
                            : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"
                          }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 ${opt.is_correct
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                        >
                          {opt.option_label}
                        </span>
                        <span className="flex-1">
                          <MathText text={opt.content} />
                        </span>
                        {opt.is_correct && (
                          <span className="text-emerald-600 font-bold text-xs">✓ Đáp án đúng</span>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Lời giải */}
                  {snap.explanation && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      <strong className="text-slate-700 dark:text-slate-300">Lời giải chi tiết:</strong>{" "}
                      <MathText text={snap.explanation} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* FOOTER ACTIONS */}
        {/* ========================================================================= */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer text-center"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
