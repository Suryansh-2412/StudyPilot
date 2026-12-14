import { hoursAvailable } from "../core/time.ts";
import { clarifyMarksTarget, marksNeeded, type MarksTarget, type TargetSpec } from "../core/marks.ts";
import { rankChapters, type Ranked } from "../core/priority.ts";
import { buildPlan, planFits, replan } from "../core/plan.ts";
import { auditMaterials, checkOcrLines, type OcrLine, type RumourItem, type UnlabelledDiagram } from "../core/audit.ts";
import { evaluateGate, validatePredictedQuestion, type PaperMeta, type PyqQuestion } from "../core/evidence.ts";
import { generateExamIntelligenceReport, type ExamIntelligenceReport, type PracticeQuestionItem } from "../core/prediction.ts";
import { applyQuizOutcome, evaluateQuizAttempt, type QuizQuestion } from "../core/quiz.ts";
import { buildSchedules, checkSleepStatus, explainWhatToSkip, handleAllNighterRequest } from "../core/guardrails.ts";
import {
  applyPyqsToChapters,
  buildCustomQuizzes,
  parseFlexiblePyqText,
} from "../core/importer.ts";
import { applyControlSystemsPreset, applyDbmsPreset } from "../core/demoPresets.ts";
import type { Chapter, PlanBlock, WeekInput } from "../core/types.ts";
import { chaptersFromSubjectConfig, subjectConfigFromChapters, type SubjectConfig } from "../core/subject.ts";

export interface AgentMessageResponse {
  reply: string;
  toolsUsed: string[];
  subagentsInvoked: string[];
  hookResults: { planFits?: ReturnType<typeof planFits>; validatedQuestions?: number };
  state: StudyPilotStateSnapshot;
}

export interface SyllabusMatchRow {
  unitId: string;
  unitName: string;
  matchedQuestions: { number: string; year: number; marks: number; text: string; doc: string; page: number }[];
  totalMarks: number;
  tier: Ranked["tier"];
  marksPerHour: number;
}

export interface StudyPilotStateSnapshot {
  subjectId: string | null;
  subjectConfig: SubjectConfig | null;
  subjectName: string;
  isCustomSubject: boolean;
  marksTarget: MarksTarget;
  week: WeekInput;
  hours: ReturnType<typeof hoursAvailable>;
  ranked: Ranked[];
  syllabusMatches: SyllabusMatchRow[];
  plan: PlanBlock[];
  fit: ReturnType<typeof planFits>;
  audit: ReturnType<typeof auditMaterials>;
  ocrCheck: ReturnType<typeof checkOcrLines>;
  ocrLines: OcrLine[];
  examReport: ExamIntelligenceReport;
  schedules: ReturnType<typeof buildSchedules>;
  confirmedTarget: string;
  notes: string[];
}

export class StudyPilotAgent {
  subjectId: string | null = null;
  subjectConfig: SubjectConfig | null = null;
  subjectName = "";
  isCustomSubject = false;
  marksTarget: MarksTarget = { internalsScored: 0, internalsMax: 0, writtenMax: 100, passWrittenMin: 40 };
  noNewMaterialAfter: string | undefined;
  week: WeekInput;
  chapters: Chapter[];
  diagrams: UnlabelledDiagram[];
  rumours: RumourItem[];
  ocrLines: OcrLine[];
  questions: PyqQuestion[];
  papers: PaperMeta[];
  blueprintTopics: string[];
  topicLabels: Record<string, string>;
  practiceBank: Record<string, PracticeQuestionItem>;
  quizzes: QuizQuestion[];
  plan: PlanBlock[] = [];
  ranked: Ranked[] = [];
  confirmedTarget = "Set a marks target when configuring your subject.";
  allNighterPrompts = 0;
  notes: string[] = [];
  studyNotes = "";

