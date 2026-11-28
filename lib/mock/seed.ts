// Builds the initial mock database. Every derived value (match scores, assessment results,
// stage histories) is computed from the same rules the live workflow uses, so seed data and
// data created during a demo session behave identically.
import { allocate, bankQuestions, challengeSeed, codingSupported, generateAssessmentQuestions, pickChallenges } from "./question-bank";
import { ASSESSMENT_PASS, hash, mockMeetingLink, pipelineStages, screenCandidate, statusForStage } from "./logic";
import type {
  ActivityEvent,
  AppNotification,
  Application,
  Assessment,
  AssessmentCategory,
  AssessmentResult,
  Candidate,
  CandidateSource,
  DbState,
  Feedback,
  Interview,
  Interviewer,
  Invitation,
  Job,
  Offer,
  Recommendation,
  Stage,
  StageCfg,
  User,
} from "./types";

export const SCHEMA_VERSION = 4; // 4: invitations/results server-owned; answer keys no longer persisted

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

const eng = workflowTemplates["Software Developer"] ?? [];
const mkJob = (j: Omit<Job, "experience" | "responsibilities" | "workflow"> & { responsibilities?: string[]; workflow?: StageCfg[] }): Job => ({
  responsibilities: [],
  workflow: eng,
  ...j,
  experience: `${j.minExp}–${j.maxExp} yrs`,
});

const ENG_CATS: AssessmentCategory[] = ["Aptitude", "Reasoning", "Technical", "Coding"];
const NON_ENG_CATS: AssessmentCategory[] = ["Aptitude", "Reasoning", "Technical"];

export const seedJobs: Job[] = [
  mkJob({ id: "J-101", title: "React Developer", department: "Engineering", location: "Bengaluru · Hybrid", minExp: 2, maxExp: 5, vacancies: 3, status: "Active", createdAt: "2026-08-02", type: "Full-time", salary: "₹12–20 LPA", summary: "Build delightful, accessible product UIs in React and TypeScript for our hiring platform.", responsibilities: ["Ship features end-to-end in React", "Own component quality and accessibility", "Collaborate with design and backend"], education: "B.E./B.Tech in CS or equivalent", skills: ["React", "TypeScript", "JavaScript", "Redux", "CSS"], optionalSkills: ["Next.js", "Testing", "GraphQL"], assessmentCategories: ENG_CATS }),
  mkJob({ id: "J-102", title: "Node.js Developer", department: "Engineering", location: "Remote", minExp: 3, maxExp: 6, vacancies: 2, status: "Active", createdAt: "2026-08-10", type: "Full-time", salary: "₹14–24 LPA", summary: "Design and scale the REST services and data pipelines behind TalentFlow.", responsibilities: ["Build and operate Node.js services", "Model data in PostgreSQL", "Own API reliability"], education: "B.E./B.Tech in CS or equivalent", skills: ["Node.js", "Express", "PostgreSQL", "REST APIs", "TypeScript"], optionalSkills: ["Docker", "AWS", "MongoDB"], assessmentCategories: ENG_CATS }),
  mkJob({ id: "J-103", title: "Full Stack Developer", department: "Engineering", location: "Chennai · Onsite", minExp: 4, maxExp: 8, vacancies: 2, status: "Active", createdAt: "2026-08-21", type: "Full-time", salary: "₹18–30 LPA", summary: "Own features across our React front end and Node.js back end.", responsibilities: ["Deliver full-stack features", "Mentor junior engineers", "Improve performance and observability"], education: "B.E./B.Tech in CS or equivalent", skills: ["React", "Node.js", "TypeScript", "PostgreSQL", "REST APIs"], optionalSkills: ["GraphQL", "Docker", "Redis"], assessmentCategories: ENG_CATS }),
  mkJob({ id: "J-104", title: "HR Executive", department: "People", location: "Mumbai · Onsite", minExp: 1, maxExp: 3, vacancies: 1, status: "Active", createdAt: "2026-09-08", type: "Full-time", salary: "₹5–8 LPA", summary: "Run onboarding and HR operations for a fast-growing team.", responsibilities: ["Coordinate onboarding", "Maintain HR records", "Support payroll"], education: "Bachelor's degree; MBA (HR) preferred", skills: ["Onboarding", "Talent Sourcing", "ATS", "HR Operations", "Payroll"], optionalSkills: ["HRIS", "Interviewing"], assessmentCategories: NON_ENG_CATS, workflow: workflowTemplates["HR Executive"] }),
  mkJob({ id: "J-105", title: "UI/UX Designer", department: "Design", location: "Bengaluru · Hybrid", minExp: 2, maxExp: 5, vacancies: 2, status: "Active", createdAt: "2026-09-05", type: "Full-time", salary: "₹10–18 LPA", summary: "Shape the end-to-end recruiter and candidate experience.", responsibilities: ["Run discovery and usability research", "Own the design system", "Prototype and validate flows"], education: "B.Des or equivalent design degree", skills: ["Figma", "Design Systems", "Prototyping", "User Research", "UI/UX"], optionalSkills: ["UX Writing"], assessmentCategories: NON_ENG_CATS, workflow: workflowTemplates["UI/UX Designer"] }),
  mkJob({ id: "J-106", title: "Business Analyst", department: "Product", location: "Pune · Hybrid", minExp: 3, maxExp: 6, vacancies: 1, status: "Closed", createdAt: "2026-07-14", type: "Contract", salary: "₹12–16 LPA", summary: "Translate business needs into clear product requirements.", responsibilities: ["Gather and document requirements", "Build dashboards", "Manage stakeholders"], education: "Bachelor's degree; MBA preferred", skills: ["SQL", "Jira", "Tableau", "Requirements Analysis", "Stakeholder Management"], optionalSkills: ["Python"], assessmentCategories: NON_ENG_CATS }),
  mkJob({ id: "J-107", title: "DevOps Engineer", department: "Engineering", location: "Hyderabad · Hybrid", minExp: 3, maxExp: 7, vacancies: 1, status: "Draft", createdAt: "2026-10-26", type: "Full-time", salary: "₹16–26 LPA", summary: "Automate our infrastructure and release pipeline.", responsibilities: ["Own CI/CD", "Manage cloud infrastructure"], education: "B.E./B.Tech in CS or equivalent", skills: ["Docker", "AWS", "Kubernetes", "Terraform", "CI/CD"], optionalSkills: ["Python"], assessmentCategories: ENG_CATS }),
];

