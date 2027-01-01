"use client";
// Centralised, reactive mock data store.
//  - Single source of truth for every entity (see ./types.ts).
//  - Persisted to localStorage so navigation, refreshes and the candidate portal (often opened in a
//    new tab) all see the same workflow state. Cross-tab changes sync via the `storage` event.
//  - Every action updates all related records (application stage, candidate mirror, notifications,
//    activity) in one commit, so every view stays consistent.
// SWAP POINT: replace the action bodies with real API calls when a backend exists.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api-client";
import type { CandidateInputDTO, WorkflowSyncDTO } from "@/lib/validation/candidate";
import type { CancelDTO, DecisionDTO, FeedbackDTO, HrFeedbackDTO, RescheduleDTO, ScheduleDTO } from "@/lib/validation/interview";
import type { InterviewerCreateDTO, InterviewerUpdateDTO } from "@/lib/validation/interviewer";
import type { JobApprovalDTO } from "@/lib/validation/job";
import {
  ASSESSMENT_PASS,
  DEMO_TODAY,
  SCREENING_THRESHOLD,
  addDaysISO,
  hash,
  nowStamp,
  screenCandidate,
  simulateCodeEvaluation,
  skillMatches,
  statusForStage,
} from "./logic";
import { SCHEMA_VERSION, buildSeed } from "./seed";
import type {
  AppNotification,
  AutoInviteOutcome,
  Application,
  Assessment,
  AssessmentCategory,
  Invitation,
  AssessmentResult,
  Candidate,
  CandidateSource,
  Challenge,
  DbState,
  Feedback,
  HrEvaluation,
  Interview,
  Interviewer,
  Job,
  Offer,
  Question,
  ResumeInfo,
  Stage,
} from "./types";

const STORAGE_KEY = "tf-mock-db";

/*
 * MIGRATION LAYER (mock → PostgreSQL, module by module)
 * Collections listed in REMOTE_KEYS are owned by the server: they are fetched from the API, always
 * override the local copy and are written to localStorage only as a read-only cache (for the
 * candidate-portal tab, which has no staff session). Collections not yet migrated still live in
 * localStorage. IDs match the database seed, so cross-references stay valid.
 *
 * Modules that still run in the browser (assessment portal, interview feedback, final decision,
 * offers) change application stages through commit(). Those changes are diffed, applied
 * optimistically and queued in a small outbox that is sent to /api/applications/:id/workflow,
 * where the server checks each transition. A rejected change is rolled back by refetching.
 */
const REMOTE_KEYS = ["jobs", "candidates", "applications", "assessments", "questions", "challenges", "invitations", "results", "interviewers", "interviews", "feedbacks"] as const;
type RemoteKey = (typeof REMOTE_KEYS)[number];
const remote: Partial<Pick<DbState, RemoteKey>> = {};
let remoteReady = false;
let remotePromise: Promise<void> | null = null;

const serverSeed = buildSeed();
let state: DbState = serverSeed;
let merged: DbState = serverSeed;
let loaded = false;
const listeners = new Set<() => void>();

function remerge() {
  merged = { ...state, ...remote } as DbState;
  listeners.forEach((l) => l());
}

const OUTBOX_KEY = "tf-sync-outbox";

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const rawStr = window.localStorage.getItem(STORAGE_KEY);
    if (rawStr) {
      const parsed = JSON.parse(rawStr) as DbState;
      if (parsed && parsed.schema === SCHEMA_VERSION) state = parsed;
    }
  } catch {
    /* corrupted or blocked storage → keep seed */
  }
  merged = { ...state, ...remote } as DbState;
  window.addEventListener("storage", (e) => {
    if (e.key === OUTBOX_KEY) {
      if (remoteReady && e.newValue && e.newValue !== "[]") void flushOutbox();
      return;
    }
    if (e.key !== STORAGE_KEY) return;
    try {
      state = e.newValue ? (JSON.parse(e.newValue) as DbState) : buildSeed();
    } catch {
      state = buildSeed();
    }
    remerge();
  });
}

function persist() {
  try {
    // Answer keys are never written to browser storage (they stay in memory for the HR tab only).
    const all = { ...state, ...remote };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...all, questions: all.questions.map(({ answer: _answer, ...q }) => q) }));
  } catch {
    /* storage full / blocked — state still lives in memory for this tab */
  }
}

type Workspace = { candidates: Candidate[]; applications: Application[] };
type AssessmentWorkspace = { assessments: Assessment[]; questions: Question[]; challenges: Challenge[]; invitations: Invitation[]; results: AssessmentResult[] };
type InterviewWorkspace = { interviewers: Interviewer[]; interviews: Interview[]; feedbacks: Feedback[] };

async function fetchRemote() {
  const [jobs, ws, aw, iw] = await Promise.all([
    api<Job[]>("/api/jobs"),
    api<Workspace>("/api/candidates/workspace"),
    api<AssessmentWorkspace>("/api/assessments/workspace"),
    api<InterviewWorkspace>("/api/interviews/workspace"),
  ]);
  remote.jobs = jobs;
  remote.candidates = ws.candidates;
  remote.applications = ws.applications;
  setAssessmentWorkspace(aw);
  setInterviewWorkspace(iw);
  remoteReady = true;
  load();
  persist();
  remerge();
}

