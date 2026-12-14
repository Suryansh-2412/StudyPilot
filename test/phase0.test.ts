import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Readable } from "node:stream";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import { StudyPilotAgent } from "../src/agent/runtime.ts";
import { createStudyPilotServer, handleRequest } from "../src/server.ts";

async function call(method: string, url: string, store: { agent: StudyPilotAgent }, rawBody?: string) {
  const req = Readable.from(rawBody ? [rawBody] : []) as unknown as http.IncomingMessage;
  req.method = method;
  req.url = url;
  let status = 200;
  let text = "";
  const res = {
    writeHead(s: number) { status = s; },
    end(chunk?: string) { text = chunk ? String(chunk) : ""; },
  } as unknown as http.ServerResponse;
  await handleRequest(req, res, store);
  return { status, json: text ? JSON.parse(text) : undefined };
}

test("runtime.ts defines loadDbmsPreset exactly once", () => {
  const src = fs.readFileSync(new URL("../src/agent/runtime.ts", import.meta.url), "utf8");
  assert.equal((src.match(/^\s*loadDbmsPreset\(\)/gm) ?? []).length, 1);
});

test("loadDbmsPreset switches to the DBMS fixture", () => {
  const agent = new StudyPilotAgent();
  assert.equal(agent.subjectName, "");
  agent.loadSnehaPreset();
  assert.equal(agent.subjectName, "Control Systems");
  agent.loadDbmsPreset();
  assert.match(agent.subjectName, /database|dbms/i);
  assert.ok(agent.chapters.length > 0);
});

test("malformed JSON body returns 400, not 500", async () => {
  const store = { agent: new StudyPilotAgent() };
  const r = await call("POST", "/api/tutor", store, "{not json");
  assert.equal(r.status, 400);
  assert.match(r.json.error, /invalid json/i);
});

test("/api/load-preset rejects unknown presets and keeps current state", async () => {
  const store = { agent: new StudyPilotAgent() };
  store.agent.loadDbmsPreset();
  const before = store.agent;
  const r = await call("POST", "/api/load-preset", store, JSON.stringify({ preset: "nope" }));
  assert.equal(r.status, 400);
  assert.equal(store.agent, before);
  const ok = await call("POST", "/api/load-preset", store, JSON.stringify({ preset: "sneha" }));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.state.subjectName, "Control Systems");
});

test("/api/reset returns a fresh default agent and snapshot", async () => {
  const store = { agent: new StudyPilotAgent() };
  store.agent.loadDbmsPreset();
  const r = await call("POST", "/api/reset", store);
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.state.subjectName, "");
  assert.equal(r.json.state.subjectId, null);
  assert.deepEqual(r.json.state.ranked, []);
  assert.ok(Array.isArray(r.json.quizzes));
});

test("/api/tutor initializes in guided mode without a Gemini key", async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const store = { agent: new StudyPilotAgent() };
    store.agent.loadDbmsPreset();
    const r = await call("POST", "/api/tutor", store, JSON.stringify({ message: "what should I revise first?", mode: "revision" }));
    assert.equal(r.status, 200);
    assert.equal(r.json.provider, "guided");
    assert.ok(r.json.reply.length > 0);
  } finally {
    if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
  }
});

test("real HTTP server boots, serves UI and /api/state", async () => {
  const server = createStudyPilotServer();
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const html = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /<html/i);
    const st = await fetch(`http://127.0.0.1:${port}/api/state?predict=1`);
    assert.equal(st.status, 200);
    const j = await st.json();
    assert.equal(j.subjectName, "");
    assert.equal(j.subjectId, null);
    assert.deepEqual(j.ranked, []);
    assert.ok(Array.isArray(j.plan));
    assert.ok(j.examReport);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