export const seedInterviewers: Interviewer[] = [
  { id: "IV-1", name: "Ravi Kumar", email: "ravi@talentflow.demo", title: "Staff Engineer", department: "Engineering", skills: ["React", "TypeScript", "Node.js", "JavaScript", "System Design"], domains: ["Engineering"], experienceYears: 11, maxPerWeek: 6, availability: ["Mon-10:00", "Mon-11:00", "Tue-14:00", "Tue-15:00", "Wed-10:00", "Thu-16:00", "Fri-10:00", "Fri-11:00", "Fri-16:00", "Sat-10:00"], bio: "Front-end platform lead; interviews for React and full-stack roles." },
  { id: "IV-2", name: "Lakshmi Prasad", email: "lakshmi@talentflow.demo", title: "Engineering Manager", department: "Engineering", skills: ["Node.js", "Express", "PostgreSQL", "AWS", "REST APIs"], domains: ["Engineering"], experienceYears: 14, maxPerWeek: 5, availability: ["Mon-14:00", "Tue-10:00", "Tue-11:00", "Wed-14:00", "Wed-15:00", "Thu-11:00", "Fri-14:00", "Fri-15:00"], bio: "Backend & data platform manager." },
  { id: "IV-3", name: "Imran Khan", email: "imran@talentflow.demo", title: "Senior Engineer", department: "Engineering", skills: ["React", "Redux", "JavaScript", "CSS", "Testing"], domains: ["Engineering"], experienceYears: 7, maxPerWeek: 5, availability: ["Mon-15:00", "Tue-16:00", "Wed-11:00", "Thu-10:00", "Thu-14:00", "Fri-12:00"], bio: "UI engineer focused on testing and code quality." },
  { id: "IV-4", name: "Neha Kapoor", email: "neha@talentflow.demo", title: "Design Lead", department: "Design", skills: ["Figma", "Design Systems", "Prototyping", "User Research", "UI/UX"], domains: ["Design"], experienceYears: 9, maxPerWeek: 4, availability: ["Mon-11:00", "Tue-11:00", "Wed-16:00", "Thu-15:00", "Fri-11:00"], bio: "Leads product design and the design system." },
  { id: "IV-5", name: "Suresh Babu", email: "suresh@talentflow.demo", title: "Principal Engineer", department: "Engineering", skills: ["SQL", "Tableau", "Python", "Kafka", "System Design", "Requirements Analysis"], domains: ["Engineering", "Product"], experienceYears: 16, maxPerWeek: 4, availability: ["Tue-15:00", "Wed-15:00", "Thu-15:00", "Fri-15:00"], bio: "Architecture and analytics; interviews product/BA roles." },
  { id: "IV-6", name: "Karan Malhotra", email: "karan@talentflow.demo", title: "HR Business Partner", department: "People", skills: ["Talent Sourcing", "HR Operations", "Onboarding", "Payroll", "ATS"], domains: ["People"], experienceYears: 10, maxPerWeek: 5, availability: ["Mon-10:00", "Wed-10:00", "Thu-10:00", "Fri-10:00"], bio: "Functional interviewer for People-team roles." },
];

export const seedUsers: User[] = [
  { id: "HR-1", name: "Anjali Rao", email: "anjali@talentflow.demo", title: "Head of Talent", role: "hr" },
  ...seedInterviewers.map<User>((iv) => ({ id: `U-${iv.id}`, name: iv.name, email: iv.email, title: iv.title, role: "interviewer", interviewerId: iv.id })),
];

