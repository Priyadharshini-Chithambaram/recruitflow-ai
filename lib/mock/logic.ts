// Pure, deterministic business rules for the mock workflow.
// Nothing in here calls an AI model, executes code or talks to a network.
import type {
  Application,
  AssessmentResult,
  Candidate,
  Challenge,
  Interview,
  Interviewer,
  Job,
  ScreeningResult,
  Stage,
} from "./types";

/* ------------------------------------------------------------------ */
/* Documented thresholds                                               */
/* ------------------------------------------------------------------ */
export const SCREENING_THRESHOLD = 70; // resume match >= 70% → eligible for assessment
export const ASSESSMENT_PASS = 70; // assessment overall >= 70% → pass
export const SKILL_CONFIDENCE_THRESHOLD = 80; // < 80% → potential exaggeration flag (no auto-reject)
export const ASSESSMENT_QUESTION_COUNT = 40;

/* ------------------------------------------------------------------ */
/* Clock — today's local date (name kept for existing imports)        */
/* ------------------------------------------------------------------ */
export const pad = (n: number) => String(n).padStart(2, "0");
const localISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const DEMO_TODAY = localISO(new Date());
export const nowStamp = () => {
  const d = new Date();
  return `${localISO(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const addDaysISO = (iso: string, days: number) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const dayKey = (iso: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00`).getDay()] ?? "Mon";
export const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
export const relTime = (stamp: string) => {
  const day = stamp.slice(0, 10);
  if (day === DEMO_TODAY) return `Today ${stamp.slice(11, 16)}`;
  if (day === addDaysISO(DEMO_TODAY, -1)) return `Yesterday ${stamp.slice(11, 16)}`;
  return stamp.slice(0, 16);
};

/* ------------------------------------------------------------------ */
/* Stage helpers                                                        */
/* ------------------------------------------------------------------ */
export const pipelineStages: Stage[] = ["Applied", "Screening", "Assessment", "Technical", "HR Round", "Offer", "Hired"];
export const allStages: Stage[] = [...pipelineStages, "Rejected"];
export const statusForStage = (s: Stage): Application["status"] =>
  s === "Applied" ? "New" : s === "Hired" || s === "Offer" ? "Selected" : s === "Rejected" ? "Rejected" : "In Progress";

/* ------------------------------------------------------------------ */
/* Resume screening (simulated AI job matching)                         */
/* ------------------------------------------------------------------ */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, "");
/** Words of a skill name; a "js" suffix/word is dropped so "Node.js", "NodeJS" and "Node" are equal. */
const skillWords = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w && w !== "js")
    .map((w) => (w.length > 4 && w.endsWith("js") ? w.slice(0, -2) : w));
/**
 * Whole-word skill match used by resume screening: equal after normalising, or every word of one name
 * appears in the other ("Tailwind" ~ "Tailwind CSS"). Substrings don't count, so "Java" ≠ "JavaScript"
 * and "SQL" ≠ "PostgreSQL".
 */
export const skillMatchesStrict = (have: string, want: string) => {
  const a = norm(have);
  const b = norm(want);
  if (!a || !b) return false;
  if (a === b) return true;
  const wa = skillWords(have);
  const wb = skillWords(want);
  if (!wa.length || !wb.length) return false;
  if (wa.join("") === wb.join("")) return true;
  return wb.every((w) => wa.includes(w)) || wa.every((w) => wb.includes(w));
};
/** Loose substring match — still used by the assessment, question-bank and interviewer modules (not yet migrated). */
export const skillMatches = (have: string, want: string) => {
  const a = norm(have);
  const b = norm(want);
  if (!a || !b) return false;
  return a === b || (a.length > 2 && b.includes(a)) || (b.length > 2 && a.includes(b));
};
export const hasSkill = (skills: string[], want: string) => skills.some((s) => skillMatches(s, want));
const hasSkillStrict = (skills: string[], want: string) => skills.some((s) => skillMatchesStrict(s, want));

type ScreenInput = Pick<Candidate, "skills" | "experience" | "resume">;

