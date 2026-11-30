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
import {
  ASSESSMENT_PASS,
  DEMO_TODAY,
  SCREENING_THRESHOLD,
  addDaysISO,
  findConflict,
  hash,
  mockMeetingLink,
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
  MeetingProvider,
  Offer,
  Question,
  Recommendation,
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
const REMOTE_KEYS = ["jobs", "candidates", "applications", "assessments", "questions", "challenges", "invitations", "results"] as const;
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

async function fetchRemote() {
  const [jobs, ws, aw] = await Promise.all([api<Job[]>("/api/jobs"), api<Workspace>("/api/candidates/workspace"), api<AssessmentWorkspace>("/api/assessments/workspace")]);
  remote.jobs = jobs;
  remote.candidates = ws.candidates;
  remote.applications = ws.applications;
  setAssessmentWorkspace(aw);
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
export type JobInput = Omit<Job, "id" | "createdAt" | "experience">;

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
    await refreshCandidates().catch(() => undefined);
    // clean records of not-yet-migrated modules held in this browser
    commit((d) => {
      d.invitations = d.invitations.filter((i) => i.candidateId !== id);
      d.results = d.results.filter((r) => r.candidateId !== id);
      d.interviews = d.interviews.filter((i) => i.candidateId !== id);
      d.feedbacks = d.feedbacks.filter((f) => f.candidateId !== id);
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
  submitHrEvaluation(applicationId: string, ev: Omit<HrEvaluation, "submittedAt" | "by">) {
    commit((d) => {
      const app = d.applications.find((a) => a.id === applicationId);
      if (!app) return;
      app.hrEvaluation = { ...ev, submittedAt: nowStamp(), by: HR_NAME };
      if (ev.interviewId) {
        const iv = d.interviews.find((i) => i.id === ev.interviewId);
        if (iv) Object.assign(iv, { status: "Completed", feedback: "Submitted" });
      }
      app.history.push({ at: nowStamp(), stage: app.stage, note: "HR interview evaluation recorded", actor: HR_NAME });
      log(d, HR_NAME, "Submitted HR interview", cName(d, app.candidateId), { candidateId: app.candidateId, applicationId });
    });
  },
  finalDecision(applicationId: string, outcome: "Selected" | "Rejected", notes: string) {
    commit((d) => {
      const app = d.applications.find((a) => a.id === applicationId);
      if (!app) return;
      app.decision = { outcome, notes, at: nowStamp(), by: HR_NAME };
      if (outcome === "Selected") {
        setStage(d, app, "Offer", `Final decision: Selected${notes ? ` — ${notes}` : ""}`);
      } else {
        app.rejectionReason = notes || "Final decision: Rejected";
        setStage(d, app, "Rejected", `Final decision: Rejected${notes ? ` — ${notes}` : ""}`);
      }
      const name = cName(d, app.candidateId);
      notify(d, { audience: "hr", kind: "decision", title: `Final decision: ${outcome}`, body: `${name} · ${jTitle(d, app.jobId)}`, type: outcome === "Selected" ? "success" : "error", link: `/hr/candidates/${app.candidateId}` });
      d.interviews
        .filter((i) => i.applicationId === applicationId && i.kind === "Technical")
        .forEach((i) => notify(d, { audience: i.interviewerId, kind: "decision", title: `Final decision: ${outcome}`, body: `${name}, whom you interviewed, was ${outcome.toLowerCase()}.`, type: outcome === "Selected" ? "success" : "info" }));
      log(d, HR_NAME, `Final decision: ${outcome}`, `${name} · ${jTitle(d, app.jobId)}`, { candidateId: app.candidateId, applicationId });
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
/* Interviews & feedback                                                */
/* ------------------------------------------------------------------ */
export interface ScheduleInput {
  applicationId: string;
  kind: "Technical" | "HR";
  interviewerId: string;
  round: string;
  date: string;
  time: string;
  duration: number;
  provider: MeetingProvider;
  recommendationScore?: number;
}

export const interviewActions = {
  schedule(input: ScheduleInput): { ok: boolean; error?: string; interview?: Interview } {
    return commit((d) => {
      const app = d.applications.find((a) => a.id === input.applicationId);
      if (!app) return { ok: false, error: "Application not found." };
      if (input.kind === "Technical" && !["Technical"].includes(app.stage)) return { ok: false, error: `Technical interviews can be scheduled once the assessment is passed (current stage: ${app.stage}).` };
      if (input.kind === "HR" && app.stage !== "HR Round") return { ok: false, error: `HR interviews are scheduled in the HR Round (current stage: ${app.stage}).` };
      if (input.date < DEMO_TODAY) return { ok: false, error: "Interview date cannot be in the past." };
      const clash = findConflict(d.interviews, input.interviewerId, input.date, input.time, input.duration);
      if (clash) return { ok: false, error: `Conflict: ${clash.interviewer} already has ${cName(d, clash.candidateId)} at ${clash.time} on ${clash.date}.` };
      const candClash = d.interviews.find((i) => i.candidateId === app.candidateId && i.status === "Scheduled" && i.date === input.date && i.time === input.time);
      if (candClash) return { ok: false, error: "The candidate already has an interview at that time." };
      const id = nextId(d, "I", "I-");
      const person = input.interviewerId === "HR-1" ? HR_NAME : (d.interviewers.find((x) => x.id === input.interviewerId)?.name ?? "");
      const iv: Interview = {
        id,
        applicationId: app.id,
        candidateId: app.candidateId,
        interviewerId: input.interviewerId,
        interviewer: person,
        kind: input.kind,
        round: input.round,
        date: input.date,
        time: input.time,
        duration: input.duration,
        mode: input.provider === "Onsite" ? "Onsite" : "Video",
        provider: input.provider,
        meetingLink: mockMeetingLink(input.provider, id + input.date + input.time),
        status: "Scheduled",
        feedback: "Pending",
        recommendationScore: input.recommendationScore,
        createdAt: nowStamp(),
      };
      d.interviews.push(iv);
      app.history.push({ at: nowStamp(), stage: app.stage, note: `${input.round} scheduled with ${person} on ${input.date} ${input.time}`, actor: HR_NAME });
      if (app.status === "On Hold") app.status = "In Progress";
      syncCandidate(d, app.candidateId);
      const name = cName(d, app.candidateId);
      notify(d, { audience: "hr", kind: "interview_scheduled", title: "Interview scheduled", body: `${name} · ${input.round} with ${person} on ${input.date} at ${input.time} (${input.provider}).`, type: "info", link: `/hr/calendar` });
      if (input.interviewerId !== "HR-1")
        notify(d, { audience: input.interviewerId, kind: "interview_scheduled", title: "New interview assigned", body: `${name} · ${input.round} on ${input.date} at ${input.time} (${input.provider}).`, type: "info", link: `/interviewer/interviews/${id}` });
      log(d, HR_NAME, "Scheduled interview", `${name} · ${input.round} with ${person}`, { candidateId: app.candidateId, applicationId: app.id });
      return { ok: true, interview: iv };
    });
  },
  reschedule(id: string, date: string, time: string): { ok: boolean; error?: string } {
    return commit((d) => {
      const iv = d.interviews.find((i) => i.id === id);
      if (!iv) return { ok: false, error: "Interview not found." };
      if (iv.status !== "Scheduled") return { ok: false, error: "Only scheduled interviews can be rescheduled." };
      if (date < DEMO_TODAY) return { ok: false, error: "New date cannot be in the past." };
      const clash = findConflict(d.interviews, iv.interviewerId, date, time, iv.duration, id);
      if (clash) return { ok: false, error: `Conflict with ${cName(d, clash.candidateId)} at ${clash.time}.` };
      iv.rescheduledFrom = `${iv.date} ${iv.time}`;
      iv.date = date;
      iv.time = time;
      iv.meetingLink = mockMeetingLink(iv.provider, id + date + time);
      const name = cName(d, iv.candidateId);
      notify(d, { audience: "hr", kind: "interview_rescheduled", title: "Interview rescheduled", body: `${name} · ${iv.round} moved to ${date} ${time}.`, type: "info", link: "/hr/calendar" });
      if (iv.interviewerId !== "HR-1") notify(d, { audience: iv.interviewerId, kind: "interview_rescheduled", title: "Interview rescheduled", body: `${name} · ${iv.round} moved to ${date} ${time}.`, type: "info", link: `/interviewer/interviews/${id}` });
      log(d, HR_NAME, "Rescheduled interview", `${name} · ${iv.rescheduledFrom} → ${date} ${time}`, { candidateId: iv.candidateId, applicationId: iv.applicationId });
      return { ok: true };
    });
  },
  cancel(id: string, reason: string) {
    commit((d) => {
      const iv = d.interviews.find((i) => i.id === id);
      if (!iv || iv.status !== "Scheduled") return;
      iv.status = "Cancelled";
      iv.cancelReason = reason;
      const name = cName(d, iv.candidateId);
      notify(d, { audience: "hr", kind: "interview_cancelled", title: "Interview cancelled", body: `${name} · ${iv.round} on ${iv.date} was cancelled. ${reason}`, type: "warning", link: "/hr/calendar" });
      if (iv.interviewerId !== "HR-1") notify(d, { audience: iv.interviewerId, kind: "interview_cancelled", title: "Interview cancelled", body: `${name} · ${iv.round} on ${iv.date} ${iv.time} was cancelled.`, type: "warning" });
      log(d, HR_NAME, "Cancelled interview", `${name} · ${iv.round} (${reason || "no reason"})`, { candidateId: iv.candidateId, applicationId: iv.applicationId });
    });
  },
};

export interface FeedbackInput {
  ratings: { skill: string; score: number }[];
  recommendation: Recommendation;
  strengths: string;
  weaknesses: string;
  notes: string;
}

/** Feedback is editable until HR records the final decision. */
export const canEditFeedback = (d: DbState, f: Feedback) => {
  const app = d.applications.find((a) => a.id === f.applicationId);
  return Boolean(app && !app.decision && app.stage !== "Rejected");
};

export const feedbackActions = {
  submit(interviewId: string, input: FeedbackInput): { ok: boolean; error?: string } {
    return commit((d) => {
      const iv = d.interviews.find((i) => i.id === interviewId);
      if (!iv) return { ok: false, error: "Interview not found." };
      if (iv.status === "Cancelled") return { ok: false, error: "This interview was cancelled." };
      if (iv.date > DEMO_TODAY) return { ok: false, error: "Feedback can be submitted once the interview has taken place." };
      const app = d.applications.find((a) => a.id === iv.applicationId);
      const overall = Math.round((input.ratings.reduce((a, r) => a + r.score, 0) / Math.max(1, input.ratings.length)) * 10) / 10;
      const existing = d.feedbacks.find((f) => f.interviewId === interviewId);
      if (existing) {
        if (!canEditFeedback(d, existing)) return { ok: false, error: "Feedback is locked after the final decision." };
        Object.assign(existing, input, { overall, updatedAt: nowStamp() });
      } else {
        d.feedbacks.unshift({ id: nextId(d, "F", "F-"), interviewId, applicationId: iv.applicationId, candidateId: iv.candidateId, interviewerId: iv.interviewerId, interviewer: iv.interviewer, round: iv.round, ...input, overall, submittedAt: DEMO_TODAY });
      }
      iv.status = "Completed";
      iv.feedback = "Submitted";
      const name = cName(d, iv.candidateId);
      const positive = input.recommendation === "Hire" || input.recommendation === "Strong Hire";
      if (app && !existing && app.stage === "Technical") {
        if (positive) setStage(d, app, "HR Round", `Technical feedback: ${input.recommendation} (${overall}/5)`, iv.interviewer);
        else {
          app.status = "On Hold";
          app.history.push({ at: nowStamp(), stage: app.stage, note: `Technical feedback: ${input.recommendation} — awaiting HR decision`, actor: iv.interviewer });
          syncCandidate(d, app.candidateId);
        }
      }
      notify(d, { audience: "hr", kind: "feedback", title: existing ? "Feedback updated" : "Interview feedback submitted", body: `${iv.interviewer} rated ${name} ${overall}/5 · ${input.recommendation}.`, type: positive ? "success" : "warning", link: `/hr/candidates/${iv.candidateId}` });
      log(d, iv.interviewer, existing ? "Updated feedback" : "Submitted feedback", `${name} · ${iv.round} (${input.recommendation})`, { candidateId: iv.candidateId, applicationId: iv.applicationId });
      return { ok: true };
    });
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

export type InterviewerInput = Omit<Interviewer, "id">;

export const interviewerActions = {
  create(input: InterviewerInput) {
    return commit((d) => {
      const maxIv = d.interviewers.reduce((max, iv) => {
        const num = parseInt(iv.id.replace(/\D/g, ""), 10);
        return isNaN(num) ? max : Math.max(max, num);
      }, 0);
      const n = Math.max(d.counters["IV"] ?? 0, maxIv) + 1;
      d.counters["IV"] = n;
      const id = `IV-${n}`;

      const iv: Interviewer = {
        ...input,
        id,
      };
      d.interviewers.unshift(iv);
      d.users.push({
        id: `U-${id}`,
        name: iv.name,
        email: iv.email,
        title: iv.title,
        role: "interviewer",
        interviewerId: id,
      });
      log(d, HR_NAME, "Added interviewer", `${iv.name} · ${iv.title} (${iv.department})`);
      return iv;
    });
  },
  update(id: string, patch: Partial<InterviewerInput>) {
    return commit((d) => {
      const iv = d.interviewers.find((x) => x.id === id);
      if (!iv) return null;
      Object.assign(iv, patch);
      const u = d.users.find((user) => user.interviewerId === id);
      if (u) {
        if (patch.name) u.name = patch.name;
        if (patch.email) u.email = patch.email;
        if (patch.title) u.title = patch.title;
      }
      log(d, HR_NAME, "Updated interviewer profile", iv.name);
      return iv;
    });
  },
  remove(id: string): { ok: boolean; error?: string } {
    return commit((d) => {
      const pendingInterviews = d.interviews.filter(
        (i) => i.interviewerId === id && (i.status === "Scheduled" || i.feedback === "Pending")
      );
      if (pendingInterviews.length > 0) {
        return {
          ok: false,
          error: `Cannot delete: ${pendingInterviews.length} pending or scheduled interview(s) are assigned to this interviewer. Please reassign or complete them before deleting.`,
        };
      }
      const iv = d.interviewers.find((x) => x.id === id);
      const name = iv?.name ?? id;
      d.interviewers = d.interviewers.filter((x) => x.id !== id);
      d.users = d.users.filter((user) => user.interviewerId !== id);
      log(d, HR_NAME, "Removed interviewer", name);
      return { ok: true };
    });
  },
  setAvailability(id: string, slots: string[]) {
    commit((d) => {
      const iv = d.interviewers.find((x) => x.id === id);
      if (!iv) return;
      iv.availability = slots;
      log(d, iv.name, "Updated availability", `${slots.length} weekly slots`);
    });
  },
  updateProfile(id: string, patch: { skills?: string[]; domains?: string[]; bio?: string; maxPerWeek?: number }) {
    commit((d) => {
      const iv = d.interviewers.find((x) => x.id === id);
      if (iv) Object.assign(iv, patch);
    });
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
