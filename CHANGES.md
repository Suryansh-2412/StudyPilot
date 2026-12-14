# Phase 1 change log

## Subject-independent architecture

- Added `src/core/subject.ts` with a reusable `SubjectConfig`, nested units/chapters/topics, validation, and conversion to planner topics.
- Extended shared chapter metadata with descriptions, unit identity, priority and optional expected marks.
- Changed `StudyPilotAgent` to start empty; DBMS and Control Systems load only through explicit preset adapters in `src/core/demoPresets.ts`.
- Added `subjectId` and `subjectConfig` to state snapshots.
- Added subject-scoped in-memory agent registry and APIs to create, update, list, activate, clear, and delete subjects.
- Fixed setup to create a new agent instead of mutating the previously active agent, preventing cross-subject state overwrite.
- Updated active Exam Intelligence custom mode to use active-subject blueprint/topics/practice data.
- Removed Control Systems-specific tutor/replanning responses from generic runtime paths.
- Added top-bar subject switcher and subject structure editor in My Materials.
- Updated reset and startup behaviour to use the empty-subject state.
- Updated README with setup, editor row formats, API and in-memory persistence limitations.

## Tests

- Added SubjectConfig validation and optional metadata tests.
- Added empty-state, nested syllabus conversion, Computer Networks planner and Exam Intelligence tests.
- Added integration tests for DBMS and Control Systems presets, subject create/update/delete, switching, and note isolation.
- Updated Phase 0 server startup/reset assertions to reflect the required empty initial state.

## Subject selector hotfix (2026-12-15)

- Fixed the state snapshot contract: `ocrLines` is now included in `StudyPilotStateSnapshot`, matching the field consumed by the frontend.
- Added a defensive empty-array fallback in the OCR table renderer for compatibility with older state payloads.
- Refresh the subject registry immediately after creating a subject or loading a demo preset, before rendering the rest of the dashboard. This prevents a dashboard rendering exception from leaving the subject switcher stuck on its initial empty list.
- Expanded the subject registry integration test to verify DBMS, Control Systems, and user-created subjects appear in `GET /api/subjects` and that the active ID updates correctly.

- Prevented duplicate subject creation using trimmed, case-insensitive, whitespace-normalized names; duplicate requests now return a clear conflict message rather than adding another dropdown entry.
