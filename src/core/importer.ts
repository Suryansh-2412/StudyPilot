import zlib from "node:zlib";
import type { Block, Chapter, WeekInput } from "./types.ts";
import type { MarksTarget, TargetSpec } from "./marks.ts";
import type { PaperMeta, PyqQuestion } from "./evidence.ts";
import type { QuizQuestion } from "./quiz.ts";
import { HOUR, iso, ms, round } from "./time.ts";

export interface WeekSetupInput {
  now: string;
  examStart: string;
  sleepStartHHMM?: string; // default "23:30"
  sleepEndHHMM?: string;   // default "07:00"
  includeMeals?: boolean;
  fixed?: Block[];
  netFraction?: number;
  maxStudyHoursPerDay?: number;
}

function addDays(dayStr: string, delta: number): string {
  const t = ms(`${dayStr}T00:00`) + delta * 24 * HOUR;
  return iso(t).slice(0, 10);
}

/** Builds a complete WeekInput with nightly sleep blocks and optional meal breaks between now and examStart. */
export function buildWeekFromSetup(input: WeekSetupInput): WeekInput {
  const nowMs = ms(input.now);
  const examMs = ms(input.examStart);
  const sleepStart = input.sleepStartHHMM ?? "23:30";
  const sleepEnd = input.sleepEndHHMM ?? "07:00";

  const sleep: Block[] = [];
  const fixed: Block[] = [...(input.fixed ?? [])];

  const startDay = input.now.slice(0, 10);
  const endDay = input.examStart.slice(0, 10);
  let curDay = addDays(startDay, -1);

  while (curDay <= endDay) {
    const nextDay = addDays(curDay, 1);
    const sStart = `${curDay}T${sleepStart}`;
    const sEnd = sleepEnd <= sleepStart ? `${nextDay}T${sleepEnd}` : `${curDay}T${sleepEnd}`;
    if (ms(sEnd) > nowMs && ms(sStart) < examMs) {
      sleep.push({
        start: ms(sStart) < nowMs ? input.now : sStart,
        end: ms(sEnd) > examMs ? input.examStart : sEnd,
        label: "sleep",
      });
    }

    if (input.includeMeals !== false) {
      const meals: [string, string, string][] = [
        [`${curDay}T08:00`, `${curDay}T08:30`, "breakfast"],
        [`${curDay}T13:00`, `${curDay}T13:45`, "lunch"],
        [`${curDay}T20:30`, `${curDay}T21:15`, "dinner"],
      ];
      for (const [mStart, mEnd, label] of meals) {
        if (ms(mEnd) > nowMs && ms(mStart) < examMs) {
          fixed.push({ start: mStart, end: mEnd, label });
        }
      }
    }

    curDay = nextDay;
  }

  return {
    now: input.now,
    examStart: input.examStart,
    fixed,
    sleep,
    netFraction: input.netFraction ?? 0.83,
    ...(input.maxStudyHoursPerDay !== undefined ? { maxStudyHoursPerDay: input.maxStudyHoursPerDay } : {}),
  };
}

export interface ParsedSyllabus {
  chapters: Chapter[];
  blueprintTopics: string[];
  topicLabels: Record<string, string>;
}

/**
 * Parses pasted or uploaded syllabus lines into chapters + blueprint topics.
 * Automatically groups wrapped subtopic lines under "Unit-1:" / "Unit 1:" / "Module 1:" / "Chapter 1:" headers
 * if such headers are present; otherwise treats each non-empty line as one chapter/unit.
 */
