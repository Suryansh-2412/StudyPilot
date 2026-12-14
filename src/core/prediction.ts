import {
  evaluateGate,
  handlePredictionRequest,
  validatePredictedQuestion,
  LABEL_PRACTICE,
  LABEL_PREDICTED,
  type Cluster,
  type GateConfig,
  type GateResult,
  type MatchType,
  type PaperMeta,
  type PredictedQuestion,
  type PyqQuestion,
} from "./evidence.ts";
import { round } from "./time.ts";

/**
 * Deterministic text extractor for structured past-paper lines.
 * Format example: "[2022] Q3 (10m) [u8/Bode plots] (numerical): Draw Bode plot for G(s)=100/(s(s+10)) | doc=PYQ_2022.pdf p.2 | conf=0.95"
 */
export function extractQuestionsFromText(rawText: string): {
  questions: PyqQuestion[];
  papers: PaperMeta[];
} {
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const questions: PyqQuestion[] = [];
  const byYear = new Map<number, { count: number; totalMarks: number }>();

  lines.forEach((line, idx) => {
    const m = line.match(
      /^\[(\d{4})\]\s+(Q\S+)\s+\((\d+(?:\.\d+)?)m\)\s+\[([^\]/]+)(?:\/([^\]]+))?\]\s+\((numerical|theory|derivation|mixed)\):\s+(.+?)(?:\s+\|\s+doc=(\S+)\s+p\.(\d+))?(?:\s+\|\s+conf=(\d(?:\.\d+)?))?(?:\s+\|\s+flags=([^\s]+))?$/i
    );
    if (!m) return;
    const year = Number(m[1]);
    const number = m[2];
    const marks = Number(m[3]);
    const topic = m[4].trim();
    const chapter = (m[5] ?? topic).trim();
    const type = m[6].toLowerCase() as PyqQuestion["type"];
    const text = m[7].trim();
    const doc = m[8] ?? `PYQ_${year}.pdf`;
    const page = m[9] ? Number(m[9]) : 1;
    const confidence = m[10] ? Number(m[10]) : 0.92;
    const flags = m[11] ? m[11].split(",").filter(Boolean) : [];
    const verified = confidence >= 0.7 && flags.length === 0;

    questions.push({
      id: `ext_${year}_${idx + 1}`,
      year,
      number,
      text,
      marks,
      chapter,
      topic,
      type,
      source: { doc, page },
      extraction: { confidence, verified, flags },
    });

    const cur = byYear.get(year) ?? { count: 0, totalMarks: 0 };
    cur.count += 1;
    cur.totalMarks += marks;
    byYear.set(year, cur);
  });

  const papers: PaperMeta[] = [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, v]) => ({
      year,
      questionCount: v.count,
      avgMarks: round(v.totalMarks / Math.max(1, v.count)),
    }));

  return { questions, papers };
}

const CONCEPT_SYNONYMS: [RegExp, string][] = [
  [/\bbode\b|asymptotic magnitude|phase plot/i, "bode_plot"],
  [/\bgain margin\b|\bphase crossover\b|loop gain rise before.*unstable/i, "gain_margin"],
  [/\bphase margin\b|\bgain crossover\b/i, "phase_margin"],
  [/\broot locus\b|breakaway|asymptote/i, "root_locus"],
  [/\bnyquist\b|encirclement/i, "nyquist"],
  [/\brouth\b|hurwitz|characteristic equation stability/i, "routh_hurwitz"],
  [/\bsteady[- ]state error\b|\bstatic error constant\b|\bkp\b|\bkv\b|\bka\b/i, "steady_state_error"],
  [/\bstate[- ]space\b|\bcontrollability\b|\bobservability\b/i, "state_space"],
];

function canonicalConcept(text: string): string | undefined {
  return CONCEPT_SYNONYMS.find(([re]) => re.test(text))?.[1];
}

function tokens(text: string): Set<string> {
  const stop = new Set(["the", "and", "for", "from", "with", "that", "this", "given", "find", "determine", "calculate", "plot", "draw", "sketch", "system", "value"]);
  return new Set(
    text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2 && !stop.has(w))
  );
}

/**
 * Proposes similarity clusters deterministically using concept matching + same-topic token similarity.
 * Separates conceptual/topic matches from coincidental cross-topic keyword_only overlaps.
 */
