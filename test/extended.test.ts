import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import type http from "node:http";
import { hoursAvailable } from "../src/core/time.ts";
import { clarifyMarksTarget } from "../src/core/marks.ts";
import { rankChapters } from "../src/core/priority.ts";
import { buildPlan, planFits, replan } from "../src/core/plan.ts";
import { auditMaterials, checkOcrLines } from "../src/core/audit.ts";
import { evaluateGate, handlePredictionRequest, LABEL_PRACTICE, LABEL_PREDICTED } from "../src/core/evidence.ts";
import { extractQuestionsFromText, generateExamIntelligenceReport, proposeClusters } from "../src/core/prediction.ts";
import { applyQuizOutcome, evaluateQuizAttempt } from "../src/core/quiz.ts";
import { buildSchedules, checkSleepStatus, handleAllNighterRequest } from "../src/core/guardrails.ts";
import {
  SNEHA_BLUEPRINT,
  SNEHA_CHAPTERS,
  SNEHA_DIAGRAMS,
  SNEHA_MARKS,
  SNEHA_NO_NEW_MATERIAL_AFTER,
  SNEHA_OCR_LINES,
  SNEHA_PAPERS,
  SNEHA_QUESTIONS,
  SNEHA_QUIZZES,
  SNEHA_RUMOURS,
  SNEHA_TOPIC_LABELS,
  SNEHA_WEEK,
} from "../src/core/snehaFixture.ts";
import { StudyPilotAgent } from "../src/agent/runtime.ts";
import { handleRequest } from "../src/server.ts";
import {
  buildWeekFromSetup,
  extractPdfText,
  parseFlexiblePyqText,
  parseSyllabusText,
} from "../src/core/importer.ts";
import { DBMS_RAW_SYLLABUS } from "../src/core/dbmsFixture.ts";
import { q, cl, paper, BLUEPRINT } from "./helpers.ts";

test("time: maxStudyHoursPerDay splits intervals crossing midnight accurately", () => {
  const h = hoursAvailable({
    now: "2026-12-14T20:00",
    examStart: "2026-12-15T06:00",
    fixed: [],
    sleep: [],
    netFraction: 1,
    maxStudyHoursPerDay: 3,
  });
  // Dec 14 has 4h (capped at 3h) + Dec 15 has 6h (capped at 3h) = 6h total
  assert.equal(h.netHours, 6);
});

test("marks: clarifyMarksTarget explains both 60 overall (42/70) and 60/70 written", () => {
  const c = clarifyMarksTarget(SNEHA_MARKS, 60);
  assert.equal(c.ambiguous, true);
  assert.equal(c.ifOverall.written, 42);
  assert.equal(c.ifWritten.written, 60);
  assert.match(c.question, /42\/70/);
});

test("priority: understoodWithHelp is capped until verified; missing chapter is blocked and not covered", () => {
  const ranked = rankChapters(SNEHA_CHAPTERS);
  const root = ranked.find(r => r.id === "root_locus")!;
  const ch4 = ranked.find(r => r.id === "ch4")!;
  assert.equal(root.countedAsCovered, false);
  assert.match(root.reason, /solve alone not yet verified/);
  assert.equal(ch4.blockedByGap, true);
  assert.equal(ch4.countedAsCovered, false);
});

test("planFits rejects blocks exceeding maxStudyHoursPerDay and invalid intervals", () => {
  const w = { ...SNEHA_WEEK, maxStudyHoursPerDay: 2 };
  const bad = [
    { start: "2026-12-15T08:00", end: "2026-12-15T12:00", chapterId: "bode", netHours: 3.3 },
    { start: "2026-12-16T08:00", end: "2026-12-16T08:00", chapterId: "root", netHours: 0 },
  ];
  const r = planFits(w, bad);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some(p => p.includes("maxStudyHoursPerDay")));
  assert.ok(r.problems.some(p => p.includes("invalid or zero-length")));
});

