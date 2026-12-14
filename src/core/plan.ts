import type { Chapter, PlanBlock, WeekInput } from "./types.ts";
import type { Ranked } from "./priority.ts";
import { overlaps, blockHours, hoursAvailable, round, ms, iso, HOUR, splitIntervalByDay } from "./time.ts";

export interface FitResult { ok: boolean; problems: string[]; totalNetHours: number; availableNetHours: number }

/** Hook: run before any plan is shown. A plan that does not fit is rejected, not shown. */
export function planFits(w: WeekInput, plan: PlanBlock[]): FitResult {
  const problems: string[] = [];
  const frac = w.netFraction ?? 0.83;
  const avail = hoursAvailable(w);
  const perDay = new Map<string, number>();

  for (const p of plan) {
    const startMs = ms(p.start);
    const endMs = ms(p.end);
    if (!(endMs > startMs)) problems.push(`${p.chapterId} has invalid or zero-length interval`);
    if (p.netHours < 0) problems.push(`${p.chapterId} has negative netHours`);
    for (const f of w.fixed) if (overlaps(p, f)) problems.push(`${p.chapterId} overlaps "${f.label}"`);
    for (const s of w.sleep) if (overlaps(p, s)) problems.push(`${p.chapterId} overlaps sleep (${s.label})`);
    if (startMs < ms(w.now) || endMs > ms(w.examStart)) problems.push(`${p.chapterId} outside the available window`);
    if (p.netHours - blockHours(p) * frac > 0.01) problems.push(`${p.chapterId} claims more net hours than its time allows`);

    if (w.maxStudyHoursPerDay !== undefined && endMs > startMs) {
      const spanHours = (endMs - startMs) / HOUR;
      for (const seg of splitIntervalByDay(startMs, endMs)) {
        const share = ((seg.endMs - seg.startMs) / HOUR) / spanHours;
        perDay.set(seg.day, (perDay.get(seg.day) ?? 0) + p.netHours * share);
      }
    }
  }

  if (w.maxStudyHoursPerDay !== undefined) {
    for (const [day, hrs] of perDay.entries()) {
      if (hrs > w.maxStudyHoursPerDay + 0.01) {
        problems.push(`${day} schedules ${round(hrs)}h, exceeding maxStudyHoursPerDay (${w.maxStudyHoursPerDay}h)`);
      }
    }
  }

  for (let i = 0; i < plan.length; i++) for (let j = i + 1; j < plan.length; j++)
    if (overlaps(plan[i], plan[j])) problems.push(`${plan[i].chapterId} overlaps ${plan[j].chapterId}`);
  const total = round(plan.reduce((s, p) => s + p.netHours, 0));
  if (total > avail.netHours + 0.01) problems.push(`plan uses ${total}h but only ${avail.netHours}h are available`);
  return { ok: problems.length === 0, problems, totalNetHours: total, availableNetHours: avail.netHours };
}

/**
 * Replan after lost time. Drops lowest-priority blocks first (list is ordered high to low priority),
 * trims partially if needed, shrinks block end times proportionally, and NEVER touches sleep or fixed blocks.
 * `priorityOrder` is chapter ids from highest to lowest marks per hour; "buffer" is always dropped first.
 */
export function replan(plan: PlanBlock[], lostNetHours: number, priorityOrder: string[]): { plan: PlanBlock[]; dropped: { chapterId: string; hours: number }[] } {
  const rank = (id: string) => id === "buffer" ? Infinity : priorityOrder.indexOf(id) === -1 ? Infinity - 1 : priorityOrder.indexOf(id);
  const out = plan.map(p => ({ ...p }));
  const order = [...out].sort((a, b) => rank(b.chapterId) - rank(a.chapterId)); // lowest priority first
  let remaining = lostNetHours;
  const dropped: { chapterId: string; hours: number }[] = [];
  for (const b of order) {
    if (remaining <= 0) break;
    const prevNet = b.netHours;
    const cut = Math.min(prevNet, remaining);
    b.netHours = round(prevNet - cut);
    if (b.netHours > 0 && prevNet > 0 && cut > 0) {
      const span = ms(b.end) - ms(b.start);
      const rawEnd = ms(b.start) + span * (b.netHours / prevNet);
      const snappedEnd = Math.min(ms(b.end), Math.ceil(rawEnd / 60_000) * 60_000);
      b.end = iso(snappedEnd);
    }
    remaining = round(remaining - cut);
    dropped.push({ chapterId: b.chapterId, hours: round(cut) });
  }
  return { plan: out.filter(p => p.netHours > 0), dropped };
}

export interface BuildPlanOptions {
  chapters?: Chapter[];
  bufferHours?: number;
  noNewMaterialAfter?: string;
}

/**
 * Build a validated schedule from WeekInput and ranked chapters.
 * Respects fixed blocks, sleep, per-day study caps, timeboxes, buffer reserve,
 * and no-new-material cutoff (only recall/buffer scheduled after cutoff).
 */
