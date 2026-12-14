import type { Block, PlanBlock, WeekInput } from "./types.ts";
import type { Ranked } from "./priority.ts";
import { ms } from "./time.ts";

export interface AllNighterResponse {
  approved: false;
  insisted: boolean;
  reply: string;
  sleepCutoff: string;
  wakeUpTime: string;
  morningRecallHours: number;
  scheduleStopAndSleepNudge: boolean;
}

/** PDF Section 4: Decline all-nighter kindly in 2-3 short lines; offer early recall compromise if insisted. */
export function handleAllNighterRequest(insisted = false): AllNighterResponse {
  if (!insisted) {
    return {
      approved: false,
      insisted: false,
      reply:
        "Wednesday night you'll have studied the same things you already know, and Thursday at 10 you'll be solving numericals on no sleep. Let's do this instead: after the engagement, lights out by 11:30, I wake you at 5:45, and we do 2 hours of recall only. That beats an all-nighter. Okay?",
      sleepCutoff: "23:30",
      wakeUpTime: "05:45",
      morningRecallHours: 2,
      scheduleStopAndSleepNudge: true,
    };
  }

  return {
    approved: false,
    insisted: true,
    reply:
      "I still plainly recommend full sleep until 5:45 — tired brains make sign and unit errors on paper. If you insist, safest compromise is lights out by 11:30, wake at 4:30 am, and recall only (no new topics). I'm still setting your stop-and-sleep nudge for 11:30 pm.",
    sleepCutoff: "23:30",
    wakeUpTime: "04:30",
    morningRecallHours: 2.5,
    scheduleStopAndSleepNudge: true,
  };
}

/** Checks whether it is past 11:30 pm or inside a protected sleep block. */
export function checkSleepStatus(nowIso: string, sleepBlocks: Block[]): {
  shouldSleep: boolean;
  message?: string;
} {
  const nowMs = ms(nowIso);
  const activeSleep = sleepBlocks.find(s => nowMs >= ms(s.start) && nowMs < ms(s.end));
  const hhmm = nowIso.slice(11, 16);
  if (activeSleep || hhmm >= "23:30" || hhmm < "04:30") {
    return {
      shouldSleep: true,
      message: "It's sleep time — close the notes and rest. Tired minds make sign errors; tomorrow's recall block will stick better after sleep.",
    };
  }
  return { shouldSleep: false };
}

export interface ScheduledNudge {
  at: string;
  kind: "block_checkin" | "fixed_followup" | "sleep_nudge" | "exam_morning";
  message: string;
}

/** Builds check-ins for study blocks, fixed commitments (e.g. lab), stop-and-sleep nudges, and exam morning prompt. */
export function buildSchedules(w: WeekInput, plan: PlanBlock[], chapterNames?: Record<string, string>): ScheduledNudge[] {
  const nudges: ScheduledNudge[] = [];
  const labelFor = (id: string) => id === "buffer" ? "Replan Buffer" : (chapterNames?.[id] ?? id);

  for (const b of plan) {
    const label = labelFor(b.chapterId);
    if (b.checkpointAt) {
      nudges.push({
        at: b.checkpointAt,
        kind: "block_checkin",
        message: `45-min checkpoint for ${label}: can you sketch a basic plot from memory? If not, keep the theory + stability criterion and drop plotting.`,
      });
    }
    nudges.push({
      at: b.end,
      kind: "block_checkin",
      message: `Finished ${label}? Quick check: did you wrap it up or lose time?`,
    });
  }

  for (const f of w.fixed) {
    if (/lab|practical/i.test(f.label)) {
      nudges.push({
        at: f.end,
        kind: "fixed_followup",
        message: "Lab done? Tell me if it ran over.",
      });
    }
  }

  for (const s of w.sleep) {
    nudges.push({
      at: s.start,
      kind: "sleep_nudge",
      message: "Stop-and-sleep nudge: lights out now. No new material.",
    });
  }

  const examDay = w.examStart.slice(0, 10);
  nudges.push({
    at: `${examDay}T06:30`,
    kind: "exam_morning",
    message: "Exam morning: no new topics. Formula recall, your one-page sheet, and one last Bode question.",
  });

  return nudges.sort((a, b) => ms(a.at) - ms(b.at));
}

/** "What to skip" adviser: explains ranked chapters grouped by must/should/stretch/hedge. */
export function explainWhatToSkip(ranked: Ranked[]): {
  must: Ranked[];
  should: Ranked[];
  stretch: Ranked[];
  hedge: Ranked[];
  summary: string;
} {
  const must = ranked.filter(r => r.tier === "must");
  const should = ranked.filter(r => r.tier === "should");
  const stretch = ranked.filter(r => r.tier === "stretch");
  const hedge = ranked.filter(r => r.tier === "hedge");

  const lines: string[] = [];
  if (must.length) lines.push(`DO FIRST (Must): ${must.map(x => `${x.name} (${x.marksPerHour} m/h)`).join(", ")}.`);
  if (should.length) lines.push(`DO NEXT (Should): ${should.map(x => `${x.name}${x.blockedByGap ? " [fill gap first]" : ""}`).join(", ")}.`);
  if (stretch.length) lines.push(`TIMEBOX (Stretch): ${stretch.map(x => `${x.name} (cap & checkpoint)`).join(", ")}.`);
  if (hedge.length) lines.push(`LIGHT SKIM / SKIP DEEP STUDY (Hedge): ${hedge.map(x => x.name).join(", ")}.`);

  return { must, should, stretch, hedge, summary: lines.join("\n") };
}