/* ------------------------------------------------------------------ */
/* Candidates                                                           */
/* ------------------------------------------------------------------ */
type Raw = {
  n: number;
  name: string;
  job: string;
  exp: number;
  title: string;
  skills: string[];
  stage: Stage;
  applied: string;
  source: CandidateSource;
  degree?: string;
  reason?: string;
  company?: string;
};
const raw: Raw[] = [
  { n: 2001, name: "Aarav Sharma", job: "J-101", exp: 3, title: "Frontend Engineer", skills: ["React", "TypeScript", "Redux", "JavaScript"], stage: "Assessment", applied: "2026-10-22", source: "LinkedIn", company: "Zentrix Labs" },
  { n: 2002, name: "Priya Nair", job: "J-101", exp: 4, title: "UI Engineer", skills: ["React", "Next.js", "TypeScript", "CSS", "JavaScript"], stage: "Offer", applied: "2026-09-12", source: "Referral", company: "PixelCraft" },
  { n: 2003, name: "Rohan Mehta", job: "J-102", exp: 5, title: "Backend Engineer", skills: ["Node.js", "PostgreSQL", "AWS", "Express", "REST APIs"], stage: "Hired", applied: "2026-08-25", source: "LinkedIn", company: "CloudNine Systems" },
  { n: 2004, name: "Sneha Iyer", job: "J-103", exp: 6, title: "Software Engineer II", skills: ["React", "Node.js", "GraphQL", "TypeScript"], stage: "Technical", applied: "2026-10-02", source: "Careers page", company: "Finlytics" },
  { n: 2005, name: "Karthik Raj", job: "J-103", exp: 7, title: "Senior Developer", skills: ["Java", "React", "Docker", "Node.js", "PostgreSQL", "TypeScript"], stage: "Technical", applied: "2026-10-05", source: "Job board", company: "Infobyte" },
  { n: 2006, name: "Ananya Gupta", job: "J-104", exp: 2, title: "HR Associate", skills: ["Onboarding", "HRIS", "Payroll", "ATS"], stage: "Offer", applied: "2026-09-15", source: "Referral", degree: "MBA (HR)", company: "PeopleFirst" },
  { n: 2007, name: "Vikram Singh", job: "J-102", exp: 4, title: "API Developer", skills: ["Node.js", "Express", "MongoDB", "REST APIs", "PostgreSQL"], stage: "HR Round", applied: "2026-09-30", source: "LinkedIn", company: "Apexsoft" },
  { n: 2008, name: "Meera Pillai", job: "J-105", exp: 3, title: "Product Designer", skills: ["Figma", "Prototyping", "User Research", "Design Systems"], stage: "Technical", applied: "2026-10-06", source: "Careers page", degree: "B.Des, Interaction Design", company: "Studio Nine" },
  { n: 2009, name: "Arjun Reddy", job: "J-101", exp: 2, title: "Junior Developer", skills: ["React", "JavaScript", "CSS", "Redux"], stage: "Technical", applied: "2026-10-08", source: "Job board", company: "Brightpath" },
  { n: 2010, name: "Divya Krishnan", job: "J-106", exp: 5, title: "Business Analyst", skills: ["SQL", "Jira", "Tableau", "Requirements Analysis"], stage: "Offer", applied: "2026-09-02", source: "Referral", degree: "B.E. + MBA", company: "Northwind" },
  { n: 2011, name: "Rahul Verma", job: "J-103", exp: 5, title: "Full Stack Dev", skills: ["Vue", "Node.js", "Redis", "PostgreSQL", "REST APIs"], stage: "Technical", applied: "2026-10-01", source: "LinkedIn", company: "Kitebird" },
  { n: 2012, name: "Ishita Bose", job: "J-105", exp: 4, title: "UX Designer", skills: ["Figma", "Design Systems", "UX Writing", "Prototyping"], stage: "Rejected", applied: "2026-09-10", source: "LinkedIn", degree: "B.Des, Communication Design", reason: "Candidate declined the offer.", company: "Lumen" },
  { n: 2013, name: "Nikhil Joshi", job: "J-102", exp: 6, title: "Tech Lead", skills: ["Node.js", "Kafka", "Kubernetes", "Express", "TypeScript", "AWS"], stage: "Technical", applied: "2026-10-09", source: "Referral", company: "Streamly" },
  { n: 2014, name: "Pooja Desai", job: "J-104", exp: 3, title: "Talent Partner", skills: ["Sourcing", "ATS", "Interviewing"], stage: "Applied", applied: "2026-10-27", source: "Careers page", degree: "BBA", company: "HireRight" },
  { n: 2015, name: "Siddharth Rao", job: "J-101", exp: 5, title: "Senior Frontend", skills: ["React", "CSS", "Testing", "Performance"], stage: "Rejected", applied: "2026-10-12", source: "Job board", company: "Webnest" },
  { n: 2016, name: "Kavya Menon", job: "J-103", exp: 3, title: "Software Engineer", skills: ["React", "Python", "FastAPI", "TypeScript", "PostgreSQL"], stage: "Rejected", applied: "2026-09-26", source: "Careers page", reason: "Technical interview recommendation: No Hire.", company: "Datawise" },
  { n: 2017, name: "Farhan Ali", job: "J-102", exp: 2, title: "Backend Developer", skills: ["Node.js", "MongoDB", "Express"], stage: "Rejected", applied: "2026-08-18", source: "Job board", company: "Quickcart" },
  { n: 2018, name: "Lavanya Subramanian", job: "J-101", exp: 3, title: "Frontend Developer", skills: ["React", "JavaScript", "TypeScript", "CSS", "Testing"], stage: "Assessment", applied: "2026-09-20", source: "LinkedIn", company: "Orbitly" },
  { n: 2019, name: "Manoj Kumar", job: "J-103", exp: 9, title: "Java Developer", skills: ["Java", "Spring", "Angular"], stage: "Rejected", applied: "2026-08-28", source: "Job board", company: "Techmahal" },
  { n: 2020, name: "Tanvi Shah", job: "J-105", exp: 2, title: "Junior UI Designer", skills: ["Figma", "Prototyping", "UI/UX", "User Research"], stage: "Assessment", applied: "2026-10-24", source: "Careers page", degree: "B.Des, Visual Design", company: "Designhive" },
  { n: 2021, name: "Gaurav Patil", job: "J-102", exp: 4, title: "Node.js Engineer", skills: ["Node.js", "Express", "PostgreSQL", "REST APIs", "Docker"], stage: "Rejected", applied: "2026-09-18", source: "LinkedIn", reason: "Assessment score below the 70% pass mark.", company: "Bytecore" },
  { n: 2022, name: "Neha Rao", job: "J-104", exp: 1, title: "HR Intern", skills: ["Onboarding", "Talent Sourcing", "ATS", "HR Operations"], stage: "Assessment", applied: "2026-10-25", source: "Referral", degree: "MBA (HR)", company: "Talentora" },
  { n: 2023, name: "Aditya Menon", job: "J-101", exp: 1, title: "Graduate Developer", skills: ["JavaScript", "HTML", "CSS"], stage: "Rejected", applied: "2026-08-08", source: "Careers page", company: "Freelance" },
  { n: 2024, name: "Ritika Jain", job: "J-106", exp: 4, title: "Data Analyst", skills: ["SQL", "Excel", "Power BI"], stage: "Rejected", applied: "2026-07-28", source: "Job board", degree: "B.Com", company: "Retailytics" },
];