test("buildPlan produces a valid schedule for Sneha with Nyquist checkpoint and recall-only exam morning", () => {
  const ranked = rankChapters(SNEHA_CHAPTERS);
  const { plan, fit } = buildPlan(SNEHA_WEEK, ranked, {
    chapters: SNEHA_CHAPTERS,
    bufferHours: 1.5,
    noNewMaterialAfter: SNEHA_NO_NEW_MATERIAL_AFTER,
  });
  assert.equal(fit.ok, true, fit.problems.join("; "));
  assert.ok(plan.some(b => b.chapterId === "ch9_nyquist" && b.checkpointAt));
  const postCutoff = plan.filter(b => b.start >= SNEHA_NO_NEW_MATERIAL_AFTER);
  assert.ok(postCutoff.length > 0);
  assert.ok(postCutoff.every(b => b.kind === "recall" || b.kind === "buffer"));
});

test("replan shrinks end timestamp proportionally on partial trim", () => {
  const blocks = [{ start: "2026-12-15T08:00", end: "2026-12-15T12:00", chapterId: "ch13", netHours: 3.0 }];
  const out = replan(blocks, 1.5, ["bode", "ch13"]);
  assert.equal(out.plan[0].netHours, 1.5);
  assert.equal(out.plan[0].end, "2026-12-15T10:00");
});