/** Load (or reload) every server-owned collection. Resolves once data is available. */
export function hydrateRemote(force = false): Promise<void> {
  if (remotePromise && !force) return remotePromise;
  remotePromise = (async () => {
    await fetchRemote();
    if (readOutbox().length) await flushOutbox();
  })().catch((e) => {
    remotePromise = null;
    throw e;
  });
  return remotePromise;
}
export const isRemoteReady = () => remoteReady;

function setAssessmentWorkspace(aw: AssessmentWorkspace) {
  remote.assessments = aw.assessments;
  remote.challenges = aw.challenges;
  // Answer keys are included for HR only; nothing is cached across sessions.
  remote.questions = aw.questions;
  remote.invitations = aw.invitations;
  remote.results = aw.results;
}

function setInterviewWorkspace(iw: InterviewWorkspace) {
  remote.interviewers = iw.interviewers;
  remote.interviews = iw.interviews;
  remote.feedbacks = iw.feedbacks;
}

/** Re-read interviewers, interviews and feedback after a server mutation. */
export async function refreshInterviews() {
  setInterviewWorkspace(await api<InterviewWorkspace>("/api/interviews/workspace"));
  persist();
  remerge();
}

/** Re-read assessments, questions, challenges, invitations and results after a server mutation. */
async function refreshAssessments() {
  setAssessmentWorkspace(await api<AssessmentWorkspace>("/api/assessments/workspace"));
  persist();
  remerge();
}

/** Re-read candidates + applications after a server mutation (keeps derived fields authoritative). */
async function refreshCandidates() {
  const ws = await api<Workspace>("/api/candidates/workspace");
  remote.candidates = ws.candidates;
  remote.applications = ws.applications;
  persist();
  remerge();
}

function upsertRemote<K extends RemoteKey>(key: K, item: DbState[K][number]) {
  const list = (remote[key] ?? []) as DbState[K];
  const i = list.findIndex((x) => x.id === item.id);
  remote[key] = (i === -1 ? [item, ...list] : list.map((x, j) => (j === i ? item : x))) as DbState[K];
  persist();
  remerge();
}
function removeRemote(key: RemoteKey, id: string) {
  const r = remote as Record<RemoteKey, { id: string }[] | undefined>;
  r[key] = (r[key] ?? []).filter((x) => x.id !== id);
  persist();
  remerge();
}

/* ------------------------------ workflow outbox ------------------------------ */
type SyncEvent = { applicationId: string; body: WorkflowSyncDTO };