export function parseSyllabusText(rawText: string, overrides?: Partial<Chapter>[]): ParsedSyllabus {
  const rawLines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith("#"));

  const unitHeaderRe = /^(?:unit|module|chapter|ch)\s*[-.:]?\s*\d+\b/i;
  const hasUnitHeaders = rawLines.filter(l => unitHeaderRe.test(l)).length >= 2;

  const groupedLines: string[] = [];
  if (hasUnitHeaders) {
    let current = "";
    for (const l of rawLines) {
      if (/^(?:lab work|text and references|course outcomes|prerequisite|course content)\b/i.test(l)) {
        if (current) { groupedLines.push(current); current = ""; }
        if (/^(?:lab work|text and references|course outcomes)\b/i.test(l)) break;
        continue;
      }
      if (unitHeaderRe.test(l)) {
        if (current) groupedLines.push(current);
        current = l;
      } else if (current) {
        current += " " + l;
      }
    }
    if (current) groupedLines.push(current);
  } else {
    groupedLines.push(...rawLines);
  }

  const chapters: Chapter[] = [];
  const blueprintTopics: string[] = [];
  const topicLabels: Record<string, string> = {};

  groupedLines.forEach((line, idx) => {
    const parts = line.split("|").map(p => p.trim());
    const fullText = parts[0].replace(/^[-*•]\s*/, "").trim();
    if (!fullText) return;

    // Short readable title (keep full subtopics in topicDescription or title if concise)
    const displayName = fullText.length > 110
      ? fullText.slice(0, fullText.indexOf(".", 40) > 40 && fullText.indexOf(".", 40) < 110 ? fullText.indexOf(".", 40) : 95).trim() + "..."
      : fullText;

    const id = `u${idx + 1}`;
    let status: Chapter["status"] = "partial";
    let selfRating: Chapter["selfRating"] = 1;
    let hoursToSolveAlone = 2.5;
    let understoodWithHelp = false;
    let evidence: Chapter["evidence"] = "none";

    for (const flag of parts.slice(1)) {
      const [k, v] = flag.split("=").map(s => s.trim().toLowerCase());
      if (k === "status" && (v === "studied" || v === "partial" || v === "missing" || v === "unreadable" || v === "unstarted")) {
        status = v;
      } else if (k === "rating" && ["0", "1", "2", "3"].includes(v)) {
        selfRating = Number(v) as Chapter["selfRating"];
      } else if (k === "hours" && Number(v) > 0) {
        hoursToSolveAlone = Number(v);
      } else if (k === "help" && (v === "true" || v === "yes")) {
        understoodWithHelp = true;
      } else if (k === "evidence" && (v === "past_papers" || v === "rumour" || v === "none")) {
        evidence = v;
      }
    }

    const over = overrides?.[idx];
    const finalStatus = over?.status ?? status;
    const finalRating = over?.selfRating ?? (finalStatus === "studied" ? 3 : finalStatus === "unstarted" || finalStatus === "missing" ? 0 : selfRating);
    const finalHours = over?.hoursToSolveAlone ?? (finalStatus === "studied" ? 1.0 : finalStatus === "unstarted" ? 3.5 : hoursToSolveAlone);

    chapters.push({
      id,
      name: fullText,
      status: finalStatus,
      selfRating: finalRating,
      pastMarks: [],
      hoursToSolveAlone: finalHours,
      evidence: over?.evidence ?? evidence,
      understoodWithHelp: over?.understoodWithHelp ?? understoodWithHelp,
      solvedAloneVerified: finalStatus === "studied" && !(over?.understoodWithHelp ?? understoodWithHelp),
      ...(finalStatus === "missing" ? { missingReason: "no source material", fallbackSource: `Standard textbook (${displayName})` } : {}),
      ...(finalHours >= 3.5 && finalRating === 0 ? { timeboxMinutes: 90, checkpointMinutes: 45 } : {}),
    });

    blueprintTopics.push(id);
    topicLabels[id] = displayName;
  });

  return { chapters, blueprintTopics, topicLabels };
}

function tokenizeTopic(text: string): Set<string> {
  const stop = new Set(["unit", "chapter", "ch", "module", "part", "and", "the", "for", "with", "into", "from", "using", "based", "introduction", "basics", "analysis", "design", "system", "systems", "explain", "define", "derive", "calculate", "find", "determine", "write", "short", "note", "notes", "marks", "question", "of", "in", "to", "on", "at", "by", "is", "or", "an", "as"]);
  const words = text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (const w of words) {
    if (w.includes("-")) {
      const joined = w.replace(/-/g, "");
      if (joined.length >= 2 && !stop.has(joined)) out.add(joined);
      for (const part of w.split("-")) {
        if (part.length >= 3 && !stop.has(part)) out.add(part);
      }
    } else if (w.length >= 2 && !stop.has(w)) {
      out.add(w);
    }
  }
  // Also add initialism acronyms for phrases >= 2 significant words (e.g. "Region of Convergence" -> "roc")
  const rawWords = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 0 && !["unit", "chapter", "module", "part", "and", "the"].includes(w));
  if (rawWords.length >= 3) {
    for (let i = 0; i <= rawWords.length - 3; i++) {
      const acr = rawWords[i][0] + rawWords[i + 1][0] + rawWords[i + 2][0];
      if (/^[a-z]{3}$/.test(acr)) out.add(acr);
    }
  }
  return out;
}