export function screenCandidate(c: ScreenInput, job: Job, at: string): ScreeningResult {
  const required = job.skills.length ? job.skills : ["Communication"];
  const matchedSkills = required.filter((s) => hasSkillStrict(c.skills, s));
  const missingSkills = required.filter((s) => !hasSkillStrict(c.skills, s));
  const optionalMatched = job.optionalSkills.filter((s) => hasSkillStrict(c.skills, s));

  const skillPart = (matchedSkills.length / required.length) * 60;

  let experienceScore: number;
  let experienceNote: string;
  if (c.experience < job.minExp) {
    experienceScore = Math.max(0, c.experience / Math.max(1, job.minExp));
    experienceNote = `${c.experience} yrs is below the ${job.minExp}–${job.maxExp} yrs requirement.`;
  } else if (c.experience > job.maxExp + 3) {
    experienceScore = 0.85;
    experienceNote = `${c.experience} yrs is well above the ${job.minExp}–${job.maxExp} yrs band (possible over-qualification).`;
  } else {
    experienceScore = 1;
    experienceNote = `${c.experience} yrs fits the ${job.minExp}–${job.maxExp} yrs requirement.`;
  }
  const expPart = experienceScore * 25;

  const edu = c.resume.education;
  const degreeRx = /(b\.?\s?tech|b\.?\s?e\b|bachelor|b\.?\s?sc|bca|bba|b\.?\s?des|m\.?\s?tech|master|mba|m\.?\s?sc|mca|ph\.?d)/i;
  const hasDegree = edu.some((e) => degreeRx.test(e.degree));
  const educationScore = hasDegree ? 1 : edu.length ? 0.6 : 0.4;
  const educationNote = hasDegree
    ? `${edu[0]?.degree ?? "Degree"} meets "${job.education}".`
    : edu.length
      ? `Education listed (${edu[0]?.degree}) but does not clearly meet "${job.education}".`
      : `No education details found — requirement: "${job.education}".`;
  const eduPart = educationScore * 15;

  const bonus = Math.min(5, optionalMatched.length * 2);
  const score = Math.max(0, Math.min(100, Math.round(skillPart + expPart + eduPart + bonus)));

  const evidence = matchedSkills.map((skill) => {
    for (const w of c.resume.workHistory) {
      const h = w.highlights.find((x) => x.toLowerCase().includes(skill.toLowerCase()));
      if (h) return { requirement: skill, snippet: h, source: `Experience · ${w.company}` };
    }
    return { requirement: skill, snippet: `"${skill}" listed in the skills section.`, source: "Skills section" };
  });

  const strengths = [
    `${matchedSkills.length} of ${required.length} required skills found in resume.`,
    ...(experienceScore === 1 ? [experienceNote] : []),
    ...(optionalMatched.length ? [`Nice-to-have skills: ${optionalMatched.join(", ")}.`] : []),
  ];
  const concerns = [
    ...(missingSkills.length ? [`No resume evidence for: ${missingSkills.join(", ")}.`] : []),
    ...(experienceScore < 1 ? [experienceNote] : []),
    ...(!hasDegree ? [educationNote] : []),
  ];

  return {
    score,
    matchedSkills,
    missingSkills,
    optionalMatched,
    experienceScore: Math.round(experienceScore * 100),
    experienceNote,
    educationScore: Math.round(educationScore * 100),
    educationNote,
    evidence,
    strengths,
    concerns,
    decision: score >= SCREENING_THRESHOLD ? "Eligible" : "Rejected",
    threshold: SCREENING_THRESHOLD,
    screenedAt: at,
  };
}

/* ------------------------------------------------------------------ */
/* Coding challenge — SIMULATED evaluation (no code execution)          */
/* ------------------------------------------------------------------ */
export function simulateCodeEvaluation(code: string, ch: Challenge): boolean[] {
  const body = code.replace(/\s+/g, "");
  const starter = ch.starter.replace(/\s+/g, "");
  const added = Math.max(0, body.length - starter.length);
  const lower = code.toLowerCase();
  const signalHits = ch.signals.filter((s) => lower.includes(s.toLowerCase())).length;
  const hasReturn = /return|res\.(json|send)/.test(code);
  // Each successive "test" needs a bit more evidence of a real attempt.
  return ch.tests.map((_, i) => added > 25 + i * 15 && hasReturn && signalHits >= Math.min(ch.signals.length, 1 + i));
}

/* ------------------------------------------------------------------ */
/* Skill validation                                                     */
/* ------------------------------------------------------------------ */
export interface SkillValidationRow {
  skill: string;
  claimed: boolean;
  resumeEvidence: number;
  resumeSnippet: string;
  assessmentEvidence: number | null;
  confidence: number;
  flag: boolean;
}
export interface SkillValidation {
  rows: SkillValidationRow[];
  overall: number;
  flagged: string[];
  hasAssessment: boolean;
}

