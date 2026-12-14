import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSubjectConfig, chaptersFromSubjectConfig } from "../src/core/subject.ts";
import { StudyPilotAgent } from "../src/agent/runtime.ts";
import { createStudyPilotServer } from "../src/server.ts";
import type http from "node:http";
import type { AddressInfo } from "node:net";

const computerNetworks = {
  id: "computer-networks", name: "Computer Networks", courseCode: "CSE-302",
  totalMarks: 100, passingMarks: 40,
  units: [
    { id: "cn-u1", name: "Network Fundamentals", chapters: [
      { id: "osi", name: "OSI and TCP/IP Models", description: "Layered network architectures", expectedMarks: 10, estimatedStudyHours: 2, priority: "high" as const },
      { id: "physical", name: "Physical Layer", expectedMarks: 8, estimatedStudyHours: 1.5 },
    ] },
    { id: "cn-u2", name: "Data Link Layer", chapters: [
      { id: "mac", name: "MAC and Channel Access", topics: [{ id: "aloha", name: "Pure and Slotted ALOHA", expectedMarks: 6, estimatedStudyHours: 1 }, { id: "arq", name: "ARQ Protocols", estimatedStudyHours: 2 }] },
    ] },
  ],
};

async function request(base: string, method: string, route: string, body?: unknown) {
  const res = await fetch(base + route, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() as any };
}

test("SubjectConfig validates required structure and accepts optional metadata", () => {
  assert.doesNotThrow(() => validateSubjectConfig(computerNetworks));
  const minimal = { id: "x", name: "X", units: [] };
  assert.doesNotThrow(() => validateSubjectConfig(minimal));
  assert.throws(() => validateSubjectConfig({ id: "", name: "X", units: [] }), /ID/);
  assert.throws(() => validateSubjectConfig({ id: "x", name: "X", units: [{ id: "u", name: "U", chapters: [{ id: "", name: "" }] }] }), /Chapter/);
  assert.throws(() => validateSubjectConfig({ ...computerNetworks, passingMarks: 101 }), /cannot exceed/);
});

test("SubjectConfig supports multiple unit/topic structures and planner chapters", () => {
  const chapters = chaptersFromSubjectConfig(computerNetworks);
  assert.deepEqual(chapters.map(c => c.id), ["osi", "physical", "aloha", "arq"]);
  assert.equal(chapters[2].unitId, "cn-u2");
  assert.equal(chapters[2].hoursToSolveAlone, 1);
});

test("empty agent has no active subject and no syllabus data", () => {
  const agent = new StudyPilotAgent();
  const snap = agent.snapshot();
  assert.equal(snap.subjectId, null);
  assert.equal(snap.subjectName, "");
  assert.equal(snap.subjectConfig, null);
  assert.equal(snap.ranked.length, 0);
  assert.equal(snap.plan.length, 0);
  assert.deepEqual(snap.ocrLines, []);
});

test("Computer Networks works through subject config, planner and active Exam Intelligence", () => {
  const agent = new StudyPilotAgent();
  agent.configureFromSubjectConfig(computerNetworks);
  const snap = agent.snapshot();
  assert.equal(snap.subjectName, "Computer Networks");
  assert.equal(snap.subjectId, "computer-networks");
  assert.equal(snap.ranked.length, 4);
  assert.ok(snap.plan.length > 0);
  assert.equal(snap.examReport.gate.outcome, "C_INSUFFICIENT");
  assert.equal(snap.examReport.predictedPaper, undefined);
  agent.addStudyNotes("Computer Networks OSI reference model and TCP/IP layer notes.");
  agent.addPyqText("Q1 (5m): Explain OSI and TCP/IP models and their layers.", { defaultYear: 2024, docName: "CN_2024.pdf" });
  assert.equal(agent.questions.length, 1);
  assert.ok(agent.quizzes.length > 0);
  assert.ok(agent.quizzes.every(q => agent.chapters.some(c => c.id === q.chapterId)));
  const quiz = agent.quizzes[0];
  const before = agent.chapters.find(c => c.id === quiz.chapterId)!.selfRating;
  agent.submitQuiz(quiz.id, quiz.requiredKeywords.join(" "));
  const after = agent.chapters.find(c => c.id === quiz.chapterId)!.selfRating;
  assert.ok(after >= before);
  assert.match(agent.studyNotes, /Computer Networks/);
});

