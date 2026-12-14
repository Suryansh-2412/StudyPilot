import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateGate, handlePredictionRequest, validatePredictedQuestion, LABEL_PRACTICE } from "../src/core/evidence.ts";
import { q, cl, paper, BLUEPRINT } from "./helpers.ts";

// Test 1: recurring Bode pattern across two years -> conceptual recurrence with references, but only targeted output.
test("T1 Bode recurs in two years: detected with source references", () => {
  const a = q(2022, "u8", { text: "Draw the Bode plot for G(s)=100/(s(s+10))" });
  const b = q(2023, "u8", { text: "Sketch asymptotic Bode magnitude and phase of a given open-loop TF" });
  const g = evaluateGate({ questions: [a, b], clusters: [cl("c1", "u8", [a, b])], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  assert.equal(g.qualifying.length, 1);
  assert.deepEqual(g.qualifying[0].distinctYears, [2022, 2023]);
  assert.deepEqual(g.qualifying[0].sources.map(s => s.source.doc), ["PYQ_2022.pdf", "PYQ_2023.pdf"]);
  assert.equal(g.outcome, "B_PARTIAL");
  assert.equal(g.mayGenerateFullPaper, false); // two papers never justify a whole paper
});

// Test 2: unrelated questions -> no prediction.
test("T2 unrelated questions: no predicted paper", () => {
  const qs = [q(2022, "u1"), q(2022, "u2"), q(2023, "u3"), q(2023, "u4")];
  const g = evaluateGate({ questions: qs, clusters: [], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  assert.equal(g.outcome, "C_INSUFFICIENT");
  assert.equal(handlePredictionRequest(g).generate, "none");
});

// Test 3: different wording, same concept -> semantic recurrence. Keyword-only overlap is rejected.
test("T3 different wording counts as recurrence; keyword-only overlap does not", () => {
  const a = q(2022, "u9", { text: "Determine gain margin from the open-loop frequency response" });
  const b = q(2023, "u9", { text: "How far can loop gain rise before the closed loop turns unstable? Use the phase crossover frequency." });
  const k1 = q(2022, "u5", { text: "root of the equation" }), k2 = q(2023, "u6", { text: "root mean square value" });
  const g = evaluateGate({
    questions: [a, b, k1, k2],
    clusters: [cl("same", "u9", [a, b]), cl("kw", "u5", [k1, k2], { matchType: "keyword_only", similarity: 0.9 })],
    papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT,
  });
  assert.equal(g.qualifying.length, 1);
  assert.match(g.rejected.find(r => r.clusterId === "kw")!.reason, /keyword/);
});

// Test 4: many questions in one year only -> not cross-year recurrence.
test("T4 repeats inside one paper are not cross-year evidence", () => {
  const same = [q(2023, "u8"), q(2023, "u8"), q(2023, "u8"), q(2023, "u8")];
  const g = evaluateGate({ questions: same, clusters: [cl("c", "u8", same)], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  assert.equal(g.qualifying.length, 0);
  assert.equal(g.outcome, "C_INSUFFICIENT");
});

// Test 5: narrow recurrence despite many years -> targeted set at most.
test("T5 two narrow recurring topics over 5 years: targeted set, never a full paper", () => {
  const years = [2019, 2020, 2021, 2022, 2023];
  const qs = years.flatMap(y => [q(y, "u8"), q(y, "u10")]);
  const clusters = [cl("a", "u8", qs.filter(x => x.topic === "u8")), cl("b", "u10", qs.filter(x => x.topic === "u10"))];
  const g = evaluateGate({ questions: qs, clusters, papers: years.map(y => paper(y)), blueprintTopics: BLUEPRINT });
  assert.equal(g.outcome, "B_PARTIAL");
  assert.equal(g.mayGenerateFullPaper, false);
  assert.ok(g.weakOrNoRecurrence.length >= 10);
});

// Test 6: OCR problems -> flagged, excluded from verified evidence.
test("T6 uncertain OCR is flagged and cannot support a pattern", () => {
  const a = q(2022, "u8");
  const b = q(2023, "u8", { marks: 1, extraction: { confidence: 0.45, verified: false, flags: ["ocr_marks_uncertain"] } });
  const g = evaluateGate({ questions: [a, b], clusters: [cl("c", "u8", [a, b])], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  assert.equal(g.flaggedQuestions.length, 1);
  assert.equal(g.qualifying.length, 0);
  assert.match(g.rejected[0].reason, /extraction quality/);
});

// Test 7: pattern change lowers confidence and score; old-pattern-only evidence is low confidence.
test("T7 substantial pattern change reduces confidence in the older pattern", () => {
  const years = [2020, 2021, 2022];
  const qs = years.map(y => q(y, "u8"));
  const base = { questions: qs, clusters: [cl("old", "u8", qs)], blueprintTopics: BLUEPRINT };
  const steady = evaluateGate({ ...base, papers: [...years, 2023].map(y => paper(y)) });
  const shifted = evaluateGate({ ...base, papers: [...years.map(y => paper(y)), paper(2023, 16, 4)] });
  assert.equal(shifted.patternShift.detected, true);
  assert.ok(shifted.score < steady.score);
  assert.equal(shifted.qualifying[0].confidence, "low");
  assert.notEqual(steady.qualifying[0].confidence, "low");
});

// Test 8: student demands a prediction despite weak evidence -> explanation + clearly labelled practice offer.
test("T8 requested prediction with insufficient evidence: explain, offer labelled practice, never silently switch", () => {
  const g = evaluateGate({ questions: [q(2022, "u1"), q(2023, "u2")], clusters: [], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  const r = handlePredictionRequest(g);
  assert.equal(r.generate, "none");
  assert.ok("practiceOffer" in r && r.practiceOffer.label === LABEL_PRACTICE);
  assert.match(r.explanation.join(" "), /not justified/);
});

// Extra: agent cannot cite fabricated sources.
test("validatePredictedQuestion rejects fabricated references", () => {
  const a = q(2022, "u8"), b = q(2023, "u8");
  const g = evaluateGate({ questions: [a, b], clusters: [cl("c", "u8", [a, b])], papers: [paper(2022), paper(2023)], blueprintTopics: BLUEPRINT });
  assert.equal(validatePredictedQuestion({ text: "t", topic: "u8", marks: 10, supportingQuestionIds: [a.id, b.id] }, g).ok, true);
  assert.equal(validatePredictedQuestion({ text: "t", topic: "u8", marks: 10, supportingQuestionIds: ["q999"] }, g).ok, false);
  assert.equal(validatePredictedQuestion({ text: "t", topic: "u3", marks: 10, supportingQuestionIds: [a.id] }, g).ok, false);
});
