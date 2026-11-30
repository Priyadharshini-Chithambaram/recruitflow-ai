import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { AssessmentCategory, Difficulty } from "@/lib/mock/types";
import { skillMatchesStrict } from "@/lib/mock/logic";
import { mcqSchema } from "@/lib/validation/assessment";
import { OpenAIError, openaiConfigured, openaiJson } from "../ai/openai";
import { isIdentifier, runJsTests } from "../code-runner";
import { ApiError } from "../errors";
import { log } from "../logger";
import type { AiProvider } from "./resume-extract";
import { department } from "@/lib/departments";

export type JobBrief = { id: string; title: string; department: string; minExp: number; maxExp: number; summary: string; skills: string[]; optionalSkills: string[] };
export type ObjectiveCategory = Exclude<AssessmentCategory, "Coding">;
export type GeneratedQuestion = { category: ObjectiveCategory; text: string; options: string[]; answer: number; difficulty: Difficulty; skill?: string };

const str = { type: "string" } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

// "explanation" comes before "answer" so the model works the answer out before committing to it.
// The explanation is only used for that; it isn't stored.
export const QUESTIONS_JSON_SCHEMA = obj({
  questions: {
    type: "array",
    items: obj({
      category: { type: "string", enum: ["Aptitude", "Reasoning", "Technical"] },
      skill: str,
      difficulty: { type: "string", enum: ["Easy", "Medium", "Hard"] },
      text: str,
      options: { type: "array", items: str },
      explanation: str,
      answer: { type: "integer" },
    }),
  },
});

const SYSTEM = `You write multiple-choice questions for a pre-interview assessment in a recruiting system.
Every question must have exactly four options and exactly one correct option; "answer" is the 0-based index of the correct option.
- Work out the correct answer in "explanation" before setting "answer", and make sure the option at that index really is correct and every other option is wrong.
- Questions are self-contained: no images, tables, attachments or references to "the passage above". Include every number needed to solve them.
- No "All of the above", "None of the above" or "Both A and B" options. No trick questions. Don't give away the answer in the question.
- Options are short, plausible, distinct and of similar length.
- Aptitude: quantitative problems (percentages, ratios, averages, time and work, speed and distance, profit and loss, probability) with one exact numeric answer. skill = "Quantitative Aptitude".
- Reasoning: logical reasoning (number and letter series, syllogisms, coding-decoding, blood relations, direction sense, seating arrangements). skill = "Logical Reasoning".
- Technical: practical knowledge a person in this role uses at work, spread across the listed required skills first, then the optional skills. skill = the exact skill name from the lists.
  For a NON-technical role (HR, sales, finance, marketing, operations, support, legal, administration, design, product, business analysis) the "Technical" category means professional/domain knowledge of that function (e.g. HR policies and labour law, sales techniques, accounting and GST rules) — never programming or software-engineering questions.
- Difficulty mix per category: about 30% Easy, 50% Medium, 20% Hard, matched to the role's experience range.
- Never repeat a question or ask the same thing twice in different words.
- Never include personal data, real company secrets or offensive content.`;

function promptFor(job: JobBrief, alloc: Partial<Record<ObjectiveCategory, number>>) {
  const counts = (Object.entries(alloc) as [ObjectiveCategory, number][]).filter(([, n]) => n > 0).map(([c, n]) => `- ${c}: ${n}`).join("\n");
  const dept = department(job.department);
  return `Write the questions for this job.

<job>
Title: ${job.title}
Department: ${job.department}
Role type: ${dept.technical ? "technical" : `non-technical — "Technical" questions must test ${dept.domainLabel}, not programming`}
Experience: ${job.minExp}–${job.maxExp} years
Required skills: ${job.skills.join(", ") || "(none listed)"}
Optional skills: ${job.optionalSkills.join(", ") || "(none listed)"}
Summary: ${job.summary.slice(0, 3000)}
</job>

Exactly this many questions per category:
${counts}`;
}

const rawSchema = z.object({
  questions: z.array(z.object({ category: z.string(), skill: z.string().optional(), difficulty: z.string(), text: z.string(), options: z.array(z.string()), answer: z.number() }).passthrough()),
});

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const BANNED_OPTION = /^(all|none|both|neither)\b.*\b(above|of these|a and b)\b/i;

