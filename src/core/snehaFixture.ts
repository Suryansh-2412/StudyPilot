import type { Chapter, WeekInput } from "./types.ts";
import type { MarksTarget } from "./marks.ts";
import type { PaperMeta, PyqQuestion } from "./evidence.ts";
import type { OcrLine, RumourItem, UnlabelledDiagram } from "./audit.ts";
import type { QuizQuestion } from "./quiz.ts";
import type { PracticeQuestionItem } from "./prediction.ts";

export const SNEHA_WEEK: WeekInput = {
  now: "2026-12-14T21:40",
  examStart: "2026-12-17T09:00",
  fixed: [
    { start: "2026-12-15T07:00", end: "2026-12-15T08:00", label: "breakfast" },
    { start: "2026-12-15T12:30", end: "2026-12-15T14:00", label: "lunch + lab travel" },
    { start: "2026-12-15T14:00", end: "2026-12-15T18:00", label: "lab practical" },
    { start: "2026-12-15T18:00", end: "2026-12-15T18:30", label: "travel + snack" },
    { start: "2026-12-15T21:30", end: "2026-12-15T22:15", label: "dinner" },
    { start: "2026-12-16T07:30", end: "2026-12-16T08:00", label: "breakfast" },
    { start: "2026-12-16T13:00", end: "2026-12-16T14:00", label: "lunch" },
    { start: "2026-12-16T18:00", end: "2026-12-16T19:00", label: "get ready + travel" },
    { start: "2026-12-16T19:00", end: "2026-12-16T23:30", label: "engagement + return home" },
    { start: "2026-12-17T06:00", end: "2026-12-17T06:30", label: "breakfast" },
  ],
  sleep: [
    { start: "2026-12-14T23:30", end: "2026-12-15T07:00", label: "sleep" },
    { start: "2026-12-15T23:00", end: "2026-12-16T07:30", label: "sleep" },
    { start: "2026-12-16T23:30", end: "2026-12-17T06:00", label: "sleep" },
  ],
  netFraction: 0.83,
  maxStudyHoursPerDay: 7.5,
};

export const SNEHA_NO_NEW_MATERIAL_AFTER = "2026-12-16T18:00";

export const SNEHA_MARKS: MarksTarget = {
  internalsScored: 18,
  internalsMax: 30,
  writtenMax: 70,
  passWrittenMin: 22,
};

export const SNEHA_CHAPTERS: Chapter[] = [
  {
    id: "bode",
    name: "Bode Plots (confirm chapter # in notes)",
    status: "partial",
    selfRating: 1,
    pastMarks: [10, 10],
    hoursToSolveAlone: 3.3,
    evidence: "past_papers",
  },
  {
    id: "root_locus",
    name: "Root Locus (confirm chapter # in notes)",
    status: "partial",
    selfRating: 1,
    pastMarks: [8, 8],
    hoursToSolveAlone: 2.7,
    evidence: "past_papers",
    understoodWithHelp: true,
    solvedAloneVerified: false,
  },
  {
    id: "ch1_3",
    name: "Ch 1–3: Modelling & Time Response",
    status: "studied",
    selfRating: 3,
    pastMarks: [10, 8],
    hoursToSolveAlone: 1.0,
    evidence: "past_papers",
    solvedAloneVerified: true,
  },
  {
    id: "ch4",
    name: "Ch 4: Routh-Hurwitz (Notes Missing)",
    status: "missing",
    selfRating: 0,
    pastMarks: [6, 6],
    hoursToSolveAlone: 1.5,
    evidence: "past_papers",
    missingReason: "no source material",
    fallbackSource: "Nagrath & Gopal, Ch 4",
  },
  {
    id: "ch5_6_8",
    name: "Ch 5, 6 & 8 (Partial Notes)",
    status: "partial",
    selfRating: 1,
    pastMarks: [8, 8],
    hoursToSolveAlone: 3.3,
    evidence: "past_papers",
  },
  {
    id: "ch7_10",
    name: "Ch 7 & 10 (Friend's Photos)",
    status: "partial",
    selfRating: 1,
    pastMarks: [6, 6],
    hoursToSolveAlone: 2.7,
    evidence: "past_papers",
    unreadablePages: [14, 15, 22, 23],
  },
  {
    id: "ch11",
    name: "Ch 11: PID & Compensators (Recall Pass)",
    status: "partial",
    selfRating: 2,
    pastMarks: [4, 4],
    hoursToSolveAlone: 2.0,
    evidence: "past_papers",
  },
  {
    id: "ch9_nyquist",
    name: "Ch 9: Nyquist (90m Timebox)",
    status: "unstarted",
    selfRating: 0,
    pastMarks: [6, 4],
    hoursToSolveAlone: 4.5,
    evidence: "past_papers",
    timeboxMinutes: 90,
    checkpointMinutes: 45,
  },
  {
    id: "ch12_14_ss",
    name: "Ch 12–14 & State-Space (Light Skim)",
    status: "unstarted",
    selfRating: 0,
    pastMarks: [],
    hoursToSolveAlone: 3.0,
    evidence: "rumour",
  },
];

