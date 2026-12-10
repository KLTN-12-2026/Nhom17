export interface RoadmapSourceOption {
  _id: string;
  subject_id: string;
  title: string;
}

export default function RoadmapSourceSelect({ roadmaps, subjectId, value, onChange }: {
  roadmaps: RoadmapSourceOption[];
  subjectId?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const options = roadmaps.filter((roadmap) => !subjectId || roadmap.subject_id === subjectId);
  return (
    <select aria-label="Lộ trình nguồn" value={options.some((roadmap) => roadmap._id === value) ? value : ""}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800">
      <option value="">Dùng chung mọi lộ trình (tùy chọn)</option>
      {options.map((roadmap) => <option key={roadmap._id} value={roadmap._id}>{roadmap.title}</option>)}
    </select>
  );
}