export function validateSkills(c: Candidate, job: Job, result?: AssessmentResult): SkillValidation {
  const tech = result?.sections.find((s) => s.category === "Technical")?.score ?? result?.overall ?? null;
  const rows: SkillValidationRow[] = job.skills.map((skill) => {
    const claimed = hasSkill(c.skills, skill);
    let snippet = "";
    for (const w of c.resume.workHistory) {
      const h = w.highlights.find((x) => x.toLowerCase().includes(skill.toLowerCase()));
      if (h) {
        snippet = `${h} — ${w.company}`;
        break;
      }
    }
    const resumeEvidence = claimed ? (snippet ? 90 : 75) : 20;
    if (!snippet) snippet = claimed ? "Listed in skills section only (no project/experience evidence)." : "Not mentioned in resume.";
    const fromResult = result ? (result.skillScores[skill] ?? tech) : null;
    const assessmentEvidence = fromResult === null || fromResult === undefined ? null : Math.round(fromResult);
    const confidence =
      assessmentEvidence === null ? Math.round(resumeEvidence * 0.5) : Math.round(resumeEvidence * 0.4 + assessmentEvidence * 0.6);
    return {
      skill,
      claimed,
      resumeEvidence,
      resumeSnippet: snippet,
      assessmentEvidence,
      confidence,
      flag: claimed && assessmentEvidence !== null && confidence < SKILL_CONFIDENCE_THRESHOLD,
    };
  });
  const overall = rows.length ? Math.round(rows.reduce((a, r) => a + r.confidence, 0) / rows.length) : 0;
  return { rows, overall, flagged: rows.filter((r) => r.flag).map((r) => r.skill), hasAssessment: Boolean(result) };
}

export const compositeScore = (match: number, assessment: number, skill: number) =>
  Math.round(match * 0.3 + assessment * 0.5 + skill * 0.2);

/* ------------------------------------------------------------------ */
/* Interviewer recommendation                                           */
/* ------------------------------------------------------------------ */
export interface InterviewerRecommendation {
  interviewer: Interviewer;
  score: number;
  skillMatch: string[];
  domainMatch: boolean;
  slotAvailable: boolean | null;
  conflict: Interview | null;
  weeklyLoad: number;
  reasons: string[];
}

export function findConflict(
  interviews: Interview[],
  interviewerId: string,
  date: string,
  time: string,
  duration: number,
  ignoreId?: string
): Interview | null {
  const start = toMinutes(time);
  const end = start + duration;
  return (
    interviews.find(
      (i) =>
        i.id !== ignoreId &&
        i.status !== "Cancelled" &&
        i.interviewerId === interviewerId &&
        i.date === date &&
        toMinutes(i.time) < end &&
        toMinutes(i.time) + i.duration > start
    ) ?? null
  );
}

export function recommendInterviewers(
  job: Job,
  interviewers: Interviewer[],
  interviews: Interview[],
  slot?: { date: string; time: string; duration: number }
): InterviewerRecommendation[] {
  return interviewers
    .map((iv) => {
      const skillMatch = job.skills.filter((s) => hasSkill(iv.skills, s));
      const domainMatch = iv.domains.includes(job.department);
      const weeklyLoad = interviews.filter(
        (i) => i.interviewerId === iv.id && i.status === "Scheduled" && i.date >= addDaysISO(DEMO_TODAY, -3) && i.date <= addDaysISO(DEMO_TODAY, 7)
      ).length;
      const conflict = slot ? findConflict(interviews, iv.id, slot.date, slot.time, slot.duration) : null;
      const slotAvailable = slot ? iv.availability.includes(`${dayKey(slot.date)}-${slot.time.slice(0, 2)}:00`) : null;

      const skillPts = (skillMatch.length / Math.max(1, job.skills.length)) * 50;
      const domainPts = domainMatch ? 20 : 0;
      const expPts = Math.min(1, iv.experienceYears / 12) * 10;
      const availPts = slot
        ? conflict
          ? 0
          : slotAvailable
            ? 20
            : 8
        : Math.max(0, 1 - weeklyLoad / Math.max(1, iv.maxPerWeek)) * 20;
      const score = Math.round(skillPts + domainPts + expPts + availPts);

      const reasons = [
        skillMatch.length ? `Covers ${skillMatch.length}/${job.skills.length} required skills (${skillMatch.join(", ")})` : "No direct skill overlap",
        domainMatch ? `${job.department} domain expertise` : `Domain: ${iv.domains.join(", ")}`,
        `${iv.experienceYears} yrs experience`,
        slot
          ? conflict
            ? `Conflict: already interviewing at ${conflict.time}`
            : slotAvailable
              ? "Marked available for this slot"
              : "Free, but slot not in published availability"
          : `${weeklyLoad}/${iv.maxPerWeek} interviews this week`,
      ];
      return { interviewer: iv, score, skillMatch, domainMatch, slotAvailable, conflict, weeklyLoad, reasons };
    })
    .sort((a, b) => b.score - a.score);
}

/* ------------------------------------------------------------------ */
/* Mock meeting links — clearly fake, never created with a provider    */
/* ------------------------------------------------------------------ */
export function mockMeetingLink(provider: string, seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const code = h.toString(36).padStart(9, "x").slice(0, 9);
  if (provider === "Google Meet") return `https://meet.mock.talentflow.demo/${code.slice(0, 3)}-${code.slice(3, 7)}-${code.slice(7)}`;
  if (provider === "Zoom") return `https://zoom.mock.talentflow.demo/j/${h % 1000000000}`;
  if (provider === "Microsoft Teams") return `https://teams.mock.talentflow.demo/l/meetup/${code}`;
  return "";
}

export const hash = (s: string) => {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};