export const SNEHA_DIAGRAMS: UnlabelledDiagram[] = [
  {
    id: "diag_1",
    page: 18,
    friendNote: "Yeh important hai, sir ne bola",
  },
];

export const SNEHA_RUMOURS: RumourItem[] = [
  {
    id: "rumour_ch13",
    topic: "Ch 13",
    claimA: "Sir said Ch 13 will come",
    claimB: "13 nahi aayega (absent in 2023)",
    hasOfficialSource: false,
  },
];

export const SNEHA_OCR_LINES: OcrLine[] = [
  {
    id: "ocr_1",
    page: 12,
    lineNumber: 4,
    text: "Bode slope per simple pole = -20 dB/decade",
    confidence: 0.94,
    verified: true,
  },
  {
    id: "ocr_2",
    page: 14,
    lineNumber: 9,
    text: "Bode slope per pole = +20 dB/decade",
    confidence: 0.52,
    verified: false,
  },
  {
    id: "ocr_3",
    page: 22,
    lineNumber: 2,
    text: "Gain margin = 1 / |G(jω_pc)| at phase crossover",
    confidence: 0.61,
    verified: false,
  },
];

export const SNEHA_BLUEPRINT = ["u1", "u2", "u3", "u4", "u5", "u6", "u7", "u8", "u9", "u10", "u11", "u12"];

export const SNEHA_TOPIC_LABELS: Record<string, string> = {
  u1: "Ch 1: Transfer Functions & Block Diagrams",
  u2: "Ch 2: Signal Flow Graphs",
  u3: "Ch 3: Time Response Analysis",
  u4: "Ch 4: Routh-Hurwitz Stability",
  u5: "Ch 5: Steady-State Errors",
  u6: "Ch 6: Root Locus",
  u7: "Ch 7: Frequency Domain Specs",
  u8: "Bode Plots",
  u9: "Ch 9: Nyquist Stability Criterion",
  u10: "Ch 10: Compensators",
  u11: "Ch 11: PID Controllers",
  u12: "Ch 12-14 & State-Space",
};

export const SNEHA_PAPERS: PaperMeta[] = [
  { year: 2022, questionCount: 8, avgMarks: 8.75 },
  { year: 2023, questionCount: 14, avgMarks: 5.0 },
];

export const SNEHA_QUESTIONS: PyqQuestion[] = [
  {
    id: "pyq_2022_bode",
    year: 2022,
    number: "Q4a",
    text: "Draw the asymptotic Bode magnitude and phase plot for G(s)=100/(s(s+10)) and find gain margin.",
    marks: 10,
    chapter: "Bode plots",
    topic: "u8",
    type: "numerical",
    difficulty: "medium",
    source: { doc: "ControlSystems_2022.pdf", page: 3 },
    extraction: { confidence: 0.96, verified: true, flags: [] },
  },
  {
    id: "pyq_2023_bode",
    year: 2023,
    number: "Q5",
    text: "Sketch the Bode plot for G(s)=20(s+2)/(s(s+1)(s+10)) and determine phase margin.",
    marks: 10,
    chapter: "Bode plots",
    topic: "u8",
    type: "numerical",
    difficulty: "medium",
    source: { doc: "ControlSystems_2023.pdf", page: 4 },
    extraction: { confidence: 0.94, verified: true, flags: [] },
  },
  {
    id: "pyq_2022_u1",
    year: 2022,
    number: "Q1a",
    text: "Reduce the given block diagram to find closed-loop transfer function C(s)/R(s).",
    marks: 8,
    chapter: "Ch 1",
    topic: "u1",
    type: "numerical",
    source: { doc: "ControlSystems_2022.pdf", page: 1 },
    extraction: { confidence: 0.95, verified: true, flags: [] },
  },
  {
    id: "pyq_2023_u3",
    year: 2023,
    number: "Q2b",
    text: "Find damping ratio and peak overshoot for a second-order system with step input.",
    marks: 5,
    chapter: "Ch 3",
    topic: "u3",
    type: "numerical",
    source: { doc: "ControlSystems_2023.pdf", page: 2 },
    extraction: { confidence: 0.92, verified: true, flags: [] },
  },
];