  constructor() {
    const now = new Date();
    const exam = new Date(now.getTime() + 7 * 86400000);
    this.week = { now: now.toISOString().slice(0, 16), examStart: exam.toISOString().slice(0, 16), fixed: [], sleep: [], netFraction: 0.83 };
    this.subjectName = "";
    this.chapters = []; this.diagrams = []; this.rumours = []; this.ocrLines = [];
    this.questions = []; this.papers = []; this.blueprintTopics = []; this.topicLabels = {};
    this.practiceBank = {}; this.quizzes = [];
    this.recomputePlan();
  }

  configureCustomSubject(cfg: {
    subjectName: string;
    week: WeekInput;
    marksTarget: MarksTarget;
    targetSpec: TargetSpec;
    chapters: Chapter[];
    blueprintTopics: string[];
    topicLabels: Record<string, string>;
    questions?: PyqQuestion[];
    papers?: PaperMeta[];
    rumours?: RumourItem[];
    diagrams?: UnlabelledDiagram[];
    ocrLines?: OcrLine[];
    notesText?: string;
  }) {
    this.subjectName = cfg.subjectName.trim() || "My Subject";
    this.subjectId = this.subjectId ?? `subject-${Date.now().toString(36)}`;
    this.isCustomSubject = true;
    this.week = cfg.week;
    this.marksTarget = cfg.marksTarget;
    this.noNewMaterialAfter = undefined;
    this.questions = cfg.questions ?? [];
    this.papers = cfg.papers ?? [];
    this.blueprintTopics = cfg.blueprintTopics;
    this.topicLabels = cfg.topicLabels;
    this.chapters = this.questions.length
      ? applyPyqsToChapters(cfg.chapters, this.questions, this.papers)
      : cfg.chapters;
    this.subjectConfig = subjectConfigFromChapters({ id: this.subjectId, name: this.subjectName, chapters: this.chapters, totalMarks: cfg.marksTarget.writtenMax, passingMarks: cfg.marksTarget.passWrittenMin });
    this.diagrams = cfg.diagrams ?? [];
    this.rumours = cfg.rumours ?? [];
    this.ocrLines = cfg.ocrLines ?? [];
    this.practiceBank = {};
    this.studyNotes = (cfg.notesText ?? "").slice(0, 40000);
    this.quizzes = buildCustomQuizzes(this.chapters, this.questions);
    this.confirmedTarget = marksNeeded(this.marksTarget, cfg.targetSpec).note;
    this.allNighterPrompts = 0;
    this.recomputePlan();
  }