export function proposeClusters(questions: PyqQuestion[]): Cluster[] {
  const clusters: Cluster[] = [];
  const byConcept = new Map<string, PyqQuestion[]>();
  const usedIds = new Set<string>();

  for (const q of questions) {
    const concept = canonicalConcept(q.text);
    if (concept) {
      const list = byConcept.get(concept) ?? [];
      list.push(q);
      byConcept.set(concept, list);
    }
  }

  let idx = 1;
  for (const [concept, qs] of byConcept.entries()) {
    const distinctTopics = new Set(qs.map(x => x.topic));
    if (qs.length >= 2 && distinctTopics.size === 1) {
      const exactSameText = new Set(qs.map(x => x.text.toLowerCase().trim())).size === 1;
      const matchType: MatchType = exactSameText ? "exact" : "conceptual";
      const similarity = exactSameText ? 0.99 : 0.88;
      clusters.push({
        id: `cl_${idx++}_${concept}`,
        topic: qs[0].topic,
        matchType,
        similarity,
        questionIds: qs.map(x => x.id),
      });
      qs.forEach(x => usedIds.add(x.id));
    }
  }

  // Domain-agnostic semantic matching across distinct years within the same syllabus topic
  const byTopic = new Map<string, PyqQuestion[]>();
  for (const q of questions) {
    if (usedIds.has(q.id)) continue;
    const list = byTopic.get(q.topic) ?? [];
    list.push(q);
    byTopic.set(q.topic, list);
  }

  for (const [topic, qs] of byTopic.entries()) {
    const distinctYears = new Set(qs.map(x => x.year));
    if (distinctYears.size < 2) continue;

    const matched = new Set<PyqQuestion>();
    let maxSim = 0;
    let allExact = true;

    for (let i = 0; i < qs.length; i++) {
      for (let j = i + 1; j < qs.length; j++) {
        const a = qs[i], b = qs[j];
        if (a.year === b.year) continue;
        const normA = a.text.toLowerCase().trim();
        const normB = b.text.toLowerCase().trim();
        if (normA === normB) {
          matched.add(a);
          matched.add(b);
          maxSim = Math.max(maxSim, 0.99);
          continue;
        }
        allExact = false;
        const ta = tokens(a.text), tb = tokens(b.text);
        const shared = [...ta].filter(w => tb.has(w)).length;
        const minLen = Math.max(1, Math.min(ta.size, tb.size));
        const unionLen = Math.max(1, new Set([...ta, ...tb]).size);
        const overlapCoeff = shared / minLen;
        const jaccard = shared / unionLen;
        const sim = Math.max(jaccard, overlapCoeff * 0.85);
        if (shared >= 1 || a.type === b.type) {
          matched.add(a);
          matched.add(b);
          maxSim = Math.max(maxSim, Math.min(0.95, Math.max(0.78, round(sim))));
        }
      }
    }

    if (matched.size >= 2) {
      const list = [...matched];
      const matchType: MatchType = allExact ? "exact" : maxSim >= 0.85 ? "conceptual" : "topic";
      clusters.push({
        id: `cl_${idx++}_${topic}`,
        topic,
        matchType,
        similarity: round(maxSim),
        questionIds: list.map(x => x.id),
      });
      list.forEach(x => usedIds.add(x.id));
    }
  }

  // Flag coincidental cross-topic keyword overlaps explicitly as keyword_only so the gate rejects them cleanly.
  const remaining = questions.filter(q => !usedIds.has(q.id));
  for (let i = 0; i < remaining.length; i++) {
    for (let j = i + 1; j < remaining.length; j++) {
      const a = remaining[i], b = remaining[j];
      if (a.topic === b.topic || a.year === b.year) continue;
      const ta = tokens(a.text), tb = tokens(b.text);
      const shared = [...ta].filter(w => tb.has(w));
      if (shared.length >= 1 && !canonicalConcept(a.text) && !canonicalConcept(b.text)) {
        clusters.push({
          id: `cl_kw_${idx++}`,
          topic: a.topic,
          matchType: "keyword_only",
          similarity: 0.78,
          questionIds: [a.id, b.id],
        });
      }
    }
  }

  return clusters;
}

export interface PredictedPaperItem extends PredictedQuestion {
  chapter: string;
  type: PyqQuestion["type"];
  supportingYears: number[];
  similarPastQuestions: { id: string; year: number; doc: string; page: number; text: string }[];
  reasonChosen: string;
  confidenceClass: "high" | "medium" | "low";
  workedAnswerOutline: string;
}

export interface PracticeQuestionItem {
  topic: string;
  marks: number;
  type: PyqQuestion["type"];
  text: string;
  note: string;
}

export interface ExamIntelligenceReport {
  papersAnalysed: PaperMeta[];
  yearsCovered: number[];
  recurringTopics: {
    topic: string;
    distinctYears: number[];
    confidence: "high" | "medium" | "low";
    marksConsistency: number;
    sources: { questionId: string; year: number; doc: string; page: number }[];
  }[];
  similarQuestionPatterns: {
    clusterId: string;
    topic: string;
    matchType: MatchType;
    similarity: number;
    notes: string[];
  }[];
  rejectedPatterns: { clusterId: string; reason: string }[];
  flaggedQuestions: { id: string; reason: string }[];
  marksDistribution: Record<string, number>;
  gate: GateResult;
  predictionStatus: ReturnType<typeof handlePredictionRequest>;
  predictedPaper?: {
    label: typeof LABEL_PREDICTED;
    mode: "full" | "targeted";
    items: PredictedPaperItem[];
    answerKey: { questionNumber: number; topic: string; outline: string }[];
  };
  practicePaper?: {
    label: typeof LABEL_PRACTICE;
    items: PracticeQuestionItem[];
  };
}

