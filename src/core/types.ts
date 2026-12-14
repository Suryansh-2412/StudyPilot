// Shared types for the deterministic core. No framework dependencies.

export interface Block { start: string; end: string; label: string } // ISO local times, e.g. "2026-12-14T14:00"

export interface WeekInput {
  now: string;               // when planning starts
  examStart: string;         // exam start time
  fixed: Block[];            // lab, engagement, travel...
  sleep: Block[];            // protected sleep (the sleep floor)
  netFraction?: number;      // share of a free hour that is real study time (default 0.83 = ~50 min)
  maxStudyHoursPerDay?: number; // realistic ceiling on net study per calendar day (default none)
}

export interface Chapter {
  id: string;                // "ch9"
  name: string;
  status: "studied" | "partial" | "missing" | "unreadable" | "unstarted";
  selfRating: 0 | 1 | 2 | 3; // 0 zero idea, 3 confident (can solve alone)
  pastMarks: number[];       // marks seen per past paper (0 = absent)
  expectedMarksIfStudied?: number; // optional override
  hoursToSolveAlone: number; // estimated hours to reach solving-alone level
  evidence: "past_papers" | "rumour" | "none";
  understoodWithHelp?: boolean; // "I get it when sir does it" -> not solvable alone until self-tested
  solvedAloneVerified?: boolean;
  timeboxMinutes?: number;   // e.g. 90 min for scary chapters like Nyquist
  checkpointMinutes?: number; // e.g. 45 min go/no-go checkpoint
  missingReason?: string;
  fallbackSource?: string;   // e.g. "Nagrath & Gopal Ch 4"
  unreadablePages?: number[];
  description?: string;
  unitId?: string;
  unitName?: string;
  priority?: "high" | "medium" | "low";
}

export type PlanBlock = {
  start: string;
  end: string;
  chapterId: string | "buffer";
  netHours: number;
  kind?: "study" | "recall" | "timebox" | "skim" | "buffer";
  checkpointAt?: string;
  note?: string;
};
