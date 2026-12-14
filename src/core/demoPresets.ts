import type { StudyPilotAgent } from "../agent/runtime.ts";
import {
  DBMS_BLUEPRINT, DBMS_CHAPTERS, DBMS_MARKS, DBMS_PAPERS, DBMS_QUESTIONS,
  DBMS_SUBJECT_NAME, DBMS_TOPIC_LABELS, DBMS_WEEK,
} from "./dbmsFixture.ts";
import {
  SNEHA_BLUEPRINT, SNEHA_CHAPTERS, SNEHA_DIAGRAMS, SNEHA_MARKS,
  SNEHA_NO_NEW_MATERIAL_AFTER, SNEHA_OCR_LINES, SNEHA_PAPERS,
  SNEHA_PRACTICE_BANK, SNEHA_QUESTIONS, SNEHA_QUIZZES, SNEHA_RUMOURS,
  SNEHA_TOPIC_LABELS, SNEHA_WEEK,
} from "./snehaFixture.ts";
import { subjectConfigFromChapters } from "./subject.ts";

/** Optional demo adapter. The deterministic agent core does not load fixtures implicitly. */
export function applyDbmsPreset(agent: StudyPilotAgent): void {
  agent.subjectId = "demo-dbms";
  agent.configureCustomSubject({
    subjectName: DBMS_SUBJECT_NAME, week: structuredClone(DBMS_WEEK),
    marksTarget: structuredClone(DBMS_MARKS), targetSpec: { kind: "pass" },
    chapters: structuredClone(DBMS_CHAPTERS).map((chapter, index) => ({ ...chapter, unitId: `dbms-unit-${index + 1}`, unitName: `Unit ${index + 1}` })), blueprintTopics: [...DBMS_BLUEPRINT],
    topicLabels: { ...DBMS_TOPIC_LABELS }, questions: structuredClone(DBMS_QUESTIONS),
    papers: structuredClone(DBMS_PAPERS),
  });
  agent.isCustomSubject = false;
  agent.confirmedTarget = "Pass: 18/50 (or confirm higher target + exact exam time left)";
}

/** Optional Control Systems demo adapter; same SubjectConfig pathway as user subjects. */
export function applyControlSystemsPreset(agent: StudyPilotAgent): void {
  agent.subjectId = "demo-control-systems";
  agent.subjectName = "Control Systems";
  agent.isCustomSubject = false;
  agent.week = structuredClone(SNEHA_WEEK); agent.marksTarget = structuredClone(SNEHA_MARKS);
  agent.noNewMaterialAfter = SNEHA_NO_NEW_MATERIAL_AFTER;
  agent.chapters = structuredClone(SNEHA_CHAPTERS); agent.diagrams = structuredClone(SNEHA_DIAGRAMS);
  agent.rumours = structuredClone(SNEHA_RUMOURS); agent.ocrLines = structuredClone(SNEHA_OCR_LINES);
  agent.questions = structuredClone(SNEHA_QUESTIONS); agent.papers = structuredClone(SNEHA_PAPERS);
  agent.blueprintTopics = [...SNEHA_BLUEPRINT]; agent.topicLabels = { ...SNEHA_TOPIC_LABELS };
  agent.practiceBank = structuredClone(SNEHA_PRACTICE_BANK); agent.quizzes = structuredClone(SNEHA_QUIZZES);
  agent.subjectConfig = subjectConfigFromChapters({ id: agent.subjectId, name: agent.subjectName, chapters: agent.chapters, totalMarks: agent.marksTarget.writtenMax, passingMarks: agent.marksTarget.passWrittenMin });
  agent.recomputePlan();
}
