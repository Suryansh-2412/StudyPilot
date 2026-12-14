// Evidence-sufficiency gate for PYQ-based prediction.
// The Exam Intelligence Agent (model) extracts questions and proposes similarity clusters.
// This module is the deterministic part: it validates, counts distinct years, scores, and decides.
// The score measures how much evidence exists. It is NOT the probability a question will appear.

export interface SourceRef { doc: string; page: number }

export interface PyqQuestion {
  id: string; year: number; number: string; text: string; marks: number;
  chapter: string; topic: string;
  type: "numerical" | "theory" | "derivation" | "mixed";
  difficulty?: "easy" | "medium" | "hard";
  subparts?: string[];
  source: SourceRef;
  extraction: { confidence: number; verified: boolean; flags: string[] }; // flags e.g. "ocr_marks_uncertain"
}

export type MatchType = "exact" | "conceptual" | "format" | "topic" | "keyword_only";

export interface Cluster {            // proposed by the analyst model, validated here
  id: string; topic: string; matchType: MatchType; similarity: number; questionIds: string[];
}

export interface PaperMeta { year: number; questionCount: number; avgMarks: number }

export interface GateConfig {
  weights: { recurrence: number; similarity: number; marksConsistency: number; coverage: number; years: number; quality: number };
  thresholdA: number;            // score needed for a full paper (necessary, not sufficient)
  thresholdB: number;            // score needed for a targeted set
  minYearsFull: number;          // hard limit: full paper needs this many distinct years
  minCoverageFull: number;       // hard limit: share of blueprint topics with cross-year evidence
  minYearsTargeted: number;      // a cluster needs this many distinct years to count as recurrence
  minSimilarity: number;
  minExtractionConfidence: number;
  yearsForFullCredit: number;
  patternShiftThreshold: number; // relative change in question count or average marks
  patternShiftPenalty: number;   // multiplier on the score when a shift is detected
}

export const DEFAULT_CONFIG: GateConfig = {
  weights: { recurrence: 0.25, similarity: 0.15, marksConsistency: 0.15, coverage: 0.20, years: 0.10, quality: 0.15 },
  thresholdA: 0.70, thresholdB: 0.25,
  minYearsFull: 3, minCoverageFull: 0.60, minYearsTargeted: 2,
  minSimilarity: 0.75, minExtractionConfidence: 0.70, yearsForFullCredit: 5,
  patternShiftThreshold: 0.40, patternShiftPenalty: 0.85,
};

export type Outcome = "A_SUFFICIENT" | "B_PARTIAL" | "C_INSUFFICIENT";
export type Confidence = "high" | "medium" | "low";

export interface ClusterEvidence {
  clusterId: string; topic: string; matchType: MatchType; distinctYears: number[];
  marksConsistency: number; similarity: number; confidence: Confidence;
  sources: { questionId: string; year: number; source: SourceRef }[]; notes: string[];
}

export interface GateResult {
  outcome: Outcome; score: number; components: Record<string, number>;
  distinctYears: number[]; patternShift: { detected: boolean; between?: [number, number] };
  qualifying: ClusterEvidence[]; rejected: { clusterId: string; reason: string }[];
  flaggedQuestions: { id: string; reason: string }[];
  weakOrNoRecurrence: string[]; reasons: string[]; mayGenerateFullPaper: boolean; mayGenerateTargetedSet: boolean;
}

const avg = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const uniq = <T>(a: T[]) => [...new Set(a)];

export function detectPatternShift(papers: PaperMeta[], cfg: GateConfig): { detected: boolean; between?: [number, number] } {
  const p = [...papers].sort((a, b) => a.year - b.year);
  for (let i = 1; i < p.length; i++) {
    const dq = Math.abs(p[i].questionCount - p[i - 1].questionCount) / Math.max(1, p[i - 1].questionCount);
    const dm = Math.abs(p[i].avgMarks - p[i - 1].avgMarks) / Math.max(0.01, p[i - 1].avgMarks);
    if (Math.max(dq, dm) >= cfg.patternShiftThreshold) return { detected: true, between: [p[i - 1].year, p[i].year] };
  }
  return { detected: false };
}

