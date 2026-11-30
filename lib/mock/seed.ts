// Initial state of the browser store. It is intentionally EMPTY: every record comes from the
// database (jobs, candidates, applications, assessments, results) or is created by users while
// they work. No sample/dummy data is loaded.
import { pickChallenges } from "./question-bank";
import type { DbState, StageCfg } from "./types";

// 5: dummy sample data removed; any cached copy of the old sample data in localStorage is discarded
export const SCHEMA_VERSION = 5;

export const workflowTemplates: Record<string, StageCfg[]> = {
  "Software Developer": [
    { name: "Resume Screening", type: "Resume Screening", mandatory: true, pass: 70 },
    { name: "Online Assessment", type: "Aptitude Assessment", mandatory: true, pass: 70 },
    { name: "Technical Interview", type: "Technical Interview", mandatory: true, pass: 3 },
    { name: "HR Interview", type: "HR Interview", mandatory: true, pass: 3 },
    { name: "Final Decision", type: "Custom Stage", mandatory: true, pass: 0 },
  ],
  "HR Executive": [
    { name: "Resume Screening", type: "Resume Screening", mandatory: true, pass: 70 },
    { name: "HR Knowledge Assessment", type: "Aptitude Assessment", mandatory: true, pass: 70 },
    { name: "Functional Interview", type: "Technical Interview", mandatory: true, pass: 3 },
    { name: "HR Interview", type: "HR Interview", mandatory: true, pass: 3 },
  ],
  "UI/UX Designer": [
    { name: "Resume & Portfolio Screening", type: "Resume Screening", mandatory: true, pass: 70 },
    { name: "Design Assessment", type: "Aptitude Assessment", mandatory: true, pass: 70 },
    { name: "Design Interview", type: "Technical Interview", mandatory: true, pass: 3 },
    { name: "HR Interview", type: "HR Interview", mandatory: true, pass: 3 },
  ],
};
export const stageTypes = ["Resume Screening", "Aptitude Assessment", "Reasoning Assessment", "Coding Assessment", "Technical Interview", "Practical Assignment", "HR Interview", "Custom Stage"];

export function buildSeed(): DbState {
  return {
    schema: SCHEMA_VERSION,
    counters: { J: 1, C: 1, APP: 1, I: 1, F: 1, O: 1, N: 1, L: 1, A: 1, R: 1, Q: 1, NOTE: 1 },
    users: [],
    jobs: [],
    candidates: [],
    applications: [],
    questions: [],
    challenges: [],
    assessments: [],
    invitations: [],
    drafts: {},
    results: [],
    interviewers: [],
    interviews: [],
    feedbacks: [],
    offers: [],
    notifications: [],
    activity: [],
  };
}

export { pickChallenges };
