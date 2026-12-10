"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import MaterialPreviewModal, {
  canPreviewMaterialInModal,
  type MaterialPreviewTarget,
} from "@/components/materials/material-preview-modal";
import {
  extractTextFromDocx,
  parseQuestionsFromExcel,
  parseQuestionsFromText,
  type ParsedQuestion,
} from "@/lib/question-parser";

type ContentType = "exam" | "practice" | "lesson";

interface RoadmapContent {
  _id?: string;
  content_type: ContentType;
  title: string;
  order: number;
  exam_id?: string;
  topic_id?: string;
  study_material_id?: string;
  required?: boolean;
  resource_url?: string;
  file_name?: string;
}

interface RoadmapStage {
  _id?: string;
  _clientKey?: string;
  stage_title: string;
  order: number;
  description?: string;
  pass_score?: number;
  contents: RoadmapContent[];
}

let stageKeyCounter = 0;
function createStageClientKey() {
  stageKeyCounter += 1;
  return `stage-client-${Date.now()}-${stageKeyCounter}`;
}

interface RoadmapItem {
  _id: string;
  title: string;
  subject_id: string;
  subject_name: string;
  description: string;
  price: number;
  cover_image: string;
  is_published: boolean;
  chapter_unlocking?: boolean;
  chapter_config_locked?: boolean;
  stages?: RoadmapStage[];
  contents: RoadmapContent[];
  learner_count: number;
  stage_count?: number;
  content_count: number;
  updatedAt?: string;
}

interface ExamOption {
  _id: string;
  title: string;
  is_published: boolean;
  subject_id?: { _id?: string; subject_name?: string } | string;
  subject_ids?: Array<string | { _id?: string }>;
}

interface TopicOption {
  _id: string;
  topic_name: string;
  subject_id?: string | { _id?: string; subject_name?: string };
  parent_id?: string | { _id?: string } | null;
  level?: number;
}

interface SubjectOption {
  _id: string;
  subject_name: string;
  is_locked?: boolean;
}

interface RoadmapDraft {
  title: string;
  subject_id: string;
  description: string;
  price: number;
  cover_image: string;
  stages: RoadmapStage[];
  chapterUnlocking: boolean;
  chapterConfigLocked: boolean;
}

interface MaterialOption {
  _id: string;
  title: string;
  topic_id?: string | null;
  topic_name?: string;
  file_name: string;
}

interface RoadmapContentsEditorProps {
  contents: RoadmapContent[];
  exams: ExamOption[];
  topics: TopicOption[];
  subjectId: string;
  roadmapId?: string | null;
  chapterUnlocking: boolean;
  materials: MaterialOption[];
  onChange: (contents: RoadmapContent[]) => void;
  onPreviewMaterial?: (target: MaterialPreviewTarget) => void;
}

function getSubjectName(subject: ExamOption["subject_id"] | TopicOption["subject_id"]) {
  if (!subject || typeof subject === "string") return "";
  return subject.subject_name || "";
}

function getReferenceId(
  subject: string | { _id?: string; subject_name?: string } | null | undefined,
) {
  if (!subject) return "";
  return typeof subject === "string" ? subject : subject._id || "";
}

function getLessonFileHref(
  item: { study_material_id?: string | null; resource_url?: string },
  download = false,
): string {
  if (item.study_material_id) {
    return `/api/materials/${item.study_material_id}/file${download ? "?download=1" : ""}`;
  }
  const url = (item.resource_url || "").trim();
  if (!url) return "";
  if (url.startsWith("/uploads/roadmaps/")) {
    return `/api/instructor/roadmaps/materials/file?url=${encodeURIComponent(url)}${download ? "&download=1" : ""}`;
  }
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }
  return "";
}

function examMatchesSubject(exam: ExamOption, subjectId: string) {
  return [
    getReferenceId(exam.subject_id),
    ...(exam.subject_ids || []).map((subject) => getReferenceId(subject)),
  ].includes(subjectId);
}

async function uploadRoadmapFile(file: File, kind: "cover" | "material") {
  const formData = new FormData();
  formData.set("file", file);
  formData.set("kind", kind);
  const response = await fetch("/api/instructor/roadmaps/upload", {
    method: "POST",
    body: formData,
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || "Không thể tải tệp lên.");
  }
  return data as { url: string; file_name: string };
}

async function parseAssessmentFile(file: File): Promise<ParsedQuestion[]> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (["xlsx", "xls", "csv"].includes(extension || "")) {
    return parseQuestionsFromExcel(await file.arrayBuffer());
  }
  if (extension === "docx") {
    return parseQuestionsFromText(
      await extractTextFromDocx(await file.arrayBuffer()),
    );
  }
  if (extension === "txt" || extension === "md") {
    return parseQuestionsFromText(await file.text());
  }
  throw new Error("File câu hỏi chỉ hỗ trợ XLSX, XLS, CSV, DOCX, TXT hoặc MD.");
}

function isImportableQuestion(question: ParsedQuestion) {
  return (
    question.isValid &&
    question.options.length === 4 &&
    question.options.every((option) => option.content.trim()) &&
    question.options.filter((option) => option.is_correct).length === 1
  );
}