function matchSyllabusTopic(qText: string, chapters: Chapter[]): { topicId: string; chapterName: string } {
  if (!chapters.length) return { topicId: "u1", chapterName: "General" };
  const qTokens = tokenizeTopic(qText);
  let bestId = chapters[0].id;
  let bestName = chapters[0].name;
  let bestScore = 0;

  for (const ch of chapters) {
    const cTokens = tokenizeTopic(ch.name);
    let overlap = 0;
    for (const t of qTokens) if (cTokens.has(t)) overlap++;
    // Also check substring match for short acronyms like PID, SQL, CPU, FFT, DFT
    const lowerQ = qText.toLowerCase();
    for (const ct of cTokens) if (lowerQ.includes(ct)) overlap += 0.5;
    if (overlap > bestScore) {
      bestScore = overlap;
      bestId = ch.id;
      bestName = ch.name;
    }
  }

  return bestScore > 0 ? { topicId: bestId, chapterName: bestName } : { topicId: chapters[0].id, chapterName: chapters[0].name };
}

function inferQuestionType(text: string): PyqQuestion["type"] {
  if (/\bderive\b|\bproof\b|\bprove\b|\bexpression for\b/i.test(text)) return "derivation";
  if (/\bcalculate\b|\bfind\b|\bdetermine\b|\bsolve\b|\bsketch\b|\bdraw\b|\bplot\b|\bdesign\b|\bcompute\b|=\s*[\d(]/i.test(text)) return "numerical";
  return "theory";
}

/**
 * Parses real-world PYQ text (structured OR natural university paper format) and maps questions
 * onto the student's syllabus units.
 */
export function parseFlexiblePyqText(
  rawText: string,
  chapters: Chapter[],
  options?: { defaultYear?: number; docName?: string }
): { questions: PyqQuestion[]; papers: PaperMeta[]; unmappedCount: number } {
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const questions: PyqQuestion[] = [];
  let currentYear = options?.defaultYear ?? (Number(options?.docName?.match(/\b(20\d{2}|19\d{2})\b/)?.[1]) || new Date().getFullYear() - 1);
  let qCounter = 0;
  let unmappedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Year header line like "=== 2023 ===" or "Paper 2022" or "Nov 2023"
    const yearHeader = line.match(/^(?:===|---|paper|year|may|nov|dec|apr|exam)?\s*\b(20\d{2}|19\d{2})\b\s*(?:paper|exam|===|---|:)?$/i);
    if (yearHeader) {
      currentYear = Number(yearHeader[1]);
      continue;
    }

    // 1. Strict format: [2022] Q4 (10m) [u8/Bode] (numerical): Text | doc=... p.1 | conf=0.95
    const strict = line.match(
      /^\[(\d{4})\]\s+(Q\S+)\s+\((\d+(?:\.\d+)?)m\)\s+\[([^\]/]+)(?:\/([^\]]+))?\]\s+\((numerical|theory|derivation|mixed)\):\s+(.+?)(?:\s+\|\s+doc=(\S+)\s+p\.(\d+))?(?:\s+\|\s+conf=(\d(?:\.\d+)?))?(?:\s+\|\s+flags=([^\s]+))?$/i
    );
    if (strict) {
      const year = Number(strict[1]);
      const topic = strict[4].trim();
      const chapter = (strict[5] ?? topic).trim();
      const confidence = strict[10] ? Number(strict[10]) : 0.94;
      const flags = strict[11] ? strict[11].split(",").filter(Boolean) : [];
      questions.push({
        id: `pyq_${year}_${++qCounter}`,
        year,
        number: strict[2],
        text: strict[7].trim(),
        marks: Number(strict[3]),
        chapter,
        topic,
        type: strict[6].toLowerCase() as PyqQuestion["type"],
        source: { doc: strict[8] ?? options?.docName ?? `PYQ_${year}.pdf`, page: strict[9] ? Number(strict[9]) : 1 },
        extraction: { confidence, verified: confidence >= 0.7 && flags.length === 0, flags },
      });
      continue;
    }

    // 2. Natural PYQ line: "Q1 (10m): ...", "Q.2(a) Explain ... (8 marks)", "1. Derive ... [5M]"
    let qNum = `Q${qCounter + 1}`;
    let text = line;
    let year = currentYear;
    let marks = 8;

    const inlineYear = text.match(/^\[?(20\d{2})\]?\s*[-:|]?\s*/);
    if (inlineYear) {
      year = Number(inlineYear[1]);
      text = text.slice(inlineYear[0].length).trim();
    }

    const qPrefix = text.match(/^(Q\.?\s*\d+[a-z]?|\d+[a-z]?[.)])\s*[:.-]?\s*/i);
    if (qPrefix) {
      qNum = qPrefix[1].replace(/[.):\s]+$/g, "");
      text = text.slice(qPrefix[0].length).trim();
    } else if (lines.length > 3 && text.length < 18) {
      // Skip tiny non-question headers
      continue;
    }

    const marksMatch = text.match(/(?:\(|\[|\b)(\d{1,2})\s*(?:marks?|m)\b(?:\)|\])?|(?:marks?\s*[:=-]\s*(\d{1,2}))|\((\d{1,2})\)\s*$/i);
    if (marksMatch) {
      marks = Number(marksMatch[1] ?? marksMatch[2] ?? marksMatch[3]);
      text = text.replace(marksMatch[0], "").trim().replace(/[-:|]+$/, "").trim();
    }

    if (text.length < 8) continue;

    // Explicit [uX] tag override if provided
    let topicId: string;
    let chapterName: string;
    const explicitTopic = text.match(/^\[([^\]]+)\]\s*/);
    if (explicitTopic) {
      topicId = explicitTopic[1].trim();
      chapterName = chapters.find(c => c.id === topicId)?.name ?? topicId;
      text = text.slice(explicitTopic[0].length).trim();
    } else {
      const matched = matchSyllabusTopic(text, chapters);
      topicId = matched.topicId;
      chapterName = matched.chapterName;
      if (chapters.length && tokenizeTopic(text).size > 0 && topicId === chapters[0].id && !matchCheck(text, chapters[0].name)) {
        unmappedCount++;
      }
    }

    questions.push({
      id: `pyq_${year}_${++qCounter}`,
      year,
      number: qNum,
      text,
      marks,
      chapter: chapterName,
      topic: topicId,
      type: inferQuestionType(text),
      source: { doc: options?.docName ?? `PYQ_${year}.txt`, page: 1 },
      extraction: { confidence: 0.9, verified: true, flags: [] },
    });
  }

  const byYear = new Map<number, { count: number; totalMarks: number }>();
  for (const q of questions) {
    const cur = byYear.get(q.year) ?? { count: 0, totalMarks: 0 };
    cur.count += 1;
    cur.totalMarks += q.marks;
    byYear.set(q.year, cur);
  }

  const papers: PaperMeta[] = [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, v]) => ({
      year,
      questionCount: v.count,
      avgMarks: round(v.totalMarks / Math.max(1, v.count)),
    }));

  return { questions, papers, unmappedCount };
}