const cities = ["Bengaluru", "Chennai", "Mumbai", "Pune", "Hyderabad"];
const highlightFor = (skill: string, i: number) =>
  [`Built and shipped production features using ${skill}`, `Led a ${skill} migration that cut load times by 30%`, `Mentored two engineers on ${skill} best practices`][i % 3] as string;

function buildCandidate(r: Raw, i: number): Candidate {
  const slug = r.name.toLowerCase().replace(/\s+/g, ".");
  const evidenced = r.skills.slice(0, Math.min(3, r.skills.length - 1 || 1));
  return {
    id: `C-${r.n}`,
    name: r.name,
    email: `${slug}@mail.com`,
    phone: `+91 98${String(4510000 + i * 7919).slice(0, 8)}`,
    location: cities[i % cities.length] ?? "Bengaluru",
    designation: r.title,
    experience: r.exp,
    skills: r.skills,
    source: r.source,
    addedAt: r.applied,
    verifiedByHr: true,
    notes: [],
    resume: {
      fileName: `${r.name.replace(/\s+/g, "_")}_Resume.pdf`,
      uploadedAt: r.applied,
      summary: `${r.title} with ${r.exp}+ years of experience working with ${r.skills.join(", ")}.`,
      workHistory: [
        { company: r.company ?? "Acme Corp", role: r.title, duration: `${2026 - Math.min(r.exp, 3)} – Present`, highlights: evidenced.map(highlightFor) },
        ...(r.exp > 3 ? [{ company: "Previous Co.", role: "Associate", duration: `${2026 - r.exp} – ${2026 - 3}`, highlights: ["Delivered client projects on schedule"] }] : []),
      ],
      education: [{ degree: r.degree ?? "B.Tech, Computer Science", institution: "Anna University", year: String(2026 - r.exp - 1) }],
      certifications: [],
      aiExtracted: false,
    },
    jobId: r.job,
    stage: r.stage,
    status: statusForStage(r.stage),
    match: 0,
  };
}

/** Rough "how far did this application get" — used to build stage history for rejected seeds. */
const reached: Record<number, Stage> = { 2012: "Offer", 2015: "Screening", 2016: "Technical", 2017: "Screening", 2019: "Screening", 2021: "Assessment", 2023: "Screening", 2024: "Screening" };

function buildHistory(app: Application, finalStage: Stage, n: number, reason?: string) {
  const top = finalStage === "Rejected" ? (reached[n] ?? "Screening") : finalStage;
  const path = pipelineStages.slice(0, pipelineStages.indexOf(top) + 1);
  let d = app.appliedAt;
  const step = (s: string, k: number) => {
    const dt = new Date(`${s}T00:00:00`);
    dt.setDate(dt.getDate() + k);
    const iso = dt.toISOString().slice(0, 10);
    return iso > "2026-10-30" ? "2026-10-30" : iso;
  };
  app.history = path.map((s, i) => {
    if (i > 0) d = step(d, 3 + (i % 3));
    const note =
      s === "Applied" ? "Application received" : s === "Screening" ? "AI resume screening" : s === "Assessment" ? "Eligible — assessment stage" : s === "Technical" ? "Assessment passed" : s === "HR Round" ? "Technical interview positive" : s === "Offer" ? "Final decision: Selected" : "Offer accepted";
    return { at: `${d} 10:00`, stage: s, note, actor: s === "Screening" ? "System" : "Anjali Rao" };
  });
  if (finalStage === "Rejected") app.history.push({ at: `${step(d, 2)} 17:00`, stage: "Rejected", note: reason ?? "Did not meet the screening threshold", actor: "System" });
}

/* ------------------------------------------------------------------ */
/* Seed builder                                                         */
/* ------------------------------------------------------------------ */
export type SeedInvitation = Invitation & { seedToken: string };
const seedInv = (id: string, token: string) => ({ id, seedToken: token, tokenHint: `${token.slice(0, 7)}…`, delivery: "Not sent" as const });