export function evaluateGate(input: {
  questions: PyqQuestion[]; clusters: Cluster[]; papers: PaperMeta[]; blueprintTopics: string[]; config?: Partial<GateConfig>;
}): GateResult {
  const cfg: GateConfig = { ...DEFAULT_CONFIG, ...input.config, weights: { ...DEFAULT_CONFIG.weights, ...input.config?.weights } };
  const qById = new Map(input.questions.map(q => [q.id, q]));
  const reasons: string[] = [];

  // 1. Quality filter: unreliable extraction never counts as verified evidence.
  const flagged: GateResult["flaggedQuestions"] = [];
  const usable = new Set<string>();
  for (const q of input.questions) {
    if (q.extraction.confidence < cfg.minExtractionConfidence) flagged.push({ id: q.id, reason: `low extraction confidence (${q.extraction.confidence})` });
    else if (!q.extraction.verified) flagged.push({ id: q.id, reason: "extraction unverified by student" });
    else if (q.extraction.flags.length) flagged.push({ id: q.id, reason: `flags: ${q.extraction.flags.join(", ")}` });
    else usable.add(q.id);
  }

  const allYears = uniq(input.papers.map(p => p.year)).sort();
  const shift = detectPatternShift(input.papers, cfg);

  // 2. Validate clusters, count DISTINCT years only.
  const qualifying: ClusterEvidence[] = [];
  const rejected: GateResult["rejected"] = [];
  for (const c of input.clusters) {
    if (c.matchType === "keyword_only") { rejected.push({ clusterId: c.id, reason: "keyword overlap only, not the same concept" }); continue; }
    if (c.similarity < cfg.minSimilarity) { rejected.push({ clusterId: c.id, reason: `similarity ${c.similarity} below ${cfg.minSimilarity}` }); continue; }
    const members = c.questionIds.map(id => qById.get(id)).filter((q): q is PyqQuestion => !!q);
    if (members.length !== c.questionIds.length) { rejected.push({ clusterId: c.id, reason: "cluster references unknown question ids" }); continue; }
    const good = members.filter(m => usable.has(m.id));
    const years = uniq(good.map(m => m.year)).sort();
    if (years.length < cfg.minYearsTargeted) {
      const why = members.length > good.length ? "supporting questions excluded by extraction quality" : `only ${years.length} distinct year(s); repeats inside one paper do not count`;
      rejected.push({ clusterId: c.id, reason: why }); continue;
    }
    const perYearMarks = years.map(y => Math.max(...good.filter(m => m.year === y).map(m => m.marks)));
    const maxMarks = Math.max(...perYearMarks);
    const mc = maxMarks > 0 ? 1 - (maxMarks - Math.min(...perYearMarks)) / maxMarks : 1;
    const notes: string[] = [];
    let conf: Confidence = years.length >= 3 && c.similarity >= 0.85 && mc >= 0.8 ? "high" : "medium";
    if (shift.detected) {
      const after = shift.between![1];
      if (!years.some(y => y >= after)) { conf = "low"; notes.push(`evidence only from the pattern before ${after}`); }
      else if (conf === "high") conf = "medium";
    }
    if (mc < 0.6) { if (conf !== "low") conf = conf === "high" ? "medium" : "low"; notes.push("marks vary a lot across years"); }
    qualifying.push({
      clusterId: c.id, topic: c.topic, matchType: c.matchType, distinctYears: years, marksConsistency: Math.round(mc * 100) / 100,
      similarity: c.similarity, confidence: conf, notes,
      sources: good.map(m => ({ questionId: m.id, year: m.year, source: m.source })),
    });
  }

  // 3. Score components.
  const topicsWithEvidence = new Set(qualifying.map(q => q.topic).filter(t => input.blueprintTopics.includes(t)));
  const coverage = input.blueprintTopics.length ? topicsWithEvidence.size / input.blueprintTopics.length : 0;
  const bestRecur = input.blueprintTopics.map(t => Math.max(0, ...qualifying.filter(q => q.topic === t).map(q => q.distinctYears.length / Math.max(1, allYears.length))));
  const comp = {
    recurrence: avg(bestRecur),
    similarity: avg(qualifying.map(q => q.similarity)),
    marksConsistency: avg(qualifying.map(q => q.marksConsistency)),
    coverage,
    years: Math.min(1, allYears.length / cfg.yearsForFullCredit),
    quality: input.questions.length ? usable.size / input.questions.length * avg(input.questions.map(q => q.extraction.confidence)) : 0,
  };
  const w = cfg.weights;
  let score = comp.recurrence * w.recurrence + comp.similarity * w.similarity + comp.marksConsistency * w.marksConsistency
    + comp.coverage * w.coverage + comp.years * w.years + comp.quality * w.quality;
  if (shift.detected) { score *= cfg.patternShiftPenalty; reasons.push(`Exam pattern changed between ${shift.between![0]} and ${shift.between![1]}; score reduced.`); }
  score = Math.round(score * 1000) / 1000;

  // 4. Decide. Hard limits override the score. Abstaining is a valid outcome.
  const fullAllowed = allYears.length >= cfg.minYearsFull && coverage >= cfg.minCoverageFull;
  if (allYears.length < cfg.minYearsFull) reasons.push(`Only ${allYears.length} distinct year(s) available; a full paper needs at least ${cfg.minYearsFull}.`);
  if (coverage < cfg.minCoverageFull) reasons.push(`Only ${Math.round(coverage * 100)}% of blueprint topics show cross-year recurrence; a full paper needs ${Math.round(cfg.minCoverageFull * 100)}%.`);
  let outcome: Outcome;
  if (fullAllowed && score >= cfg.thresholdA && qualifying.length) outcome = "A_SUFFICIENT";
  else if (qualifying.length && score >= cfg.thresholdB) outcome = "B_PARTIAL";
  else outcome = "C_INSUFFICIENT";
  if (outcome === "C_INSUFFICIENT") reasons.push("No topic shows reliable cross-year recurrence strong enough to predict.");

  return {
    outcome, score, components: Object.fromEntries(Object.entries(comp).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
    distinctYears: allYears, patternShift: shift, qualifying, rejected, flaggedQuestions: flagged,
    weakOrNoRecurrence: input.blueprintTopics.filter(t => !topicsWithEvidence.has(t)), reasons,
    mayGenerateFullPaper: outcome === "A_SUFFICIENT", mayGenerateTargetedSet: outcome !== "C_INSUFFICIENT",
  };
}

export const LABEL_PREDICTED = "AI-GENERATED PREDICTED QUESTION PAPER \u2014 NOT AN OFFICIAL EXAMINATION PAPER.";
export const LABEL_PRACTICE = "PRACTICE PAPER \u2014 NOT A PREDICTION.";

/** What the student sees when she asks for a prediction. Never silently switches to practice. */
export function handlePredictionRequest(g: GateResult) {
  if (g.outcome === "A_SUFFICIENT") {
    return {
      generate: "full" as const,
      showGenerateButton: true,
      label: LABEL_PREDICTED,
      explanation: g.reasons,
    };
  }
  if (g.outcome === "B_PARTIAL") {
    return {
      generate: "targeted" as const,
      showGenerateButton: true,
      label: LABEL_PREDICTED,
      explanation: ["A full paper is not justified.", ...g.reasons],
      topics: g.qualifying.map(q => q.topic),
    };
  }
  return {
    generate: "none" as const,
    showGenerateButton: false,
    explanation: ["Prediction is not justified.", ...g.reasons],
    weakOrNoRecurrence: g.weakOrNoRecurrence,
    recommendedExtraPapers: "Collect at least 3 distinct years of past papers covering 60%+ of syllabus units for a full prediction.",
    practiceOffer: { label: LABEL_PRACTICE, note: "This is a separate, syllabus-based practice paper. It is not a prediction." },
  };
}

/** Guard for the Paper Prediction Agent: every predicted question must cite real, usable extracted sources. */
export interface PredictedQuestion { text: string; topic: string; marks: number; supportingQuestionIds: string[] }
export function validatePredictedQuestion(pq: PredictedQuestion, g: GateResult): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const cluster = g.qualifying.find(q => q.topic === pq.topic);
  if (!cluster) problems.push(`topic "${pq.topic}" has no qualifying evidence`);
  if (!pq.supportingQuestionIds.length) problems.push("no supporting sources cited");
  const known = new Set(cluster?.sources.map(s => s.questionId) ?? []);
  for (const id of pq.supportingQuestionIds) if (!known.has(id)) problems.push(`source ${id} is not part of this topic's verified evidence`);
  return { ok: problems.length === 0, problems };
}
