import type { PyqQuestion, Cluster, PaperMeta } from "../src/core/evidence.ts";

export const BLUEPRINT = ["u1","u2","u3","u4","u5","u6","u7","u8","u9","u10","u11","u12"]; // 12 syllabus units

let n = 0;
export function q(year: number, topic: string, over: Partial<PyqQuestion> = {}): PyqQuestion {
  n++;
  return {
    id: `q${n}`, year, number: String(n), text: over.text ?? `${topic} question ${n}`, marks: 10, chapter: topic, topic,
    type: "numerical", source: { doc: `PYQ_${year}.pdf`, page: 1 },
    extraction: { confidence: 0.95, verified: true, flags: [] }, ...over,
  };
}
export const cl = (id: string, topic: string, qs: PyqQuestion[], over: Partial<Cluster> = {}): Cluster =>
  ({ id, topic, matchType: "conceptual", similarity: 0.9, questionIds: qs.map(x => x.id), ...over });
export const paper = (year: number, questionCount = 8, avgMarks = 8.75): PaperMeta => ({ year, questionCount, avgMarks });