function RoadmapContentsEditor({
  contents,
  exams,
  topics,
  subjectId,
  roadmapId,
  chapterUnlocking,
  materials,
  onChange,
  onPreviewMaterial,
}: RoadmapContentsEditorProps) {
  const [contentType, setContentType] = useState<ContentType>("practice");
  const [contentSource, setContentSource] = useState<"file" | "existing">(
    "existing",
  );
  const [selectedExam, setSelectedExam] = useState("");
  const [selectedTopic, setSelectedTopic] = useState("");
  const [selectedLessonTopic, setSelectedLessonTopic] = useState("");
  const [materialChapterId, setMaterialChapterId] = useState("all");
  const [materialTopicId, setMaterialTopicId] = useState("all");
  const [selectedMaterialId, setSelectedMaterialId] = useState("");
  const [lessonTitle, setLessonTitle] = useState("");
  const [materialFile, setMaterialFile] = useState<File | null>(null);
  const [assessmentFile, setAssessmentFile] = useState<File | null>(null);
  const [assessmentTitle, setAssessmentTitle] = useState("");
  const [assessmentDuration, setAssessmentDuration] = useState(45);
  const [importScope, setImportScope] = useState<"roadmap_only" | "public">(
    "roadmap_only",
  );
  const [parsedQuestions, setParsedQuestions] = useState<ParsedQuestion[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [isAddingContent, setIsAddingContent] = useState(false);
  const [assessmentInputKey, setAssessmentInputKey] = useState(0);
  const [materialInputKey, setMaterialInputKey] = useState(0);
  const [itemError, setItemError] = useState("");

  const chapterTopics = useMemo(() => {
    return topics.filter((t) => !getReferenceId(t.parent_id) || t.level === 1);
  }, [topics]);

  const chapterBranchIds = useMemo(() => {
    const map = new Map<string, string[]>();
    const childrenByParent = new Map<string, string[]>();
    for (const t of topics) {
      const pId = getReferenceId(t.parent_id);
      if (pId) {
        const list = childrenByParent.get(pId) || [];
        list.push(t._id);
        childrenByParent.set(pId, list);
      }
    }
    for (const ch of chapterTopics) {
      const branch = [ch._id];
      const queue = [ch._id];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        const kids = childrenByParent.get(curr) || [];
        for (const kid of kids) {
          if (!branch.includes(kid)) {
            branch.push(kid);
            queue.push(kid);
          }
        }
      }
      map.set(ch._id, branch);
    }
    return map;
  }, [chapterTopics, topics]);

  const childTopicsForChapter = useMemo(() => {
    if (materialChapterId === "all" || materialChapterId === "subject_only") {
      return [];
    }
    const branch = new Set(chapterBranchIds.get(materialChapterId) || []);
    return topics.filter((t) => t._id !== materialChapterId && branch.has(t._id));
  }, [chapterBranchIds, materialChapterId, topics]);

  const filteredMaterials = useMemo(() => {
    return materials.filter((item) => {
      if (materialChapterId === "subject_only") {
        return !item.topic_id;
      }
      if (materialChapterId !== "all") {
        if (materialTopicId !== "all") {
          return item.topic_id === materialTopicId;
        }
        const branch = new Set(chapterBranchIds.get(materialChapterId) || [materialChapterId]);
        return Boolean(item.topic_id && branch.has(item.topic_id));
      }
      return true;
    });
  }, [chapterBranchIds, materialChapterId, materialTopicId, materials]);

  const selectedMaterialItem = useMemo(
    () => materials.find((item) => item._id === selectedMaterialId) || null,
    [materials, selectedMaterialId],
  );

  function appendContent(content: RoadmapContent) {
    onChange([...contents, { ...content, order: contents.length + 1 }]);
    setSelectedExam("");
    setSelectedTopic("");
    setSelectedLessonTopic("");
    setMaterialChapterId("all");
    setMaterialTopicId("all");
    setSelectedMaterialId("");
    setLessonTitle("");
    setMaterialFile(null);
    setAssessmentFile(null);
    setAssessmentTitle("");
    setParsedQuestions([]);
    setAssessmentInputKey((key) => key + 1);
    setMaterialInputKey((key) => key + 1);
  }

  async function addContent() {
    setItemError("");
    if (contentType === "lesson") {
      const lessonTopic = topics.find(
        (item) => item._id === selectedLessonTopic,
      );
      const material = materials.find((item) => item._id === selectedMaterialId);
      if ((!lessonTopic || chapterUnlocking) && !materialFile && !material) {
        setItemError("Chọn bài học có sẵn hoặc tải lên tệp tài liệu.");
        return;
      }
      if (material && materialFile) {
        setItemError("Hãy chọn một nguồn tài liệu cho mục này.");
        return;
      }

      setIsAddingContent(true);
      try {
        const uploaded = materialFile
          ? await uploadRoadmapFile(materialFile, "material")
          : null;
        const title =
          lessonTitle.trim() ||
          material?.title ||
          lessonTopic?.topic_name ||
          materialFile?.name.replace(/\.[^.]+$/, "") ||
          "Tài liệu học tập";
        appendContent({
          content_type: "lesson",
          title,
          topic_id: lessonTopic?._id,
          study_material_id: material?._id,
          resource_url: uploaded?.url,
          file_name: uploaded?.file_name ?? material?.file_name,
          order: contents.length + 1,
        });
      } catch (cause) {
        setItemError(
          cause instanceof Error ? cause.message : "Không thể tải tài liệu lên.",
        );
      } finally {
        setIsAddingContent(false);
      }
      return;
    }

    if (contentSource === "existing") {
      let content: RoadmapContent;
      if (contentType === "exam") {
        const exam = exams.find((item) => item._id === selectedExam);
        if (!exam) {
          setItemError("Vui lòng chọn một đề thi.");
          return;
        }
        content = {
          content_type: "exam",
          title: exam.title,
          exam_id: exam._id,
          order: contents.length + 1,
        };
      } else {
        const topic = topics.find((item) => item._id === selectedTopic);
        if (!topic) {
          setItemError("Vui lòng chọn chuyên đề tự luyện.");
          return;
        }
        content = {
          content_type: "practice",
          title: `Tự luyện: ${topic.topic_name}`,
          topic_id: topic._id,
          order: contents.length + 1,
        };
      }
      appendContent(content);
      return;
    }

    const topic = topics.find((item) => item._id === selectedTopic);
    const validQuestions = parsedQuestions.filter(isImportableQuestion);
    if (!subjectId || !topic) {
      setItemError("Vui lòng chọn môn học và chuyên đề để gắn câu hỏi.");
      return;
    }
    if (!assessmentFile || validQuestions.length === 0) {
      setItemError(
        !assessmentFile
          ? "Chưa có tệp nào được chọn. Hãy bấm 'Chọn tệp' ở trên hoặc chuyển sang tab 'Chọn từ Ngân hàng / Đề có sẵn' nếu chuyên đề đã có câu hỏi."
          : "Tệp đã chọn chưa có câu hỏi hợp lệ. Hãy kiểm tra mẫu Excel hoặc định dạng Word/TXT.",
      );
      return;
    }
    if (contentType === "exam" && assessmentTitle.trim().length < 3) {
      setItemError("Tên đề thi cần ít nhất 3 ký tự.");
      return;
    }
    if (importScope === "roadmap_only" && !roadmapId) {
      setItemError("Lưu lộ trình dưới dạng bản nháp rồi mở lại để nhập câu hỏi độc quyền.");
      return;
    }

    setIsAddingContent(true);
    try {
      const formData = new FormData();
      formData.set("file", assessmentFile);
      formData.set("mode", contentType);
      formData.set("subject_id", subjectId);
      formData.set("topic_id", topic._id);
      formData.set("exam_title", assessmentTitle.trim());
      formData.set("duration_minutes", String(assessmentDuration));
      formData.set("access_scope", importScope);
      if (roadmapId) formData.set("roadmap_id", roadmapId);
      formData.set(
        "questions",
        JSON.stringify(
          validQuestions.map((question) => ({
            content: question.content,
            difficulty_level: question.difficulty_level,
            explanation: question.explanation,
            options: question.options,
          })),
        ),
      );
      const response = await fetch(
        "/api/instructor/roadmaps/import-file",
        { method: "POST", body: formData },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể nhập câu hỏi từ tệp.");
      }

      appendContent({
        content_type: contentType,
        title:
          contentType === "exam"
            ? data.title
            : `Tự luyện: ${topic.topic_name}`,
        exam_id: contentType === "exam" ? data.exam_id : undefined,
        topic_id: topic._id,
        resource_url: data.resource_url,
        file_name: data.file_name,
        order: contents.length + 1,
      });
    } catch (cause) {
      setItemError(
        cause instanceof Error
          ? cause.message
          : "Không thể nhập câu hỏi từ tệp.",
      );
    } finally {
      setIsAddingContent(false);
    }
  }

  async function handleAssessmentFile(file?: File) {
    if (!file) return;
    setAssessmentFile(file);
    setAssessmentTitle(file.name.replace(/\.[^.]+$/, ""));
    setIsParsing(true);
    setItemError("");
    try {
      const questions = await parseAssessmentFile(file);
      setParsedQuestions(questions);
      if (!questions.some(isImportableQuestion)) {
        setItemError(
          "Không tìm thấy câu hỏi hợp lệ. Hãy kiểm tra mẫu Excel hoặc định dạng câu hỏi trong Word/TXT.",
        );
      }
    } catch (cause) {
      setParsedQuestions([]);
      setItemError(
        cause instanceof Error ? cause.message : "Không thể đọc tệp câu hỏi.",
      );
    } finally {
      setIsParsing(false);
    }
  }

  function moveContent(contentIndex: number, direction: -1 | 1) {
    const targetIndex = contentIndex + direction;
    if (targetIndex < 0 || targetIndex >= contents.length) return;
    const reorderedContents = [...contents];
    [reorderedContents[contentIndex], reorderedContents[targetIndex]] = [
      reorderedContents[targetIndex],
      reorderedContents[contentIndex],
    ];
    onChange(
      reorderedContents.map((content, itemIndex) => ({
        ...content,
        order: itemIndex + 1,
      })),
    );
  }

  function removeContent(contentIndex: number) {
    onChange(
      contents
        .filter((_, itemIndex) => itemIndex !== contentIndex)
        .map((content, itemIndex) => ({ ...content, order: itemIndex + 1 })),
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>Nội dung đã gắn ({contents.length})</span>
        </div>
        {contents.map((content, contentIndex) => (
          <div
            key={content._id || `${content.content_type}-${content.order}-${content.title}`}
            className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-950/70"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-xs font-bold text-indigo-600 shadow-sm dark:bg-slate-900 dark:text-indigo-300">
              {content.content_type === "exam"
                ? "ĐT"
                : content.content_type === "practice"
                  ? "TL"
                  : "BG"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                {content.title}
              </p>
              <p className="text-[11px] text-slate-500">
                {content.content_type === "exam"
                  ? "Đề thi thử"
                  : content.content_type === "practice"
                    ? "Bài tập tự luyện"
                    : "Bài giảng / tài liệu"}
                {content.file_name ? ` · ${content.file_name}` : ""}
              </p>
            </div>
            {content.content_type === "lesson" && getLessonFileHref(content) && (() => {
              const previewHref = getLessonFileHref(content, false);
              const fileLabel = content.file_name || content.resource_url || content.title;
              const isInternalPreview =
                previewHref.startsWith("/api/") &&
                canPreviewMaterialInModal(content.file_name || content.resource_url);
              const isExternalLink =
                previewHref.startsWith("http://") || previewHref.startsWith("https://");

              return (
                <div className="flex shrink-0 items-center gap-1">
                  {isInternalPreview ? (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewMaterial?.({
                          title: content.title,
                          fileName: fileLabel,
                          fileUrl: previewHref,
                        })
                      }
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                    >
                      Xem
                    </button>
                  ) : isExternalLink ? (
                    <a
                      href={previewHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Xem
                    </a>
                  ) : null}
                  <a
                    href={getLessonFileHref(content, true)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300"
                  >
                    Tải
                  </a>
                </div>
              );
            })()}
            {chapterUnlocking && content.content_type !== "exam" && (
              <label className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={content.required !== false}
                  onChange={(event) => onChange(contents.map((item, index) => index === contentIndex
                    ? { ...item, required: event.target.checked } : item))} />
                Bắt buộc
              </label>
            )}
            <button
              type="button"
              onClick={() => moveContent(contentIndex, -1)}
              disabled={contentIndex === 0}
              aria-label="Di chuyển nội dung lên"
              className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 dark:hover:bg-slate-800"
            >
              ↑
            </button>
            <button
              type="button"
              onClick={() => moveContent(contentIndex, 1)}
              disabled={contentIndex === contents.length - 1}
              aria-label="Di chuyển nội dung xuống"
              className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 dark:hover:bg-slate-800"
            >
              ↓
            </button>
            <button
              type="button"
              onClick={() => removeContent(contentIndex)}
              aria-label="Gỡ nội dung"
              className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              ×
            </button>
          </div>
        ))}
        {contents.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-700">
            Chưa có nội dung trong giai đoạn này — hãy chọn Bài tự luyện, Đề thi thử hoặc Tài liệu ở khung bên dưới rồi bấm Thêm.
          </p>
        )}
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["practice", "Bài tự luyện"],
              ["exam", "Đề thi thử"],
              ["lesson", "Tài liệu"],
            ] as const
          ).map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setContentType(type);
                setItemError("");
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                contentType === type
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {contentType !== "lesson" && (
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ["existing", "Chọn từ Ngân hàng / Đề có sẵn"],
                ["file", "Tải file câu hỏi mới"],
              ] as const
            ).map(([source, label]) => (
              <button
                key={source}
                type="button"
                onClick={() => {
                  setContentSource(source);
                  setItemError("");
                  if (source !== "file") {
                    setAssessmentFile(null);
                    setParsedQuestions([]);
                    setAssessmentInputKey((key) => key + 1);
                  }
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  contentSource === source
                    ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 space-y-2">
          {contentType === "exam" &&
            contentSource === "existing" && (
              <select
                value={selectedExam}
                onChange={(event) => setSelectedExam(event.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Chọn đề thi đã tạo</option>
                {exams.map((exam) => (
                  <option key={exam._id} value={exam._id}>
                    {exam.title}
                    {exam.is_published ? "" : " (bản nháp)"}
                  </option>
                ))}
              </select>
            )}
          {contentType === "practice" &&
            contentSource === "existing" && (
              <div className="space-y-1.5">
                <select
                  value={selectedTopic}
                  onChange={(event) => setSelectedTopic(event.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Chọn chuyên đề tự luyện</option>
                  {topics.map((topic) => (
                    <option key={topic._id} value={topic._id}>
                      {topic.topic_name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  Chọn chuyên đề đã có câu hỏi trong Ngân hàng câu hỏi rồi bấm{" "}
                  <strong>+ Thêm vào giai đoạn</strong> bên dưới.
                </p>
              </div>
            )}
          {contentType !== "lesson" &&
            contentSource === "file" && (
              <>
                <select
                  value={selectedTopic}
                  onChange={(event) => setSelectedTopic(event.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Chọn chuyên đề lưu câu hỏi</option>
                  {topics.map((topic) => (
                    <option key={topic._id} value={topic._id}>
                      {topic.topic_name}
                    </option>
                  ))}
                </select>
                {contentType === "exam" && (
                  <div className="grid gap-2 sm:grid-cols-[1fr_170px]">
                    <input
                      value={assessmentTitle}
                      onChange={(event) => setAssessmentTitle(event.target.value)}
                      placeholder="Tên đề thi"
                      maxLength={255}
                      className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                    <label className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                      <span>Thời gian</span>
                      <input
                        type="number"
                        min={1}
                        max={480}
                        value={assessmentDuration}
                        onChange={(event) =>
                          setAssessmentDuration(Number(event.target.value))
                        }
                        className="w-12 bg-transparent text-right outline-none"
                      />
                      <span>phút</span>
                    </label>
                  </div>
                )}
                <label className="block rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {contentType === "exam"
                      ? "Tải đề thi để nhập thành bài thi tương tác"
                      : "Tải bộ câu hỏi để nhập thành bài tự luyện"}
                  </span>
                  <input
                    key={assessmentInputKey}
                    type="file"
                    accept=".xlsx,.xls,.csv,.docx,.txt,.md"
                    onChange={(event) =>
                      void handleAssessmentFile(event.target.files?.[0])
                    }
                    className="mt-2 block w-full text-xs text-slate-500 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700"
                  />
                  <span className="mt-1 block text-[10px] text-slate-500">
                    Excel/CSV hoặc Word/TXT theo mẫu câu hỏi trắc nghiệm.
                  </span>
                </label>
                <label className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importScope === "roadmap_only"}
                    onChange={(e) =>
                      setImportScope(
                        e.target.checked ? "roadmap_only" : "public",
                      )
                    }
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>
                    🔒 Đặt câu hỏi vừa nhập là <strong>Độc quyền Lộ trình</strong> (chỉ học viên đã mua mới luyện được)
                  </span>
                </label>
                {assessmentFile && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {isParsing
                      ? `Đang đọc ${assessmentFile.name}...`
                      : `${assessmentFile.name} · ${
                          parsedQuestions.filter(isImportableQuestion).length
                        } câu hợp lệ${
                          parsedQuestions.some(
                            (question) => !isImportableQuestion(question),
                          )
                            ? ` · ${
                                parsedQuestions.filter(
                                  (question) => !isImportableQuestion(question),
                                ).length
                              } câu bị bỏ qua`
                            : ""
                        }`}
                  </p>
                )}
              </>
            )}
          {contentType === "lesson" && (
            <>
              {chapterUnlocking ? (
                <div className="w-full space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      aria-label="Lọc tài liệu theo chương"
                      value={materialChapterId}
                      onChange={(event) => {
                        setMaterialChapterId(event.target.value);
                        setMaterialTopicId("all");
                        setSelectedMaterialId("");
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="all">Tất cả chương ({materials.length} tài liệu)</option>
                      <option value="subject_only">
                        Chung môn học ({materials.filter((m) => !m.topic_id).length})
                      </option>
                      {chapterTopics.map((ch) => (
                        <option key={ch._id} value={ch._id}>
                          Chương: {ch.topic_name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Lọc tài liệu theo chuyên đề"
                      value={materialTopicId}
                      disabled={
                        materialChapterId === "all" ||
                        materialChapterId === "subject_only" ||
                        childTopicsForChapter.length === 0
                      }
                      onChange={(event) => {
                        setMaterialTopicId(event.target.value);
                        setSelectedMaterialId("");
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="all">
                        {materialChapterId === "all" || materialChapterId === "subject_only"
                          ? "Chọn chương để lọc chuyên đề"
                          : childTopicsForChapter.length === 0
                            ? "Chương này chưa có chuyên đề con"
                            : `Tất cả chuyên đề trong chương (${childTopicsForChapter.length})`}
                      </option>
                      {childTopicsForChapter.map((child) => (
                        <option key={child._id} value={child._id}>
                          Chuyên đề: {child.topic_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Tài liệu từ chương trình học"
                      value={selectedMaterialId}
                      onChange={(event) => setSelectedMaterialId(event.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">
                        Chọn tài liệu từ Chương trình học ({filteredMaterials.length})
                      </option>
                      {filteredMaterials.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.title} — {item.topic_name || "Chung môn học"} ({item.file_name})
                        </option>
                      ))}
                    </select>
                    {selectedMaterialItem && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {canPreviewMaterialInModal(selectedMaterialItem.file_name) && (
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewMaterial?.({
                                title: selectedMaterialItem.title,
                                fileName: selectedMaterialItem.file_name,
                                fileUrl: `/api/materials/${selectedMaterialItem._id}/file`,
                              })
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 cursor-pointer"
                          >
                            Xem
                          </button>
                        )}
                        <a
                          href={`/api/materials/${selectedMaterialItem._id}/file?download=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                        >
                          Tải xuống
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              ) : <select
                value={selectedLessonTopic}
                onChange={(event) =>
                  setSelectedLessonTopic(event.target.value)
                }
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Chọn bài học trong chương trình học (nếu có)</option>
                {topics.map((topic) => (
                    <option key={topic._id} value={topic._id}>
                      {topic.topic_name}
                      {getSubjectName(topic.subject_id)
                        ? ` · ${getSubjectName(topic.subject_id)}`
                        : ""}
                    </option>
                  ))}
              </select>}
              <input
                value={lessonTitle}
                onChange={(event) => setLessonTitle(event.target.value)}
                placeholder="Tên bài giảng/tài liệu (không bắt buộc)"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                key={materialInputKey}
                type="file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md"
                onChange={(event) =>
                  setMaterialFile(event.target.files?.[0] || null)
                }
                className="min-w-0 flex-1 text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-indigo-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-indigo-700"
              />
            </>
          )}
          <button
            type="button"
            disabled={isAddingContent || isParsing}
            onClick={() => void addContent()}
            className="shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {isAddingContent
              ? "Đang tải và nhập..."
              : contentType !== "lesson" && contentSource === "file"
                ? "Nhập file & thêm vào giai đoạn"
                : "+ Thêm vào giai đoạn"}
          </button>
        </div>
        {itemError && (
          <p role="alert" className="mt-2 text-xs font-medium text-rose-600">
            {itemError}
          </p>
        )}
      </div>
    </div>
  );
}

interface LeaderboardRow {
  user_id: string;
  name: string;
  avatar_url: string;
  completion_percentage: number;
  best_score: number;
  last_activity_at?: string;
}

function LeaderboardModal({
  roadmap,
  onClose,
}: {
  roadmap: RoadmapItem;
  onClose: () => void;
}) {
  const [sort, setSort] = useState<"progress" | "score">("progress");
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let ignore = false;
    fetch(`/api/instructor/roadmaps/${roadmap._id}/leaderboard?sort=${sort}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || "Không thể tải bảng xếp hạng.");
        }
        if (!ignore) setRows(data.leaderboard || []);
      })
      .catch((cause: unknown) => {
        if (!ignore) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Không thể tải bảng xếp hạng.",
          );
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [roadmap._id, sort]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="leaderboard-title"
        className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl dark:bg-slate-900"
      >
        <div className="flex items-start justify-between border-b border-slate-100 p-6 dark:border-slate-800">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
              Thành tích học viên
            </p>
            <h2
              id="leaderboard-title"
              className="mt-1 text-xl font-bold text-slate-900 dark:text-white"
            >
              Bảng xếp hạng
            </h2>
            <p className="mt-1 max-w-md truncate text-sm text-slate-500">
              {roadmap.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng xếp hạng"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            ×
          </button>
        </div>
        <div className="flex gap-2 px-6 pt-5">
          <button
            type="button"
            onClick={() => {
              if (sort === "progress") return;
              setLoading(true);
              setError("");
              setSort("progress");
            }}
            className={`rounded-full px-4 py-2 text-xs font-semibold ${
              sort === "progress"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Tiến độ hoàn thành
          </button>
          <button
            type="button"
            onClick={() => {
              if (sort === "score") return;
              setLoading(true);
              setError("");
              setSort("score");
            }}
            className={`rounded-full px-4 py-2 text-xs font-semibold ${
              sort === "score"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Điểm cao nhất
          </button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-6">
          {loading ? (
            <p className="py-12 text-center text-sm text-slate-500">
              Đang tải bảng xếp hạng...
            </p>
          ) : error ? (
            <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
              {error}
            </p>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center">
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-xl dark:bg-indigo-950/50">
                ✦
              </div>
              <p className="font-semibold text-slate-800 dark:text-white">
                Chưa có học viên trong lộ trình
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Bảng xếp hạng sẽ cập nhật khi học viên tham gia.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {rows.map((row, index) => (
                <div
                  key={row.user_id}
                  className="flex items-center gap-3 rounded-2xl border border-slate-100 px-4 py-3 dark:border-slate-800"
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-bold ${
                      index === 0
                        ? "bg-amber-100 text-amber-700"
                        : index === 1
                          ? "bg-slate-200 text-slate-700"
                          : index === 2
                            ? "bg-orange-100 text-orange-700"
                            : "bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {index + 1}
                  </span>
                  {row.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={row.avatar_url}
                      alt=""
                      className="h-9 w-9 rounded-full object-cover"
                    />
                  ) : (
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-200">
                      {row.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {row.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      Hoàn thành {row.completion_percentage}%
                      {row.last_activity_at
                        ? ` · Hoạt động: ${new Date(row.last_activity_at).toLocaleDateString("vi-VN")}`
                        : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-indigo-700 dark:text-indigo-300">
                      {row.best_score.toFixed(1)}
                    </p>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">
                      Điểm cao nhất
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

const emptyDraft = (): RoadmapDraft => ({
  title: "",
  subject_id: "",
  description: "",
  price: 0,
  cover_image: "",
  chapterUnlocking: true,
  chapterConfigLocked: false,
  stages: [
    {
      _clientKey: createStageClientKey(),
      stage_title: "Giai đoạn 1: Nền tảng",
      order: 1,
      description: "",
      contents: [],
    },
  ],
});

function toDraft(roadmap: RoadmapItem): RoadmapDraft {
  const stages =
    roadmap.stages && roadmap.stages.length > 0
      ? roadmap.stages.map((stage, stageIndex) => ({
          ...stage,
          _clientKey: stage._id || createStageClientKey(),
          order: stageIndex + 1,
          contents: (stage.contents || []).map((content, idx) => ({
            ...content,
            order: idx + 1,
          })),
        }))
      : [
          {
            _clientKey: createStageClientKey(),
            stage_title: "Giai đoạn 1: Nội dung chính",
            order: 1,
            description: "",
            contents: (roadmap.contents || []).map((content, index) => ({
              ...content,
              order: index + 1,
            })),
          },
        ];

  return {
    title: roadmap.title,
    subject_id: roadmap.subject_id || "",
    description: roadmap.description || "",
    price: roadmap.price || 0,
    cover_image: roadmap.cover_image || "",
    chapterUnlocking: Boolean(roadmap.chapter_unlocking),
    chapterConfigLocked: Boolean(roadmap.chapter_config_locked),
    stages,
  };
}

function formatPrice(price: number) {
  if (!price) return "Miễn phí";
  return `${new Intl.NumberFormat("vi-VN").format(price)} ₫`;
}

export default function RoadmapManagerView() {
  const [roadmaps, setRoadmaps] = useState<RoadmapItem[]>([]);
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "draft">("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRoadmapId, setEditingRoadmapId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RoadmapDraft>(emptyDraft);
  const [draftPublished, setDraftPublished] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverInputKey, setCoverInputKey] = useState(0);
  const [editorError, setEditorError] = useState("");
  const [leaderboardRoadmap, setLeaderboardRoadmap] = useState<RoadmapItem | null>(null);
  const [previewRoadmap, setPreviewRoadmap] = useState<RoadmapItem | null>(null);
  const [previewMaterial, setPreviewMaterial] = useState<MaterialPreviewTarget | null>(null);
  const [materialCatalog, setMaterialCatalog] = useState<{ subjectId: string; materials: MaterialOption[] } | null>(null);

  useEffect(() => {
    if (!editorOpen || !draft.subject_id) return;
    const controller = new AbortController();
    const subjectId = draft.subject_id;
    fetch(`/api/materials?subjectId=${encodeURIComponent(subjectId)}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => {
        if (!controller.signal.aborted && data.success) setMaterialCatalog({ subjectId, materials: data.materials });
      })
      .catch(() => {
        if (!controller.signal.aborted) setEditorError("Không thể tải kho tài liệu của môn đã chọn.");
      });
    return () => controller.abort();
  }, [draft.subject_id, editorOpen]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setPageError("");
    try {
      const responses = await Promise.all([
        fetch("/api/instructor/roadmaps"),
        fetch("/api/instructor/exams"),
        fetch("/api/instructor/subjects"),
      ]);
      const results = await Promise.all(
        responses.map(async (response) => ({
          ok: response.ok,
          data: await response.json(),
        })),
      );
      const failed = results.find(
        (result) => !result.ok || !result.data.success,
      );
      if (failed) {
        throw new Error(failed.data.message || "Không thể tải dữ liệu lộ trình.");
      }
      setRoadmaps(results[0].data.roadmaps || []);
      setExams(results[1].data.exams || []);
      setTopics(results[2].data.topics || []);
      setSubjects(results[2].data.subjects || []);
    } catch (cause) {
      setPageError(
        cause instanceof Error ? cause.message : "Không thể tải dữ liệu lộ trình.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    Promise.all([
      fetch("/api/instructor/roadmaps"),
      fetch("/api/instructor/exams"),
      fetch("/api/instructor/subjects"),
    ])
      .then(async (responses) => {
        const results = await Promise.all(
          responses.map(async (response) => ({
            ok: response.ok,
            data: await response.json(),
          })),
        );
        const failed = results.find(
          (result) => !result.ok || !result.data.success,
        );
        if (failed) {
          throw new Error(failed.data.message || "Không thể tải dữ liệu lộ trình.");
        }
        if (!ignore) {
          setRoadmaps(results[0].data.roadmaps || []);
          setExams(results[1].data.exams || []);
          setTopics(results[2].data.topics || []);
          setSubjects(results[2].data.subjects || []);
        }
      })
      .catch((cause: unknown) => {
        if (!ignore) {
          setPageError(
            cause instanceof Error
              ? cause.message
              : "Không thể tải dữ liệu lộ trình.",
          );
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, []);

  const visibleRoadmaps = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase("vi");
    return roadmaps.filter((roadmap) => {
      if (statusFilter === "published" && !roadmap.is_published) return false;
      if (statusFilter === "draft" && roadmap.is_published) return false;
      return (
        !normalizedSearch ||
        roadmap.title.toLocaleLowerCase("vi").includes(normalizedSearch) ||
        roadmap.description.toLocaleLowerCase("vi").includes(normalizedSearch)
      );
    });
  }, [roadmaps, search, statusFilter]);

  const publishedCount = roadmaps.filter((roadmap) => roadmap.is_published).length;
  const totalLearners = roadmaps.reduce(
    (total, roadmap) => total + roadmap.learner_count,
    0,
  );
  const roadmapTopics = topics.filter(
    (topic) => getReferenceId(topic.subject_id) === draft.subject_id,
  );
  const roadmapExams = exams.filter((exam) =>
    examMatchesSubject(exam, draft.subject_id),
  );

  function openCreateEditor() {
    setEditingRoadmapId(null);
    setDraft(emptyDraft());
    setDraftPublished(false);
    setEditorError("");
    setEditorOpen(true);
  }

  function openEditEditor(roadmap: RoadmapItem) {
    setEditingRoadmapId(roadmap._id);
    setDraft(toDraft(roadmap));
    setDraftPublished(roadmap.is_published);
    setEditorError("");
    setEditorOpen(true);
  }

  async function handleCoverUpload(file?: File) {
    if (!file) return;
    setUploadingCover(true);
    setEditorError("");
    try {
      const uploaded = await uploadRoadmapFile(file, "cover");
      setDraft((current) => ({ ...current, cover_image: uploaded.url }));
      setCoverInputKey((key) => key + 1);
    } catch (cause) {
      setEditorError(
        cause instanceof Error ? cause.message : "Không thể tải ảnh bìa lên.",
      );
    } finally {
      setUploadingCover(false);
    }
  }

  function updateStage(
    stageIndex: number,
    patch: Partial<RoadmapStage>,
  ) {
    setEditorError("");
    setDraft((current) => ({
      ...current,
      stages: current.stages.map((stage, idx) =>
        idx === stageIndex ? { ...stage, ...patch } : stage,
      ),
    }));
  }

  function renumberStages(stages: RoadmapStage[]) {
    return stages.map((stage, idx) => ({
      ...stage,
      order: idx + 1,
      stage_title: /^Giai đoạn \d+$/.test(stage.stage_title.trim())
        ? `Giai đoạn ${idx + 1}`
        : stage.stage_title,
    }));
  }

  function addStage() {
    setDraft((current) => ({
      ...current,
      stages: [
        ...current.stages,
        {
          _clientKey: createStageClientKey(),
          stage_title: `Giai đoạn ${current.stages.length + 1}`,
          order: current.stages.length + 1,
          description: "",
          contents: [],
        },
      ],
    }));
  }

  function removeStage(stageIndex: number) {
    setDraft((current) => {
      if (current.stages.length <= 1) return current;
      const next = current.stages.filter((_, idx) => idx !== stageIndex);
      return { ...current, stages: renumberStages(next) };
    });
  }

  function moveStage(stageIndex: number, direction: -1 | 1) {
    setDraft((current) => {
      const targetIndex = stageIndex + direction;
      if (targetIndex < 0 || targetIndex >= current.stages.length) {
        return current;
      }
      const next = [...current.stages];
      const [moved] = next.splice(stageIndex, 1);
      next.splice(targetIndex, 0, moved);
      return {
        ...current,
        stages: renumberStages(next),
      };
    });
  }

  async function saveRoadmap(publish: boolean) {
    setEditorError("");
    const willPublish = publish || draftPublished;
    const totalStageContents = draft.stages.reduce(
      (sum, stage) => sum + stage.contents.length,
      0,
    );
    if (willPublish && (draft.stages.length === 0 || totalStageContents === 0)) {
      setEditorError(
        "Trước khi xuất bản, lộ trình cần ít nhất 1 giai đoạn và 1 nội dung. Hãy bấm '+ Thêm vào giai đoạn' (hoặc 'Nhập file & thêm vào giai đoạn') để gắn nội dung vào giai đoạn trước khi Lưu.",
      );
      return;
    }
    if (draft.stages.some((stage) => !stage.stage_title.trim())) {
      setEditorError("Tên giai đoạn không được để trống.");
      return;
    }
    if (
      draft.price < 0 ||
      !Number.isFinite(draft.price) ||
      draft.title.trim().length < 3 ||
      !draft.subject_id
    ) {
      setEditorError("Vui lòng chọn môn học, nhập tên lộ trình hợp lệ và giá không âm.");
      return;
    }
    if (uploadingCover) {
      setEditorError("Vui lòng đợi ảnh bìa tải lên xong.");
      return;
    }

    setSaving(true);
    try {
      const sanitizedStages = draft.stages.map((stage) => ({
        ...(stage._id ? { _id: stage._id } : {}),
        stage_title: stage.stage_title,
        order: stage.order,
        description: stage.description || "",
        pass_score: stage.pass_score ?? 7,
        contents: stage.contents,
      }));
      const response = await fetch(
        editingRoadmapId
          ? `/api/instructor/roadmaps/${editingRoadmapId}`
          : "/api/instructor/roadmaps",
        {
          method: editingRoadmapId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...draft,
            stages: sanitizedStages,
            chapter_unlocking: draft.chapterUnlocking,
            is_published: willPublish,
          }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể lưu lộ trình.");
      }

      setEditorOpen(false);
      setNotice(
        willPublish
          ? "Lộ trình đã được lưu và xuất bản."
          : "Lộ trình đã được lưu dưới dạng bản nháp.",
      );
      await loadData();
    } catch (cause) {
      setEditorError(
        cause instanceof Error ? cause.message : "Không thể lưu lộ trình.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish(roadmap: RoadmapItem) {
    setPageError("");
    const nextStatus = !roadmap.is_published;
    const stageCount = roadmap.stages?.length ?? roadmap.stage_count ?? 1;
    if (nextStatus && (stageCount === 0 || roadmap.contents.length === 0)) {
      setPageError("Lộ trình cần có ít nhất một giai đoạn và một nội dung trước khi xuất bản.");
      return;
    }
    try {
      const response = await fetch(
        `/api/instructor/roadmaps/${roadmap._id}/publish`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_published: nextStatus }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(
          data.message || data.error || "Không thể cập nhật trạng thái.",
        );
      }
      setNotice(data.message);
      await loadData();
    } catch (cause) {
      setPageError(
        cause instanceof Error ? cause.message : "Không thể cập nhật trạng thái.",
      );
    }
  }

  async function deleteRoadmap(roadmap: RoadmapItem) {
    if (
      !window.confirm(
        `Xóa lộ trình "${roadmap.title}"? Thao tác này không thể hoàn tác.`,
      )
    ) {
      return;
    }
    try {
      const response = await fetch(`/api/instructor/roadmaps/${roadmap._id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể xóa lộ trình.");
      }
      setNotice(data.message);
      await loadData();
    } catch (cause) {
      setPageError(
        cause instanceof Error ? cause.message : "Không thể xóa lộ trình.",
      );
    }
  }

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-indigo-600 to-violet-600 p-6 text-white shadow-lg shadow-indigo-950/10 sm:p-8">
        <div className="relative z-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-100">
              Learning journeys
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Biến kiến thức thành hành trình
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-indigo-100">
              Kết hợp bài tự luyện, đề thi thử và tài liệu trong một danh sách
              nội dung. Theo dõi học viên và xuất bản gói miễn phí hoặc có thu phí.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateEditor}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
          >
            <span className="text-lg leading-none">+</span>
            Tạo lộ trình mới
          </button>
        </div>
        <div className="pointer-events-none absolute -right-8 -top-20 h-72 w-72 rounded-full border-[34px] border-white/10" />
        <div className="pointer-events-none absolute -bottom-28 right-40 h-56 w-56 rounded-full border-[24px] border-white/10" />
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="font-bold"
            aria-label="Đóng thông báo"
          >
            ×
          </button>
        </div>
      )}
      {pageError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span>{pageError}</span>
          <button
            type="button"
            onClick={() => setPageError("")}
            className="font-bold"
            aria-label="Đóng thông báo lỗi"
          >
            ×
          </button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            label: "Tổng lộ trình",
            value: roadmaps.length,
            detail: "đã tạo trong hệ thống",
            icon: "◫",
            color: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
          },
          {
            label: "Đang xuất bản",
            value: publishedCount,
            detail: "có thể cung cấp cho học viên",
            icon: "↗",
            color: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
          },
          {
            label: "Lượt tham gia",
            value: totalLearners,
            detail: "học viên đang theo học",
            icon: "◎",
            color: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <span
              className={`grid h-11 w-11 place-items-center rounded-xl text-lg font-bold ${stat.color}`}
            >
              {stat.icon}
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-500">{stat.label}</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">
                {stat.value}
              </p>
              <p className="text-[11px] text-slate-400">{stat.detail}</p>
            </div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Danh sách lộ trình
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Quản lý nội dung, giá bán, trạng thái và thành tích học viên.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative">
              <span className="sr-only">Tìm lộ trình</span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm lộ trình..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400 sm:w-56 dark:border-slate-700 dark:bg-slate-950"
              />
              <span className="absolute left-3 top-2 text-slate-400">⌕</span>
            </label>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as typeof statusFilter)
              }
              aria-label="Lọc trạng thái lộ trình"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="published">Đang xuất bản</option>
              <option value="draft">Bản nháp</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500">
            Đang tải lộ trình...
          </div>
        ) : visibleRoadmaps.length === 0 ? (
          <div className="my-5 rounded-2xl border border-dashed border-slate-300 px-6 py-14 text-center dark:border-slate-700">
            <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-2xl text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300">
              ◫
            </div>
            <h3 className="font-bold text-slate-800 dark:text-white">
              {roadmaps.length === 0
                ? "Bắt đầu tạo lộ trình đầu tiên"
                : "Không tìm thấy lộ trình phù hợp"}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              {roadmaps.length === 0
                ? "Tạo nội dung học và thiết lập giá để chia sẻ với học viên."
                : "Thử đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái."}
            </p>
            {roadmaps.length === 0 && (
              <button
                type="button"
                onClick={openCreateEditor}
                className="mt-5 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Tạo lộ trình
              </button>
            )}
          </div>
        ) : (
          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            {visibleRoadmaps.map((roadmap) => {
              const roadmapSubjectLocked = Boolean(
                subjects.find((s) => String(s._id) === String(roadmap.subject_id))
                  ?.is_locked,
              );

              return (
              <article
                key={roadmap._id}
                className="overflow-hidden rounded-2xl border border-slate-200 transition hover:border-indigo-200 hover:shadow-md dark:border-slate-800 dark:hover:border-indigo-900"
              >
                <button
                  type="button"
                  onClick={() => setPreviewRoadmap(roadmap)}
                  className="relative block h-36 w-full bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 bg-cover bg-center text-left cursor-pointer group"
                  style={
                    roadmap.cover_image
                      ? { backgroundImage: `url("${roadmap.cover_image}")` }
                      : undefined
                  }
                  title="Bấm để xem chi tiết cấu trúc lộ trình"
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent transition group-hover:from-slate-950/85" />
                  <span
                    className={`absolute left-4 top-4 rounded-full px-3 py-1 text-[11px] font-bold ${
                      roadmap.is_published
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-white/90 text-slate-600"
                    }`}
                  >
                    {roadmap.is_published ? "Đang xuất bản" : "Bản nháp"}
                  </span>
                  <span className="absolute bottom-4 right-4 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-800">
                    {formatPrice(roadmap.price)}
                  </span>
                  <h3 className="absolute bottom-4 left-4 right-36 line-clamp-2 text-lg font-bold text-white group-hover:underline">
                    {roadmap.title}
                  </h3>
                </button>
                <div className="p-4">
                  <div className="mb-1 flex items-center gap-2">
                    <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                      {roadmap.subject_name || "Chưa chọn môn học"}
                    </p>
                    {roadmapSubjectLocked && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                        Môn đã khóa
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 min-h-10 text-sm leading-5 text-slate-500">
                    {roadmap.description || "Chưa có mô tả quyền lợi."}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800">
                    <span>
                      {roadmap.stage_count ?? roadmap.stages?.length ?? 1} giai đoạn
                    </span>
                    <span>{roadmap.content_count} nội dung</span>
                    <span>{roadmap.learner_count} học viên</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewRoadmap(roadmap)}
                      className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                    >
                      Xem chi tiết
                    </button>
                    {!roadmapSubjectLocked && (
                      <button
                        type="button"
                        onClick={() => openEditEditor(roadmap)}
                        className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        Chỉnh sửa
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLeaderboardRoadmap(roadmap)}
                      className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Bảng xếp hạng
                    </button>
                    {roadmap.is_published && !roadmapSubjectLocked && (
                      <Link
                        href={`/instructor/rooms?roadmapId=${roadmap._id}`}
                        className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
                      >
                        + Tạo phòng thi
                      </Link>
                    )}
                    {!roadmapSubjectLocked && (
                      <>
                        <button
                          type="button"
                          onClick={() => void togglePublish(roadmap)}
                          className="ml-auto rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {roadmap.is_published ? "Chuyển về nháp" : "Xuất bản"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteRoadmap(roadmap)}
                          className="rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          Xóa
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>

      {editorOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="roadmap-editor-title"
            className="flex max-h-[calc(100vh-1.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-slate-50 shadow-2xl sm:max-h-[calc(100vh-3rem)] dark:bg-slate-950"
          >
            <div className="flex shrink-0 items-start justify-between border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 sm:px-7">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-600">
                  Thiết kế chương trình học
                </p>
                <h2
                  id="roadmap-editor-title"
                  className="mt-1 text-xl font-bold text-slate-900 dark:text-white"
                >
                  {editingRoadmapId ? "Chỉnh sửa lộ trình" : "Tạo lộ trình mới"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Đóng trình chỉnh sửa"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ×
              </button>
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveRoadmap(false);
              }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-7">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-4">
                  <h3 className="font-bold text-slate-900 dark:text-white">
                    Thông tin lộ trình
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Giới thiệu rõ giá trị học viên nhận được khi tham gia.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="sm:col-span-2">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Môn học <span className="text-rose-500">*</span>
                    </span>
                    <select
                      required
                      value={draft.subject_id}
                      disabled={draft.chapterConfigLocked}
                      onChange={(event) => {
                        const nextSubjectId = event.target.value;
                        const hadContents = draft.stages.some(
                          (s) => s.contents.length > 0,
                        );
                        setDraft((current) => ({
                          ...current,
                          subject_id: nextSubjectId,
                          stages:
                            hadContents && nextSubjectId !== current.subject_id
                              ? current.stages.map((s) => ({
                                  ...s,
                                  contents: [],
                                }))
                              : current.stages,
                        }));
                        if (hadContents && nextSubjectId !== draft.subject_id) {
                          setEditorError(
                            "Đã đổi môn học — các nội dung thuộc môn cũ đã được làm trống để tránh sai lệch.",
                          );
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">Chọn môn học cho lộ trình</option>
                      {subjects
                        .filter((subject) => !subject.is_locked)
                        .map((subject) => (
                          <option key={subject._id} value={subject._id}>
                            {subject.subject_name}
                          </option>
                        ))}
                    </select>
                    {subjects.length === 0 && (
                      <span className="mt-1 block text-[11px] text-amber-700 dark:text-amber-300">
                        Bạn chưa có môn chuyên môn nào được Admin phê duyệt. Vui lòng{" "}
                        <a
                          href="/instructor/profile#chuyen-mon-giao-vien"
                          className="font-semibold underline"
                        >
                          đăng ký chuyên môn trong Hồ sơ cá nhân
                        </a>{" "}
                        trước.
                      </span>
                    )}
                  </label>
                  <label className="sm:col-span-2">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Tên lộ trình <span className="text-rose-500">*</span>
                    </span>
                    <input
                      required
                      minLength={3}
                      maxLength={200}
                      value={draft.title}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                      placeholder="Ví dụ: Chinh phục Toán 12 trong 8 tuần"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <label className="sm:col-span-2">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Mô tả và quyền lợi
                    </span>
                    <textarea
                      rows={3}
                      maxLength={5000}
                      value={draft.description}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                      placeholder="Mô tả mục tiêu, nội dung, quyền lợi và kết quả học viên có thể đạt được..."
                      className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <label>
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Giá bán (₫)
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={draft.price}
                      disabled={draft.chapterConfigLocked}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          price: Number(event.target.value),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <span className="mt-1 block text-[11px] text-slate-500">
                      Đặt giá 0 ₫ để cung cấp miễn phí.
                    </span>
                  </label>
                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Ảnh bìa
                    </span>
                    <input
                      key={coverInputKey}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(event) =>
                        void handleCoverUpload(event.target.files?.[0])
                      }
                      disabled={uploadingCover}
                      className="block w-full text-xs text-slate-500 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-indigo-700 disabled:opacity-50"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {uploadingCover
                        ? "Đang tải ảnh..."
                        : draft.cover_image
                          ? "Đã có ảnh bìa. Tải ảnh mới để thay thế."
                          : "Tải ảnh JPG, PNG hoặc WebP (tối đa 5 MB)."}
                    </p>
                    {draft.cover_image && (
                      <div className="mt-2 flex items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={draft.cover_image}
                          alt="Xem trước ảnh bìa"
                          className="h-14 w-24 rounded-md object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((current) => ({
                              ...current,
                              cover_image: "",
                            }))
                          }
                          className="text-xs font-semibold text-rose-600 hover:underline"
                        >
                          Gỡ ảnh
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              <fieldset disabled={draft.chapterConfigLocked} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white">
                      {draft.chapterUnlocking ? "Cấu trúc lộ trình theo chương" : "Cấu trúc lộ trình theo từng giai đoạn"}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {draft.chapterConfigLocked ? "Điểm đạt và nội dung được cố định sau lần xuất bản đầu tiên." : draft.chapterUnlocking ? "Mỗi chương cần một bài test và ít nhất một mục học bắt buộc." : "Gắn bài tự luyện, đề thi và tài liệu vào từng giai đoạn."}
                    </p>
                    {editingRoadmapId && !draftPublished && !draft.chapterUnlocking &&
                      !roadmaps.find((roadmap) => roadmap._id === editingRoadmapId)?.learner_count && (
                        <button
                          type="button"
                          onClick={() => setDraft((current) => ({ ...current, chapterUnlocking: true }))}
                          className="mt-2 text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                        >
                          Bật học theo chương
                        </button>
                      )}
                  </div>
                  <button
                    type="button"
                    onClick={addStage}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200"
                  >
                    + Thêm giai đoạn
                  </button>
                </div>

                {draft.stages.map((stage, stageIdx) => (
                  <div
                    key={stage._clientKey || stage._id || `stage-${stageIdx}`}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                      <span className="rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                        Giai đoạn {stageIdx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={stageIdx === 0}
                          onClick={() => moveStage(stageIdx, -1)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={stageIdx === draft.stages.length - 1}
                          onClick={() => moveStage(stageIdx, 1)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
                        >
                          ↓
                        </button>
                        {draft.stages.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeStage(stageIdx)}
                            className="rounded-md border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                          >
                            Xóa giai đoạn
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Tên giai đoạn <span className="text-rose-500">*</span>
                        </span>
                        <input
                          required
                          maxLength={150}
                          value={stage.stage_title}
                          onChange={(e) =>
                            updateStage(stageIdx, { stage_title: e.target.value })
                          }
                          placeholder="VD: Giai đoạn 1 - Nắm vững nền tảng"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Mô tả giai đoạn (không bắt buộc)
                        </span>
                        <input
                          maxLength={500}
                          value={stage.description || ""}
                          onChange={(e) =>
                            updateStage(stageIdx, { description: e.target.value })
                          }
                          placeholder="Mục tiêu cần đạt ở giai đoạn này..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-950"
                        />
                      </label>
                    </div>

                    {draft.chapterUnlocking && (
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Điểm đạt bài test / 10
                        <input type="number" min="0.1" max="10" step="0.1" required value={stage.pass_score ?? 7}
                          onChange={(event) => updateStage(stageIdx, { pass_score: event.target.valueAsNumber || 0 })}
                          className="w-24 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" />
                      </label>
                    )}

                    <RoadmapContentsEditor
                      key={`${stage._clientKey || stage._id || stageIdx}-${draft.subject_id || "none"}`}
                      contents={stage.contents}
                      exams={roadmapExams}
                      topics={roadmapTopics}
                      subjectId={draft.subject_id}
                      roadmapId={editingRoadmapId}
                      chapterUnlocking={draft.chapterUnlocking}
                      materials={materialCatalog?.subjectId === draft.subject_id ? materialCatalog.materials : []}
                      onChange={(nextContents) =>
                        updateStage(stageIdx, { contents: nextContents })
                      }
                      onPreviewMaterial={setPreviewMaterial}
                    />
                  </div>
                ))}
              </fieldset>

              {editorError && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  {editorError}
                </p>
              )}
              {draft.subject_id &&
                roadmapExams.length === 0 &&
                roadmapTopics.length === 0 && (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Môn học này chưa có đề thi hoặc chuyên đề. Hãy tạo nội dung
                  thuộc môn đã chọn trước khi gắn vào lộ trình.
                </p>
              )}
              </div>
              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3.5 sm:flex-row sm:justify-end sm:px-7 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingCover}
                  className="rounded-lg border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-900 dark:bg-slate-900 dark:text-indigo-300"
                >
                  {saving
                    ? "Đang lưu..."
                    : draftPublished
                      ? "Lưu thay đổi"
                      : "Lưu bản nháp"}
                </button>
                {!draftPublished && (
                  <button
                    type="button"
                    disabled={saving || uploadingCover}
                    onClick={() => void saveRoadmap(true)}
                    className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {saving ? "Đang lưu..." : "Lưu và xuất bản"}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {leaderboardRoadmap && (
        <LeaderboardModal
          roadmap={leaderboardRoadmap}
          onClose={() => setLeaderboardRoadmap(null)}
        />
      )}

      {previewRoadmap && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setPreviewRoadmap(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl dark:bg-slate-900"
          >
            <div className="flex shrink-0 items-start justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div className="min-w-0 pr-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      previewRoadmap.is_published
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {previewRoadmap.is_published ? "Đang xuất bản" : "Bản nháp"}
                  </span>
                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                    {previewRoadmap.subject_name || "Chưa chọn môn"}
                  </span>
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    · {formatPrice(previewRoadmap.price)}
                  </span>
                </div>
                <h2 className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
                  {previewRoadmap.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRoadmap(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Đóng xem chi tiết"
              >
                ×
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {previewRoadmap.cover_image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewRoadmap.cover_image}
                  alt={previewRoadmap.title}
                  className="h-44 w-full rounded-2xl object-cover"
                />
              )}

              {previewRoadmap.description && (
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600 whitespace-pre-line dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                  {previewRoadmap.description}
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Cấu trúc nội dung (
                    {previewRoadmap.stages?.length ?? 1} giai đoạn ·{" "}
                    {previewRoadmap.content_count} nội dung)
                  </h3>
                  <span className="text-xs text-slate-500">
                    {previewRoadmap.learner_count} học viên đang theo học
                  </span>
                </div>

                {(previewRoadmap.stages && previewRoadmap.stages.length > 0
                  ? previewRoadmap.stages
                  : [
                      {
                        stage_title: "Giai đoạn 1: Nội dung chính",
                        order: 1,
                        description: "",
                        contents: previewRoadmap.contents || [],
                      },
                    ]
                ).map((stage, stageIndex) => (
                  <div
                    key={stage._id || `preview-stage-${stageIndex}`}
                    className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800"
                  >
                    <div className="border-b border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
                      <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                        Giai đoạn {stageIndex + 1}: {stage.stage_title}
                      </p>
                      {stage.description && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {stage.description}
                        </p>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(stage.contents || []).length === 0 ? (
                        <p className="px-4 py-3 text-xs text-slate-400">
                          Chưa có nội dung trong giai đoạn này.
                        </p>
                      ) : (
                        stage.contents.map((item, idx) => (
                          <div
                            key={item._id || `preview-item-${idx}`}
                            className="flex items-center gap-3 px-4 py-2.5 text-sm"
                          >
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-indigo-50 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {item.content_type === "exam"
                                ? "ĐT"
                                : item.content_type === "practice"
                                  ? "TL"
                                  : "BG"}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                                {item.title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {item.content_type === "exam"
                                  ? "Đề thi thử"
                                  : item.content_type === "practice"
                                    ? "Bài tập tự luyện"
                                    : "Bài giảng / tài liệu"}
                                {item.file_name ? ` · ${item.file_name}` : ""}
                              </p>
                            </div>
                            {item.content_type === "lesson" && getLessonFileHref(item) && (() => {
                              const previewHref = getLessonFileHref(item, false);
                              const fileLabel = item.file_name || item.resource_url || item.title;
                              const isInternalPreview =
                                previewHref.startsWith("/api/") &&
                                canPreviewMaterialInModal(item.file_name || item.resource_url);
                              const isExternalLink =
                                previewHref.startsWith("http://") || previewHref.startsWith("https://");

                              return (
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {isInternalPreview ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPreviewMaterial({
                                          title: item.title,
                                          fileName: fileLabel,
                                          fileUrl: previewHref,
                                        })
                                      }
                                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                                    >
                                      Xem
                                    </button>
                                  ) : isExternalLink ? (
                                    <a
                                      href={previewHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                    >
                                      Xem
                                    </a>
                                  ) : null}
                                  <a
                                    href={getLessonFileHref(item, true)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300"
                                  >
                                    Tải xuống
                                  </a>
                                </div>
                              );
                            })()}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => {
                  const target = previewRoadmap;
                  setPreviewRoadmap(null);
                  setLeaderboardRoadmap(target);
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Xem bảng xếp hạng
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = previewRoadmap;
                  setPreviewRoadmap(null);
                  openEditEditor(target);
                }}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Chỉnh sửa lộ trình
              </button>
              <button
                type="button"
                onClick={() => setPreviewRoadmap(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
      <MaterialPreviewModal
        target={previewMaterial}
        onClose={() => setPreviewMaterial(null)}
      />
    </div>
  );
}