function readOutbox(): SyncEvent[] {
  try {
    return JSON.parse(window.localStorage.getItem(OUTBOX_KEY) ?? "[]") as SyncEvent[];
  } catch {
    return [];
  }
}
function writeOutbox(ev: SyncEvent[]) {
  try {
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(ev));
  } catch {
    /* ignore */
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Application changes made by a local (not yet migrated) module, as server sync events. */
function diffApplications(before: Application[], after: Application[]): SyncEvent[] {
  const out: SyncEvent[] = [];
  for (const a of after) {
    const b = before.find((x) => x.id === a.id);
    if (!b) continue;
    const patch: WorkflowSyncDTO["patch"] = {};
    if (a.stage !== b.stage) patch.stage = a.stage;
    if (a.status !== b.status) patch.status = a.status;
    if (!same(a.rejectionReason, b.rejectionReason)) patch.rejectionReason = a.rejectionReason ?? null;
    if (!same(a.hrEvaluation, b.hrEvaluation)) patch.hrEvaluation = (a.hrEvaluation as unknown as Record<string, unknown>) ?? null;
    if (!same(a.decision, b.decision)) patch.decision = (a.decision as unknown as Record<string, unknown>) ?? null;
    const history = a.history.slice(b.history.length).map((h) => ({ stage: h.stage, note: h.note, actor: h.actor }));
    if (!Object.keys(patch).length && !history.length) continue;
    out.push({ applicationId: a.id, body: { expected: { stage: b.stage, status: b.status }, patch, history } });
  }
  return out;
}

let flushing: Promise<void> | null = null;
/** Send queued workflow changes in order. Stops (and keeps the queue) when there is no staff session. */
export function flushOutbox(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    let changed = false;
    for (;;) {
      const ev = readOutbox()[0];
      if (!ev) break;
      const res = await fetch(`/api/applications/${ev.applicationId}/workflow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ev.body),
        credentials: "same-origin",
      }).catch(() => null);
      if (!res || res.status === 401) break; // offline, or no staff session (candidate portal) → retry later
      writeOutbox(readOutbox().slice(1));
      changed = true;
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(`A workflow change wasn't saved: ${data?.error ?? `HTTP ${res.status}`}`);
      }
    }
    if (changed && remoteReady) await refreshCandidates().catch(() => undefined);
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export function getState(): DbState {
  load();
  return merged;
}

function subscribe(l: () => void) {
  load();
  listeners.add(l);
  return () => listeners.delete(l);
}

/** React hook — re-renders whenever data changes (server-owned or local, this tab or another). */
export function useDb(): DbState {
  return useSyncExternalStore(subscribe, getState, () => serverSeed);
}

/** Apply a local mutation atomically: clone (with current server data) → mutate → persist → notify. */
function commit<T>(fn: (d: DbState) => T): T {
  load();
  const before = merged;
  const draft = structuredClone(merged);
  const out = fn(draft);
  const events = diffApplications(before.applications, draft.applications);
  if (events.length) {
    // optimistic: show the change now; the server confirms it, or the refetch rolls it back
    remote.applications = draft.applications;
    remote.candidates = draft.candidates;
    writeOutbox([...readOutbox(), ...events]);
  }
  for (const k of REMOTE_KEYS) (draft as unknown as Record<RemoteKey, unknown>)[k] = state[k]; // server-owned: never written locally
  state = draft;
  persist();
  remerge();
  if (events.length) void flushOutbox();
  return out;
}

/** Resets only the browser-held records of modules that are not yet migrated to the database. */
export function resetDemoData() {
  commit((d) => {
    const keep = { jobs: d.jobs, candidates: d.candidates, applications: d.applications, assessments: d.assessments, questions: d.questions, challenges: d.challenges };
    Object.assign(d, buildSeed(), keep);
  });
  writeOutbox([]);
  void hydrateRemote(true);
}

/* ------------------------------------------------------------------ */
/* Internal helpers (operate on a draft)                                */
/* ------------------------------------------------------------------ */
const nextId = (d: DbState, key: string, prefix: string) => {
  const n = d.counters[key] ?? 1;
  d.counters[key] = n + 1;
  return `${prefix}${n}`;
};

// Name recorded as the actor of HR actions taken in this tab; set from the signed-in user by AppShell.
let HR_NAME = "HR";
export const setActorName = (name: string | null | undefined) => {
  HR_NAME = name?.trim() || "HR";
};
export const actorName = () => HR_NAME;

function notify(d: DbState, n: Omit<AppNotification, "id" | "at" | "read">) {
  d.notifications.unshift({ ...n, id: nextId(d, "N", "N-"), at: nowStamp(), read: false });
}
function log(d: DbState, actor: string, action: string, target: string, extra: { candidateId?: string; applicationId?: string } = {}) {
  d.activity.unshift({ id: nextId(d, "L", "L-"), at: nowStamp(), actor, action, target, ip: actor === "System" ? undefined : "10.0.4.21", ...extra });
}
const cName = (d: DbState, id: string) => d.candidates.find((c) => c.id === id)?.name ?? "Candidate";
const jTitle = (d: DbState, id: string) => d.jobs.find((j) => j.id === id)?.title ?? "Job";

/** Keep the candidate's list-view mirror pointing at their most relevant application. */
function syncCandidate(d: DbState, candidateId: string) {
  const c = d.candidates.find((x) => x.id === candidateId);
  if (!c) return;
  const apps = d.applications.filter((a) => a.candidateId === candidateId);
  const active = apps.filter((a) => a.stage !== "Rejected").sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
  const primary = active.find((a) => a.stage !== "Applied") ?? active[0] ?? [...apps].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))[0];
  if (primary) Object.assign(c, { jobId: primary.jobId, stage: primary.stage, status: primary.status, match: primary.match });
}

function setStage(d: DbState, app: Application, stage: Stage, note: string, actor = HR_NAME, status?: Application["status"]) {
  app.stage = stage;
  app.status = status ?? statusForStage(stage);
  app.history.push({ at: nowStamp(), stage, note, actor });
  syncCandidate(d, app.candidateId);
}

/* ------------------------------------------------------------------ */
/* Jobs                                                                 */
/* ------------------------------------------------------------------ */
/** What the job form sends; approval fields are managed by the approval workflow. */
export type JobInput = Omit<Job, "id" | "createdAt" | "experience" | "approvalStatus" | "approverUserId" | "approverName" | "approvalRequestedBy" | "approvalRequestedAt" | "approvalDecidedAt" | "approvalNote" | "createdById">;

export const jobActions = {
  async create(input: JobInput): Promise<Job> {
    const job = await api<Job>("/api/jobs", { method: "POST", body: input });
    upsertRemote("jobs", job);
    return job;
  },
  async update(id: string, patch: Partial<JobInput>): Promise<Job> {
    const job = await api<Job>(`/api/jobs/${id}`, { method: "PATCH", body: patch });
    upsertRemote("jobs", job);
    return job;
  },
  async setStatus(id: string, status: Job["status"]): Promise<Job> {
    const job = await api<Job>(`/api/jobs/${id}/status`, { method: "POST", body: { status } });
    upsertRemote("jobs", job);
    return job;
  },
  async duplicate(id: string): Promise<Job> {
    const job = await api<Job>(`/api/jobs/${id}/duplicate`, { method: "POST" });
    upsertRemote("jobs", job);
    return job;
  },
  /** Deletion is only allowed for jobs without applications (keeps candidate history intact). */
  async remove(id: string): Promise<{ ok: boolean; error?: string }> {
    // Applications still held in the browser (candidate module not yet migrated) also block deletion.
    const localApps = getState().applications.filter((a) => a.jobId === id).length;
    try {
      await api(`/api/jobs/${id}?externalApplications=${localApps}`, { method: "DELETE" });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Could not delete job" };
    }
    removeRemote("jobs", id);
    commit((d) => {
      const asmIds = d.assessments.filter((a) => a.jobId === id).map((a) => a.id);
      d.assessments = d.assessments.filter((a) => a.jobId !== id);
      d.questions = d.questions.filter((q) => !q.assessmentId || !asmIds.includes(q.assessmentId));
    });
    return { ok: true };
  },
};

