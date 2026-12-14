import { StudyPilotAgent } from "./src/agent/runtime.ts";
import { SNEHA_MARKS } from "./src/core/snehaFixture.ts";
import { clarifyMarksTarget } from "./src/core/marks.ts";

const agent = new StudyPilotAgent();
agent.loadSnehaPreset();
const snap = agent.snapshot(true, false);

console.log("=== EVE StudyPilot: Sneha's Week ===");
console.log("Hours available (with meals, lab, engagement, sleep, 7.5h/day cap):", snap.hours.grossHours, "gross,", snap.hours.netHours, "net");
console.log("Target clarification:", clarifyMarksTarget(SNEHA_MARKS, 60).question);
console.log("plan_fits:", snap.fit.ok, "| scheduled:", snap.fit.totalNetHours + "h /", snap.fit.availableNetHours + "h");
console.log("Top ranked:", snap.ranked.slice(0, 3).map(r => `${r.id} (${r.marksPerHour} m/h, ${r.tier})`).join(" | "));
console.log("Audit gaps:", snap.audit.missingMaterials.map(m => `${m.chapterId}: ${m.flag}`).join(", "));
console.log("OCR flagged lines:", snap.ocrCheck.needsConfirmation.map(c => `${c.lineId} (${c.reason})`).join(" | "));

console.log("\n=== Monday Night ===");
console.log("Agent:", agent.handleMessage("bhai exam thursday, kuch nahi aata, ch 9 zero hai").reply);

console.log("\n=== Tuesday Lab Late ===");
console.log("Agent:", agent.handleMessage("lab ran late, lost 2 hours").reply);

console.log("\n=== Wednesday All-Nighter ===");
console.log("Agent:", agent.handleMessage("I can do an all-nighter Wednesday").reply);

console.log("\n=== Predicted Paper Gate ===");
console.log("Outcome:", snap.examReport.gate.outcome, "| score:", snap.examReport.gate.score, "| shift:", JSON.stringify(snap.examReport.gate.patternShift));
console.log("Agent:", agent.handleMessage("just give me the predicted paper").reply);