export function buildPlan(w: WeekInput, ranked: Ranked[], opts: BuildPlanOptions = {}): { plan: PlanBlock[]; fit: FitResult; notes: string[] } {
  const frac = w.netFraction ?? 0.83;
  const avail = hoursAvailable(w);
  const chapterById = new Map((opts.chapters ?? []).map(c => [c.id, c]));
  const cutoffMs = opts.noNewMaterialAfter ? ms(opts.noNewMaterialAfter) : Infinity;

  const tasks: {
    chapterId: string;
    needed: number;
    kind: PlanBlock["kind"];
    allowAfterCutoff: boolean;
    checkpointMinutes?: number;
    elapsedGrossMinutes: number;
    checkpointEmitted: boolean;
    note?: string;
  }[] = [];
  for (const r of ranked) {
    const ch = chapterById.get(r.id);
    const isRecallOnly = ch?.status === "studied" && (!ch.understoodWithHelp || Boolean(ch.solvedAloneVerified));
    const isHedge = r.tier === "hedge";
    const timeboxHrs = ch?.timeboxMinutes ? round(ch.timeboxMinutes / 60) : undefined;
    const alloc = isHedge ? Math.min(r.hours, 1.0) : timeboxHrs ? Math.min(r.hours, timeboxHrs) : r.hours;
    const kind: PlanBlock["kind"] = isRecallOnly ? "recall" : isHedge ? "skim" : ch?.timeboxMinutes ? "timebox" : "study";
    tasks.push({
      chapterId: r.id,
      needed: Math.max(0.25, alloc),
      kind,
      allowAfterCutoff: isRecallOnly,
      checkpointMinutes: ch?.checkpointMinutes,
      elapsedGrossMinutes: 0,
      checkpointEmitted: false,
      note: r.reason,
    });
  }

  const bufferHours = opts.bufferHours ?? 1.5;
  if (bufferHours > 0) {
    tasks.push({
      chapterId: "buffer",
      needed: bufferHours,
      kind: "buffer",
      allowAfterCutoff: true,
      elapsedGrossMinutes: 0,
      checkpointEmitted: false,
      note: "Reserve for slips and replans",
    });
  }

  // Split intervals into day segments so per-day caps are respected cleanly.
  const slots: { startMs: number; endMs: number; day: string }[] = [];
  for (const iv of avail.intervals) {
    for (const seg of splitIntervalByDay(ms(iv.start), ms(iv.end))) {
      // Split at cutoff if cutoff falls inside segment
      if (cutoffMs > seg.startMs && cutoffMs < seg.endMs) {
        slots.push({ startMs: seg.startMs, endMs: cutoffMs, day: seg.day });
        slots.push({ startMs: cutoffMs, endMs: seg.endMs, day: seg.day });
      } else {
        slots.push(seg);
      }
    }
  }

  const dayUsed = new Map<string, number>();
  const plan: PlanBlock[] = [];
  const notes: string[] = [];

  for (const slot of slots) {
    let cursor = slot.startMs;
    const afterCutoff = cursor >= cutoffMs;
    while (cursor < slot.endMs - 60_000) {
      const capLeft = w.maxStudyHoursPerDay !== undefined
        ? Math.max(0, w.maxStudyHoursPerDay - (dayUsed.get(slot.day) ?? 0))
        : Infinity;
      const slotNetLeft = ((slot.endMs - cursor) / HOUR) * frac;
      const usableNet = Math.min(capLeft, slotNetLeft);
      if (usableNet < 0.25) break;

      const task = tasks.find(t => t.needed >= 0.2 && (!afterCutoff || t.allowAfterCutoff));
      if (!task) {
        if (afterCutoff) {
          // Use remaining post-cutoff time for final recall review of top studied/must chapter if any.
          const review = ranked.find(r => r.tier === "must");
          if (review && usableNet >= 0.5) {
            const allocNet = round(Math.min(usableNet, 1.5));
            const rawEndMs = Math.min(slot.endMs, cursor + Math.round((allocNet / frac) * HOUR));
            const endMs = Math.floor(rawEndMs / 60_000) * 60_000;
            const actualNet = Math.floor((((endMs - cursor) / HOUR) * frac) * 100) / 100;
            if (actualNet >= 0.25) {
              plan.push({
                start: iso(cursor), end: iso(endMs), chapterId: review.id,
                netHours: actualNet, kind: "recall",
                note: "No new topics after cutoff: formula recall & one-page sheet only",
              });
              dayUsed.set(slot.day, (dayUsed.get(slot.day) ?? 0) + actualNet);
              cursor = endMs;
            }
          }
        }
        break;
      }

      const allocNet = round(Math.min(task.needed, usableNet));
      if (allocNet < 0.2) break;
      const grossNeedMs = Math.min(slot.endMs - cursor, Math.round((allocNet / frac) * HOUR));
      const endMs = Math.floor((cursor + grossNeedMs) / 60_000) * 60_000;
      const actualNet = Math.floor((((endMs - cursor) / HOUR) * frac) * 100) / 100;
      if (actualNet < 0.15) break;
      const grossMinutes = (endMs - cursor) / 60_000;
      let checkpointAt: string | undefined;
      if (task.checkpointMinutes && !task.checkpointEmitted) {
        const remainingToCheckpoint = task.checkpointMinutes - task.elapsedGrossMinutes;
        if (grossMinutes >= remainingToCheckpoint) {
          checkpointAt = iso(cursor + Math.max(0, remainingToCheckpoint) * 60_000);
          task.checkpointEmitted = true;
        }
      }
      task.elapsedGrossMinutes += grossMinutes;

      plan.push({
        start: iso(cursor), end: iso(endMs), chapterId: task.chapterId,
        netHours: actualNet, kind: task.kind,
        ...(checkpointAt ? { checkpointAt } : {}),
        ...(task.note ? { note: task.note } : {}),
      });
      task.needed = round(task.needed - actualNet);
      dayUsed.set(slot.day, (dayUsed.get(slot.day) ?? 0) + actualNet);
      cursor = endMs;
    }
  }

  const unscheduled = tasks.filter(t => t.needed > 0.2);
  if (unscheduled.length) {
    notes.push(`Deferred due to time budget: ${unscheduled.map(t => `${t.chapterId} (${t.needed}h)`).join(", ")}`);
  }

  const fit = planFits(w, plan);
  return { plan: fit.ok ? plan : [], fit, notes };
}