/** Shuffle the options (models favour some answer positions) and move the answer index with them. */
function shuffle(q: GeneratedQuestion): GeneratedQuestion {
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}

/**
 * Validate the model's output strictly and keep exactly the requested number per category.
 * Invalid questions are dropped; if a category ends up short, the whole generation fails
 * (no padding with made-up or template questions).
 */
export function validateGenerated(raw: unknown, job: JobBrief, alloc: Partial<Record<ObjectiveCategory, number>>) {
  const parsed = rawSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(502, "The AI response didn't match the expected question format. Try again.");
  const jobSkills = [...job.skills, ...job.optionalSkills];
  const seen = new Set<string>();
  const byCat: Record<string, GeneratedQuestion[]> = {};
  let dropped = 0;
  for (const r of parsed.data.questions) {
    const category = r.category as ObjectiveCategory;
    if (!(category in alloc)) { dropped++; continue; }
    const options = r.options.map((o) => o.trim());
    const check = mcqSchema.safeParse({ text: r.text, options, answer: r.answer, difficulty: r.difficulty });
    if (!check.success || options.some((o) => BANNED_OPTION.test(o))) { dropped++; continue; }
    const key = norm(check.data.text);
    if (seen.has(key)) { dropped++; continue; }
    seen.add(key);
    let skill: string | undefined;
    if (category === "Technical") skill = jobSkills.find((s) => r.skill && skillMatchesStrict(r.skill, s)) ?? jobSkills.find((s) => r.skill?.toLowerCase() === s.toLowerCase());
    else skill = category === "Aptitude" ? "Quantitative Aptitude" : "Logical Reasoning";
    (byCat[category] ??= []).push({ category, text: check.data.text, options: check.data.options, answer: check.data.answer, difficulty: check.data.difficulty, skill });
  }
  const out: GeneratedQuestion[] = [];
  for (const [cat, n] of Object.entries(alloc) as [ObjectiveCategory, number][]) {
    const got = byCat[cat] ?? [];
    if (got.length < n) throw new ApiError(502, `The AI returned ${got.length} usable ${cat} question(s) out of ${n} requested. Try again, or build the assessment from the question bank.`);
    out.push(...got.slice(0, n).map(shuffle));
  }
  return { questions: out, dropped };
}

/** Generate objective questions for a job with OpenAI (OPENAI_MODEL). */
export async function generateQuestions(job: JobBrief, alloc: Partial<Record<ObjectiveCategory, number>>): Promise<{ questions: GeneratedQuestion[]; provider: AiProvider; model: string }> {
  const provider: AiProvider = "openai";
  if (!openaiConfigured()) throw new ApiError(503, "AI generation isn't configured: set OPENAI_API_KEY and OPENAI_MODEL on the server.");
  const prompt = promptFor(job, alloc);
  const { text, model } = await callOpenAI(prompt);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    log.error("ai_questions_unparseable", { provider });
    throw new ApiError(502, "The AI response couldn't be read. Try again.");
  }
  const { questions, dropped } = validateGenerated(raw, job, alloc);
  log.info("assessment_questions_generated", { provider, model, jobId: job.id, count: questions.length, dropped });
  return { questions, provider, model };
}

async function callOpenAI(prompt: string) {
  try {
    return await openaiJson({ system: SYSTEM, content: [{ type: "input_text", text: prompt }], schema: QUESTIONS_JSON_SCHEMA, schemaName: "questions", maxOutputTokens: 32_000, timeoutMs: 180_000 });
  } catch (e) {
    if (!(e instanceof OpenAIError)) throw e;
    log.error("openai_error", { op: "questions", kind: e.kind, status: e.status, message: e.message.slice(0, 300) });
    switch (e.kind) {
      case "auth": throw new ApiError(503, "The AI service rejected the API key. Check OPENAI_API_KEY.");
      case "rate_limit": throw new ApiError(429, "The AI service is rate-limiting requests or its quota is used up. Try again later, or build the assessment from the question bank.");
      case "bad_request": throw new ApiError(502, "The AI service rejected the request. Check OPENAI_MODEL, or build the assessment from the question bank.");
      case "truncated": throw new ApiError(422, "Too many questions for one pass. Lower the question count and try again.");
      case "blocked": throw new ApiError(422, "The AI service declined this request.");
      case "network": throw new ApiError(502, "Couldn't reach the AI service. Check the server's internet connection.");
      default: throw new ApiError(502, "The AI service is unavailable right now. Try again shortly.");
    }
  }
}

