import type { Chapter } from "./types.ts";
import { round } from "./time.ts";

export interface QuizQuestion {
  id: string;
  chapterId: string;
  prompt: string;
  workedSolution: string;
  keySteps: string[];
  requiredKeywords: string[];
}

export interface QuizEvaluation {
  questionId: string;
  chapterId: string;
  correct: boolean;
  score: number; // 0 to 1
  matchedSteps: string[];
  missingSteps: string[];
  workedSolution: string;
  feedback: string;
}

/** Checks a student's recall attempt against the verified worked solution before showing feedback. */
export function evaluateQuizAttempt(q: QuizQuestion, studentAnswer: string): QuizEvaluation {
  const norm = studentAnswer.toLowerCase();
  const matchedSteps: string[] = [];
  const missingSteps: string[] = [];

  for (let i = 0; i < q.requiredKeywords.length; i++) {
    const kw = q.requiredKeywords[i].toLowerCase();
    const stepLabel = q.keySteps[i] ?? q.requiredKeywords[i];
    if (norm.includes(kw)) matchedSteps.push(stepLabel);
    else missingSteps.push(stepLabel);
  }

  const score = q.requiredKeywords.length ? round(matchedSteps.length / q.requiredKeywords.length) : 0;
  const correct = score >= 0.7;
  const feedback = correct
    ? `Solid recall (${Math.round(score * 100)}%). Verified worked solution matches your key steps.`
    : `Not quite ready to solve alone (${Math.round(score * 100)}%). Missing: ${missingSteps.join("; ")}.`;

  return {
    questionId: q.id,
    chapterId: q.chapterId,
    correct,
    score,
    matchedSteps,
    missingSteps,
    workedSolution: q.workedSolution,
    feedback,
  };
}

/**
 * Updates chapter selfRating, solvedAloneVerified, and hoursToSolveAlone after a quiz result
 * (PDF Section 9: "The first quiz result should change them").
 */
export function applyQuizOutcome(chapter: Chapter, result: QuizEvaluation): Chapter {
  if (result.correct) {
    const nextRating = Math.min(3, Math.max(2, chapter.selfRating + 1)) as 0 | 1 | 2 | 3;
    return {
      ...chapter,
      selfRating: nextRating,
      solvedAloneVerified: true,
      understoodWithHelp: false,
      hoursToSolveAlone: round(Math.max(0.5, chapter.hoursToSolveAlone * 0.7)),
      status: nextRating === 3 ? "studied" : chapter.status,
    };
  }

  return {
    ...chapter,
    selfRating: Math.min(chapter.selfRating, 1) as 0 | 1 | 2 | 3,
    solvedAloneVerified: false,
    hoursToSolveAlone: round(chapter.hoursToSolveAlone * 1.25),
  };
}