test("HTTP subject create, update, switching, delete and no leakage across DBMS/Control Systems/Computer Networks", async () => {
  const server = createStudyPilotServer();
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const empty = await request(base, "GET", "/api/state");
    assert.equal(empty.data.subjectId, null);

    const dbms = await request(base, "POST", "/api/load-preset", { preset: "dbms" });
    assert.match(dbms.data.state.subjectName, /DBMS|Database/i);
    assert.equal(dbms.data.state.subjectConfig.units.length, 5);
    const dbmsId = dbms.data.state.subjectId;
    const dbmsRegistry = await request(base, "GET", "/api/subjects");
    assert.ok(dbmsRegistry.data.subjects.some((x: any) => x.id === dbmsId && x.name === dbms.data.state.subjectName));
    assert.equal(dbmsRegistry.data.activeSubjectId, dbmsId);

    const cs = await request(base, "POST", "/api/load-preset", { preset: "sneha" });
    assert.equal(cs.data.state.subjectName, "Control Systems");
    assert.ok(Array.isArray(cs.data.state.subjectConfig.units));
    const csId = cs.data.state.subjectId;
    const presetRegistry = await request(base, "GET", "/api/subjects");
    assert.ok(presetRegistry.data.subjects.some((x: any) => x.id === dbmsId));
    assert.ok(presetRegistry.data.subjects.some((x: any) => x.id === csId));
    assert.equal(presetRegistry.data.activeSubjectId, csId);

    const created = await request(base, "POST", "/api/subjects", { subject: computerNetworks });
    assert.equal(created.status, 200);
    assert.equal(created.data.state.subjectName, "Computer Networks");
    assert.equal(created.data.state.ranked.length, 4);
    const duplicateByName = await request(base, "POST", "/api/subjects", { subject: { ...computerNetworks, id: "computer-networks-copy", name: "  computer   networks  " } });
    assert.equal(duplicateByName.status, 409);
    assert.match(duplicateByName.data.error, /already exists/i);
    const cnId = created.data.state.subjectId;
    const createdRegistry = await request(base, "GET", "/api/subjects");
    assert.deepEqual(new Set(createdRegistry.data.subjects.map((x: any) => x.id)), new Set([dbmsId, csId, cnId]));
    assert.equal(createdRegistry.data.activeSubjectId, cnId);
    const duplicateSetup = await request(base, "POST", "/api/setup", { subjectName: "COMPUTER NETWORKS" });
    assert.equal(duplicateSetup.status, 409);
    assert.match(duplicateSetup.data.error, /already exists/i);

    const changed = structuredClone(computerNetworks);
    changed.units[0].chapters[0].name = "OSI Reference Model";
    changed.units[0].chapters[1].topics = [{ id: "wired-media", name: "Guided Transmission Media", estimatedStudyHours: 1 }];
    changed.units.push({ id: "cn-u3", name: "Network Layer", chapters: [{ id: "routing", name: "Routing Algorithms" }] });
    const updated = await request(base, "PUT", "/api/subjects", { subject: changed });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.state.ranked.find((x: any) => x.id === "osi").name, "OSI Reference Model");
    assert.ok(updated.data.state.ranked.some((x: any) => x.id === "wired-media"));
    assert.ok(updated.data.state.ranked.some((x: any) => x.id === "routing"));

    changed.units = changed.units.filter(u => u.id !== "cn-u3");
    changed.units[0].chapters[1].topics = [];
    const removed = await request(base, "PUT", "/api/subjects", { subject: changed });
    assert.equal(removed.status, 200);
    assert.ok(!removed.data.state.ranked.some((x: any) => ["wired-media", "routing"].includes(x.id)));
    assert.ok(removed.data.state.ranked.some((x: any) => x.id === "physical"));

    const switchedDbms = await request(base, "POST", "/api/subjects/select", { id: dbmsId });
    assert.match(switchedDbms.data.state.subjectName, /DBMS|Database/i);
    assert.ok(switchedDbms.data.state.ranked.some((x: any) => /SQL/i.test(x.name)));
    assert.ok(!switchedDbms.data.state.ranked.some((x: any) => /OSI Reference Model/.test(x.name)));

    const switchedCs = await request(base, "POST", "/api/subjects/select", { id: csId });
    assert.equal(switchedCs.data.state.subjectName, "Control Systems");
    assert.ok(switchedCs.data.state.ranked.some((x: any) => /Bode/i.test(x.name)));
    assert.ok(!switchedCs.data.state.ranked.some((x: any) => /SQL|OSI Reference Model/i.test(x.name)));

    const switchedCn = await request(base, "POST", "/api/subjects/select", { id: cnId });
    assert.equal(switchedCn.data.state.subjectName, "Computer Networks");
    assert.ok(switchedCn.data.state.ranked.some((x: any) => /ALOHA/i.test(x.name)));
    await request(base, "POST", "/api/upload-notes", { notesText: "ALOHA_TEST_MARKER: Computer Networks uses random access protocols." });
    const cnTutor = await request(base, "POST", "/api/tutor", { message: "Explain ALOHA" });
    assert.match(cnTutor.data.reply, /ALOHA_TEST_MARKER/);

    const dbmsAgain = await request(base, "POST", "/api/subjects/select", { id: dbmsId });
    assert.match(dbmsAgain.data.state.subjectName, /DBMS|Database/i);
    const dbmsTutor = await request(base, "POST", "/api/tutor", { message: "Explain ALOHA" });
    assert.doesNotMatch(dbmsTutor.data.reply, /ALOHA_TEST_MARKER/);

    const cleared = await request(base, "POST", "/api/subjects/clear-active", {});
    assert.equal(cleared.data.state.subjectId, null);
    const selectedAgain = await request(base, "POST", "/api/subjects/select", { id: cnId });
    assert.equal(selectedAgain.data.state.subjectName, "Computer Networks");

    const deleted = await request(base, "DELETE", `/api/subjects?id=${encodeURIComponent(cnId)}`);
    assert.equal(deleted.status, 200);
    assert.equal(deleted.data.state.subjectId, null);
    const list = await request(base, "GET", "/api/subjects");
    assert.equal(list.data.subjects.some((x: any) => x.id === cnId), false);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
