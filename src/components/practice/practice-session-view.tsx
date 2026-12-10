"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AiAttemptAnalysisCard from "@/components/student/ai-attempt-analysis-card";
import MathText from "@/components/common/math-text";

interface PracticeOption {
  _id: string;
  option_label: string;
  content: string;
  is_correct?: boolean;
}

interface PracticeQuestion {
  _id: string;
  content: string;
  difficulty_level: "easy" | "medium" | "hard";
  explanation?: string;
  options: PracticeOption[];
  selected_option_id?: string | null;
}

interface PracticeTopic {
  _id: string | null;
  topic_name: string;
  level: number;
}

interface PracticeHintItem {
  text: string;
  source: string;
}

interface PracticeSessionViewProps {
  attemptId: string;
}

export default function PracticeSessionView({
  attemptId,
}: PracticeSessionViewProps) {
  const router = useRouter();

  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>("");
  const [topic, setTopic] = useState<PracticeTopic | null>(null);
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  // Map: question_id -> selected_option_id
  const [selectedAnswers, setSelectedAnswers] = useState<Map<string, string>>(
    new Map()
  );

  // Tập các câu hỏi được học sinh đánh dấu xem lại trước khi nộp
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Set<string>>(
    new Set()
  );

  // Bộ nhớ tạm lưu Gợi ý tư duy AI (không lộ đáp án) theo question_id
  const [hintsByQuestion, setHintsByQuestion] = useState<
    Map<string, PracticeHintItem>
  >(new Map());
  const [loadingHintId, setLoadingHintId] = useState<string | null>(null);
  const [hintError, setHintError] = useState<string>("");

  // Đồng hồ đếm xuôi (thời gian làm bài tính bằng giây)
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // Trạng thái nộp bài
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState<boolean>(false);
  const [resultSummary, setResultSummary] = useState<{
    score: number;
    total_correct: number;
    total_wrong: number;
    total_questions: number;
    duration_seconds: number;
    roadmap_progress?: {
      roadmap_id: string;
      content_id: string;
      completion_percentage: number;
    } | null;
  } | null>(null);

  // Bộ lọc sau khi nộp bài
  const [filterQuestionType, setFilterQuestionType] = useState<"all" | "correct" | "wrong">("all");

  // Tải dữ liệu phiên tự luyện (ưu tiên cache phiên mới chưa nộp, fallback sang API)
  useEffect(() => {
    let isMounted = true;

    async function initSession() {
      try {
        setLoading(true);

        if (typeof window !== "undefined") {
          const cached = sessionStorage.getItem(`practice_session_${attemptId}`);
          if (cached) {
            try {
              const parsed = JSON.parse(cached);
              if (
                parsed &&
                parsed.status !== "submitted" &&
                Array.isArray(parsed.questions) &&
                parsed.questions.length > 0
              ) {
                if (isMounted) {
                  setTopic(parsed.topic || null);
                  // Đảm bảo không mang theo is_correct/explanation cũ nếu còn sót trong cache
                  setQuestions(
                    (parsed.questions as PracticeQuestion[]).map((q) => ({
                      _id: q._id,
                      content: q.content,
                      difficulty_level: q.difficulty_level,
                      selected_option_id: q.selected_option_id ?? null,
                      options: (q.options || []).map((opt) => ({
                        _id: opt._id,
                        option_label: opt.option_label,
                        content: opt.content,
                      })),
                    }))
                  );
                  setLoading(false);
                  return;
                }
              }
            } catch {
              // Parse lỗi thì fallback sang API
            }
          }
        }

        const res = await fetch(`/api/student/practice/session/${attemptId}`);
        const data = await res.json();

        if (!isMounted) return;

        if (!res.ok || !data.success) {
          setLoadError(
            data.message || "Không thể tải dữ liệu phiên tự luyện."
          );
          setLoading(false);
          return;
        }

        setTopic(data.topic || null);
        setQuestions(data.questions || []);

        const initialAnswers = new Map<string, string>();
        for (const q of data.questions) {
          if (q.selected_option_id) {
            initialAnswers.set(q._id, q.selected_option_id);
          }
        }
        setSelectedAnswers(initialAnswers);

        if (data.status && data.status !== "in_progress") {
          setIsSubmitted(true);
          setResultSummary({
            score: data.score,
            total_correct: data.total_correct,
            total_wrong: data.total_wrong,
            total_questions: data.total_questions,
            duration_seconds: data.duration_seconds,
          });
        }

        setLoading(false);
      } catch (err) {
        console.error("Lỗi khởi tạo phiên:", err);
        if (isMounted) {
          setLoadError("Có lỗi kết nối máy chủ khi tải câu hỏi.");
          setLoading(false);
        }
      }
    }

    initSession();

    return () => {
      isMounted = false;
    };
  }, [attemptId]);

  // Đồng hồ đếm xuôi (dừng lại khi đã nộp bài)
  useEffect(() => {
    if (loading || isSubmitted) return;

    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [loading, isSubmitted]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // Chọn phương án (không hiện đúng/sai trước khi nộp bài)
  const handleSelectOption = (questionId: string, optionId: string) => {
    if (isSubmitted) return;
    setSelectedAnswers((prev) => {
      const next = new Map(prev);
      next.set(questionId, optionId);
      return next;
    });
  };

  // Đánh dấu / bỏ đánh dấu câu hỏi cần xem lại
  const handleToggleFlag = (questionId: string) => {
    if (isSubmitted) return;
    setFlaggedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  };

  // Xin gợi ý hướng làm từ AI (không tiết lộ đáp án đúng)
  const handleRequestHint = async (questionId: string) => {
    if (isSubmitted || loadingHintId || hintsByQuestion.has(questionId)) return;

    setLoadingHintId(questionId);
    setHintError("");

    try {
      const res = await fetch("/api/student/practice/hint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attempt_id: attemptId,
          question_id: questionId,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success || !data.hint) {
        setHintError(data.message || "Không thể lấy gợi ý lúc này.");
        return;
      }

      setHintsByQuestion((prev) => {
        const next = new Map(prev);
        next.set(questionId, {
          text: data.hint,
          source: data.source || "smart-guide",
        });
        return next;
      });
    } catch {
      setHintError("Lỗi kết nối máy chủ khi tạo gợi ý.");
    } finally {
      setLoadingHintId(null);
    }
  };

  // Nộp bài tự luyện -> server chấm điểm & trả đáp án đúng + lời giải chi tiết
  const handleSubmitPractice = useCallback(async () => {
    try {
      setSubmitting(true);
      setShowSubmitConfirm(false);

      const answersPayload = questions.map((q) => ({
        question_id: q._id,
        selected_option_id: selectedAnswers.get(q._id) || null,
      }));

      const res = await fetch("/api/student/practice/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attempt_id: attemptId,
          duration_seconds: elapsedSeconds,
          answers: answersPayload,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || "Không thể nộp bài. Vui lòng thử lại!");
        setSubmitting(false);
        return;
      }

      if (Array.isArray(data.questions) && data.questions.length > 0) {
        setQuestions(data.questions);
      }

      if (typeof window !== "undefined") {
        sessionStorage.removeItem(`practice_session_${attemptId}`);
      }

      setIsSubmitted(true);
      setResultSummary({
        score: data.score,
        total_correct: data.total_correct,
        total_wrong: data.total_wrong,
        total_questions: data.total_questions,
        duration_seconds: data.duration_seconds,
        roadmap_progress: data.roadmap_progress || null,
      });
      setSubmitting(false);
    } catch (err) {
      console.error("Lỗi khi nộp bài:", err);
      alert("Lỗi kết nối máy chủ. Vui lòng thử lại!");
      setSubmitting(false);
    }
  }, [attemptId, elapsedSeconds, questions, selectedAnswers]);

  // Danh sách câu hỏi hiển thị (hỗ trợ lọc câu đúng / câu sai sau khi nộp)
  const displayedQuestionIndices = useMemo(() => {
    if (!isSubmitted || filterQuestionType === "all") {
      return questions.map((_, i) => i);
    }

    return questions
      .map((q, i) => {
        const selectedId = selectedAnswers.get(q._id);
        const correctOpt = q.options.find((o) => o.is_correct);
        const isCorrect = Boolean(
          selectedId && correctOpt && selectedId === correctOpt._id
        );
        if (filterQuestionType === "correct") {
          return isCorrect ? i : -1;
        }
        if (filterQuestionType === "wrong") {
          return isCorrect ? -1 : i;
        }
        return i;
      })
      .filter((i) => i !== -1);
  }, [isSubmitted, filterQuestionType, questions, selectedAnswers]);

  const handleSelectFilter = (type: "all" | "correct" | "wrong") => {
    setFilterQuestionType(type);
    const nextIndices = questions
      .map((q, i) => {
        const selectedId = selectedAnswers.get(q._id);
        const correctOpt = q.options.find((o) => o.is_correct);
        const isCorrect = selectedId && correctOpt && selectedId === correctOpt._id;
        if (type === "correct") return isCorrect ? i : -1;
        if (type === "wrong") return isCorrect ? -1 : i;
        return i;
      })
      .filter((i) => i !== -1);
    if (nextIndices.length > 0 && !nextIndices.includes(currentIndex)) {
      setCurrentIndex(nextIndices[0]);
    }
  };

  const effectiveIndex =
    isSubmitted &&
    displayedQuestionIndices.length > 0 &&
    !displayedQuestionIndices.includes(currentIndex)
      ? displayedQuestionIndices[0]
      : currentIndex;

  const currentQuestion = questions[effectiveIndex];
  const totalQuestions = questions.length;
  const answeredCount = selectedAnswers.size;

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4" />
        <h2 className="text-base font-bold text-slate-800 dark:text-white">
          Đang chuẩn bị đề tự luyện...
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Hệ thống đang trích xuất câu hỏi từ ngân hàng câu hỏi chuẩn kiến thức
        </p>
      </div>
    );
  }

  if (loadError || !currentQuestion) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 flex items-center justify-center mb-4 text-2xl font-bold">
          ⚠️
        </div>
        <h2 className="text-lg font-bold text-slate-800 dark:text-white mb-2">
          {loadError || "Không tìm thấy câu hỏi nào trong phiên làm bài này."}
        </h2>
        <p className="text-xs text-slate-500 max-w-md mb-6">
          Vui lòng quay lại danh mục chuyên đề để bắt đầu lại một phiên luyện tập khác.
        </p>
        <Link
          href="/student/practice"
          className="px-6 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-xs shadow-md hover:bg-indigo-700 transition"
        >
          ← Quay lại danh mục chuyên đề
        </Link>
      </div>
    );
  }

  const currentSelectedOptionId = selectedAnswers.get(currentQuestion._id);
  const currentCorrectOption = isSubmitted
    ? currentQuestion.options.find((o) => o.is_correct)
    : undefined;
  const isCurrentCorrect = Boolean(
    isSubmitted &&
      currentSelectedOptionId &&
      currentCorrectOption &&
      currentSelectedOptionId === currentCorrectOption._id
  );
  const isCurrentFlagged = flaggedQuestionIds.has(currentQuestion._id);
  const currentHint = hintsByQuestion.get(currentQuestion._id);

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Header Bar: Tiêu đề, Đồng hồ đếm xuôi & Tiến độ */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-4 sm:p-5 shadow-xs sticky top-4 z-20 backdrop-blur-md bg-white/95 dark:bg-slate-900/95">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                if (
                  !isSubmitted &&
                  answeredCount > 0 &&
                  !confirm(
                    "Bạn có chắc muốn rời khỏi bài luyện tập này? Tiến trình chưa nộp sẽ bị mất."
                  )
                ) {
                  return;
                }
                router.push("/student/practice");
              }}
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center transition shrink-0 cursor-pointer"
              title="Quay về danh mục"
            >
              ←
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-full">
                  Chế độ tự luyện không áp lực
                </span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="text-xs text-slate-500 font-medium">
                  {topic?.topic_name || "Tự luyện theo dạng bài"}
                </span>
              </div>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
                Câu {currentIndex + 1} / {totalQuestions}
              </h1>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            {/* Đồng hồ đếm xuôi */}
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
              <svg
                className="w-4 h-4 text-indigo-600 animate-pulse"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <div className="text-xs font-mono font-bold text-slate-800 dark:text-white">
                {formatTime(
                  isSubmitted && resultSummary
                    ? resultSummary.duration_seconds
                    : elapsedSeconds
                )}
              </div>
            </div>

            {/* Nút nộp bài */}
            {!isSubmitted ? (
              <button
                onClick={() => setShowSubmitConfirm(true)}
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs shadow-md shadow-emerald-600/25 transition cursor-pointer flex items-center gap-1.5"
              >
                <span>Nộp Bài Tự Luyện</span>
                <span>✓</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs border border-emerald-200 dark:border-emerald-800">
                  Điểm: {resultSummary?.score} / 10
                </span>
                <Link
                  href="/student/practice"
                  className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs hover:bg-slate-800 transition"
                >
                  Xong
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Thanh tiến độ làm bài */}
        <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden mt-3">
          <div
            className="bg-indigo-600 h-full transition-all duration-300 rounded-full"
            style={{ width: `${((currentIndex + 1) / totalQuestions) * 100}%` }}
          />
        </div>
      </div>

      {/* 2. Banner Kết Quả Sau Khi Nộp Bài */}
      {isSubmitted && resultSummary && (
        <div className="rounded-3xl bg-gradient-to-r from-emerald-600 to-teal-700 p-6 sm:p-7 text-white shadow-xl relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-white/20 text-white mb-2">
                <span>🎉</span>
                <span>Hoàn thành bài tự luyện</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-black">
                Điểm số: {resultSummary.score} / 10.0
              </h2>
              <p className="mt-1 text-xs text-emerald-100">
                Làm đúng:{" "}
                <strong>
                  {resultSummary.total_correct}/{resultSummary.total_questions}
                </strong>{" "}
                câu • Thời gian làm:{" "}
                <strong>{formatTime(resultSummary.duration_seconds)}</strong>
              </p>
              {resultSummary.roadmap_progress && (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white">
                  <span>✓</span>
                  <span>
                    Đã tự động hoàn thành chặng luyện tập trong Lộ trình (Tiến độ:{" "}
                    {resultSummary.roadmap_progress.completion_percentage}%)
                  </span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1 bg-white/10 p-1 rounded-2xl border border-white/15">
                <button
                  type="button"
                  onClick={() => handleSelectFilter("all")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    filterQuestionType === "all"
                      ? "bg-white text-emerald-900 shadow-sm"
                      : "text-white/80 hover:text-white"
                  }`}
                >
                  Tất cả ({resultSummary.total_questions})
                </button>

                <button
                  type="button"
                  disabled={resultSummary.total_correct === 0}
                  onClick={() => handleSelectFilter("correct")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 ${
                    resultSummary.total_correct === 0
                      ? "opacity-40 cursor-not-allowed text-white/50"
                      : filterQuestionType === "correct"
                      ? "bg-emerald-400 text-slate-900 shadow-sm cursor-pointer"
                      : "text-white/90 hover:text-white cursor-pointer"
                  }`}
                  title={
                    resultSummary.total_correct === 0
                      ? "Không có câu hỏi nào làm đúng"
                      : `Lọc xem ${resultSummary.total_correct} câu làm đúng`
                  }
                >
                  <span>✓ Đúng</span>
                  <span>({resultSummary.total_correct})</span>
                </button>

                <button
                  type="button"
                  disabled={resultSummary.total_wrong === 0}
                  onClick={() => handleSelectFilter("wrong")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 ${
                    resultSummary.total_wrong === 0
                      ? "opacity-40 cursor-not-allowed text-white/50"
                      : filterQuestionType === "wrong"
                      ? "bg-rose-400 text-slate-900 shadow-sm cursor-pointer"
                      : "text-white/90 hover:text-white cursor-pointer"
                  }`}
                  title={
                    resultSummary.total_wrong === 0
                      ? "Bài thi đạt điểm tuyệt đối 100%, không có câu sai nào"
                      : `Lọc xem ${resultSummary.total_wrong} câu làm sai`
                  }
                >
                  <span>✗ Sai</span>
                  <span>({resultSummary.total_wrong})</span>
                </button>
              </div>

              {resultSummary.roadmap_progress && (
                <Link
                  href={`/student/roadmaps/${resultSummary.roadmap_progress.roadmap_id}`}
                  className="px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-slate-900 font-bold text-xs shadow-md transition"
                >
                  ← Quay lại Lộ trình ({resultSummary.roadmap_progress.completion_percentage}%)
                </Link>
              )}

              <Link
                href={`/student/practice/history/${attemptId}`}
                className="px-4 py-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-white font-bold text-xs shadow-md transition"
              >
                Xem báo cáo chi tiết ↗
              </Link>

              <button
                type="button"
                onClick={() => router.push("/student/practice")}
                className="px-4 py-2.5 rounded-xl bg-white text-emerald-800 font-bold text-xs shadow-md hover:bg-emerald-50 transition cursor-pointer"
              >
                Luyện dạng bài khác →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Trợ lý AI Phân Tích Lỗ Hổng Kiến Thức (Chỉ hiện sau khi nộp bài) */}
      {isSubmitted && (
        <AiAttemptAnalysisCard
          attemptId={attemptId}
          onTopicSelectedForPractice={(tId) => router.push(`/student/practice?topicId=${tId}`)}
        />
      )}

      {/* 3. Bố Cục Chính 2 Cột: Nội Dung Câu Hỏi (Trái) & Bảng Điều Hướng (Phải) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* CỘT TRÁI: Câu Hỏi & Các Lựa Chọn */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 sm:p-7 shadow-xs">
            {/* Header câu hỏi */}
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <span className="px-3 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-extrabold text-xs">
                  Câu {effectiveIndex + 1}
                </span>

                {/* Badge độ khó */}
                {currentQuestion.difficulty_level === "easy" && (
                  <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                    Nhận biết
                  </span>
                )}
                {currentQuestion.difficulty_level === "medium" && (
                  <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
                    Thông hiểu
                  </span>
                )}
                {currentQuestion.difficulty_level === "hard" && (
                  <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400">
                    Vận dụng cao
                  </span>
                )}
              </div>

              {/* Chỉ hiện đúng/sai SAU KHI NỘP BÀI */}
              {isSubmitted && (
                <div>
                  {isCurrentCorrect ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      <span>✓</span>
                      <span>Chính xác</span>
                    </span>
                  ) : !currentSelectedOptionId ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                      <span>⚪</span>
                      <span>Chưa trả lời</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                      <span>✗</span>
                      <span>Chưa chính xác</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Nội dung câu hỏi */}
            <div className="text-slate-900 dark:text-white font-medium text-sm sm:text-base leading-relaxed mb-6 whitespace-pre-line">
              <MathText text={currentQuestion.content} />
            </div>

            {/* 4 Phương án A, B, C, D */}
            <div className="space-y-3">
              {currentQuestion.options.map((opt) => {
                const isSelected = currentSelectedOptionId === opt._id;
                const isCorrectOption = Boolean(isSubmitted && opt.is_correct);

                let cardStyle =
                  "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-300 dark:hover:border-indigo-700";
                let badgeStyle =
                  "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300";

                if (isSubmitted) {
                  if (isCorrectOption) {
                    cardStyle =
                      "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 shadow-xs";
                    badgeStyle = "bg-emerald-500 text-white font-black";
                  } else if (isSelected && !isCorrectOption) {
                    cardStyle =
                      "border-rose-500 bg-rose-50/70 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100";
                    badgeStyle = "bg-rose-500 text-white font-black";
                  }
                } else if (isSelected) {
                  cardStyle =
                    "border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-950 dark:text-indigo-100 shadow-sm";
                  badgeStyle = "bg-indigo-600 text-white font-black";
                }

                return (
                  <div
                    key={opt._id}
                    onClick={() => handleSelectOption(currentQuestion._id, opt._id)}
                    className={`flex items-start gap-3.5 p-4 rounded-2xl border-2 transition ${
                      isSubmitted ? "cursor-default" : "cursor-pointer"
                    } ${cardStyle}`}
                  >
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 transition ${badgeStyle}`}
                    >
                      {opt.option_label}
                    </div>

                    <div className="flex-1 text-xs sm:text-sm pt-0.5 leading-snug">
                      <MathText text={opt.content} />
                    </div>

                    {isSubmitted && isCorrectOption && (
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 shrink-0 self-center">
                        ✓ Đáp án đúng
                      </span>
                    )}
                    {isSubmitted && isSelected && !isCorrectOption && (
                      <span className="text-xs font-bold text-rose-600 dark:text-rose-400 shrink-0 self-center">
                        ✗ Lựa chọn của bạn
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Nút hành động của câu hỏi */}
            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              {!isSubmitted ? (
                <div className="flex flex-wrap items-center gap-2">
                  {/* Nút Xin Gợi Ý Tư Duy AI (Không lộ đáp án) */}
                  <button
                    type="button"
                    onClick={() => handleRequestHint(currentQuestion._id)}
                    disabled={
                      loadingHintId === currentQuestion._id ||
                      Boolean(currentHint)
                    }
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 disabled:hover:bg-amber-500 text-slate-900 font-bold text-xs shadow-sm transition active:scale-95 cursor-pointer"
                    title="Nhận gợi ý phương pháp tư duy (không tiết lộ đáp án đúng)"
                  >
                    <span>💡</span>
                    <span>
                      {loadingHintId === currentQuestion._id
                        ? "AI đang tạo gợi ý..."
                        : currentHint
                          ? "Đã mở gợi ý bên dưới"
                          : "Gợi ý hướng làm (AI)"}
                    </span>
                  </button>

                  {/* Nút Đánh dấu xem lại */}
                  <button
                    type="button"
                    onClick={() => handleToggleFlag(currentQuestion._id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      isCurrentFlagged
                        ? "border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
                        : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span>🚩</span>
                    <span>
                      {isCurrentFlagged ? "Đã đánh dấu" : "Xem lại sau"}
                    </span>
                  </button>
                </div>
              ) : (
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Đã nộp bài • Đáp án và lời giải đã được mở
                </span>
              )}

              {/* Điều hướng Câu trước / Câu sau */}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  onClick={() =>
                    setCurrentIndex((prev) => Math.max(0, prev - 1))
                  }
                  disabled={currentIndex === 0}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition cursor-pointer"
                >
                  ← Câu trước
                </button>
                <button
                  onClick={() =>
                    setCurrentIndex((prev) =>
                      Math.min(totalQuestions - 1, prev + 1)
                    )
                  }
                  disabled={currentIndex === totalQuestions - 1}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 disabled:opacity-30 transition cursor-pointer"
                >
                  Câu tiếp theo →
                </button>
              </div>
            </div>

            {hintError && !isSubmitted && (
              <p className="mt-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {hintError}
              </p>
            )}
          </div>

          {/* Hộp Gợi Ý Tư Duy (Chỉ hiện trong lúc làm bài khi bấm Gợi ý — KHÔNG lộ đáp án) */}
          {!isSubmitted && currentHint && (
            <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/70 rounded-3xl p-5 sm:p-6 shadow-xs space-y-2.5 animate-in fade-in duration-300">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                  <span className="text-base">💡</span>
                  <h3 className="font-extrabold text-sm">
                    Gợi Ý Tư Duy (Chưa Mở Đáp Án)
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                  {currentHint.source === "gemini"
                    ? "Gemini AI Hint"
                    : "Hướng dẫn phương pháp"}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                <MathText text={currentHint.text} />
              </p>
              <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
                * Đáp án đúng và lời giải chi tiết sẽ được mở sau khi bạn bấm{" "}
                <strong>Nộp Bài Tự Luyện</strong>.
              </p>
            </div>
          )}

          {/* Hộp Lời Giải Chi Tiết & Bẫy Nhận Thức (CHỈ MỞ SAU KHI NỘP BÀI) */}
          {isSubmitted && (
            <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/80 rounded-3xl p-6 shadow-xs animate-in fade-in duration-300 space-y-3">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center font-bold text-sm">
                  📚
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                    Phương Pháp Giải &amp; Bẫy Nhận Thức
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Phân tích chi tiết từ giáo viên và gợi ý tư duy nhanh
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/30 text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line border border-indigo-100 dark:border-indigo-900/60">
                {currentQuestion.explanation?.trim() ? (
                  <MathText text={currentQuestion.explanation} />
                ) : (
                  <span className="italic text-slate-400">
                    Đáp án đúng là:{" "}
                    <strong>{currentCorrectOption?.option_label}</strong>. (Nội
                    dung phương pháp giải đang được thầy cô hoàn thiện).
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* CỘT PHẢI: Bảng Điều Hướng Câu Hỏi (Question Palette) & Tóm Tắt */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs sticky top-32">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Bảng Câu Hỏi ({answeredCount}/{totalQuestions})
            </h3>

            {/* Grid các câu hỏi */}
            <div className="grid grid-cols-5 gap-2 mb-5">
              {questions.map((q, idx) => {
                if (isSubmitted && filterQuestionType !== "all" && !displayedQuestionIndices.includes(idx)) {
                  return null;
                }
                const isSelected = selectedAnswers.has(q._id);
                const isFlagged = !isSubmitted && flaggedQuestionIds.has(q._id);
                const isCurrent = idx === effectiveIndex;
                const correctOpt = isSubmitted
                  ? q.options.find((o) => o.is_correct)
                  : undefined;
                const isCorrect = Boolean(
                  isSubmitted &&
                    isSelected &&
                    correctOpt &&
                    selectedAnswers.get(q._id) === correctOpt._id
                );

                let btnStyle =
                  "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200";

                if (isSubmitted) {
                  btnStyle = isCorrect
                    ? "bg-emerald-500 text-white font-bold"
                    : "bg-rose-500 text-white font-bold";
                } else if (isSelected) {
                  btnStyle = "bg-indigo-600 text-white font-bold";
                } else if (isFlagged) {
                  btnStyle =
                    "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 font-bold";
                }

                if (isCurrent) {
                  btnStyle += " ring-2 ring-offset-2 ring-indigo-500";
                }

                return (
                  <button
                    key={q._id}
                    onClick={() => setCurrentIndex(idx)}
                    className={`relative h-10 rounded-xl text-xs font-bold transition flex items-center justify-center cursor-pointer ${btnStyle}`}
                  >
                    {idx + 1}
                    {isFlagged && isSelected && (
                      <span
                        className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white dark:border-slate-900"
                        title="Đã đánh dấu xem lại"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Chú thích màu sắc */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-[11px] text-slate-500">
              {!isSubmitted ? (
                <>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-slate-200 dark:bg-slate-700 shrink-0" />
                    <span>Chưa chọn đáp án</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-indigo-600 shrink-0" />
                    <span>Đã chọn đáp án</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-amber-400 shrink-0" />
                    <span>Đã đánh dấu xem lại (🚩)</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-emerald-500 shrink-0" />
                    <span>Trả lời đúng (✓)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-rose-500 shrink-0" />
                    <span>Trả lời sai / Bỏ trống (✗)</span>
                  </div>
                </>
              )}
            </div>

            {/* Nút Nộp Bài dưới bảng câu hỏi */}
            {!isSubmitted && (
              <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(true)}
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition active:scale-95 cursor-pointer"
                >
                  Nộp Bài &amp; Xem Báo Cáo
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. Modal Xác Nhận Nộp Bài */}
      {showSubmitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl font-bold">
              📝
            </div>

            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Xác nhận nộp bài tự luyện?
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Bạn đã làm{" "}
                <strong>
                  {answeredCount}/{totalQuestions}
                </strong>{" "}
                câu hỏi.
                {answeredCount < totalQuestions && (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold block mt-1">
                    Lưu ý: Bạn còn {totalQuestions - answeredCount} câu chưa chọn
                    đáp án!
                  </span>
                )}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Làm tiếp
              </button>
              <button
                type="button"
                onClick={handleSubmitPractice}
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition active:scale-95 cursor-pointer"
              >
                {submitting ? "Đang chấm điểm..." : "Đồng ý nộp bài"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
