// Server-side scoring engine (pure: no database, no I/O) so it can be unit-tested directly.
// Answer keys reach this function from the database only; nothing here is sent to candidates.
import { simulateCodeEvaluation, skillMatches } from "@/lib/mock/logic";
import type { Challenge } from "@/lib/mock/types";

export type ScoringQuestion = { id: string; category: string; options: string[]; answer: number | null; skill?: string | null };
export type ScoringChallenge = Pick<Challenge, "id" | "starter" | "signals" | "tests" | "skills">;

export type CategoryScore = {
  category: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  marks: number;
  maxMarks: number;
  percentage: number;
};

export type ScoreResult = {
  correct: number;
  incorrect: number;
  unanswered: number;
  obtainedMarks: number;
  maxMarks: number;
  percentage: number;
  passed: boolean;
  passScore: number;
  categoryScores: CategoryScore[];
  /** legacy shape read by the HR UI: {category, correct, total, score} */
  sections: { category: string; correct: number; total: number; score: number }[];
  objectiveScore: number;
  codingScore: number | null;
  codingTests: Record<string, boolean[]>;
  skillScores: Record<string, number>;
  /** "executed" when every coding challenge was run against its tests; "heuristic" when any used the legacy keyword check */
  codingEvaluator: "executed" | "heuristic";
};

const ORDER = ["Aptitude", "Reasoning", "Technical"];
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One mark per MCQ. Each coding challenge is worth one mark, split across its tests: for executable
 * challenges `executed[id]` holds the real pass/fail of every test (code run in the sandbox); legacy
 * challenges without an entry function fall back to the keyword heuristic.
 * Only answers that are integers within the question's option range count; anything else is unanswered.
 */
export function scoreAttempt(input: {
  questions: ScoringQuestion[];
  challenges: ScoringChallenge[];
  answers: Record<string, unknown>;
  code: Record<string, unknown>;
  passScore: number;
  jobSkills: string[];
  /** challengeId → pass/fail per test from actually running the code (executable challenges only) */
  executed?: Record<string, boolean[]>;
}): ScoreResult {
  const { questions, challenges, answers, code, passScore, jobSkills, executed = {} } = input;
  if (!Number.isInteger(passScore) || passScore < 0 || passScore > 100) throw new Error(`Invalid pass score: ${passScore}`);
  const graded = questions.filter((q) => Number.isInteger(q.answer) && (q.answer as number) >= 0 && (q.answer as number) < q.options.length);
  if (graded.length !== questions.length) throw new Error(`${questions.length - graded.length} question(s) have no valid answer key`);

  const chosen = (q: ScoringQuestion): number | null => {
    const v = answers[q.id];
    return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < q.options.length ? v : null;
  };
  const isCorrect = (q: ScoringQuestion) => chosen(q) === q.answer;

  const cats = [...ORDER.filter((c) => graded.some((q) => q.category === c)), ...[...new Set(graded.map((q) => q.category))].filter((c) => !ORDER.includes(c))];
  const categoryScores: CategoryScore[] = cats.map((category) => {
    const qs = graded.filter((q) => q.category === category);
    const correct = qs.filter(isCorrect).length;
    const unanswered = qs.filter((q) => chosen(q) === null).length;
    return { category, total: qs.length, correct, incorrect: qs.length - correct - unanswered, unanswered, marks: correct, maxMarks: qs.length, percentage: pct(correct, qs.length) };
  });

  const codingTests: Record<string, boolean[]> = {};
  let codingPoints = 0;
  for (const ch of challenges) {
    const src = typeof code[ch.id] === "string" ? (code[ch.id] as string) : ch.starter;
    const res = executed[ch.id] ?? simulateCodeEvaluation(src, ch as Challenge);
    codingTests[ch.id] = res;
    codingPoints += res.filter(Boolean).length / Math.max(1, res.length);
  }
  const codingScore = challenges.length ? pct(codingPoints, challenges.length) : null;
  if (challenges.length) {
    const solved = Object.values(codingTests).filter((t) => t.length > 0 && t.every(Boolean)).length;
    const untouched = challenges.filter((ch) => typeof code[ch.id] !== "string" || (code[ch.id] as string).replace(/\s+/g, "") === ch.starter.replace(/\s+/g, "")).length;
    categoryScores.push({
      category: "Coding",
      total: challenges.length,
      correct: solved,
      incorrect: challenges.length - solved - untouched,
      unanswered: untouched,
      marks: round2(codingPoints),
      maxMarks: challenges.length,
      percentage: codingScore ?? 0,
    });
  }

  const objCorrect = categoryScores.filter((c) => c.category !== "Coding").reduce((a, c) => a + c.correct, 0);
  const objTotal = graded.length;
  const maxMarks = objTotal + challenges.length;
  const obtainedMarks = round2(objCorrect + codingPoints);
  const percentage = pct(obtainedMarks, maxMarks);

  const skillScores: Record<string, number> = {};
  for (const sk of jobSkills) {
    const tagged = graded.filter((q) => q.skill && skillMatches(q.skill, sk));
    const chs = challenges.filter((c) => c.skills.some((s) => skillMatches(s, sk)));
    const pts = tagged.filter(isCorrect).length + chs.reduce((a, c) => a + codingTests[c.id].filter(Boolean).length / Math.max(1, codingTests[c.id].length), 0);
    const tot = tagged.length + chs.length;
    if (tot) skillScores[sk] = pct(pts, tot);
  }

  return {
    correct: objCorrect,
    incorrect: categoryScores.filter((c) => c.category !== "Coding").reduce((a, c) => a + c.incorrect, 0),
    unanswered: categoryScores.filter((c) => c.category !== "Coding").reduce((a, c) => a + c.unanswered, 0),
    obtainedMarks,
    maxMarks,
    percentage,
    passed: maxMarks > 0 && percentage >= passScore,
    passScore,
    categoryScores,
    sections: categoryScores.map((c) => ({ category: c.category, correct: c.category === "Coding" ? Math.round(c.marks) : c.correct, total: c.total, score: c.percentage })),
    objectiveScore: pct(objCorrect, objTotal),
    codingScore,
    codingTests,
    skillScores,
    codingEvaluator: challenges.every((c) => executed[c.id]) ? "executed" : "heuristic",
  };
}
