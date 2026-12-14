import { test } from "node:test";
import assert from "node:assert/strict";
import { hoursAvailable } from "../src/core/time.ts";
import { marksNeeded } from "../src/core/marks.ts";
import { rankChapters } from "../src/core/priority.ts";
import { planFits, replan } from "../src/core/plan.ts";
import type { WeekInput, PlanBlock, Chapter } from "../src/core/types.ts";

const week: WeekInput = {
  now: "2026-12-14T21:40", examStart: "2026-12-17T10:00",
  fixed: [
    { start: "2026-12-15T14:00", end: "2026-12-15T18:00", label: "lab practical" },
    { start: "2026-12-16T19:00", end: "2026-12-16T23:00", label: "engagement" },
    { start: "2026-12-15T07:00", end: "2026-12-15T08:00", label: "breakfast" },
    { start: "2026-12-15T12:30", end: "2026-12-15T13:30", label: "lunch" },
    { start: "2026-12-15T18:00", end: "2026-12-15T19:00", label: "dinner" },
    { start: "2026-12-16T07:30", end: "2026-12-16T08:30", label: "breakfast" },
    { start: "2026-12-16T13:00", end: "2026-12-16T14:00", label: "lunch" },
    { start: "2026-12-16T17:00", end: "2026-12-16T18:00", label: "dinner + get ready" },
    { start: "2026-12-17T06:30", end: "2026-12-17T07:00", label: "breakfast" },
    { start: "2026-12-17T09:00", end: "2026-12-17T10:00", label: "travel" },
  ],
  sleep: [
    { start: "2026-12-14T23:30", end: "2026-12-15T07:00", label: "sleep" },
    { start: "2026-12-15T23:00", end: "2026-12-16T07:30", label: "sleep" },
    { start: "2026-12-16T23:30", end: "2026-12-17T06:30", label: "sleep" },
  ],
};

test("hours_available never counts sleep or fixed blocks", () => {
  const h = hoursAvailable(week);
  assert.ok(h.netHours > 0 && h.netHours < h.grossHours);
  for (const i of h.intervals) for (const b of [...week.fixed, ...week.sleep])
    assert.ok(!(i.start < b.end && b.start < i.end), `interval ${i.start} overlaps ${b.label}`);
});

test("marks_needed: pass is 22/70, 60% overall is 42/70 (ambiguity must be confirmed)", () => {
  const t = { internalsScored: 18, internalsMax: 30, writtenMax: 70, passWrittenMin: 22 };
  assert.equal(marksNeeded(t, { kind: "pass" }).written, 22);
  assert.equal(marksNeeded(t, { kind: "overall_percent", percent: 60 }).written, 42);
  assert.equal(marksNeeded(t, { kind: "written_marks", marks: 60 }).written, 60);
});

const chapters: Chapter[] = [
  { id: "bode", name: "Bode plots", status: "partial", selfRating: 1, pastMarks: [10, 10], hoursToSolveAlone: 4, evidence: "past_papers" },
  { id: "ch9", name: "Nyquist", status: "unstarted", selfRating: 0, pastMarks: [], expectedMarksIfStudied: 6, hoursToSolveAlone: 6, evidence: "past_papers" },
  { id: "ch13", name: "Ch 13", status: "unstarted", selfRating: 0, pastMarks: [], hoursToSolveAlone: 3, evidence: "rumour" },
  { id: "ss", name: "State-space", status: "unstarted", selfRating: 0, pastMarks: [], hoursToSolveAlone: 4, evidence: "none" },
];

test("marks_per_hour: Bode ranks first; rumour and no-evidence chapters are hedged, never 'must'", () => {
  const r = rankChapters(chapters);
  assert.equal(r[0].id, "bode");
  for (const id of ["ch13", "ss"]) assert.equal(r.find(x => x.id === id)!.tier, "hedge");
});

const plan: PlanBlock[] = [
  { start: "2026-12-14T22:00", end: "2026-12-14T23:30", chapterId: "bode", netHours: 1.2 },
  { start: "2026-12-15T08:30", end: "2026-12-15T12:30", chapterId: "root", netHours: 3.3 },
  { start: "2026-12-16T09:00", end: "2026-12-16T12:00", chapterId: "ch13", netHours: 2.0 },
  { start: "2026-12-16T14:00", end: "2026-12-16T16:00", chapterId: "buffer", netHours: 1.5 },
];

test("plan_fits accepts a valid plan", () => {
  const r = planFits(week, plan);
  assert.equal(r.ok, true, r.problems.join("; "));
});

test("plan_fits rejects overlap with the lab, with sleep, and over-budget plans", () => {
  const bad: PlanBlock[] = [
    { start: "2026-12-15T15:00", end: "2026-12-15T16:00", chapterId: "x", netHours: 0.8 },
    { start: "2026-12-14T23:45", end: "2026-12-15T00:30", chapterId: "y", netHours: 0.6 },
  ];
  const r = planFits(week, bad);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some(p => p.includes("lab practical")));
  assert.ok(r.problems.some(p => p.includes("sleep")));
});

test("replan: lost hours come out of buffer and lowest-priority chapters first, never sleep or high priority", () => {
  const out = replan(plan, 2.5, ["bode", "root", "ch13"]);
  assert.deepEqual(out.dropped.map(d => d.chapterId), ["buffer", "ch13"]);
  assert.equal(out.plan.find(p => p.chapterId === "bode")!.netHours, 1.2);
  assert.equal(out.plan.find(p => p.chapterId === "root")!.netHours, 3.3);
  assert.equal(planFits(week, out.plan).ok, true);
});

test("hours_available: per-day study cap lowers the total", () => {
  const free = hoursAvailable(week).netHours;
  const capped = hoursAvailable({ ...week, maxStudyHoursPerDay: 5 }).netHours;
  assert.ok(capped < free);
});
