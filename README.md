# EVE StudyPilot

EVE StudyPilot is an adaptive, subject-configurable examination preparation platform. Phase 1 replaces the demo-first subject model with a shared `SubjectConfig` model and an in-memory multi-subject registry. DBMS and Control Systems remain optional demo presets.

## Requirements and run

- Node.js 22.6 or newer (Node 24 recommended).
- No external npm dependencies are required.

```bash
npm test
npm run demo
npm run serve
```

Open `http://127.0.0.1:3131` after starting the server.

## Start with no subject

The server starts with no active subject. Use **+ Setup Subject** to configure a subject, or load either demo preset from the sidebar. The subject switcher in the top bar switches between subjects without mixing their in-memory study data. Choosing **No active subject** clears the active selection without deleting configured subjects. **Reset** clears the in-memory subject registry and returns to the empty state.

## Configure a subject

The **My Materials & Subject Setup** screen accepts:

- Subject name and optional course code.
- Exam date/time, internal and written marks, and passing threshold.
- Syllabus units/chapters using the existing syllabus textarea and parser.
- Optional PYQs and class notes.

For structured syllabus editing after creation, use **Manage Configured Subjects**:

1. Select the subject in the top-bar subject switcher.
2. Choose **Load active syllabus**.
3. Edit the rows in the structure editor.
4. Choose **Save syllabus edits**.

Supported row formats (pipe-delimited):

```text
Unit|unit-id|Unit name
Chapter|unit-id|chapter-id|Chapter name|optional description|expected marks|estimated hours|priority
Topic|chapter-id|topic-id|Topic name|optional description|expected marks|estimated hours|priority
```

For example:

```text
Unit|u1|Network Fundamentals
Chapter|u1|osi|OSI and TCP/IP Models|Layered network architectures|10|2|high
Topic|osi|osi-layers|Seven OSI layers|Layer responsibilities|5|1|medium
Unit|u2|Data Link Layer
Chapter|u2|arq|ARQ Protocols||8|2|high
```

Remove a unit, chapter, or topic by removing its row. A topic must follow its parent chapter row; a chapter must follow its unit row. The chapter/topic IDs should be unique within the subject. Optional values can be left blank. Priority accepts `high`, `medium`, or `low`; a student-set priority gently influences planner ordering while the displayed marks-per-hour remains the evidence-derived metric.

## SubjectConfig model

`src/core/subject.ts` defines and validates the shared configuration:

- `id`, `name`
- optional `courseCode`, `examDate`, `totalMarks`, `passingMarks`
- `units[]`, each with `id`, `name`, and `chapters[]`
- chapters can contain optional descriptions, expected marks, estimated study hours, priority, and nested topics

The planner receives a normalized topic/chapter collection derived from this model. PYQs are matched to the active subject's topic IDs. The active subject's agent owns its planner, questions, notes, quizzes, readiness, revision and materials state. Switching subjects changes the active agent rather than reusing another subject's data.

## API overview

- `GET /api/subjects` — list configured subjects and active ID.
- `POST /api/subjects` with `{ "subject": SubjectConfig }` — create and activate a configured subject.
- `PUT /api/subjects` with `{ "subject": SubjectConfig }` — update an existing subject's syllabus/configuration.
- `POST /api/subjects/select` with `{ "id": "..." }` — activate a configured subject.
- `POST /api/subjects/clear-active` — clear the active subject without deleting configured subjects.
- `DELETE /api/subjects?id=...` — delete one subject and its in-memory state.
- `POST /api/load-preset` with `{ "preset": "dbms" | "sneha" }` — load a demo preset.
- `POST /api/reset` — clear all in-memory subjects and return to the empty state.

## Existing modules

Study planning, re-planning, marks calculations, materials audit, Exam Intelligence, evidence-gated predicted paper, tutor context, practice quizzes and revision readiness continue to use the active agent. Prediction remains evidence-gated: no PYQ evidence is invented for a newly configured subject. If the evidence gate has insufficient support, the app reports that rather than manufacturing a predicted paper.

The Study Tutor can use the active subject's syllabus, imported PYQs and notes. For model-generated explanations, configure Gemini:

```powershell
$env:GEMINI_API_KEY="your-key"
$env:GEMINI_MODEL="gemini-3.8-flash" # optional
npm run serve
```

Without `GEMINI_API_KEY`, guided mode surfaces relevant active-subject sources without pretending to generate a complete model explanation. Scanned PDFs still need OCR/text before they can be used.

## Persistence and limitations

Phase 1 intentionally uses in-memory state only. Subjects and their materials remain available while the server process is running; restarting the server clears them. SQLite integration is reserved for Phase 2. There is no authentication or cross-user storage. The existing text-based syllabus parser remains supported; structured editing is available through the subject structure editor and API. The current planner normalizes nested topics to planner items, so chapter-level hierarchy is represented in `SubjectConfig` while topic-level entries drive topic readiness and scheduling.
