import type { Block, WeekInput } from "./types.ts";

// All times are treated as one local timezone, written without offset ("2026-12-14T21:40"). Parsed as UTC-naive so results do not depend on the host timezone.
export const ms = (s: string) => new Date(s.length === 16 ? s + ":00Z" : s).getTime();
export const iso = (t: number) => new Date(t).toISOString().slice(0, 16);
export const HOUR = 3_600_000;

/** Split an interval [startMs, endMs] at UTC calendar midnight boundaries. */
export function splitIntervalByDay(startMs: number, endMs: number): { day: string; startMs: number; endMs: number }[] {
  const out: { day: string; startMs: number; endMs: number }[] = [];
  let cur = startMs;
  while (cur < endMs) {
    const day = iso(cur).slice(0, 10);
    const nextMidnight = ms(`${day}T00:00`) + 24 * HOUR;
    const segEnd = Math.min(endMs, nextMidnight);
    out.push({ day, startMs: cur, endMs: segEnd });
    cur = segEnd;
  }
  return out;
}

/** Merge overlapping intervals. */
function merge(iv: [number, number][]): [number, number][] {
  const s = [...iv].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const x of s) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
    else out.push([x[0], x[1]]);
  }
  return out;
}

/** Free intervals between now and exam start, minus fixed commitments and sleep. */
export function freeIntervals(w: WeekInput): { start: string; end: string }[] {
  const from = ms(w.now), to = ms(w.examStart);
  if (!(to > from)) return [];
  const busy = merge([...w.fixed, ...w.sleep].map((b): [number, number] => [ms(b.start), ms(b.end)]));
  const free: [number, number][] = [];
  let cur = from;
  for (const [a, b] of busy) {
    if (b <= cur) continue;
    if (a > to) break;
    if (a > cur) free.push([cur, Math.min(a, to)]);
    cur = Math.max(cur, b);
  }
  if (cur < to) free.push([cur, to]);
  return free.map(([a, b]) => ({ start: iso(a), end: iso(b) }));
}

/** Net study hours: free time times the real-study fraction. Never counts sleep or fixed blocks. */
export function hoursAvailable(w: WeekInput): { grossHours: number; netHours: number; intervals: { start: string; end: string }[] } {
  const frac = w.netFraction ?? 0.83;
  const intervals = freeIntervals(w);
  const gross = intervals.reduce((s, i) => s + (ms(i.end) - ms(i.start)) / HOUR, 0);
  let net = gross * frac;
  if (w.maxStudyHoursPerDay !== undefined) {
    // Cap net hours per calendar day (splitting intervals at midnight), so a "free" 16-hour day is not counted as 16 hours of study.
    const perDay = new Map<string, number>();
    for (const i of intervals) {
      for (const seg of splitIntervalByDay(ms(i.start), ms(i.end))) {
        perDay.set(seg.day, (perDay.get(seg.day) ?? 0) + ((seg.endMs - seg.startMs) / HOUR) * frac);
      }
    }
    net = [...perDay.values()].reduce((s, v) => s + Math.min(v, w.maxStudyHoursPerDay!), 0);
  }
  return { grossHours: round(gross), netHours: round(net), intervals };
}

export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Total hours of a block list (used for validation). */
export const blockHours = (b: Block) => (ms(b.end) - ms(b.start)) / HOUR;
export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => ms(a.start) < ms(b.end) && ms(b.start) < ms(a.end);
