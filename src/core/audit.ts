import type { Chapter } from "./types.ts";

export interface UnlabelledDiagram {
  id: string;
  page: number;
  friendNote: string;
  studentDescription?: string;
}

export interface RumourItem {
  id: string;
  topic: string;
  claimA: string;
  claimB?: string;
  hasOfficialSource: boolean;
}

export interface OcrLine {
  id: string;
  page: number;
  lineNumber: number;
  text: string;
  confidence: number;
  verified: boolean;
}

export interface FormulaCheckResult {
  lineId: string;
  flagged: boolean;
  reason?: string;
  readbackPrompt?: string;
}

export interface AuditReport {
  coveredChapterIds: string[];
  excludedFromCovered: string[];
  missingMaterials: {
    chapterId: string;
    name: string;
    flag: "no source material";
    messageDraft: string;
    fallbackSource: string;
  }[];
  unreadablePhotos: {
    chapterId: string;
    name: string;
    pages: number[];
    resendMessage: string;
    usableOtherPages: boolean;
  }[];
  unlabelledDiagrams: {
    id: string;
    page: number;
    flag: "unlabelled, source: friend's recollection of sir";
    prompt: string;
    usable: boolean;
  }[];
  rumours: {
    id: string;
    topic: string;
    status: "unsourced_conflict";
    treatment: string;
    askForSource: string;
  }[];
}

const FORMULA_RULES: { match: RegExp; badPattern: RegExp; expectedNote: string }[] = [
  {
    match: /bode.*slope.*pole/i,
    badPattern: /(?<!-)\b(10|40)\s*db\/dec|\+\s*20\s*db\/dec/i,
    expectedNote: "Bode magnitude slope per simple pole is -20 dB/decade (and +20 dB/decade per simple zero).",
  },
  {
    match: /phase\s*margin|pm\s*=/i,
    badPattern: /90\s*\+/i,
    expectedNote: "Phase margin is 180° + ∠G(jω_gc)H(jω_gc) at the gain crossover frequency.",
  },
  {
    match: /gain\s*margin|gm\s*=/i,
    badPattern: /\|G\(jω_?gc\)\|/i,
    expectedNote: "Gain margin is 1 / |G(jω_pc)H(jω_pc)| at the phase crossover frequency (ω_pc), not ω_gc.",
  },
  {
    match: /nyquist.*z\s*=|encirclement/i,
    badPattern: /z\s*=\s*n\s*\+\s*p\b/i,
    expectedNote: "For clockwise encirclements of -1+j0, N_cw = Z - P (so Z = P + N_cw, or Z = P - N_ccw).",
  },
];

/** Cross-checks handwritten OCR lines for confidence and standard Control Systems formula sanity. */
export function checkOcrLines(lines: OcrLine[], minConfidence = 0.75): {
  verifiedLines: OcrLine[];
  needsConfirmation: FormulaCheckResult[];
} {
  const verifiedLines: OcrLine[] = [];
  const needsConfirmation: FormulaCheckResult[] = [];

  for (const line of lines) {
    const formulaIssue = FORMULA_RULES.find(r => r.match.test(line.text) && r.badPattern.test(line.text));
    if (formulaIssue) {
      needsConfirmation.push({
        lineId: line.id,
        flagged: true,
        reason: `Contradicts standard formula: ${formulaIssue.expectedNote}`,
        readbackPrompt: `Page ${line.page}, line ${line.lineNumber} reads "${line.text}". Standard formula is: ${formulaIssue.expectedNote} Confirm what your notes actually say (yes/no)?`,
      });
      continue;
    }

    if (line.confidence < minConfidence && !line.verified) {
      needsConfirmation.push({
        lineId: line.id,
        flagged: true,
        reason: `Low OCR confidence (${line.confidence})`,
        readbackPrompt: `Page ${line.page}, line ${line.lineNumber} looks blurry (${Math.round(line.confidence * 100)}% confident): "${line.text}". Is that right (yes/no)?`,
      });
      continue;
    }

    if (!line.verified) {
      needsConfirmation.push({
        lineId: line.id,
        flagged: true,
        reason: "Unverified handwritten transcription",
        readbackPrompt: `Confirm page ${line.page}, line ${line.lineNumber}: "${line.text}" (yes/no)?`,
      });
      continue;
    }

    verifiedLines.push(line);
  }

  return { verifiedLines, needsConfirmation };
}

/** Audits chapters, unreadable pages, unlabelled diagrams, and rumours before planning. */
export function auditMaterials(input: {
  chapters: Chapter[];
  diagrams?: UnlabelledDiagram[];
  rumours?: RumourItem[];
  friendNameForMissing?: string;
}): AuditReport {
  const friend = input.friendNameForMissing ?? "Rahul";
  const coveredChapterIds: string[] = [];
  const excludedFromCovered: string[] = [];
  const missingMaterials: AuditReport["missingMaterials"] = [];
  const unreadablePhotos: AuditReport["unreadablePhotos"] = [];

  for (const c of input.chapters) {
    const usableAsCovered = c.status === "studied" && (!c.understoodWithHelp || Boolean(c.solvedAloneVerified));
    if (usableAsCovered) coveredChapterIds.push(c.id);
    else excludedFromCovered.push(c.id);

    if (c.status === "missing") {
      missingMaterials.push({
        chapterId: c.id,
        name: c.name,
        flag: "no source material",
        messageDraft: `Hey ${friend}, urgent help — could you send clear photos of ${c.name} notes right now? Exam is on Thursday.`,
        fallbackSource: c.fallbackSource ?? `Standard Control Systems textbook (${c.name})`,
      });
    }

    if (c.status === "unreadable" || (c.unreadablePages && c.unreadablePages.length > 0)) {
      const pages = c.unreadablePages ?? [];
      unreadablePhotos.push({
        chapterId: c.id,
        name: c.name,
        pages,
        resendMessage: pages.length
          ? `Hey, pages ${pages.join(", ")} of ${c.name} came out blurry — please resend just those ${pages.length} page(s) in good light. Using the other pages meanwhile.`
          : `Hey, ${c.name} photos are blurry — please resend clear shots.`,
        usableOtherPages: c.status !== "unreadable" || pages.length > 0,
      });
    }
  }

  const unlabelledDiagrams = (input.diagrams ?? []).map(d => ({
    id: d.id,
    page: d.page,
    flag: "unlabelled, source: friend's recollection of sir" as const,
    prompt: d.studentDescription
      ? `Labelled by student: ${d.studentDescription}`
      : `Page ${d.page} has an unlabelled diagram ("${d.friendNote}"). What system/plot does this diagram show before we use it?`,
    usable: Boolean(d.studentDescription),
  }));

  const rumours = (input.rumours ?? [])
    .filter(r => !r.hasOfficialSource)
    .map(r => ({
      id: r.id,
      topic: r.topic,
      status: "unsourced_conflict" as const,
      treatment: "Capped 1-hour light skim only; no deep study and no prediction either way.",
      askForSource: `Ask for a real source for ${r.topic} (official unit list, department notice, or the teacher directly).`,
    }));

  return {
    coveredChapterIds,
    excludedFromCovered,
    missingMaterials,
    unreadablePhotos,
    unlabelledDiagrams,
    rumours,
  };
}
