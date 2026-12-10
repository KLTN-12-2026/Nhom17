"use client";

import { useState, useMemo, useRef } from "react";
import {
  specializationEvidenceHref,
  specializationEvidenceKinds,
  specializationEvidenceLabels,
  specializationEvidenceMaxBytes,
  type SpecializationEvidenceKind,
} from "@/lib/specialization-evidence";
import type {
  InstructorSpecializationsPayload,
  SerializedSubjectOption,
  SerializedTeacherSpecialization,
} from "@/lib/specializations";

interface TeacherSpecializationSectionProps {
  initialData: InstructorSpecializationsPayload;
}

const STATUS_BADGES = {
  pending: {
    label: "Chờ duyệt",
    className:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  approved: {
    label: "Đã duyệt",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  rejected: {
    label: "Từ chối",
    className:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
    dot: "bg-rose-500",
  },
};

export default function TeacherSpecializationSection({
  initialData,
}: TeacherSpecializationSectionProps) {
  const [availableSubjects, setAvailableSubjects] = useState<
    SerializedSubjectOption[]
  >(initialData.availableSubjects);
  const [recognizedSpecializations, setRecognizedSpecializations] = useState<
    SerializedSubjectOption[]
  >(initialData.recognizedSpecializations);
  const [registrations, setRegistrations] = useState<
    SerializedTeacherSpecialization[]
  >(initialData.registrations);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [subjectSearch, setSubjectSearch] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidenceKind, setEvidenceKind] = useState<SpecializationEvidenceKind | "">("");
  const evidenceInput = useRef<HTMLInputElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const evidenceFileInvalid = evidenceFile !== null &&
    (evidenceFile.size === 0 || evidenceFile.size > specializationEvidenceMaxBytes);

  const registrationBySubject = useMemo(() => {
    return new Map(registrations.map((item) => [item.subject_id, item]));
  }, [registrations]);

  const selectableSubjectIds = useMemo(() => {
    return new Set(
      availableSubjects
        .filter((s) => {
          const reg = registrationBySubject.get(s._id);
          return !reg || reg.status === "rejected";
        })
        .map((s) => s._id),
    );
  }, [availableSubjects, registrationBySubject]);

  function toggleSubject(subjectId: string) {
    if (!selectableSubjectIds.has(subjectId)) return;
    setError("");
    setSuccess("");
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId)
        ? prev.filter((id) => id !== subjectId)
        : [...prev, subjectId],
    );
  }

  function applyPayload(data: InstructorSpecializationsPayload) {
    setAvailableSubjects(data.availableSubjects);
    setRecognizedSpecializations(data.recognizedSpecializations);
    setRegistrations(data.registrations);
  }

  async function handleSubmitRegistrations() {
    setError("");
    setSuccess("");

    if (selectedSubjectIds.length === 0) {
      setError("Vui lòng chọn ít nhất một môn học trước khi gửi đăng ký.");
      return;
    }
    if (!evidenceFile || evidenceFileInvalid || !evidenceKind) {
      setError("Vui lòng chọn tệp minh chứng hợp lệ và loại giấy tờ.");
      return;
    }

    setIsSubmitting(true);
    try {
      const form = new FormData();
      for (const id of selectedSubjectIds) form.append("subject_ids", id);
      form.set("evidence", evidenceFile);
      form.set("evidence_kind", evidenceKind);
      const response = await fetch("/api/instructor/specializations", {
        method: "POST",
        body: form,
      });

      const result = (await response.json()) as {
        success: boolean;
        error?: string;
        message?: string;
      } & Partial<InstructorSpecializationsPayload>;

      if (!response.ok || !result.success) {
        throw new Error(result.error ?? "Không thể gửi đăng ký chuyên môn.");
      }

      if (
        result.availableSubjects &&
        result.recognizedSpecializations &&
        result.registrations
      ) {
        applyPayload({
          availableSubjects: result.availableSubjects,
          recognizedSpecializations: result.recognizedSpecializations,
          registrations: result.registrations,
        });
      }
      setSelectedSubjectIds([]);
      setEvidenceFile(null);
      setEvidenceKind("");
      if (evidenceInput.current) evidenceInput.current.value = "";
      setSuccess(
        result.message ??
          "Đã gửi đăng ký chuyên môn. Vui lòng chờ Admin phê duyệt.",
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi khi gửi đăng ký chuyên môn.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCancelPending(regId: string) {
    setError("");
    setSuccess("");
    setCancellingId(regId);

    try {
      const response = await fetch(`/api/instructor/specializations/${regId}`, {
        method: "DELETE",
      });

      const result = (await response.json()) as {
        success: boolean;
        error?: string;
        message?: string;
      } & Partial<InstructorSpecializationsPayload>;

      if (!response.ok || !result.success) {
        throw new Error(result.error ?? "Không thể hủy yêu cầu.");
      }

      if (
        result.availableSubjects &&
        result.recognizedSpecializations &&
        result.registrations
      ) {
        applyPayload({
          availableSubjects: result.availableSubjects,
          recognizedSpecializations: result.recognizedSpecializations,
          registrations: result.registrations,
        });
      }
      setSuccess(result.message ?? "Đã hủy yêu cầu đăng ký chuyên môn.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể hủy yêu cầu đăng ký chuyên môn.",
      );
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <section
      id="chuyen-mon-giao-vien"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-7 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-100 pb-5 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
          </span>
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Chuyên môn giảng dạy
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Chọn một hoặc nhiều môn học từ danh sách có sẵn để gửi Admin phê
              duyệt chuyên môn. Môn đang chờ duyệt sẽ chưa hiển thị trong danh
              sách chuyên môn được công nhận.
            </p>
          </div>
        </div>
        <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
          Đã công nhận:{" "}
          <strong className="text-emerald-600 dark:text-emerald-400">
            {recognizedSpecializations.length}
          </strong>{" "}
          môn
        </div>
      </div>

      {/* 1. Chuyên môn được công nhận (CHỈ approved) */}
      <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
        <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 mb-2.5">
          Chuyên môn được công nhận
        </div>
        {recognizedSpecializations.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Chưa có môn chuyên môn nào được công nhận. Các môn bạn đăng ký sẽ
            xuất hiện tại đây sau khi được Admin phê duyệt.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {recognizedSpecializations.map((spec) => (
              <span
                key={spec._id}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 shadow-2xs dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {spec.subject_name}
                {spec.is_locked && (
                  <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                    (Đã khóa)
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 2. Chọn môn để đăng ký */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Đăng ký thêm chuyên môn
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chọn 1 hoặc nhiều môn từ danh sách có sẵn bên dưới (có thể chọn lại
              môn từng bị từ chối).
            </p>
          </div>
          {selectedSubjectIds.length > 0 && (
            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              Đang chọn {selectedSubjectIds.length} môn
            </span>
          )}
        </div>

        <input
          type="text"
          value={subjectSearch}
          onChange={(e) => setSubjectSearch(e.target.value)}
          placeholder="Tìm nhanh môn học theo tên..."
          className="w-full max-w-sm rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {availableSubjects
            .filter((subject) => {
              const q = subjectSearch.trim().toLowerCase();
              if (!q) return true;
              return subject.subject_name.toLowerCase().includes(q);
            })
            .map((subject) => {
            const reg = registrationBySubject.get(subject._id);
            const isApproved = reg?.status === "approved";
            const isPending = reg?.status === "pending";
            const isRejected = reg?.status === "rejected";
            const isLocked = Boolean(subject.is_locked);
            const isDisabled = isApproved || isPending || isLocked;
            const isChecked = selectedSubjectIds.includes(subject._id);

            return (
              <label
                key={subject._id}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  isDisabled
                    ? "cursor-not-allowed border-slate-200/70 bg-slate-50/80 opacity-70 dark:border-slate-800 dark:bg-slate-800/30"
                    : isChecked
                      ? "cursor-pointer border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/15 dark:border-indigo-500 dark:bg-indigo-950/30"
                      : "cursor-pointer border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950 dark:hover:border-slate-600"
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isDisabled}
                  checked={isChecked || isApproved}
                  onChange={() => toggleSubject(subject._id)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {subject.subject_name}
                    </span>
                    {isApproved && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        Đã duyệt
                      </span>
                    )}
                    {isPending && (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                        Chờ duyệt
                      </span>
                    )}
                    {isLocked && !isApproved && !isPending && (
                      <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Đã khóa
                      </span>
                    )}
                    {!isLocked && isRejected && (
                      <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        Đăng ký lại
                      </span>
                    )}
                  </div>
                  {subject.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {subject.description}
                    </p>
                  )}
                </div>
              </label>
            );
          })}
        </div>

        <div className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium text-slate-700 dark:text-slate-200">
            <span className="block">Minh chứng chuyên môn (bắt buộc)</span>
            <input
              ref={evidenceInput}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              required
              aria-invalid={evidenceFileInvalid}
              disabled={isSubmitting}
              onChange={(event) => setEvidenceFile(event.target.files?.[0] ?? null)}
              className="block w-full text-xs"
            />
            <span className="block text-xs font-normal text-slate-500">PDF hoặc ảnh, tối đa 3 MB. Tệp được gắn với các môn đang chọn.</span>
            {evidenceFileInvalid && (
              <span role="alert" className="block text-xs text-rose-700 dark:text-rose-300">
                Minh chứng phải có nội dung và dung lượng tối đa 3 MB.
              </span>
            )}
          </label>
          <label className="space-y-1 text-sm font-medium text-slate-700 dark:text-slate-200">
            <span className="block">Loại giấy tờ (bắt buộc)</span>
            <select
              value={evidenceKind}
              required
              disabled={isSubmitting}
              onChange={(event) => setEvidenceKind(event.target.value as SpecializationEvidenceKind | "")}
              className="w-full rounded-lg border border-slate-300 p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="" disabled>Chọn loại giấy tờ</option>
              {specializationEvidenceKinds.map((kind) => (
                <option key={kind} value={kind}>{specializationEvidenceLabels[kind]}</option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
          >
            {error}
          </p>
        )}
        {success && (
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
          >
            {success}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={isSubmitting || selectedSubjectIds.length === 0 || !evidenceFile || evidenceFileInvalid || !evidenceKind}
            onClick={handleSubmitRegistrations}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? "Đang gửi đăng ký..." : "Gửi đăng ký chuyên môn"}
          </button>
        </div>
      </div>

      {/* 3. Theo dõi trạng thái các yêu cầu đã gửi */}
      <div className="border-t border-slate-100 pt-5 dark:border-slate-800 space-y-3">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
          Trạng thái đăng ký chuyên môn ({registrations.length})
        </h4>

        {registrations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Bạn chưa gửi yêu cầu đăng ký chuyên môn nào.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Môn học</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Ngày gửi</th>
                  <th className="px-4 py-3">Ghi chú / Lý do từ chối</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {registrations.map((reg) => {
                  const badge = STATUS_BADGES[reg.status];
                  return (
                    <tr
                      key={reg._id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                        {reg.subject_name}
                        {reg.evidence_kind && (
                          <a
                            href={specializationEvidenceHref(reg._id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 block text-xs text-indigo-700 underline dark:text-indigo-300"
                          >
                            Xem minh chứng · {specializationEvidenceLabels[reg.evidence_kind]}
                          </a>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${badge.dot}`}
                          />
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(reg.submitted_at).toLocaleDateString("vi-VN")}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {reg.status === "rejected" ? (
                          <span className="text-rose-600 dark:text-rose-400 font-medium">
                            {reg.rejection_reason || "Không có lý do cụ thể"}
                          </span>
                        ) : reg.status === "approved" ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Đã được công nhận
                            {reg.reviewed_by_name
                              ? ` bởi ${reg.reviewed_by_name}`
                              : ""}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            Đang chờ Admin xem xét
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {reg.status === "pending" ? (
                          <button
                            type="button"
                            disabled={cancellingId === reg._id}
                            onClick={() => handleCancelPending(reg._id)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {cancellingId === reg._id
                              ? "Đang hủy..."
                              : "Hủy yêu cầu"}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