/** Job approval workflow (server-side rules in lib/server/services/job-approvals.ts). */
export type JobApprovalEvent = { action: string; actor: string; approver: string; note: string; at: string };
export type Approver = { id: string; name: string; email: string; title: string; department: string; pending: number };
export const jobApprovalActions = {
  async act(jobId: string, input: JobApprovalDTO): Promise<ActionResult<{ job: Job; emails: { to: string; sent: boolean }[] }>> {
    try {
      const out = await api<{ job: Job; emails: { to: string; sent: boolean }[] }>(`/api/jobs/${jobId}/approval`, { body: input });
      upsertRemote("jobs", out.job);
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  approvers: (department: string, jobId?: string) => api<Approver[]>(`/api/jobs/approvers?department=${encodeURIComponent(department)}${jobId ? `&jobId=${encodeURIComponent(jobId)}` : ""}`),
  history: (jobId: string) => api<JobApprovalEvent[]>(`/api/jobs/${jobId}/approval`),
  mine: () => api<{ canApprove: boolean; jobs: { job: Job; assignedToMe: boolean; events: JobApprovalEvent[] }[] }>("/api/job-approvals"),
};

/* ------------------------------------------------------------------ */
/* Candidates & applications                                            */
/* ------------------------------------------------------------------ */
export interface CandidateInput {
  name: string;
  email: string;
  phone: string;
  location: string;
  designation: string;
  experience: number;
  skills: string[];
  source: CandidateSource;
  linkedin?: string;
  resume: ResumeInfo;
  verifiedByHr?: boolean;
}

export type DuplicateMatch = {
  candidateId: string;
  name: string;
  email: string;
  phone: string;
  matchType: "exact_email" | "exact_phone" | "linkedin" | "similar_name";
  similarity: number;
  blocking: "always" | "unless_confirmed" | "never";
  existingJobTitle: string;
  existingStage: string;
  applications: { id: string; jobId: string; jobTitle: string; stage: string }[];
};

/** Thrown by candidateActions.add when the server finds a blocking duplicate (HTTP 409). */
export class DuplicateCandidateError extends Error {
  constructor(
    message: string,
    public duplicates: DuplicateMatch[],
  ) {
    super(message);
  }
}

export type ActionResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
const fail = (e: unknown) => ({ ok: false as const, error: errorMessage(e) });

/** Candidates are stored in PostgreSQL (see /api/candidates). */
export const candidateActions = {
  /**
   * Create a candidate and their first application (stage "Applied", not scored).
   * Throws DuplicateCandidateError when the email / phone / LinkedIn already belongs to someone.
   */
  async add(input: CandidateInput, jobId: string, opts: { confirmNotDuplicate?: boolean; resumeUpload?: string } = {}): Promise<{ candidate: Candidate; application: Application }> {
    let res: { candidate: Candidate; application: Application };
    try {
      res = await api("/api/candidates", { method: "POST", body: { candidate: input as unknown as CandidateInputDTO, jobId, confirmNotDuplicate: opts.confirmNotDuplicate, resumeUpload: opts.resumeUpload } });
    } catch (e) {
      const dups = (e as { details?: { duplicates?: DuplicateMatch[] } }).details?.duplicates;
      if (dups?.length) throw new DuplicateCandidateError(errorMessage(e), dups);
      throw e;
    }
    await refreshCandidates();
    commit((d) =>
      notify(d, { audience: "hr", kind: "application", title: "New application", body: `${res.candidate.name} applied for ${jTitle(d, jobId)}.`, type: "info", link: `/hr/candidates/${res.candidate.id}` }),
    );
    return res;
  },
  /** Attach or replace the candidate's original resume file in private storage (HR). */
  async replaceResume(id: string, file: File): Promise<ActionResult<{ fileName: string }>> {
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const res = await fetch(`/api/candidates/${encodeURIComponent(id)}/resume`, { method: "PUT", body: form, credentials: "same-origin", cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: body?.error ?? `Upload failed (${res.status})` };
      await refreshCandidates();
      return { ok: true, value: { fileName: body.fileName } };
    } catch (e) {
      return fail(e);
    }
  },
  async checkDuplicates(input: { email?: string; phone?: string; linkedin?: string | null; name?: string; excludeId?: string }): Promise<DuplicateMatch[]> {
    return (await api<{ duplicates: DuplicateMatch[] }>("/api/candidates/duplicates", { method: "POST", body: input })).duplicates;
  },
  async update(id: string, patch: Partial<Omit<Candidate, "id" | "jobId" | "stage" | "status" | "match" | "notes" | "resume" | "source" | "addedAt">>): Promise<ActionResult> {
    try {
      await api(`/api/candidates/${id}`, { method: "PATCH", body: patch });
      await refreshCandidates();
      return { ok: true, value: undefined };
    } catch (e) {
      return fail(e);
    }
  },
  verify(id: string) {
    return candidateActions.update(id, { verifiedByHr: true });
  },
  async remove(id: string): Promise<ActionResult> {
    try {
      await api(`/api/candidates/${id}`, { method: "DELETE" });
    } catch (e) {
      return fail(e);
    }
    removeRemote("candidates", id);
    await Promise.all([refreshCandidates(), refreshInterviews()]).catch(() => undefined);
    // clean records of not-yet-migrated modules held in this browser
    commit((d) => {
      d.invitations = d.invitations.filter((i) => i.candidateId !== id);
      d.results = d.results.filter((r) => r.candidateId !== id);
      d.offers = d.offers.filter((o) => o.candidateId !== id);
    });
    return { ok: true, value: undefined };
  },
  /** New application for an existing candidate (no duplicate profile). 409 if already applied. */
  async assignToJob(candidateId: string, jobId: string): Promise<ActionResult<Application>> {
    try {
      const application = await api<Application>("/api/applications", { method: "POST", body: { candidateId, jobId } });
      await refreshCandidates();
      commit((d) =>
        notify(d, { audience: "hr", kind: "application", title: "New application", body: `${cName(d, candidateId)} applied for ${jTitle(d, jobId)}.`, type: "info", link: `/hr/candidates/${candidateId}` }),
      );
      return { ok: true, value: application };
    } catch (e) {
      return fail(e);
    }
  },
  async addNote(candidateId: string, text: string): Promise<ActionResult> {
    try {
      await api(`/api/candidates/${candidateId}/notes`, { method: "POST", body: { text } });
      await refreshCandidates();
      return { ok: true, value: undefined };
    } catch (e) {
      return fail(e);
    }
  },
};

export const applicationActions = {
  /** Automated resume matching arrives with the AI increment — the server answers 501 until then. */
  /** Server-side resume screening with the configured rules; returns the stored result. */
  async runScreening(applicationId: string): Promise<ActionResult<{ application: Application; screening: NonNullable<Application["screening"]>; autoInvite: AutoInviteOutcome | null }>> {
    try {
      const r = await api<{ application: Application; screening: NonNullable<Application["screening"]>; autoInvite: AutoInviteOutcome | null }>(`/api/applications/${applicationId}/screening`, { method: "POST" });
      // Passing screening may have created (and emailed) an assessment invitation on the server.
      await Promise.all([refreshCandidates(), r.autoInvite?.outcome === "Invited" ? refreshAssessments() : undefined]);
      return { ok: true, value: r };
    } catch (e) {
      return fail(e);
    }
  },
  /** Manual stage change by HR (reason required; stored in history and the audit log). */
  async moveStage(applicationId: string, stage: Stage, reason: string): Promise<ActionResult<Application>> {
    try {
      const app = await api<Application>(`/api/applications/${applicationId}/stage`, { method: "POST", body: { stage, reason } });
      await refreshCandidates();
      return { ok: true, value: app };
    } catch (e) {
      return fail(e);
    }
  },
  reject(applicationId: string, reason: string) {
    return applicationActions.moveStage(applicationId, "Rejected", reason);
  },
  // The actions below belong to modules that are not migrated yet (decisions, HR interview).
  // They run locally and reach the server through the workflow outbox (see commit()).
  putOnHold(applicationId: string, note: string) {
    commit((d) => {
      const app = d.applications.find((a) => a.id === applicationId);
      if (!app) return;
      app.status = "On Hold";
      app.history.push({ at: nowStamp(), stage: app.stage, note, actor: HR_NAME });
      syncCandidate(d, app.candidateId);
      log(d, HR_NAME, "Put on hold", cName(d, app.candidateId), { candidateId: app.candidateId, applicationId });
    });
  },
};

/* ------------------------------------------------------------------ */
/* Assessments                                                          */
/* ------------------------------------------------------------------ */
export interface AssessmentInput {
  name: string;
  jobId: string;
  categories: AssessmentCategory[];
  questionCount: number;
  counts?: Partial<Record<AssessmentCategory, number>>;
  duration: number;
  passScore: number;
  status: Assessment["status"];
}

export type GenerationMode = "ai" | "bank";
type AssessmentSaved = { assessment: Assessment; notes: string[]; regenerated?: boolean };

export type InviteOptions = { durationMin?: number; replace?: boolean };
export type InviteDelivery = { sent: true; attempts: number } | { sent: false; error: string; attempts: number; skipped?: boolean };
export type InviteResult = { invitation: Invitation; link: string; delivery: InviteDelivery };

export const assessmentActions = {
  /** Generates the questions on the server (AI or question bank). The new assessment is a Draft to review. */
  async create(input: Omit<AssessmentInput, "status"> & { mode: GenerationMode }): Promise<ActionResult<AssessmentSaved>> {
    try {
      const r = await api<AssessmentSaved>("/api/assessments", { body: input });
      await refreshAssessments();
      return { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async update(id: string, input: Omit<AssessmentInput, "status">, opts: { regenerate?: boolean; mode?: GenerationMode } = {}): Promise<ActionResult<AssessmentSaved>> {
    try {
      const r = await api<AssessmentSaved>(`/api/assessments/${id}`, { method: "PUT", body: { ...input, regenerate: Boolean(opts.regenerate), mode: opts.mode } });
      await refreshAssessments();
      return { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async remove(id: string): Promise<ActionResult> {
    try {
      await api(`/api/assessments/${id}`, { method: "DELETE" });
      await refreshAssessments();
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async setStatus(id: string, status: Assessment["status"]): Promise<ActionResult> {
    try {
      const a = await api<Assessment>(`/api/assessments/${id}/status`, { method: "PATCH", body: { status } });
      upsertRemote("assessments", a);
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  /** HR review: correct a generated question (Draft only). */
  async editQuestion(id: string, questionId: string, q: { text: string; options: string[]; answer: number; difficulty: Question["difficulty"]; skill?: string }): Promise<ActionResult> {
    try {
      const updated = await api<Question>(`/api/assessments/${id}/questions/${questionId}`, { method: "PATCH", body: q });
      upsertRemote("questions", updated);
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async removeQuestion(id: string, questionId: string): Promise<ActionResult> {
    try {
      await api(`/api/assessments/${id}/questions/${questionId}`, { method: "DELETE" });
      await refreshAssessments();
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  /**
   * Invite the candidate (application) to an Active assessment. The server creates a hashed one-time
   * token, tries to email the link, and returns the link once so HR can share it if email isn't set up.
   */
  async invite(applicationId: string, assessmentId: string, opts: InviteOptions): Promise<ActionResult<InviteResult>> {
    try {
      const r = await api<InviteResult>("/api/invitations", { body: { applicationId, assessmentId, ...opts } });
      await Promise.all([refreshAssessments(), refreshCandidates()]);
      return { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  /**
   * "Resend invite" / "Reset assessment": a new assessment (new questions + coding) with a new link.
   * Max 2 of each per application; the server enforces every rule.
   */
  async reissue(applicationId: string, kind: "resend" | "reset"): Promise<ActionResult<InviteResult & { used: number; limit: number; note?: string }>> {
    try {
      const r = await api<InviteResult & { used: number; limit: number; note?: string }>(`/api/applications/${applicationId}/reissue`, { body: { kind } });
      await Promise.all([refreshAssessments(), refreshCandidates()]);
      return { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  /** New link for an unstarted invitation; the previous link stops working. */
  async resendInvitation(id: string): Promise<ActionResult<InviteResult>> {
    try {
      const r = await api<InviteResult>(`/api/invitations/${id}/resend`, { body: {} });
      await refreshAssessments();
      return { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  /** Retry a failed email with the SAME link (no new invitation or token). */
  async retryInvitationEmail(id: string): Promise<ActionResult<{ invitation: Invitation; delivery: InviteDelivery }>> {
    try {
      const r = await api<{ invitation: Invitation; delivery: InviteDelivery }>(`/api/invitations/${id}/retry-email`, { body: {} });
      await refreshAssessments();
      return { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async revokeInvitation(id: string, reason?: string): Promise<ActionResult> {
    try {
      await api(`/api/invitations/${id}/revoke`, { body: reason ? { reason } : {} });
      await refreshAssessments();
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
};

/* The candidate portal talks to /api/portal/* directly (token-authenticated); nothing runs in this store. */

/* ------------------------------------------------------------------ */
/* Interviews & feedback (PostgreSQL: /api/interviews)                  */
/* ------------------------------------------------------------------ */
/** `skipped`: deliberately not sent (you made the change yourself, or nothing changed for that person). */
export type MailOutcome = { sent: true } | { sent: false; error: string };
export type PartyMail = MailOutcome | { sent: false; skipped: string };
export type InterviewEmails = { candidate: PartyMail; interviewer: PartyMail; previousInterviewer?: PartyMail };
type InterviewMutation = { interview: Interview; emails: InterviewEmails; warning?: string };

const joinWords = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** Human summary of the confirmation emails, for toasts. */
export function emailSummary(e: InterviewEmails | undefined, selfHosted = false): { ok: boolean; text: string } {
  if (!e) return { ok: true, text: "" };
  const parts: [string, PartyMail | undefined][] = [["candidate", e.candidate], [selfHosted ? "you (organizer copy)" : "interviewer", e.interviewer], ["previous interviewer", e.previousInterviewer]];
  const failed = parts.filter(([, m]) => m && !m.sent && !("skipped" in m)).map(([n]) => n);
  const sent = parts.filter(([, m]) => m?.sent).map(([n]) => n);
  if (failed.length) return { ok: false, text: `Saved, but the email to the ${joinWords(failed)} couldn't be sent.` };
  return { ok: true, text: sent.length ? `Emailed the ${joinWords(sent)}.`.replace("the you", "you") : "No emails were needed." };
}

async function afterInterviewChange() {
  await Promise.all([refreshInterviews(), refreshCandidates()]);
}

export const interviewActions = {
  async schedule(input: ScheduleDTO): Promise<ActionResult<InterviewMutation>> {
    try {
      const out = await api<InterviewMutation>("/api/interviews", { body: input });
      await afterInterviewChange();
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  async reschedule(id: string, input: RescheduleDTO): Promise<ActionResult<InterviewMutation>> {
    try {
      const out = await api<InterviewMutation>(`/api/interviews/${id}/reschedule`, { body: input });
      await afterInterviewChange();
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  /** `canForce` is set when only the provider-side cancellation failed (HR may cancel anyway). */
  async cancel(id: string, input: CancelDTO): Promise<ActionResult<InterviewMutation> & { canForce?: boolean }> {
    try {
      const out = await api<InterviewMutation>(`/api/interviews/${id}/cancel`, { body: input });
      await afterInterviewChange();
      return { ok: true, value: out };
    } catch (e) {
      const details = (e as { details?: { canForce?: boolean } }).details;
      return { ...fail(e), canForce: !!details?.canForce };
    }
  },
};

/** HR Round: feedback by the assigned HR interviewer, then the responsible HR's final decision. */
export const hrRoundActions = {
  async submitFeedback(interviewId: string, input: HrFeedbackDTO): Promise<ActionResult<{ notified: PartyMail }>> {
    try {
      const out = await api<{ notified: PartyMail }>(`/api/interviews/${interviewId}/hr-feedback`, { body: input });
      await afterInterviewChange();
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  async decide(applicationId: string, input: DecisionDTO): Promise<ActionResult<Application>> {
    try {
      const app = await api<Application>(`/api/applications/${applicationId}/decision`, { body: input });
      await refreshCandidates();
      const d = getState();
      const name = cName(d, app.candidateId);
      // In-app notices (this module's notifications are still browser-local).
      commit((x) => {
        notify(x, { audience: "hr", kind: "decision", title: `Final decision: ${input.outcome}`, body: `${name} · ${jTitle(x, app.jobId)}`, type: input.outcome === "Selected" ? "success" : input.outcome === "Rejected" ? "error" : "warning", link: `/hr/candidates/${app.candidateId}` });
        if (input.outcome !== "On Hold")
          x.interviews
            .filter((i) => i.applicationId === applicationId && i.kind === "Technical")
            .forEach((i) => notify(x, { audience: i.interviewerId, kind: "decision", title: `Final decision: ${input.outcome}`, body: `${name}, whom you interviewed, was ${input.outcome.toLowerCase()}.`, type: input.outcome === "Selected" ? "success" : "info" }));
      });
      return { ok: true, value: app };
    } catch (e) {
      return fail(e);
    }
  },
};

/** Feedback is submitted once and can't be edited afterwards. */
export const canEditFeedback = (_d: DbState, _f: Feedback) => false;

export const feedbackActions = {
  async submit(interviewId: string, input: FeedbackDTO): Promise<ActionResult<{ transition: "HR Round" | "On Hold" | null }>> {
    try {
      const out = await api<{ transition: "HR Round" | "On Hold" | null }>(`/api/interviews/${interviewId}/feedback`, { body: input });
      await afterInterviewChange();
      return { ok: true, value: { transition: out.transition } };
    } catch (e) {
      return fail(e);
    }
  },
};

/* ------------------------------------------------------------------ */
/* Offers, questions, interviewers, notifications                       */
/* ------------------------------------------------------------------ */
export const offerActions = {
  create(o: Omit<Offer, "id">) {
    commit((d) => {
      d.offers.unshift({ ...o, id: nextId(d, "O", "O-") });
      log(d, HR_NAME, "Drafted offer", `${cName(d, o.candidateId)} · ${o.ctc}`, { candidateId: o.candidateId, applicationId: o.applicationId });
    });
  },
  setStatus(id: string, status: Offer["status"]) {
    commit((d) => {
      const o = d.offers.find((x) => x.id === id);
      if (!o) return;
      o.status = status;
      if (status === "Sent") o.sentAt = DEMO_TODAY;
      const app = d.applications.find((a) => a.id === o.applicationId);
      const name = cName(d, o.candidateId);
      if (app && status === "Accepted") setStage(d, app, "Hired", "Offer accepted");
      if (app && status === "Declined") {
        app.rejectionReason = "Candidate declined the offer.";
        setStage(d, app, "Rejected", "Candidate declined the offer.");
      }
      notify(d, { audience: "hr", kind: "offer", title: `Offer ${status.toLowerCase()}`, body: `${name} · ${o.ctc}${status === "Sent" ? " (simulated — no email delivered)" : ""}`, type: status === "Declined" ? "error" : "success", link: "/hr/offers" });
      log(d, HR_NAME, `Offer ${status.toLowerCase()}`, `${name} · ${o.ctc}`, { candidateId: o.candidateId, applicationId: o.applicationId });
    });
  },
};

export const questionActions = {
  async create(q: Omit<Question, "id" | "source" | "type" | "assessmentId"> & { options: string[]; answer: number }): Promise<ActionResult<Question>> {
    try {
      const created = await api<Question>("/api/questions", { body: q });
      upsertRemote("questions", created);
      return { ok: true, value: created };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async remove(id: string): Promise<ActionResult> {
    try {
      await api(`/api/questions/${id}`, { method: "DELETE" });
      removeRemote("questions", id);
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
};

export type ChallengeInput = Omit<Challenge, "id" | "attempts" | "passRate">;

export const challengeActions = {
  async create(input: ChallengeInput): Promise<ActionResult<Challenge>> {
    try {
      const c = await api<Challenge>("/api/challenges", { body: input });
      upsertRemote("challenges", c);
      return { ok: true, value: c };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async update(id: string, patch: Partial<ChallengeInput>): Promise<ActionResult<Challenge>> {
    try {
      const prev = getState().challenges.find((x) => x.id === id);
      const c = await api<Challenge>(`/api/challenges/${id}`, { method: "PATCH", body: patch });
      upsertRemote("challenges", { ...c, attempts: prev?.attempts ?? c.attempts, passRate: prev?.passRate ?? c.passRate });
      return { ok: true, value: c };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
  async remove(id: string): Promise<ActionResult> {
    try {
      await api(`/api/challenges/${id}`, { method: "DELETE" });
      await refreshAssessments();
      return { ok: true, value: undefined };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  },
};

export type InterviewerInput = InterviewerCreateDTO;
type InterviewerMutation = { interviewer: Interviewer; delivery?: MailOutcome };

/** Interviewers and their login accounts live in PostgreSQL (/api/interviewers, /api/me/interviewer). */
export const interviewerActions = {
  async create(input: InterviewerCreateDTO): Promise<ActionResult<InterviewerMutation>> {
    try {
      const out = await api<InterviewerMutation>("/api/interviewers", { body: input });
      await refreshInterviews();
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  async update(id: string, patch: InterviewerUpdateDTO): Promise<ActionResult<InterviewerMutation>> {
    try {
      const out = await api<InterviewerMutation>(`/api/interviewers/${id}`, { method: "PATCH", body: patch });
      await refreshInterviews();
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  async remove(id: string): Promise<ActionResult> {
    try {
      await api(`/api/interviewers/${id}`, { method: "DELETE" });
      await refreshInterviews();
      return { ok: true, value: undefined };
    } catch (e) {
      return fail(e);
    }
  },
  async resendInvite(id: string): Promise<ActionResult<InterviewerMutation>> {
    try {
      const out = await api<InterviewerMutation>(`/api/interviewers/${id}/resend-invite`, { method: "POST" });
      await refreshInterviews();
      return { ok: true, value: out };
    } catch (e) {
      return fail(e);
    }
  },
  /** Signed-in interviewer: weekly availability slots such as "Mon-10:00". */
  async setAvailability(_id: string, slots: string[]): Promise<ActionResult> {
    return interviewerActions.updateProfile(_id, { availability: slots });
  },
  /** Signed-in interviewer: own skills, domains, bio, weekly cap, availability. */
  async updateProfile(_id: string, patch: { skills?: string[]; domains?: string[]; bio?: string; maxPerWeek?: number; availability?: string[] }): Promise<ActionResult> {
    try {
      await api("/api/me/interviewer", { method: "PATCH", body: patch });
      await refreshInterviews();
      return { ok: true, value: undefined };
    } catch (e) {
      return fail(e);
    }
  },
};

export const notificationActions = {
  toggle(id: string) {
    commit((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (n) n.read = !n.read;
    });
  },
  markRead(id: string) {
    commit((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (n) n.read = true;
    });
  },
  markAllRead(audience: string) {
    commit((d) => d.notifications.filter((n) => n.audience === audience).forEach((n) => (n.read = true)));
  },
};

/* ------------------------------------------------------------------ */
/* Selectors                                                            */
/* ------------------------------------------------------------------ */
export const sel = {
  job: (d: DbState, id: string) => d.jobs.find((j) => j.id === id),
  candidate: (d: DbState, id: string) => d.candidates.find((c) => c.id === id),
  appsForCandidate: (d: DbState, id: string) => d.applications.filter((a) => a.candidateId === id).sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)),
  appsForJob: (d: DbState, id: string) => d.applications.filter((a) => a.jobId === id),
  resultFor: (d: DbState, applicationId: string) => [...d.results].reverse().find((r) => r.applicationId === applicationId),
  invitationsFor: (d: DbState, applicationId: string) => d.invitations.filter((i) => i.applicationId === applicationId),
  assessmentForJob: (d: DbState, jobId: string) => d.assessments.find((a) => a.jobId === jobId && a.status === "Active") ?? d.assessments.find((a) => a.jobId === jobId),
  interviewsFor: (d: DbState, applicationId: string) => d.interviews.filter((i) => i.applicationId === applicationId),
  feedbackFor: (d: DbState, interviewId: string) => d.feedbacks.find((f) => f.interviewId === interviewId),
  jobTitle: (d: DbState, id: string) => d.jobs.find((j) => j.id === id)?.title ?? "—",
  candidateName: (d: DbState, id: string) => d.candidates.find((c) => c.id === id)?.name ?? "—",
  /** Server-authoritative (expired invitations are marked on every workspace read). */
  invitationStatus: (inv: { status: string }) => inv.status,
};

export { ASSESSMENT_PASS };
