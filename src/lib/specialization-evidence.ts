export const specializationEvidenceKinds = ["degree", "certificate", "transcript", "teaching"] as const;
export type SpecializationEvidenceKind = (typeof specializationEvidenceKinds)[number];

export const specializationEvidenceLabels: Record<SpecializationEvidenceKind, string> = {
  degree: "Bằng cấp",
  certificate: "Chứng chỉ",
  transcript: "Bảng điểm hoặc trích đoạn tín chỉ",
  teaching: "Xác nhận giảng dạy",
};

export const specializationEvidenceMaxBytes = 3 * 1024 * 1024;

export function specializationEvidenceHref(id: string) {
  return `/api/specializations/${encodeURIComponent(id)}/evidence`;
}
