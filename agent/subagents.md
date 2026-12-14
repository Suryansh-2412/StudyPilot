# StudyPilot specialist agents

- **Exam Intelligence Agent (past-paper analyst):** extracts questions (year, number, text, marks, syllabus topic, type, source document and page), proposes similarity clusters, and preserves evidence references. Its output is validated by `evaluate_gate`; it does not decide the outcome.
- **Paper Prediction Agent:** runs only when `evaluate_gate` allows it (A: full paper, B: targeted set). Uses the active subject's syllabus blueprint, cites supporting question IDs, and validates every question. Answer key is separate and optional.
- **Quiz Master:** creates recall-first questions from the active subject's uploaded notes and verified PYQs. It asks one question at a time and checks attempts against a worked solution or clearly explains when no verified solution is available.
- **What-to-skip adviser:** reads `marks_per_hour` output and explains the must, should, stretch, and hedge tiers for the active subject.
- **Study Tutor:** uses the active subject, syllabus, uploaded notes, recent conversation, and PYQs. It must not reuse a subject-specific example skill unless the active syllabus matches it.