export const SNEHA_PRACTICE_BANK: Record<string, PracticeQuestionItem> = {
  u8: {
    topic: "Bode Plots",
    marks: 10,
    type: "numerical",
    text: "Practice: Sketch asymptotic Bode plot for G(s)=50/(s(s+2)(s+10)) and compute GM and PM.",
    note: "Syllabus practice — not a prediction.",
  },
  u6: {
    topic: "Ch 6: Root Locus",
    marks: 8,
    type: "numerical",
    text: "Practice: Sketch root locus for G(s)H(s)=K/(s(s+2)(s+4)) including asymptotes, centroid, and breakaway point.",
    note: "Syllabus practice — not a prediction.",
  },
  u9: {
    topic: "Ch 9: Nyquist",
    marks: 6,
    type: "theory",
    text: "Practice: State Nyquist stability criterion (N = Z - P) and find stability range of K for a Type-1 system.",
    note: "Syllabus practice — not a prediction.",
  },
  u4: {
    topic: "Ch 4: Routh-Hurwitz",
    marks: 6,
    type: "numerical",
    text: "Practice: Construct Routh array for s^4 + 2s^3 + 3s^2 + 4s + K = 0 and find range of K for stability.",
    note: "Syllabus practice — not a prediction.",
  },
};

export const SNEHA_QUIZZES: QuizQuestion[] = [
  {
    id: "quiz_bode_1",
    chapterId: "bode",
    prompt: "Without notes: For G(s) = 100 / (s(s+10)), what is the initial Bode magnitude slope, corner frequency, and final slope?",
    keySteps: ["initial slope -20 dB/decade", "corner frequency at 10 rad/s", "slope after corner -40 dB/decade"],
    requiredKeywords: ["-20", "10", "-40"],
    workedSolution: "1) Simple pole at origin gives initial slope -20 dB/decade. 2) Simple pole (s+10) has corner frequency ω_c = 10 rad/s. 3) After ω = 10, slope adds another -20 dB/decade -> -40 dB/decade.",
  },
  {
    id: "quiz_root_1",
    chapterId: "root_locus",
    prompt: "Without notes: For G(s)H(s) = K / (s(s+2)(s+4)), find the centroid and asymptote angles.",
    keySteps: ["centroid sigma_a = -2", "angles 60, 180, 300 degrees"],
    requiredKeywords: ["-2", "60", "180"],
    workedSolution: "1) P=3, Z=0. Centroid σ_a = (0 - 2 - 4) / (3 - 0) = -2. 2) Asymptote angles = (2k+1)*180° / 3 = 60°, 180°, 300°.",
  },
  {
    id: "quiz_nyquist_1",
    chapterId: "ch9_nyquist",
    prompt: "45-min Nyquist checkpoint: State the Nyquist stability formula relating Z, P, and encirclements N of -1+j0.",
    keySteps: ["Z = P - N (counter-clockwise) or N_cw = Z - P", "stable iff Z = 0"],
    requiredKeywords: ["z", "p", "0"],
    workedSolution: "Encirclements of -1+j0 in clockwise direction satisfy N_cw = Z - P (or Z = P - N_ccw). Closed-loop system is stable iff Z = 0 (no RHP closed-loop poles).",
  },
];
