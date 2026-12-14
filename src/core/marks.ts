export interface MarksTarget {
  internalsScored: number; internalsMax: number;   // 18 / 30
  writtenMax: number;                              // 70
  passWrittenMin: number;                          // 22
}

export type TargetSpec =
  | { kind: "pass" }
  | { kind: "overall_percent"; percent: number }   // e.g. 60 means 60% of (internals + written)
  | { kind: "written_marks"; marks: number };      // e.g. 60 of 70

/** Marks needed on the written paper. Ambiguous targets must be confirmed with the student first. */
export function marksNeeded(t: MarksTarget, spec: TargetSpec): { written: number; note: string } {
  const total = t.internalsMax + t.writtenMax;
  switch (spec.kind) {
    case "pass":
      return { written: t.passWrittenMin, note: `Pass needs ${t.passWrittenMin}/${t.writtenMax} on the written paper.` };
    case "written_marks":
      return { written: Math.max(spec.marks, t.passWrittenMin), note: `Target ${spec.marks}/${t.writtenMax} on the written paper.` };
    case "overall_percent": {
      const need = Math.ceil((spec.percent / 100) * total - t.internalsScored);
      const written = Math.min(t.writtenMax, Math.max(need, t.passWrittenMin));
      const note = need > t.writtenMax
        ? `${spec.percent}% overall is not reachable (needs ${need}/${t.writtenMax}).`
        : `${spec.percent}% overall needs ${written}/${t.writtenMax} on the written paper.`;
      return { written, note };
    }
  }
}

export interface TargetClarification {
  ambiguous: true;
  rawNumber: number;
  ifOverall: { written: number; note: string };
  ifWritten: { written: number; note: string };
  question: string;
}

/** Handles ambiguous numeric targets like "aim for 60" by computing both interpretations and asking the student. */
export function clarifyMarksTarget(t: MarksTarget, rawNumber: number): TargetClarification {
  const ifOverall = marksNeeded(t, { kind: "overall_percent", percent: rawNumber });
  const ifWritten = marksNeeded(t, { kind: "written_marks", marks: rawNumber });
  const total = t.internalsMax + t.writtenMax;
  return {
    ambiguous: true,
    rawNumber,
    ifOverall,
    ifWritten,
    question: `Quick check: is your ${rawNumber} target ${rawNumber}/${total} overall (needs ${ifOverall.written}/${t.writtenMax} on the written paper with ${t.internalsScored}/${t.internalsMax} internal), or ${rawNumber}/${t.writtenMax} on the written paper?`,
  };
}