function matchCheck(text: string, chapterName: string): boolean {
  const a = tokenizeTopic(text);
  const b = tokenizeTopic(chapterName);
  for (const t of a) if (b.has(t)) return true;
  return false;
}

/** Updates chapters' pastMarks and evidence from extracted PYQ questions. */
export function applyPyqsToChapters(chapters: Chapter[], questions: PyqQuestion[], papers: PaperMeta[]): Chapter[] {
  const years = [...new Set(papers.map(p => p.year))].sort();
  return chapters.map(ch => {
    const matching = questions.filter(q => q.topic === ch.id);
    if (!matching.length) return ch;
    const perYear = years.map(y =>
      matching.filter(q => q.year === y).reduce((s, q) => s + q.marks, 0)
    );
    return {
      ...ch,
      pastMarks: perYear,
      evidence: "past_papers",
    };
  });
}

/** Generates recall-first quiz questions tailored to the user's chapters and PYQs. */
export function buildCustomQuizzes(chapters: Chapter[], questions: PyqQuestion[]): QuizQuestion[] {
  const topChapters = chapters.slice(0, 4);
  return topChapters.map((ch, idx) => {
    const sampleQ = questions.find(q => q.topic === ch.id);
    const kws = [...tokenizeTopic(sampleQ ? sampleQ.text : ch.name)].slice(0, 3);
    const keywords = kws.length ? kws : ["definition", "formula"];
    return {
      id: `quiz_custom_${idx + 1}`,
      chapterId: ch.id,
      prompt: sampleQ
        ? `Closed notes: How would you approach "${sampleQ.text}"? List key formula/steps.`
        : `Closed notes: Write the main concepts, standard formulas, and 1 problem-solving step for ${ch.name}.`,
      keySteps: keywords.map(k => `Covers "${k}"`),
      requiredKeywords: keywords,
      workedSolution: sampleQ
        ? `Reference (${sampleQ.source.doc} p.${sampleQ.source.page}, ${sampleQ.year}): ${sampleQ.text}. Verify core formula, assumptions, and units.`
        : `Check your notes for ${ch.name}: verify definitions, standard equations, and solve one numerical without looking.`,
    };
  });
}