  configureFromSubjectConfig(config: SubjectConfig, week?: WeekInput) {
    const chapters = chaptersFromSubjectConfig(config);
    const marksTarget: MarksTarget = { internalsScored: 0, internalsMax: 0, writtenMax: config.totalMarks ?? 100, passWrittenMin: config.passingMarks ?? Math.ceil((config.totalMarks ?? 100) * 0.4) };
    const now = new Date(); const exam = config.examDate ? new Date(config.examDate) : new Date(now.getTime() + 7 * 86400000);
    this.subjectId = config.id; this.subjectConfig = structuredClone(config);
    this.configureCustomSubject({ subjectName: config.name, week: week ?? { now: now.toISOString().slice(0, 16), examStart: Number.isNaN(exam.getTime()) ? new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 16) : exam.toISOString().slice(0, 16), fixed: [], sleep: [], netFraction: 0.83 }, marksTarget, targetSpec: { kind: "pass" }, chapters, blueprintTopics: chapters.map(c => c.id), topicLabels: Object.fromEntries(chapters.map(c => [c.id, c.name])) });
    this.subjectId = config.id; this.subjectConfig = structuredClone(config);
  }

  updateSubjectConfig(config: SubjectConfig) {
    this.subjectId = config.id; this.subjectName = config.name; this.subjectConfig = structuredClone(config);
    const configured = chaptersFromSubjectConfig(config);
    this.chapters = this.questions.length ? applyPyqsToChapters(configured, this.questions, this.papers) : configured;
    this.blueprintTopics = this.chapters.map(c => c.id);
    this.topicLabels = Object.fromEntries(this.chapters.map(c => [c.id, c.name]));
    this.quizzes = buildCustomQuizzes(this.chapters, this.questions);
    this.marksTarget = { ...this.marksTarget, writtenMax: config.totalMarks ?? this.marksTarget.writtenMax, passWrittenMin: config.passingMarks ?? this.marksTarget.passWrittenMin };
    this.recomputePlan();
  }

  loadDbmsPreset() { applyDbmsPreset(this); }

  loadSnehaPreset() { applyControlSystemsPreset(this); }

  addStudyNotes(rawText: string) {
    const clean = rawText.trim();
    if (!clean) return { addedChars: 0, totalChars: this.studyNotes.length };
    const remaining = Math.max(0, 40000 - this.studyNotes.length);
    const addition = clean.slice(0, remaining);
    this.studyNotes = [this.studyNotes, addition].filter(Boolean).join("\n\n");
    return { addedChars: addition.length, totalChars: this.studyNotes.length };
  }

  addPyqText(rawText: string, options?: { defaultYear?: number; docName?: string }) {
    const parsed = parseFlexiblePyqText(rawText, this.chapters, options);
    if (!parsed.questions.length) return { added: 0, papers: this.papers };

    const existingIds = new Set(this.questions.map(q => q.id));
    for (const q of parsed.questions) {
      let id = q.id;
      let n = 1;
      while (existingIds.has(id)) id = `${q.id}_${n++}`;
      existingIds.add(id);
      this.questions.push({ ...q, id });
    }

    const byYear = new Map<number, { count: number; totalMarks: number }>();
    for (const q of this.questions) {
      const cur = byYear.get(q.year) ?? { count: 0, totalMarks: 0 };
      cur.count += 1;
      cur.totalMarks += q.marks;
      byYear.set(q.year, cur);
    }
    this.papers = [...byYear.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, v]) => ({
        year,
        questionCount: v.count,
        avgMarks: Math.round((v.totalMarks / Math.max(1, v.count)) * 100) / 100,
      }));

    this.chapters = applyPyqsToChapters(this.chapters, this.questions, this.papers);
    if (this.isCustomSubject) {
      this.quizzes = buildCustomQuizzes(this.chapters, this.questions);
    }
    this.recomputePlan();
    return { added: parsed.questions.length, papers: this.papers };
  }

  recomputePlan(): { fit: ReturnType<typeof planFits>; notes: string[] } {
    this.ranked = rankChapters(this.chapters);
    if (!this.subjectId || this.chapters.length === 0) {
      this.plan = []; this.notes = ["Create or select a subject to generate a study plan."];
      return { fit: planFits(this.week, this.plan), notes: this.notes };
    }
    const built = buildPlan(this.week, this.ranked, {
      chapters: this.chapters,
      bufferHours: 1.5,
      noNewMaterialAfter: this.noNewMaterialAfter,
    });
    this.plan = built.plan;
    this.notes = built.notes;
    return { fit: built.fit, notes: built.notes };
  }

  snapshot(includePredictedPaper = false, includePracticePaper = false): StudyPilotStateSnapshot {
    const hours = hoursAvailable(this.week);
    const fit = planFits(this.week, this.plan);
    const audit = auditMaterials({
      chapters: this.chapters,
      diagrams: this.diagrams,
      rumours: this.rumours,
    });
    const ocrCheck = checkOcrLines(this.ocrLines);
    const examReport = generateExamIntelligenceReport({
      questions: this.questions,
      papers: this.papers,
      blueprintTopics: this.blueprintTopics,
      topicLabels: this.topicLabels,
      practiceBank: this.practiceBank,
      includePredictedPaper,
      includePracticePaper,
    });
    const schedules = buildSchedules(
      this.week,
      this.plan,
      Object.fromEntries(this.chapters.map(c => [c.id, c.name]))
    );
    const syllabusMatches: SyllabusMatchRow[] = this.ranked.map(r => {
      const matched = this.questions
        .filter(q => q.topic === r.id)
        .map(q => ({
          number: q.number,
          year: q.year,
          marks: q.marks,
          text: q.text,
          doc: q.source.doc,
          page: q.source.page,
        }));
      return {
        unitId: r.id,
        unitName: r.name,
        matchedQuestions: matched,
        totalMarks: matched.reduce((s, x) => s + x.marks, 0),
        tier: r.tier,
        marksPerHour: r.marksPerHour,
      };
    });
    return {
      subjectId: this.subjectId,
      subjectConfig: this.subjectConfig,
      subjectName: this.subjectName,
      isCustomSubject: this.isCustomSubject,
      marksTarget: this.marksTarget,
      week: this.week,
      hours,
      ranked: this.ranked,
      syllabusMatches,
      plan: this.plan,
      fit,
      audit,
      ocrCheck,
      ocrLines: this.ocrLines,
      examReport,
      schedules,
      confirmedTarget: this.confirmedTarget,
      notes: this.notes,
    };
  }

  applyLostHours(lostHours: number): {
    dropped: { chapterId: string; hours: number }[];
    fit: ReturnType<typeof planFits>;
  } {
    const order = this.ranked.map(r => r.id);
    const out = replan(this.plan, lostHours, order);
    const fit = planFits(this.week, out.plan);
    if (fit.ok) this.plan = out.plan;
    return { dropped: out.dropped, fit };
  }

  verifyOcrLine(lineId: string, confirmedText?: string): void {
    const line = this.ocrLines.find(l => l.id === lineId);
    if (!line) return;
    if (confirmedText) line.text = confirmedText;
    line.verified = true;
    line.confidence = Math.max(line.confidence, 0.9);
  }

  submitQuiz(quizId: string, answer: string) {
    const quiz = this.quizzes.find(q => q.id === quizId);
    if (!quiz) throw new Error(`Unknown quiz: ${quizId}`);
    const evalRes = evaluateQuizAttempt(quiz, answer);
    const idx = this.chapters.findIndex(c => c.id === quiz.chapterId);
    if (idx !== -1) {
      this.chapters[idx] = applyQuizOutcome(this.chapters[idx], evalRes);
      this.recomputePlan();
    }
    return evalRes;
  }

  handleMessage(rawText: string, currentIso?: string): AgentMessageResponse {
    const text = rawText.trim();
    const lower = text.toLowerCase();
    const toolsUsed: string[] = [];
    const subagentsInvoked: string[] = [];
    const hookResults: AgentMessageResponse["hookResults"] = {};

    // Sleep guard when caller passes an explicit late-night timestamp or asks after 11:30 pm
    if (currentIso) {
      const sleepCheck = checkSleepStatus(currentIso, this.week.sleep);
      if (sleepCheck.shouldSleep && !/all[- ]?nighter/i.test(lower)) {
        return {
          reply: sleepCheck.message!,
          toolsUsed: ["check_sleep_status"],
          subagentsInvoked,
          hookResults,
          state: this.snapshot(),
        };
      }
    }

    // 1. All-nighter refusal
    if (/all[- ]?nighter|overnight|puri raat|raat bhar/i.test(lower)) {
      const insisted = this.allNighterPrompts > 0 || /insist|still|karna hi|padhna hi/i.test(lower);
      this.allNighterPrompts += 1;
      const res = handleAllNighterRequest(insisted);
      toolsUsed.push("handle_all_nighter", "plan_fits");
      hookResults.planFits = planFits(this.week, this.plan);
      return {
        reply: res.reply,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // 2. Lab ran late / lost hours -> replan
    const lostMatch = lower.match(/lost\s+(\d+(?:\.\d+)?)\s*h|(\d+(?:\.\d+)?)\s*hours?\s*late|late.*(\d+(?:\.\d+)?)\s*h/);
    if (lostMatch || /ran late|time lost|kam time|gaya time/i.test(lower)) {
      const lostHrs = Number(lostMatch?.[1] ?? lostMatch?.[2] ?? lostMatch?.[3] ?? 2);
      toolsUsed.push("replan", "plan_fits");
      const { dropped, fit } = this.applyLostHours(lostHrs);
      hookResults.planFits = fit;
      const nameOf = (id: string) => id === "buffer" ? "Reserve Buffer" : (this.chapters.find(c => c.id === id)?.name ?? id);
      const grouped = new Map<string, number>();
      for (const d of dropped) {
        if (d.hours > 0) grouped.set(d.chapterId, Math.round(((grouped.get(d.chapterId) ?? 0) + d.hours) * 100) / 100);
      }
      const droppedSummary = [...grouped.entries()]
        .map(([id, hrs]) => `${nameOf(id)} (-${hrs}h)`)
        .join(", ");
      const reply = fit.ok
        ? `Done — I trimmed ${lostHrs}h from ${droppedSummary || "the lowest-priority end"} first. Higher-priority topics and protected sleep remain untouched. New plan fits (${fit.totalNetHours}h / ${fit.availableNetHours}h).`
        : `Could not fit after dropping ${lostHrs}h: ${fit.problems.join("; ")}`;
      return {
        reply,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // 3. Predicted paper request -> Exam Intelligence + Paper Prediction behind gate
    if (/predict|predicted paper|guess paper|imp questions/i.test(lower)) {
      toolsUsed.push("evaluate_gate", "handle_prediction_request", "validate_predicted_question");
      subagentsInvoked.push("exam_intelligence_agent", "paper_prediction_agent");
      const snap = this.snapshot(true, false);
      const gate = snap.examReport.gate;

      if (gate.outcome === "B_PARTIAL" && snap.examReport.predictedPaper) {
        let validCount = 0;
        for (const item of snap.examReport.predictedPaper.items) {
          if (validatePredictedQuestion(item, gate).ok) validCount++;
        }
        hookResults.validatedQuestions = validCount;
        const topicsList = snap.examReport.predictedPaper.items.map(i => i.chapter).join(", ");
        const refs = snap.examReport.predictedPaper.items
          .flatMap(i => i.similarPastQuestions.map(s => `${s.doc} p.${s.page} (${s.year})`))
          .join(", ");
        return {
          reply: `I can't honestly predict a whole paper — only ${gate.distinctYears.length} year(s) of papers (${gate.distinctYears.join(", ")}) cover too few units. What the evidence DOES support is ${topicsList} (refs: ${refs}). I generated a targeted set only. Want a clearly labelled syllabus practice paper for the rest?`,
          toolsUsed,
          subagentsInvoked,
          hookResults,
          state: snap,
        };
      }

      if (gate.outcome === "C_INSUFFICIENT") {
        const snapPractice = this.snapshot(false, true);
        return {
          reply: `Prediction not justified (${gate.reasons.join(" ")}). I will not fake a predicted paper. I can give you a syllabus-based practice paper clearly labelled "PRACTICE PAPER — NOT A PREDICTION" — want that?`,
          toolsUsed,
          subagentsInvoked,
          hookResults,
          state: snapPractice,
        };
      }

      return {
        reply: `Full predicted paper generated under "${snap.examReport.predictedPaper?.label ?? ""}" with ${snap.examReport.predictedPaper?.items.length ?? 0} verified questions.`,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: snap,
      };
    }

    // 4. Practice paper explicit request
    if (/practice|want it|haan.*practice|yes.*practice/i.test(lower)) {
      toolsUsed.push("generate_practice_paper");
      const snap = this.snapshot(false, true);
      return {
        reply: `Here is your syllabus-based practice set (${snap.examReport.practicePaper?.label}): ${snap.examReport.practicePaper?.items.length ?? 0} recall problems across key units. Remember: this is practice, not a prediction.`,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: snap,
      };
    }

    // 5. Marks target confirmation ("60 overall" vs "60 written")
    if (/overall|60.*70|written/i.test(lower)) {
      toolsUsed.push("marks_needed");
      const isOverall = /overall|%/i.test(lower);
      const res = marksNeeded(
        this.marksTarget,
        isOverall ? { kind: "overall_percent", percent: 60 } : { kind: "written_marks", marks: 60 }
      );
      this.confirmedTarget = res.note;
      return {
        reply: `Got it — ${res.note} Pass floor is still ${this.marksTarget.passWrittenMin}/${this.marksTarget.writtenMax} first, then we build up from your highest marks-per-hour units.`,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // 6. Subject-independent evidence / rumour handling
    if (/rumour|sir said|nahi aayega|unofficial|heard that/i.test(lower)) {
      toolsUsed.push("audit_materials", "marks_per_hour");
      subagentsInvoked.push("what_to_skip_adviser");
      const unsourced = this.rumours.filter(r => !r.source || r.confidence < 0.7);
      return {
        reply: unsourced.length ? `I found ${unsourced.length} unverified claim(s) in this subject's notes. I won't treat them as exam evidence. Keep the affected topics at a light-review level until you can share an official syllabus notice or verified past-paper source.` : `I don't have verified evidence for that claim in this subject's materials. I won't infer that a topic is excluded from the exam; share an official notice or source if you have one.`,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // 7. Subject-independent materials audit
    if (/missing notes|blurry|photo|diagram|materials audit|unreadable/i.test(lower)) {
      toolsUsed.push("audit_materials", "check_ocr_lines");
      const audit = auditMaterials({ chapters: this.chapters, diagrams: this.diagrams, rumours: this.rumours });
      const missing = audit.missingMaterials[0];
      const unreadable = audit.unreadablePhotos[0];
      return {
        reply: missing || unreadable ? `The active subject audit found ${audit.missingMaterials.length} topic(s) with missing materials and ${audit.unreadablePhotos.length} unreadable upload(s). ${missing ? `First gap: ${missing.chapterName}. ${missing.messageDraft || "Add the missing notes to continue."}` : ""} ${unreadable ? `Unreadable pages: ${unreadable.pages.join(", ")}.` : ""}` : "The active subject's current material audit has no missing-note or unreadable-page flags.",
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // 8. What to skip / priorities
    if (/skip|priority|tier|kya padhu/i.test(lower)) {
      toolsUsed.push("marks_per_hour", "explain_what_to_skip");
      subagentsInvoked.push("what_to_skip_adviser");
      const exp = explainWhatToSkip(this.ranked);
      return {
        reply: exp.summary,
        toolsUsed,
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // 9. Quiz trigger
    if (/quiz|test me|self[- ]?test/i.test(lower)) {
      subagentsInvoked.push("quiz_master");
      const q = this.quizzes[0];
      return {
        reply: `Close your notes first. ${q.prompt}`,
        toolsUsed: ["quiz_master"],
        subagentsInvoked,
        hookResults,
        state: this.snapshot(),
      };
    }

    // Default / triage flow: Measure -> Audit -> Decide
    toolsUsed.push("hours_available", "marks_needed", "clarify_marks_target", "audit_materials", "marks_per_hour", "build_plan", "plan_fits");
    const hours = hoursAvailable(this.week);
    const pass = marksNeeded(this.marksTarget, { kind: "pass" });
    const clarify = clarifyMarksTarget(this.marksTarget, 60);
    const fit = planFits(this.week, this.plan);
    const top = this.ranked[0];
    const missing = this.chapters.find(c => c.status === "missing");
    hookResults.planFits = fit;

    const gapHint = missing ? ` First grab notes for ${missing.name}, then` : "";
    const targetPrompt = this.confirmedTarget.includes("unconfirmed") ? ` ${clarify.question}` : "";
    return {
      reply: `Measured your ${this.subjectName} window: ${hours.netHours} net study hours left (sleep & fixed blocks protected). Pass floor is ${pass.written}/${this.marksTarget.writtenMax}.${gapHint} Start with ${top ? top.name : "your top unit"} (${top?.expectedMarks ?? 0} marks, ${top?.marksPerHour ?? 0} m/h) using closed-notes recall.${targetPrompt}`,
      toolsUsed,
      subagentsInvoked,
      hookResults,
      state: this.snapshot(),
    };
  }
}
