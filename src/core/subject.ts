import type { Chapter } from "./types.ts";

export interface SubjectTopicConfig {
  id: string;
  name: string;
  description?: string;
  expectedMarks?: number;
  estimatedStudyHours?: number;
  priority?: "high" | "medium" | "low";
}
export interface SubjectChapterConfig {
  id: string;
  name: string;
  description?: string;
  expectedMarks?: number;
  estimatedStudyHours?: number;
  priority?: "high" | "medium" | "low";
  topics?: SubjectTopicConfig[];
}
export interface SubjectUnitConfig {
  id: string;
  name: string;
  description?: string;
  chapters: SubjectChapterConfig[];
}
export interface SubjectConfig {
  id: string;
  name: string;
  courseCode?: string;
  examDate?: string;
  totalMarks?: number;
  passingMarks?: number;
  units: SubjectUnitConfig[];
  createdAt?: string;
  updatedAt?: string;
}

export function validateSubjectConfig(value: unknown): asserts value is SubjectConfig {
  if (!value || typeof value !== "object") throw new Error("Subject configuration must be an object.");
  const s = value as Partial<SubjectConfig>;
  if (!s.id?.trim()) throw new Error("Subject ID is required.");
  if (!s.name?.trim()) throw new Error("Subject name is required.");
  if (!Array.isArray(s.units)) throw new Error("Subject units must be an array.");
  const ids = new Set<string>();
  const addId = (id: string, label: string) => {
    if (!id?.trim()) throw new Error(`${label} ID is required.`);
    if (ids.has(id)) throw new Error(`Duplicate syllabus ID: ${id}. IDs must be unique within a subject.`);
    ids.add(id);
  };
  const validateOptional = (item: { expectedMarks?: number; estimatedStudyHours?: number; priority?: string }, label: string) => {
    if (item.expectedMarks !== undefined && (!Number.isFinite(item.expectedMarks) || item.expectedMarks < 0)) throw new Error(`Invalid expected marks for ${label}.`);
    if (item.estimatedStudyHours !== undefined && (!Number.isFinite(item.estimatedStudyHours) || item.estimatedStudyHours <= 0)) throw new Error(`Invalid study hours for ${label}.`);
    if (item.priority !== undefined && !["high", "medium", "low"].includes(item.priority)) throw new Error(`Invalid priority for ${label}. Use high, medium or low.`);
  };
  for (const [ui, unit] of s.units.entries()) {
    addId(unit.id, `Unit ${ui + 1}`);
    if (!unit.name?.trim() || !Array.isArray(unit.chapters)) throw new Error(`Unit ${ui + 1} needs a name and chapters array.`);
    for (const [ci, chapter] of unit.chapters.entries()) {
      addId(chapter.id, `Chapter ${ci + 1} in ${unit.name}`);
      if (!chapter.name?.trim()) throw new Error(`Chapter ${ci + 1} in ${unit.name} needs a name.`);
      validateOptional(chapter, chapter.name);
      for (const [ti, topic] of (chapter.topics ?? []).entries()) {
        addId(topic.id, `Topic ${ti + 1} in ${chapter.name}`);
        if (!topic.name?.trim()) throw new Error(`Topic ${ti + 1} in ${chapter.name} needs a name.`);
        validateOptional(topic, topic.name);
      }
    }
  }
  for (const [key, label] of [["totalMarks", "Total marks"], ["passingMarks", "Passing marks"]] as const) {
    const n = s[key];
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) throw new Error(`${label} must be a non-negative number.`);
  }
  if (s.totalMarks !== undefined && s.passingMarks !== undefined && s.passingMarks > s.totalMarks) throw new Error("Passing marks cannot exceed total marks.");
  if (s.examDate !== undefined && (typeof s.examDate !== "string" || Number.isNaN(new Date(s.examDate).getTime()))) throw new Error("Exam date must be a valid date string.");
}

export function subjectConfigFromChapters(input: {
  id: string; name: string; chapters: Chapter[]; courseCode?: string; examDate?: string;
  totalMarks?: number; passingMarks?: number;
}): SubjectConfig {
  const byUnit = new Map<string, SubjectChapterConfig[]>();
  for (const c of input.chapters) {
    const unitId = c.unitId ?? "unit-1";
    const list = byUnit.get(unitId) ?? [];
    list.push({ id: c.id, name: c.name, ...(c.description ? { description: c.description } : {}), ...(c.expectedMarksIfStudied !== undefined ? { expectedMarks: c.expectedMarksIfStudied } : {}), estimatedStudyHours: c.hoursToSolveAlone, ...(c.priority ? { priority: c.priority } : {}) });
    byUnit.set(unitId, list);
  }
  const units = [...byUnit.entries()].map(([id, chapters], i) => ({ id, name: input.chapters.find(c => (c.unitId ?? "unit-1") === id)?.unitName ?? (byUnit.size === 1 ? "Syllabus" : `Unit ${i + 1}`), chapters }));
  const config: SubjectConfig = { id: input.id, name: input.name, units, ...(input.courseCode ? { courseCode: input.courseCode } : {}), ...(input.examDate ? { examDate: input.examDate } : {}), ...(input.totalMarks !== undefined ? { totalMarks: input.totalMarks } : {}), ...(input.passingMarks !== undefined ? { passingMarks: input.passingMarks } : {}) };
  validateSubjectConfig(config);
  return config;
}

export function chaptersFromSubjectConfig(config: SubjectConfig): Chapter[] {
  validateSubjectConfig(config);
  const out: Chapter[] = [];
  for (const unit of config.units) for (const chapter of unit.chapters) {
    const topics = chapter.topics?.length ? chapter.topics : [{ id: chapter.id, name: chapter.name, description: chapter.description, expectedMarks: chapter.expectedMarks, estimatedStudyHours: chapter.estimatedStudyHours, priority: chapter.priority }];
    for (const topic of topics) out.push({ id: topic.id, name: topic.name, status: "unstarted", selfRating: 0, pastMarks: [], ...(topic.expectedMarks !== undefined ? { expectedMarksIfStudied: topic.expectedMarks } : {}), hoursToSolveAlone: topic.estimatedStudyHours ?? chapter.estimatedStudyHours ?? 2.5, evidence: "none", ...(topic.description ? { description: topic.description } : {}), unitId: unit.id, unitName: unit.name, ...(topic.priority ? { priority: topic.priority } : {}) });
  }
  return out;
}