/* ------------------------------ coding challenges ------------------------------ */
/*
 * Logic (algorithmic) challenges in JavaScript that are EXECUTED: the candidate implements one function,
 * which is run in a sandbox (lib/server/code-runner.ts) against JSON test cases — like an online judge.
 */
export type GeneratedChallenge = {
  title: string;
  difficulty: Difficulty;
  languages: string[];
  description: string;
  entry: string;
  starter: string;
  solution: string;
  signals: string[];
  tests: { input: string; expected: string; hidden: boolean }[];
  skills: string[];
};

export const CHALLENGES_JSON_SCHEMA = obj({
  challenges: {
    type: "array",
    items: obj({
      title: str,
      difficulty: { type: "string", enum: ["Easy", "Medium", "Hard"] },
      functionName: str,
      params: { type: "array", items: str },
      description: str,
      solution: str,
      tests: { type: "array", items: obj({ args: str, expected: str, hidden: { type: "boolean" } }) },
      skills: { type: "array", items: str },
    }),
  },
});

const CODING_SYSTEM = `You write programming challenges for a pre-interview assessment. The candidate's code is RUN against your test cases (like LeetCode / HackerRank), so the tests must be exactly right.
- Logic and problem-solving only: arrays, strings, hash maps/sets, sorting, searching, two pointers, sliding window, stacks/queues, recursion, simple dynamic programming, intervals, matrices, number manipulation. NOT user-interface, DOM, HTML/CSS, React, framework, network, database or file tasks.
- Language: plain JavaScript (ES2020). One top-level function; no classes, no imports, no console input, no randomness, no dates.
- functionName: a camelCase identifier. params: the parameter names in order.
- description: the problem statement with the function signature, what each parameter is, what to return, constraints, and one short worked example. At most 150 words.
- solution: a complete, correct reference implementation as "function functionName(params) { ... }", 8–40 lines, efficient for the constraints, handling every edge case.
- tests: 6 cases. "args" is a JSON array of the arguments in order (e.g. "[[1,2,3], 4]"), "expected" is the JSON of the exact return value (e.g. "[0,2]", "true", "\\"abc\\"", "null"). Cover normal cases and edge cases (empty input, single element, duplicates, negatives, limits). The first 2 have hidden=false (shown to the candidate as examples); the other 4 have hidden=true.
- Results are compared as JSON: if the order of a returned array doesn't matter, say in the description that it must be sorted ascending, and make the solution sort it.
- difficulty: matched to the role's experience range (0–2 years: Easy/Medium; 3+ years: Medium/Hard).
- skills: the job skills this tests (exact names from the lists), usually the programming language and "Data Structures" / "Problem Solving" if listed.
- Never repeat a challenge, and don't reuse well-known names like "Two Sum" verbatim.`;

function codingPrompt(job: JobBrief, n: number) {
  return `Write ${n} coding challenge(s) for this job.

<job>
Title: ${job.title}
Department: ${job.department}
Experience: ${job.minExp}–${job.maxExp} years
Required skills: ${job.skills.join(", ") || "(none listed)"}
Optional skills: ${job.optionalSkills.join(", ") || "(none listed)"}
</job>`;
}

const rawChallengesSchema = z.object({
  challenges: z.array(
    z.object({
      title: z.string(), difficulty: z.string(), functionName: z.string(), params: z.array(z.string()), description: z.string(), solution: z.string(),
      tests: z.array(z.object({ args: z.string(), expected: z.string(), hidden: z.boolean() })), skills: z.array(z.string()),
    }),
  ),
});

const isJsonArray = (s: string) => {
  try {
    return Array.isArray(JSON.parse(s));
  } catch {
    return false;
  }
};
const isJson = (s: string) => {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
};

/**
 * Keep only challenges that can be graded fairly by running them: the reference solution must pass
 * EVERY test in the sandbox, and the empty starter must fail at least one (so the tests check something).
 */