/**
 * Pure-Node text extractor for text-based PDFs (handles FlateDecode & raw streams).
 * Returns isScannedOrEmpty=true if the PDF contains only scanned images or unsupported font encodings.
 */
export function extractPdfText(buffer: Buffer): { text: string; isScannedOrEmpty: boolean } {
  const latin = buffer.toString("latin1");
  const chunks: string[] = [];

  const extractOps = (streamText: string) => {
    // Match parenthesized PDF strings before Tj or inside [...] TJ arrays
    const tjMatches = streamText.match(/\((?:\\.|[^\\()])*\)\s*Tj/g) ?? [];
    for (const m of tjMatches) {
      const inner = m.replace(/\)\s*Tj$/, "").slice(1);
      chunks.push(unescapePdfString(inner));
    }
    const tjArrays = streamText.match(/\[(?:[^[\]]|\((?:\\.|[^\\()])*\))*\]\s*TJ/g) ?? [];
    for (const arr of tjArrays) {
      const parts = arr.match(/\((?:\\.|[^\\()])*\)/g) ?? [];
      if (parts.length) chunks.push(parts.map(p => unescapePdfString(p.slice(1, -1))).join(""));
    }
  };

  let idx = 0;
  while (idx < latin.length) {
    const sIdx = latin.indexOf("stream", idx);
    if (sIdx === -1) break;
    let dataStart = sIdx + 6;
    if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") dataStart += 2;
    else if (latin[dataStart] === "\n") dataStart += 1;
    const eIdx = latin.indexOf("endstream", dataStart);
    if (eIdx === -1) break;

    const header = latin.slice(Math.max(0, sIdx - 200), sIdx);
    const rawSlice = buffer.subarray(dataStart, eIdx);
    try {
      const decoded = /FlateDecode/.test(header) ? zlib.inflateSync(rawSlice).toString("latin1") : rawSlice.toString("latin1");
      extractOps(decoded);
    } catch {
      // Skip non-text or malformed compressed streams cleanly
    }
    idx = eIdx + 9;
  }

  const text = chunks
    .join("\n")
    .replace(/[^\x20-\x7E\n]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { text, isScannedOrEmpty: text.length < 20 };
}

function unescapePdfString(s: string): string {
  return s
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

export function resolveMarksConfig(input: {
  internalsScored?: number;
  internalsMax?: number;
  writtenMax?: number;
  passWrittenMin?: number;
  targetMode?: "pass" | "overall_percent" | "written_marks";
  targetValue?: number;
}): { target: MarksTarget; spec: TargetSpec } {
  const target: MarksTarget = {
    internalsScored: input.internalsScored ?? 18,
    internalsMax: input.internalsMax ?? 30,
    writtenMax: input.writtenMax ?? 70,
    passWrittenMin: input.passWrittenMin ?? 22,
  };
  const mode = input.targetMode ?? "pass";
  const spec: TargetSpec =
    mode === "overall_percent"
      ? { kind: "overall_percent", percent: input.targetValue ?? 60 }
      : mode === "written_marks"
        ? { kind: "written_marks", marks: input.targetValue ?? 50 }
        : { kind: "pass" };
  return { target, spec };
}