test("evidence: unverified extraction is excluded even if confidence is high", () => {
  const a = q(2022, "u8", { extraction: { confidence: 0.9, verified: false, flags: [] } });
  const b = q(2023, "u8");
  const g = evaluateGate({ questions: [a, b], clusters: [cl("c", "u8", [a, b])], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  assert.equal(g.flaggedQuestions.length, 1);
  assert.equal(g.qualifying.length, 0);
  assert.equal(handlePredictionRequest(g).showGenerateButton, false);
});

test("audit: flags Ch 4 missing, Ch 7/10 blurry pages, unlabelled diagram, Ch 13 rumour, and bad Bode OCR formula", () => {
  const audit = auditMaterials({ chapters: SNEHA_CHAPTERS, diagrams: SNEHA_DIAGRAMS, rumours: SNEHA_RUMOURS });
  assert.equal(audit.missingMaterials[0].chapterId, "ch4");
  assert.match(audit.missingMaterials[0].messageDraft, /Rahul/);
  assert.ok(!audit.coveredChapterIds.includes("ch4"));
  assert.deepEqual(audit.unreadablePhotos[0].pages, [14, 15, 22, 23]);
  assert.equal(audit.unlabelledDiagrams[0].flag, "unlabelled, source: friend's recollection of sir");
  assert.equal(audit.rumours[0].status, "unsourced_conflict");

  const ocr = checkOcrLines(SNEHA_OCR_LINES);
  assert.equal(ocr.verifiedLines.length, 1);
  assert.equal(ocr.needsConfirmation.length, 2);
  assert.ok(ocr.needsConfirmation.some(c => /Contradicts standard formula/i.test(c.reason ?? "")));
});

test("prediction: extracts text, rejects keyword-only overlaps, generates Outcome B targeted paper with citations", () => {
  const raw = [
    "[2022] Q4 (10m) [u8/Bode plots] (numerical): Draw asymptotic Bode plot for G(s)=100/(s(s+10)) | doc=PYQ_2022.pdf p.3 | conf=0.95",
    "[2023] Q5 (10m) [u8/Bode plots] (numerical): Sketch Bode magnitude and phase plot for G(s)=20/(s(s+5)) | doc=PYQ_2023.pdf p.4 | conf=0.93",
    "[2022] Q1 (5m) [u2/SFG] (theory): Find root of the characteristic equation | doc=PYQ_2022.pdf p.1 | conf=0.95",
    "[2023] Q2 (5m) [u5/Error] (theory): Find root mean square error value | doc=PYQ_2023.pdf p.1 | conf=0.95",
  ].join("\n");
  const parsed = extractQuestionsFromText(raw);
  assert.equal(parsed.questions.length, 4);
  const clusters = proposeClusters(parsed.questions);
  assert.ok(clusters.some(c => c.matchType === "conceptual" && c.topic === "u8"));
  assert.ok(clusters.some(c => c.matchType === "keyword_only"));

  const report = generateExamIntelligenceReport({
    questions: SNEHA_QUESTIONS,
    papers: SNEHA_PAPERS,
    blueprintTopics: SNEHA_BLUEPRINT,
    topicLabels: SNEHA_TOPIC_LABELS,
    includePredictedPaper: true,
  });
  assert.equal(report.gate.outcome, "B_PARTIAL");
  assert.equal(report.predictionStatus.showGenerateButton, true);
  assert.equal(report.predictedPaper?.label, LABEL_PREDICTED);
  assert.equal(report.predictedPaper?.mode, "targeted");
  assert.ok((report.predictedPaper?.items.length ?? 0) >= 1);
  assert.ok((report.predictedPaper?.answerKey.length ?? 0) >= 1);
});

test("prediction: Outcome C hides Generate button and offers separate labelled practice paper", () => {
  const report = generateExamIntelligenceReport({
    questions: [q(2022, "u1"), q(2023, "u2")],
    clusters: [],
    papers: [paper(2022), paper(2023)],
    blueprintTopics: SNEHA_BLUEPRINT,
    includePredictedPaper: true,
  });
  assert.equal(report.gate.outcome, "C_INSUFFICIENT");
  assert.equal(report.predictionStatus.showGenerateButton, false);
  assert.equal(report.predictedPaper, undefined);
  assert.equal(report.practicePaper?.label, LABEL_PRACTICE);
});

test("quiz: worked-solution verification updates chapter selfRating and hours", () => {
  const rootQuiz = SNEHA_QUIZZES.find(x => x.chapterId === "root_locus")!;
  const rootBefore = SNEHA_CHAPTERS.find(c => c.id === "root_locus")!;
  const evalGood = evaluateQuizAttempt(rootQuiz, "centroid is -2 and angles are 60, 180, 300");
  assert.equal(evalGood.correct, true);
  const updated = applyQuizOutcome(rootBefore, evalGood);
  assert.equal(updated.solvedAloneVerified, true);
  assert.ok(updated.hoursToSolveAlone < rootBefore.hoursToSolveAlone);
});

test("guardrails: all-nighter refusal, insistence compromise, sleep cutoff, and schedules", () => {
  const first = handleAllNighterRequest(false);
  assert.equal(first.approved, false);
  assert.equal(first.wakeUpTime, "05:45");
  const second = handleAllNighterRequest(true);
  assert.equal(second.wakeUpTime, "04:30");
  assert.equal(second.scheduleStopAndSleepNudge, true);

  assert.equal(checkSleepStatus("2026-12-15T23:45", SNEHA_WEEK.sleep).shouldSleep, true);
  assert.equal(checkSleepStatus("2026-12-15T10:00", SNEHA_WEEK.sleep).shouldSleep, false);

  const ranked = rankChapters(SNEHA_CHAPTERS);
  const { plan } = buildPlan(SNEHA_WEEK, ranked, { chapters: SNEHA_CHAPTERS });
  const sched = buildSchedules(SNEHA_WEEK, plan);
  assert.ok(sched.some(s => s.kind === "fixed_followup" && /Lab done/.test(s.message)));
  assert.ok(sched.some(s => s.kind === "sleep_nudge"));
  assert.ok(sched.some(s => s.kind === "exam_morning"));
});

test("agent runtime: executes Monday panic, lab replan, all-nighter, predicted paper, and sleep guard", () => {
  const agent = new StudyPilotAgent();
  agent.loadSnehaPreset();
  const mon = agent.handleMessage("bhai exam thursday, kuch nahi aata, ch 9 zero hai");
  assert.ok(mon.toolsUsed.includes("plan_fits"));
  assert.equal(mon.hookResults.planFits?.ok, true);
  assert.match(mon.reply, /22\/70/);

  const lab = agent.handleMessage("lab ran late, lost 2 hours");
  assert.ok(lab.toolsUsed.includes("replan"));
  assert.equal(lab.hookResults.planFits?.ok, true);

  const night = agent.handleMessage("I can do an all-nighter Wednesday");
  assert.match(night.reply, /5:45/);

  const pred = agent.handleMessage("just give me the predicted paper");
  assert.ok(pred.subagentsInvoked.includes("exam_intelligence_agent"));
  assert.match(pred.reply, /Bode/);

  const late = agent.handleMessage("what should I study now?", "2026-12-15T23:45");
  assert.match(late.reply, /sleep/i);
});

async function invokeHttp(
  method: string,
  url: string,
  store: { agent: StudyPilotAgent },
  body?: unknown
): Promise<{ status: number; text: string }> {
  const payload = body !== undefined ? JSON.stringify(body) : "";
  const req = Readable.from(payload ? [payload] : []) as unknown as http.IncomingMessage;
  req.method = method;
  req.url = url;
  let status = 200;
  let text = "";
  const res = {
    writeHead(s: number) { status = s; },
    end(chunk?: string) { text = chunk ? String(chunk) : ""; },
  } as unknown as http.ServerResponse;
  await handleRequest(req, res, store);
  return { status, text };
}

test("server: serves UI and handles /api/state, /api/chat, /api/replan, /api/exam-intelligence", async () => {
  const store = { agent: new StudyPilotAgent() };
  store.agent.loadSnehaPreset();

  const html = await invokeHttp("GET", "/", store);
  assert.equal(html.status, 200);
  assert.match(html.text, /EVE StudyPilot/);

  const stateRes = await invokeHttp("GET", "/api/state", store);
  assert.equal(stateRes.status, 200);
  const stateJson = JSON.parse(stateRes.text);
  assert.equal(stateJson.fit.ok, true);

  const replanRes = await invokeHttp("POST", "/api/replan", store, { lostHours: 1.5 });
  assert.equal(replanRes.status, 200);
  assert.equal(JSON.parse(replanRes.text).fit.ok, true);

  const examA = await invokeHttp("POST", "/api/exam-intelligence", store, { mode: "sufficient_a", includePredictedPaper: true });
  assert.equal(examA.status, 200);
  const examAJson = JSON.parse(examA.text);
  assert.equal(examAJson.gate.outcome, "A_SUFFICIENT");
  assert.equal(examAJson.predictedPaper.mode, "full");
});

test("custom subject onboarding: syllabus + natural PYQs + /api/setup + /api/upload-pyqs", async () => {
  const week = buildWeekFromSetup({
    now: "2026-12-13T20:00",
    examStart: "2026-12-16T09:00",
    sleepStartHHMM: "23:30",
    sleepEndHHMM: "07:00",
    includeMeals: true,
    maxStudyHoursPerDay: 7.5,
  });
  assert.ok(week.sleep.length >= 2);
  assert.ok(hoursAvailable(week).netHours > 10);

  const syl = parseSyllabusText([
    "Unit 1: Discrete Fourier Transform (DFT & FFT)",
    "Unit 2: Z-Transform and Region of Convergence",
    "Unit 3: IIR Butterworth Filter Design",
  ].join("\n"));
  assert.equal(syl.chapters.length, 3);

  const pyqText = [
    "=== 2022 ===",
    "Q1 (10m): Compute 4-point DFT and FFT butterfly of sequence x[n].",
    "Q2 (8m): Find Z-transform and ROC of causal exponential sequence.",
    "=== 2023 ===",
    "Q1 (10m): Compute 8-point DIT-FFT using butterfly structure.",
    "Q2 (8m): Determine Z-transform and ROC of anti-causal signal.",
  ].join("\n");

  const parsed = parseFlexiblePyqText(pyqText, syl.chapters);
  assert.equal(parsed.questions.length, 4);
  assert.deepEqual(parsed.papers.map(p => p.year), [2022, 2023]);

  const clusters = proposeClusters(parsed.questions);
  assert.ok(clusters.some(c => c.topic === "u1" && c.matchType !== "keyword_only"));
  assert.ok(clusters.some(c => c.topic === "u2" && c.matchType !== "keyword_only"));

  const store = { agent: new StudyPilotAgent(), subjects: new Map<string, StudyPilotAgent>() };
  const loadedDbms = await invokeHttp("POST", "/api/load-preset", store, { preset: "dbms" });
  assert.equal(loadedDbms.status, 200);
  const preservedDbms = store.subjects.get("demo-dbms");
  const setupRes = await invokeHttp("POST", "/api/setup", store, {
    subjectName: "Digital Signal Processing",
    now: "2026-12-13T20:00",
    examStart: "2026-12-16T09:00",
    syllabusText: "Unit 1: Discrete Fourier Transform (DFT & FFT)\nUnit 2: Z-Transform and ROC\nUnit 3: IIR Filter Design",
    pyqText,
    targetMode: "overall_percent",
    targetValue: 60,
  });
  assert.equal(setupRes.status, 200);
  const setupJson = JSON.parse(setupRes.text);
  assert.equal(setupJson.state.subjectName, "Digital Signal Processing");
  assert.equal(setupJson.state.fit.ok, true);
  assert.equal(setupJson.state.examReport.gate.outcome, "B_PARTIAL");
  assert.ok(preservedDbms);
  assert.match(preservedDbms!.subjectName, /DBMS|Database/i);
  assert.equal(store.subjects.get("demo-dbms"), preservedDbms);

  // Add a 3rd year paper -> reaches >=3 distinct years and 67% blueprint coverage (2/3 units) -> Outcome A!
  const addRes = await invokeHttp("POST", "/api/upload-pyqs", store, {
    defaultYear: 2024,
    pyqText: [
      "Q1 (10m): Compute 8-point radix-2 FFT butterfly diagram.",
      "Q2 (8m): Find Z-transform and ROC of discrete-time sequence.",
    ].join("\n"),
  });
  assert.equal(addRes.status, 200);
  const addJson = JSON.parse(addRes.text);
  assert.equal(addJson.state.examReport.gate.outcome, "A_SUFFICIENT");

  const tutorRes = await invokeHttp("POST", "/api/tutor", store, {
    message: "Show me relevant questions for DFT", mode: "questions",
  });
  assert.equal(tutorRes.status, 200);
  const tutorJson = JSON.parse(tutorRes.text);
  assert.equal(tutorJson.provider, "guided");
  assert.match(tutorJson.reply, /Digital Signal Processing|DFT|FFT/i);

  const noteRes = await invokeHttp("POST", "/api/upload-notes", store, {
    notesText: "Z-transform maps a discrete-time sequence into a complex frequency domain. The ROC is the region where the transform converges.",
  });
  assert.equal(noteRes.status, 200);
  const explainRes = await invokeHttp("POST", "/api/tutor", store, {
    message: "Explain Z-Transform using my notes", mode: "tutor",
  });
  assert.match(JSON.parse(explainRes.text).reply, /Z-transform maps a discrete-time sequence/i);
});

test("extractPdfText extracts text from uncompressed PDF stream and flags empty PDFs", () => {
  const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Length 44 >>\nstream\nBT (Q1 10m: Derive Bode plot slope) Tj ET\nendstream\nendobj\n%%EOF", "latin1");
  const ok = extractPdfText(fakePdf);
  assert.equal(ok.isScannedOrEmpty, false);
  assert.match(ok.text, /Derive Bode plot slope/);

  const emptyPdf = Buffer.from("%PDF-1.4\n%%EOF", "latin1");
  const scanned = extractPdfText(emptyPdf);
  assert.equal(scanned.isScannedOrEmpty, true);
});

test("DBMS ECS-353 syllabus + 2024-25 HBTU PYQ preset matches all 50 marks and ranks units by marksPerHour", async () => {
  const multiLineRaw = DBMS_RAW_SYLLABUS.replace(/, /g, ",\n");
  const parsedMulti = parseSyllabusText(multiLineRaw);
  assert.equal(parsedMulti.chapters.length, 5);

  const store = { agent: new StudyPilotAgent() };
  const res = await invokeHttp("POST", "/api/load-preset", store, { preset: "dbms" });
  assert.equal(res.status, 200);
  const json = JSON.parse(res.text);
  const totalMatchedMarks = json.state.syllabusMatches.reduce((s: number, m: { totalMarks: number }) => s + m.totalMarks, 0);
  assert.equal(totalMatchedMarks, 50);
  assert.equal(json.state.ranked[0].id, "u1"); // 16 marks highest
  assert.equal(json.state.ranked[1].id, "u2"); // 14 marks second
  assert.equal(json.state.fit.ok, true);
  // Only 1 distinct year (2024) -> gate must honestly abstain from full prediction
  assert.equal(json.state.examReport.gate.outcome, "C_INSUFFICIENT");
});