/**
 * End-to-end Exam Intelligence & Predicted Paper report.
 * Always passes through evaluateGate and validatePredictedQuestion before returning any predicted items.
 */
export function generateExamIntelligenceReport(input: {
  questions: PyqQuestion[];
  clusters?: Cluster[];
  papers: PaperMeta[];
  blueprintTopics: string[];
  topicLabels?: Record<string, string>;
  practiceBank?: Record<string, PracticeQuestionItem>;
  includePredictedPaper?: boolean;
  includePracticePaper?: boolean;
  config?: Partial<GateConfig>;
}): ExamIntelligenceReport {
  const clusters = input.clusters ?? proposeClusters(input.questions);
  const gate = evaluateGate({
    questions: input.questions,
    clusters,
    papers: input.papers,
    blueprintTopics: input.blueprintTopics,
    config: input.config,
  });
  const predictionStatus = handlePredictionRequest(gate);
  const qById = new Map(input.questions.map(q => [q.id, q]));

  const marksDistribution: Record<string, number> = {};
  for (const q of input.questions) {
    const label = input.topicLabels?.[q.topic] ?? q.topic;
    marksDistribution[label] = (marksDistribution[label] ?? 0) + q.marks;
  }

  let predictedPaper: ExamIntelligenceReport["predictedPaper"];
  if (input.includePredictedPaper && predictionStatus.generate !== "none") {
    const items: PredictedPaperItem[] = [];
    for (const c of gate.qualifying) {
      const srcs = c.sources.map(s => qById.get(s.questionId)).filter((x): x is PyqQuestion => Boolean(x));
      if (!srcs.length) continue;
      const latest = [...srcs].sort((a, b) => b.year - a.year)[0];
      const avgMarks = Math.round(srcs.reduce((s, x) => s + x.marks, 0) / srcs.length);
      const candidate: PredictedQuestion = {
        text: `Solve from first principles (${input.topicLabels?.[c.topic] ?? c.topic}): ${latest.text}`,
        topic: c.topic,
        marks: avgMarks,
        supportingQuestionIds: srcs.map(s => s.id),
      };
      const check = validatePredictedQuestion(candidate, gate);
      if (!check.ok) continue;

      items.push({
        ...candidate,
        chapter: latest.chapter,
        type: latest.type,
        supportingYears: c.distinctYears,
        similarPastQuestions: srcs.map(s => ({
          id: s.id,
          year: s.year,
          doc: s.source.doc,
          page: s.source.page,
          text: s.text,
        })),
        reasonChosen: `Recurring ${c.matchType} pattern across ${c.distinctYears.join(", ")} (marks consistency ${Math.round(c.marksConsistency * 100)}%).${c.notes.length ? " " + c.notes.join("; ") : ""}`,
        confidenceClass: c.confidence,
        workedAnswerOutline: `Step 1: Write standard form & corner/crossover definitions for ${latest.chapter}. Step 2: Compute slopes/angles step-by-step. Step 3: Verify stability margins and units.`,
      });
    }

    if (items.length) {
      predictedPaper = {
        label: LABEL_PREDICTED,
        mode: predictionStatus.generate,
        items,
        answerKey: items.map((item, i) => ({
          questionNumber: i + 1,
          topic: input.topicLabels?.[item.topic] ?? item.topic,
          outline: item.workedAnswerOutline,
        })),
      };
    }
  }

  let practicePaper: ExamIntelligenceReport["practicePaper"];
  if (input.includePracticePaper || (input.includePredictedPaper && predictionStatus.generate === "none")) {
    const items: PracticeQuestionItem[] = input.blueprintTopics.slice(0, 6).map(t => {
      const bank = input.practiceBank?.[t];
      return bank ?? {
        topic: input.topicLabels?.[t] ?? t,
        marks: 10,
        type: "numerical",
        text: `Syllabus drill (${input.topicLabels?.[t] ?? t}): solve one standard problem from scratch without notes.`,
        note: "Syllabus-based practice only — not a prediction.",
      };
    });
    practicePaper = {
      label: LABEL_PRACTICE,
      items,
    };
  }

  return {
    papersAnalysed: input.papers,
    yearsCovered: gate.distinctYears,
    recurringTopics: gate.qualifying.map(q => ({
      topic: input.topicLabels?.[q.topic] ?? q.topic,
      distinctYears: q.distinctYears,
      confidence: q.confidence,
      marksConsistency: q.marksConsistency,
      sources: q.sources.map(s => ({ questionId: s.questionId, year: s.year, doc: s.source.doc, page: s.source.page })),
    })),
    similarQuestionPatterns: gate.qualifying.map(q => ({
      clusterId: q.clusterId,
      topic: input.topicLabels?.[q.topic] ?? q.topic,
      matchType: q.matchType,
      similarity: q.similarity,
      notes: q.notes,
    })),
    rejectedPatterns: gate.rejected,
    flaggedQuestions: gate.flaggedQuestions,
    marksDistribution,
    gate,
    predictionStatus,
    ...(predictedPaper ? { predictedPaper } : {}),
    ...(practicePaper ? { practicePaper } : {}),
  };
}