export function buildSeed(): DbState {
  const jobs = seedJobs;
  const jobById = (id: string) => jobs.find((j) => j.id === id) as Job;
  const candidates = raw.map(buildCandidate);
  const applications: Application[] = [];

  raw.forEach((r, i) => {
    const c = candidates[i] as Candidate;
    const job = jobById(r.job);
    const app: Application = { id: `APP-${r.n + 1000}`, candidateId: c.id, jobId: r.job, appliedAt: r.applied, stage: r.stage, status: statusForStage(r.stage), match: 0, history: [] };
    if (r.stage !== "Applied") {
      app.screening = screenCandidate(c, job, `${r.applied} 10:05`);
      app.match = app.screening.score;
    }
    if (r.stage === "Rejected") app.rejectionReason = r.reason ?? `Resume match ${app.match}% is below the ${app.screening?.threshold ?? 70}% screening threshold.`;
    buildHistory(app, r.stage, r.n, app.rejectionReason);
    applications.push(app);
  });
  // A second application — candidates can apply to more than one job.
  const sneha = candidates.find((c) => c.id === "C-2004") as Candidate;
  applications.push({ id: "APP-3025", candidateId: sneha.id, jobId: "J-101", appliedAt: "2026-10-28", stage: "Applied", status: "New", match: 0, history: [{ at: "2026-10-28 09:30", stage: "Applied", note: "Application received", actor: "Sneha Iyer" }] });

  /* ---------------- Questions + assessments ---------------- */
  const challenges = challengeSeed;
  const questions = bankQuestions();
  const asmDefs: [string, string, string, Assessment["status"]][] = [
    ["A-1", "J-101", "React Developer Assessment", "Active"],
    ["A-2", "J-105", "UI/UX Design Assessment", "Active"],
    ["A-3", "J-102", "Node.js Developer Assessment", "Active"],
    ["A-4", "J-104", "HR Executive Assessment", "Active"],
    ["A-5", "J-103", "Full Stack Developer Assessment", "Active"],
    ["A-6", "J-106", "Business Analyst Assessment", "Closed"],
  ];
  const assessments: Assessment[] = asmDefs.map(([id, jobId, name, status]) => {
    const job = jobById(jobId);
    const gen = generateAssessmentQuestions(job, job.assessmentCategories, 40, id, challenges);
    questions.push(...gen.questions);
    return {
      id,
      name,
      jobId,
      categories: job.assessmentCategories,
      questionCount: gen.questions.length + gen.challengeIds.length,
      duration: 60,
      passScore: ASSESSMENT_PASS,
      questionIds: gen.questions.map((q) => q.id),
      challengeIds: gen.challengeIds,
      status,
      createdAt: job.createdAt,
      generatedBy: "Sample data",
    };
  });
  const asmForJob = (jobId: string) => assessments.find((a) => a.jobId === jobId) as Assessment;

  /* ---------------- Seeded results (no per-question detail) ---------------- */
  const targets: Record<number, { score: number; skills?: Record<string, number> }> = {
    2002: { score: 86 },
    2003: { score: 84 },
    2004: { score: 77, skills: { TypeScript: 62 } },
    2005: { score: 82 },
    2006: { score: 80 },
    2007: { score: 79 },
    2008: { score: 83 },
    2009: { score: 74, skills: { Redux: 56 } },
    2010: { score: 85 },
    2011: { score: 76, skills: { "REST APIs": 60 } },
    2012: { score: 81 },
    2013: { score: 80 },
    2016: { score: 72 },
    2021: { score: 56 },
  };
  // Sample invitations carry fixed demo tokens (hashed by prisma/seed.ts). Seeding is refused in production.
  const invitations: SeedInvitation[] = [];
  const results: AssessmentResult[] = [];
  Object.entries(targets).forEach(([nStr, t], idx) => {
    const n = Number(nStr);
    const app = applications.find((a) => a.candidateId === `C-${n}`) as Application;
    const job = jobById(app.jobId);
    const asm = asmForJob(app.jobId);
    const alloc = allocate(asm.categories.filter((c) => c !== "Coding" || codingSupported(job)), asm.questionCount, asm.challengeIds.length);
    const h = hash(app.id);
    const offsets = [4, -3, 1, -2];
    const sections = (Object.keys(alloc) as AssessmentCategory[]).map((cat, k) => {
      const total = alloc[cat] ?? 0;
      const score = Math.max(0, Math.min(100, t.score + (offsets[k] ?? 0)));
      return { category: cat, total, correct: Math.round((total * score) / 100), score };
    });
    const total = sections.reduce((a, s) => a + s.total, 0);
    const overall = Math.round((sections.reduce((a, s) => a + (s.total * s.score) / 100, 0) / total) * 100);
    const objective = sections.filter((s) => s.category !== "Coding");
    const objectiveScore = Math.round((objective.reduce((a, s) => a + s.correct, 0) / Math.max(1, objective.reduce((a, s) => a + s.total, 0))) * 100);
    const coding = sections.find((s) => s.category === "Coding");
    const skillScores: Record<string, number> = {};
    job.skills.forEach((sk, k) => {
      skillScores[sk] = t.skills?.[sk] ?? Math.max(55, Math.min(98, t.score + 6 + ((h >> (k * 3)) % 12)));
    });
    const token = `tf-${(h % 0xffffff).toString(16).padStart(6, "0")}`;
    const sent = app.history.find((e) => e.stage === "Assessment")?.at.slice(0, 10) ?? app.appliedAt;
    const submitted = app.history.find((e) => e.stage === "Technical")?.at.slice(0, 10) ?? sent;
    const invId = `seed-inv-${idx + 1}`;
    invitations.push({ ...seedInv(invId, token), applicationId: app.id, candidateId: app.candidateId, assessmentId: asm.id, status: "Completed", sentAt: `${sent} 10:30`, expiresAt: `${sent.slice(0, 8)}${String(Math.min(28, Number(sent.slice(8)) + 7)).padStart(2, "0")} 23:59`, startedAt: `${submitted} 09:00`, submittedAt: `${submitted} 09:55`, attemptStatus: "Submitted", durationMin: asm.duration });
    results.push({ id: `R-${idx + 1}`, invitationId: invId, applicationId: app.id, candidateId: app.candidateId, assessmentId: asm.id, answers: {}, code: {}, codingTests: {}, sections, objectiveScore, codingScore: coding ? coding.score : null, overall, passed: overall >= ASSESSMENT_PASS, passScore: ASSESSMENT_PASS, skillScores, submittedAt: `${submitted} 09:55`, timeTakenMin: 46 + (h % 12), seeded: true });
  });
  // Open invitations for the live demo
  const openInvite = (n: number, token: string, status: Invitation["status"], sentAt: string, expiresAt: string) => {
    const app = applications.find((a) => a.candidateId === `C-${n}`) as Application;
    const asm = asmForJob(app.jobId);
    invitations.push({ ...seedInv(`seed-inv-${token}`, token), applicationId: app.id, candidateId: app.candidateId, assessmentId: asm.id, status, sentAt, expiresAt, attemptStatus: "Not Started", durationMin: asm.duration });
  };
  openInvite(2001, "demo-aarav-react", "Pending", "2026-10-28 11:00", "2026-11-06 23:59");
  openInvite(2018, "demo-expired-lavanya", "Expired", "2026-09-24 10:00", "2026-10-01 23:59");
  openInvite(2022, "demo-neha-hr", "Pending", "2026-10-29 15:00", "2026-11-07 23:59");

  /* ---------------- Interviews ---------------- */
  const iv = (id: string, n: number, ivId: string, round: string, date: string, time: string, provider: Interview["provider"], done: boolean): Interview => {
    const app = applications.find((a) => a.candidateId === `C-${n}` && a.jobId === raw.find((r) => r.n === n)?.job) as Application;
    const person = ivId === "HR-1" ? "Anjali Rao" : (seedInterviewers.find((x) => x.id === ivId)?.name ?? "");
    return {
      id,
      applicationId: app.id,
      candidateId: `C-${n}`,
      interviewerId: ivId,
      interviewer: person,
      kind: ivId === "HR-1" ? "HR" : "Technical",
      round,
      date,
      time,
      duration: ivId === "HR-1" ? 45 : 60,
      mode: provider === "Onsite" ? "Onsite" : "Video",
      provider,
      meetingLink: mockMeetingLink(provider, id),
      status: done ? "Completed" : "Scheduled",
      feedback: done ? "Submitted" : "Pending",
      createdAt: `${date} 09:00`,
    };
  };
  const interviews: Interview[] = [
    iv("I-1", 2004, "IV-1", "Technical Interview", "2026-10-31", "10:30", "Google Meet", false),
    iv("I-3", 2008, "IV-4", "Design Interview", "2026-11-02", "11:00", "Onsite", false),
    iv("I-4", 2013, "IV-1", "System Design Interview", "2026-11-03", "16:00", "Zoom", false),
    iv("I-5", 2003, "IV-2", "Technical Interview", "2026-10-12", "12:00", "Google Meet", true),
    iv("I-6", 2011, "IV-1", "Technical Interview", "2026-10-27", "15:30", "Onsite", false),
    iv("I-7", 2002, "IV-3", "Coding Review", "2026-10-16", "11:00", "Microsoft Teams", true),
    iv("I-8", 2010, "IV-5", "Case Study Interview", "2026-10-08", "15:00", "Onsite", true),
    iv("I-9", 2016, "IV-1", "Technical Interview", "2026-10-20", "14:00", "Google Meet", true),
    iv("I-10", 2009, "IV-1", "Coding Review", "2026-10-30", "16:00", "Google Meet", false),
    iv("I-11", 2007, "IV-2", "Technical Interview", "2026-10-24", "11:00", "Zoom", true),
    iv("I-12", 2006, "IV-6", "Functional Interview", "2026-10-15", "10:00", "Google Meet", true),
    iv("I-13", 2012, "IV-4", "Design Interview", "2026-10-06", "14:00", "Onsite", true),
    iv("I-14", 2003, "HR-1", "HR Interview", "2026-10-18", "11:00", "Google Meet", true),
    iv("I-15", 2002, "HR-1", "HR Interview", "2026-10-22", "12:00", "Google Meet", true),
    iv("I-16", 2010, "HR-1", "HR Interview", "2026-10-14", "15:00", "Zoom", true),
    iv("I-17", 2006, "HR-1", "HR Interview", "2026-10-20", "11:00", "Google Meet", true),
    iv("I-18", 2012, "HR-1", "HR Interview", "2026-10-10", "16:00", "Google Meet", true),
  ];

  /* ---------------- Feedback ---------------- */
  const crit = ["Technical knowledge", "Problem solving", "Coding", "Communication"];
  const fb = (id: string, interviewId: string, scores: number[], rec: Recommendation, strengths: string, weaknesses: string, notes: string): Feedback => {
    const i = interviews.find((x) => x.id === interviewId) as Interview;
    return {
      id,
      interviewId,
      applicationId: i.applicationId,
      candidateId: i.candidateId,
      interviewerId: i.interviewerId,
      interviewer: i.interviewer,
      round: i.round,
      ratings: crit.map((skill, k) => ({ skill, score: scores[k] ?? 3 })),
      overall: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10,
      recommendation: rec,
      strengths,
      weaknesses,
      notes,
      submittedAt: i.date,
    };
  };
  const feedbacks: Feedback[] = [
    fb("F-1", "I-5", [4, 4, 4, 5], "Hire", "Strong grasp of Node internals and Postgres indexing.", "Could deepen distributed-systems knowledge.", "Solid backend fundamentals; designed a clean pagination API under time pressure."),
    fb("F-2", "I-7", [5, 5, 4, 4], "Strong Hire", "Clean React patterns, excellent hooks understanding.", "Limited exposure to SSR.", "Wrote tests unprompted and explained trade-offs clearly."),
    fb("F-3", "I-8", [4, 4, 3, 5], "Hire", "Structured thinker; great at framing requirements.", "SQL window functions need practice.", "Case study was well organised with clear stakeholder mapping."),
    fb("F-4", "I-9", [2, 2, 3, 3], "No Hire", "Friendly and eager to learn.", "Struggled with async patterns and API design trade-offs.", "Not ready for a senior full-stack role yet; revisit in 12 months."),
    fb("F-5", "I-11", [4, 4, 4, 4], "Hire", "Very good REST and data-modelling instincts.", "Testing strategy was thin.", "Comfortable with Express middleware design and error handling."),
    fb("F-6", "I-12", [4, 4, 3, 5], "Hire", "Excellent onboarding process knowledge.", "Payroll compliance details were shaky.", "Great communicator; would suit our fast-growing team."),
    fb("F-7", "I-13", [4, 5, 3, 4], "Hire", "Strong systems thinking in design.", "Research synthesis could be faster.", "Portfolio walkthrough was compelling."),
  ];

  /* ---------------- HR evaluations, decisions, offers ---------------- */
  const hrEval = (n: number, interviewId: string, comm: number, expS: number, joining: string, notice: string, cur: string, exp: string, notes: string) => {
    const app = applications.find((a) => a.candidateId === `C-${n}`) as Application;
    const i = interviews.find((x) => x.id === interviewId) as Interview;
    app.hrEvaluation = { interviewId, communication: comm, experience: expS, joiningAvailability: joining, noticePeriod: notice, currentCtc: cur, expectedCtc: exp, notes, submittedAt: `${i.date} 13:00`, by: "Anjali Rao" };
    app.decision = { outcome: "Selected", notes: "Strong across all rounds.", at: `${i.date} 17:00`, by: "Anjali Rao" };
  };
  hrEval(2003, "I-14", 5, 4, "2026-12-01", "30 days", "₹16 LPA", "₹22 LPA", "Clear career goals; relocating not required.");
  hrEval(2002, "I-15", 4, 4, "2026-12-15", "60 days", "₹14 LPA", "₹20 LPA", "Negotiating on joining date and CTC.");
  hrEval(2010, "I-16", 5, 4, "2026-11-20", "15 days", "₹11 LPA", "₹15 LPA", "Contract role understood.");
  hrEval(2006, "I-17", 4, 3, "2026-11-15", "Immediate", "₹4.5 LPA", "₹7 LPA", "Available immediately.");
  hrEval(2012, "I-18", 4, 4, "2026-11-25", "30 days", "₹12 LPA", "₹18 LPA", "Has a competing offer.");

  const appOf = (n: number) => applications.find((a) => a.candidateId === `C-${n}`) as Application;
  const offers: Offer[] = [
    { id: "O-1", candidateId: "C-2003", applicationId: appOf(2003).id, jobId: "J-102", ctc: "₹22 LPA", joining: "2026-12-01", status: "Accepted", sentAt: "2026-10-24" },
    { id: "O-2", candidateId: "C-2010", applicationId: appOf(2010).id, jobId: "J-106", ctc: "₹15 LPA", joining: "2026-11-20", status: "Sent", sentAt: "2026-10-27" },
    { id: "O-3", candidateId: "C-2002", applicationId: appOf(2002).id, jobId: "J-101", ctc: "₹19 LPA", joining: "2026-12-15", status: "Negotiating", sentAt: "2026-10-25" },
    { id: "O-4", candidateId: "C-2006", applicationId: appOf(2006).id, jobId: "J-104", ctc: "₹7 LPA", joining: "2026-11-15", status: "Draft" },
    { id: "O-5", candidateId: "C-2012", applicationId: appOf(2012).id, jobId: "J-105", ctc: "₹16 LPA", joining: "2026-12-05", status: "Declined", sentAt: "2026-10-18" },
  ];
  const kavya = appOf(2016);
  kavya.decision = { outcome: "Rejected", notes: "Technical interview: No Hire.", at: "2026-10-21 12:00", by: "Anjali Rao" };

  /* ---------------- Sync candidate mirror fields ---------------- */
  candidates.forEach((c) => {
    const app = applications.filter((a) => a.candidateId === c.id).sort((a, b) => a.appliedAt.localeCompare(b.appliedAt))[0];
    if (app) Object.assign(c, { jobId: app.jobId, stage: app.stage, status: app.status, match: app.match });
  });

  /* ---------------- Notifications + activity ---------------- */
  const notifications: AppNotification[] = [
    { id: "N-1", audience: "hr", kind: "feedback", title: "Feedback overdue", body: "Ravi Kumar hasn't submitted feedback for Rahul Verma (Technical Interview, Oct 27).", type: "warning", at: "2026-10-30 09:10", read: false, link: "/hr/feedback" },
    { id: "N-2", audience: "hr", kind: "offer", title: "Offer accepted", body: "Rohan Mehta accepted the Node.js Developer offer.", type: "success", at: "2026-10-29 16:40", read: false, link: "/hr/candidates/C-2003" },
    { id: "N-3", audience: "hr", kind: "application", title: "New application", body: "Pooja Desai applied for HR Executive.", type: "info", at: "2026-10-27 12:15", read: false, link: "/hr/candidates/C-2014" },
    { id: "N-4", audience: "hr", kind: "assessment_submitted", title: "Assessment submitted", body: "Gaurav Patil scored 56% on Node.js Developer Assessment (below 70% pass mark).", type: "error", at: "2026-10-01 10:00", read: true, link: "/hr/candidates/C-2021" },
    { id: "N-5", audience: "hr", kind: "interview_scheduled", title: "Interview scheduled", body: "Meera Pillai · Design Interview with Neha Kapoor on Nov 2, 11:00.", type: "info", at: "2026-10-28 16:20", read: true, link: "/hr/calendar" },
    { id: "N-6", audience: "hr", kind: "decision", title: "Offer declined", body: "Ishita Bose declined the UI/UX Designer offer.", type: "error", at: "2026-10-20 11:00", read: true, link: "/hr/candidates/C-2012" },
    { id: "N-7", audience: "IV-1", kind: "interview_scheduled", title: "Interview today", body: "Arjun Reddy · Coding Review at 16:00 (Google Meet).", type: "info", at: "2026-10-30 08:00", read: false, link: "/interviewer/interviews/I-10" },
    { id: "N-8", audience: "IV-1", kind: "feedback", title: "Feedback overdue", body: "Please submit your scorecard for Rahul Verma (Oct 27).", type: "warning", at: "2026-10-30 09:10", read: false, link: "/interviewer/interviews/I-6" },
    { id: "N-9", audience: "IV-4", kind: "interview_scheduled", title: "Interview scheduled", body: "Meera Pillai · Design Interview on Nov 2, 11:00 (Onsite).", type: "info", at: "2026-10-28 16:20", read: false, link: "/interviewer/interviews/I-3" },
  ];
  const activity: ActivityEvent[] = [
    { id: "L-1", at: "2026-10-30 09:10", actor: "System", action: "Feedback reminder", target: "Ravi Kumar · Rahul Verma", candidateId: "C-2011" },
    { id: "L-2", at: "2026-10-29 16:40", actor: "System", action: "Offer accepted", target: "Rohan Mehta · Node.js Developer", candidateId: "C-2003" },
    { id: "L-3", at: "2026-10-29 15:00", actor: "Anjali Rao", action: "Sent assessment invitation", target: "Neha Rao · HR Executive Assessment", candidateId: "C-2022", ip: "10.0.4.21" },
    { id: "L-4", at: "2026-10-28 16:20", actor: "Anjali Rao", action: "Scheduled interview", target: "Meera Pillai · Design Interview", candidateId: "C-2008", ip: "10.0.4.21" },
    { id: "L-5", at: "2026-10-28 11:00", actor: "Anjali Rao", action: "Sent assessment invitation", target: "Aarav Sharma · React Developer Assessment", candidateId: "C-2001", ip: "10.0.4.21" },
    { id: "L-6", at: "2026-10-27 12:15", actor: "System", action: "Application received", target: "Pooja Desai · HR Executive", candidateId: "C-2014" },
    { id: "L-7", at: "2026-10-26 10:00", actor: "Anjali Rao", action: "Created job", target: "DevOps Engineer (Draft)", ip: "10.0.4.21" },
    { id: "L-8", at: "2026-10-25 10:30", actor: "Anjali Rao", action: "Sent offer", target: "Priya Nair · React Developer", candidateId: "C-2002", ip: "10.0.4.21" },
    { id: "L-9", at: "2026-10-24 12:10", actor: "Lakshmi Prasad", action: "Submitted feedback", target: "Vikram Singh · Technical Interview (Hire)", candidateId: "C-2007", ip: "10.0.9.3" },
    { id: "L-10", at: "2026-10-20 15:02", actor: "Ravi Kumar", action: "Submitted feedback", target: "Kavya Menon · Technical Interview (No Hire)", candidateId: "C-2016", ip: "10.0.7.88" },
  ];

  return {
    schema: SCHEMA_VERSION,
    counters: { J: 108, C: 2025, APP: 3026, I: 19, F: 8, O: 6, N: 10, L: 11, A: 7, R: results.length + 1, Q: questions.filter((q) => q.source === "bank").length + 1, NOTE: 1 },
    users: seedUsers,
    jobs,
    candidates,
    applications,
    questions,
    challenges,
    assessments,
    invitations,
    drafts: {},
    results,
    interviewers: seedInterviewers,
    interviews,
    feedbacks,
    offers,
    notifications,
    activity,
  };
}

export { pickChallenges };