export async function validateChallenges(raw: unknown, job: JobBrief): Promise<GeneratedChallenge[]> {
  const parsed = rawChallengesSchema.safeParse(raw);
  if (!parsed.success) return [];
  const jobSkills = [...job.skills, ...job.optionalSkills];
  const seen = new Set<string>();
  const out: GeneratedChallenge[] = [];
  for (const c of parsed.data.challenges) {
    const title = c.title.trim().slice(0, 120);
    const entry = c.functionName.trim();
    const params = c.params.map((p) => p.trim());
    const solution = c.solution.trim();
    const tests = c.tests.map((t) => ({ input: t.args.trim(), expected: t.expected.trim(), hidden: t.hidden })).filter((t) => isJsonArray(t.input) && isJson(t.expected)).slice(0, 8);
    if (!title || seen.has(title.toLowerCase()) || !isIdentifier(entry) || !params.every(isIdentifier) || c.description.trim().length < 40) continue;
    if (tests.length < 4 || !tests.some((t) => !t.hidden) || !tests.some((t) => t.hidden) || solution.length < 40) continue;
    const starter = `function ${entry}(${params.join(", ")}) {\n  // your code here\n}`;
    const [ref, empty] = await Promise.all([runJsTests(solution, entry, tests), runJsTests(starter, entry, tests)]);
    if (!ref.every((r) => r.pass)) {
      log.info("coding_challenge_rejected", { title, reason: "reference solution failed its own tests", failed: ref.filter((r) => !r.pass).length });
      continue;
    }
    if (empty.every((r) => r.pass)) continue; // tests that an empty function passes check nothing
    seen.add(title.toLowerCase());
    const skills = c.skills.map((s) => jobSkills.find((j) => skillMatchesStrict(s, j)) ?? jobSkills.find((j) => j.toLowerCase() === s.toLowerCase())).filter((s): s is string => !!s);
    const difficulty = (["Easy", "Medium", "Hard"].includes(c.difficulty) ? c.difficulty : "Medium") as Difficulty;
    out.push({ title, difficulty, languages: ["JavaScript"], description: c.description.trim().slice(0, 2000), entry, starter, solution, signals: [], tests, skills: [...new Set(skills)] });
  }
  return out;
}

async function requestChallenges(job: JobBrief, n: number, avoid: string[]) {
  const avoidText = avoid.length ? `\n\nDo not repeat these challenges: ${avoid.join("; ")}.` : "";
  let res: { text: string; model: string };
  try {
    res = await openaiJson({ system: CODING_SYSTEM, content: [{ type: "input_text", text: codingPrompt(job, n) + avoidText }], schema: CHALLENGES_JSON_SCHEMA, schemaName: "challenges", maxOutputTokens: 12_000, timeoutMs: 180_000 });
  } catch (e) {
    if (!(e instanceof OpenAIError)) throw e;
    log.error("openai_error", { op: "challenges", kind: e.kind, status: e.status, message: e.message.slice(0, 300) });
    throw new ApiError(502, "The AI service couldn't generate coding challenges right now.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(res.text);
  } catch {
    return { usable: [] as GeneratedChallenge[], model: res.model };
  }
  return { usable: await validateChallenges(raw, job), model: res.model };
}

/**
 * Generate `n` executable, job-relevant logic challenges with OpenAI. Challenges that fail validation
 * are asked for once more. Throws ApiError when none usable come back.
 */
export async function generateChallenges(job: JobBrief, n: number): Promise<{ challenges: GeneratedChallenge[]; model: string }> {
  if (!openaiConfigured()) throw new ApiError(503, "AI generation isn't configured: set OPENAI_API_KEY and OPENAI_MODEL on the server.");
  const first = await requestChallenges(job, n, []);
  let challenges = first.usable.slice(0, n);
  if (challenges.length < n) {
    const more = await requestChallenges(job, n - challenges.length, challenges.map((c) => c.title)).catch(() => ({ usable: [] as GeneratedChallenge[], model: first.model }));
    const titles = new Set(challenges.map((c) => c.title.toLowerCase()));
    challenges = [...challenges, ...more.usable.filter((c) => !titles.has(c.title.toLowerCase()))].slice(0, n);
  }
  log.info("coding_challenges_generated", { jobId: job.id, requested: n, usable: challenges.length, model: first.model });
  if (!challenges.length) throw new ApiError(502, "The AI returned no usable coding challenges.");
  return { challenges, model: first.model };
}
