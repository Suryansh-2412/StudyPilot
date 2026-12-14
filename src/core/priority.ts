import type { Chapter } from "./types.ts";
import { round } from "./time.ts";

export interface Ranked {
  id: string; name: string; expectedMarks: number; hours: number; marksPerHour: number;
  tier: "must" | "should" | "stretch" | "hedge"; reason: string;
  blockedByGap: boolean; countedAsCovered: boolean; timeboxed: boolean;
  priority?: Chapter["priority"];
}

/**
 * Expected marks come from past papers only when evidence is "past_papers".
 * Rumour or no evidence gets a small hedge value, never a confident one.
 * hours = hours still needed to reach solving-alone level (reduced by self-rating).
 * "Understood with help" without self-test verification cannot be treated as confident/solvable-alone.
 */
export function rankChapters(chapters: Chapter[]): Ranked[] {
  const rows = chapters.map((c): Ranked => {
    let expected: number;
    if (c.expectedMarksIfStudied !== undefined) expected = c.expectedMarksIfStudied;
    else if (c.evidence === "past_papers" && c.pastMarks.length) {
      expected = c.pastMarks.reduce((a, b) => a + b, 0) / c.pastMarks.length;
    } else expected = c.evidence === "rumour" ? 2 : 1; // hedge value, deliberately low

    const effectiveRating = c.understoodWithHelp && !c.solvedAloneVerified ? Math.min(c.selfRating, 1) : c.selfRating;
    const remaining = effectiveRating === 3 ? 0.5 : Math.max(0.5, c.hoursToSolveAlone * (1 - effectiveRating / 4));
    const mph = expected / remaining;
    const tier: Ranked["tier"] =
      c.evidence !== "past_papers" ? "hedge" : mph >= 3 ? "must" : mph >= 1.5 ? "should" : "stretch";
    const blockedByGap = c.status === "missing" || c.status === "unreadable";
    const countedAsCovered = c.status === "studied" && (!c.understoodWithHelp || Boolean(c.solvedAloneVerified));
    const timeboxed = Boolean(c.timeboxMinutes);

    let reason = c.evidence === "past_papers"
      ? `~${round(expected, 1)} marks in past papers, ~${round(remaining, 1)}h to solve alone`
      : c.evidence === "rumour" ? "unsourced rumour only, light skim" : "no evidence either way, light skim";
    if (c.understoodWithHelp && !c.solvedAloneVerified) reason += " (understood with help; solve alone not yet verified)";
    if (blockedByGap) reason += ` (${c.status} material — fill gap first)`;
    if (c.priority) reason += ` (student-set ${c.priority} priority)`;

    return {
      id: c.id, name: c.name, expectedMarks: round(expected, 1), hours: round(remaining, 1),
      marksPerHour: round(mph, 2), tier, reason, blockedByGap, countedAsCovered, timeboxed, priority: c.priority,
    };
  });
  const priorityWeight = (p: Chapter["priority"]) => p === "high" ? 1.2 : p === "low" ? 0.8 : 1;
  return rows.sort((a, b) => (b.marksPerHour * priorityWeight(b.priority)) - (a.marksPerHour * priorityWeight(a.priority)));
}
