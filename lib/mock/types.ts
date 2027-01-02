// Central mock domain model for TalentFlow.
// All entities use stable string IDs and reference each other by ID only.
// Replace the store implementation with real API calls in a later phase — these types are the contract.

export type Role = "hr" | "interviewer";

export type JobStatus = "Active" | "Draft" | "Closed" | "Archived";
export type Stage =
  | "Applied"
  | "Screening"
  | "Assessment"
  | "Technical"
  | "HR Round"
  | "Offer"
  | "Hired"
  | "Rejected";
export type AppStatus = "New" | "In Progress" | "On Hold" | "Selected" | "Rejected";
export type Difficulty = "Easy" | "Medium" | "Hard";
export type AssessmentCategory = "Aptitude" | "Reasoning" | "Technical" | "Coding";
export type CandidateSource = "LinkedIn" | "Referral" | "Careers page" | "Job board" | "Resume upload" | "Manual entry";
export type MeetingProvider = "Google Meet" | "Zoom" | "Microsoft Teams" | "Onsite";
export type Recommendation = "Strong Hire" | "Hire" | "No Hire" | "Strong No Hire";

export interface User {
  id: string;
  name: string;
  email: string;
  title: string;
  role: Role;
  interviewerId?: string;
  /** admin accounts use the HR portal with extra rights (e.g. any final decision) */
  isAdmin?: boolean;
}

export interface StageCfg {
  name: string;
  type: string;
  mandatory: boolean;
  pass: number;
  desc?: string;
}

export interface Job {
  id: string;
  title: string;
  department: string;
  location: string;
  /** Display string derived from minExp/maxExp, kept for backwards compatibility. */
  experience: string;
  minExp: number;
  maxExp: number;
  vacancies: number;
  status: JobStatus;
  createdAt: string;
  type: string;
  salary: string;
  summary: string;
  responsibilities: string[];
  education: string;
  skills: string[];
  optionalSkills: string[];
  assessmentCategories: AssessmentCategory[];
  /** custom question count per category (Coding = number of coding challenges) */
  assessmentCounts?: Partial<Record<AssessmentCategory, number>>;
  workflow: StageCfg[];
  /** a job goes Active only when Approved */
  approvalStatus: JobApprovalStatus;
  approverUserId?: string | null;
  approverName?: string | null;
  approvalRequestedBy?: string | null;
  approvalRequestedAt?: string | null;
  approvalDecidedAt?: string | null;
  approvalNote?: string;
  createdById?: string | null;
}
export type JobApprovalStatus = "Not submitted" | "Pending" | "Approved" | "Changes requested" | "Rejected";

export interface WorkItem {
  company: string;
  role: string;
  duration: string;
  highlights: string[];
}

export interface EducationItem {
  degree: string;
  institution: string;
  year: string;
}

export interface ProjectItem {
  title: string;
  description: string;
  technologies: string[];
  link?: string;
}

export interface ResumeInfo {
  fileName?: string;
  uploadedAt?: string;
  summary: string;
  workHistory: WorkItem[];
  education: EducationItem[];
  certifications: string[];
  projects?: ProjectItem[];
  /** true when the details were extracted from the uploaded file by the AI service. */
  aiExtracted: boolean;
  /** Set by the server: the original file is in private storage (download via a short-lived link). */
  fileStored?: boolean;
  confidenceScores?: Record<string, number>;
}

export interface CandidateNote {
  id: string;
  text: string;
  by: string;
  at: string;
}

export interface Candidate {
  id: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  designation: string;
  experience: number;
  skills: string[];
  source: CandidateSource;
  addedAt: string;
  verifiedByHr: boolean;
  resume: ResumeInfo;
  /** When the candidate captured their photo in the assessment portal (absent: no photo). */
  photoCapturedAt?: string;
  notes: CandidateNote[];
  linkedin?: string;
  /**
   * Mirror of the candidate's *primary* (most recent, non-withdrawn) application.
   * Always written by the store — never edit directly. Kept so list views stay simple.
   */
  jobId: string;
  stage: Stage;
  status: AppStatus;
  match: number;
}

export interface ScreeningResult {
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  optionalMatched: string[];
  experienceScore: number;
  experienceNote: string;
  educationScore: number;
  educationNote: string;
  evidence: { requirement: string; snippet: string; source: string }[];
  strengths: string[];
  concerns: string[];
  decision: "Eligible" | "Rejected";
  threshold: number;
  screenedAt: string;
}

export interface StageEvent {
  at: string;
  stage: Stage;
  note: string;
  actor: string;
}

export interface HrEvaluation {
  interviewId?: string;
  /** staff user who submitted it (older records only carry `by`) */
  byUserId?: string;
  communication: number;
  experience: number;
  joiningAvailability: string;
  noticePeriod: string;
  currentCtc: string;
  expectedCtc: string;
  notes: string;
  submittedAt: string;
  by: string;
}

export interface FinalDecision {
  /** On Hold keeps the candidate in the HR Round for a later decision */
  outcome: "Selected" | "Rejected" | "On Hold";
  notes: string;
  at: string;
  by: string;
  byUserId?: string;
  /** earlier decisions on this application (e.g. On Hold before Selected), oldest first */
  history?: { outcome: FinalDecision["outcome"]; notes: string; at: string; by: string }[];
}

export interface Application {
  id: string;
  candidateId: string;
  jobId: string;
  appliedAt: string;
  stage: Stage;
  status: AppStatus;
  match: number;
  screening?: ScreeningResult;
  rejectionReason?: string;
  /** outcome of the automatic assessment invitation after screening (why an eligible candidate wasn't invited) */
  autoInvite?: AutoInviteOutcome;
  /** times HR used "Resend invite" / "Reset assessment" (each max REISSUE_LIMIT) */
  inviteResends?: number;
  assessmentResets?: number;
  history: StageEvent[];
  hrEvaluation?: HrEvaluation;
  decision?: FinalDecision;
}

export interface Question {
  id: string;
  text: string;
  category: "Aptitude" | "Reasoning" | "Technical" | "HR" | "Design";
  type: "MCQ" | "Descriptive" | "Coding";
  difficulty: Difficulty;
  options?: string[];
  answer?: number;
  /** Skill this question validates (used for skill-confidence scoring). */
  skill?: string;
  /** "bank" = curated question bank, "generated" = simulated AI generation for an assessment. */
  source: "bank" | "generated";
  assessmentId?: string;
}

export interface Challenge {
  id: string;
  title: string;
  difficulty: Difficulty;
  languages: string[];
  timeLimit: number;
  attempts: number;
  passRate: number;
  tags: string[];
  skills: string[];
  description: string;
  starter: string;
  /** Keywords the simulated evaluator looks for. No code is ever executed. */
  signals: string[];
  tests: { input: string; expected: string; hidden?: boolean }[];
  /** "generated" = written by AI for one job; "library" = legacy shared challenge (kept only for old results). */
  source?: "generated" | "library";
  /** Job a generated challenge belongs to. */
  jobId?: string;
  /** Reference solution, shown to HR in the assessment preview only (never sent to candidates). */
  solution?: string;
  /** Function the candidate implements. Set = the code is executed against the tests (sandboxed JavaScript). */
  entry?: string;
}

export interface Assessment {
  id: string;
  name: string;
  jobId: string;
  categories: AssessmentCategory[];
  questionCount: number;
  /** requested count per category */
  counts?: Partial<Record<AssessmentCategory, number>>;
  duration: number;
  passScore: number;
  questionIds: string[];
  challengeIds: string[];
  status: "Active" | "Draft" | "Closed";
  createdAt: string;
  /** "AI · <model>", "Question bank", or "Sample data" for seeded demo assessments. */
  generatedBy: string;
}

/** Server-owned. The token itself is never stored or sent back; `tokenHint` identifies the link. */
export interface Invitation {
  id: string;
  tokenHint: string;
  applicationId: string;
  candidateId: string;
  assessmentId: string;
  status: "Pending" | "Sent" | "Started" | "Completed" | "Expired" | "Revoked";
  sentAt: string;
  expiresAt: string;
  startedAt?: string;
  submittedAt?: string;
  durationMin: number;
  /** email delivery state (server-tracked; "Sending" while a send is in flight) */
  delivery: "Sent" | "Failed" | "Not sent" | "Sending";
  deliveryError?: string;
  /** SMTP attempts so far and the last confirmed delivery */
  sendCount?: number;
  lastSentAt?: string;
  /** a failed delivery can be retried with the same link (the token itself is never sent to clients) */
  canRetrySameLink?: boolean;
  /** created automatically after a passed screening */
  auto?: boolean;
  revokedReason?: string;
  attemptStatus: "Not Started" | "In Progress" | "Submitted" | "Auto Submitted" | "Expired";
  deadlineAt?: string;
  scoringError?: string;
}

export interface AssessmentDraft {
  answers: Record<string, number>;
  flagged: string[];
  code: Record<string, string>;
  startedAtMs: number;
  current: number;
}

export interface SectionResult {
  category: AssessmentCategory;
  correct: number;
  total: number;
  score: number;
}

export interface AssessmentResult {
  id: string;
  invitationId?: string;
  applicationId: string;
  candidateId: string;
  assessmentId: string;
  answers: Record<string, number>;
  code: Record<string, string>;
  codingTests: Record<string, boolean[]>;
  sections: SectionResult[];
  objectiveScore: number;
  codingScore: number | null;
  overall: number;
  passed: boolean;
  passScore: number;
  skillScores: Record<string, number>;
  submittedAt: string;
  timeTakenMin: number;
  /** Seed results have no per-question answer detail. */
  seeded?: boolean;
}

export interface Interviewer {
  id: string;
  name: string;
  email: string;
  title: string;
  department: string;
  skills: string[];
  domains: string[];
  experienceYears: number;
  /** Weekly slots such as "Mon-10:00". */
  availability: string[];
  maxPerWeek: number;
  bio: string;
  /** may approve job postings of their department */
  canApproveJobs?: boolean;
  /* Server-provided account details (HR views). */
  phone?: string;
  accountStatus?: InterviewerAccountStatus;
  activatedAt?: string | null;
  lastLoginAt?: string | null;
  /** Latest activation link (never the token itself). */
  invite?: { sentAt: string; expiresAt: string; expired: boolean; delivery: "Not sent" | "Sent" | "Failed"; deliveryError?: string | null } | null;
  counts?: { scheduled: number; completed: number; pendingFeedback: number; total: number };
}

export type InterviewerAccountStatus = "Pending activation" | "Active" | "Inactive";

export interface Interview {
  id: string;
  applicationId: string;
  candidateId: string;
  interviewerId: string;
  /** Interviewer display name (denormalised for list views). */
  interviewer: string;
  kind: "Technical" | "HR";
  round: string;
  date: string;
  time: string;
  duration: number;
  mode: "Video" | "Onsite";
  provider: MeetingProvider;
  meetingLink?: string;
  status: "Scheduled" | "Completed" | "Cancelled";
  feedback: "Pending" | "Submitted";
  recommendationScore?: number;
  rescheduledFrom?: string;
  cancelReason?: string;
  createdAt: string;
  /* Server-provided scheduling details. */
  /** ISO instants (UTC); date/time above are the wall clock in `timezone`. */
  startsAt?: string;
  endsAt?: string;
  timezone?: string;
  /** How the link was produced: a provider API ("google" | "zoom" | "teams"), pasted by HR ("manual"), or none (onsite). */
  meetingSource?: "none" | "manual" | "google" | "zoom" | "teams";
  meetingStatus?: "none" | "created" | "updated" | "cancelled" | "cancel_failed";
  /** HR interviews: the staff user hosting it (interviewerId is then `hr:<userId>`). */
  hostUserId?: string | null;
  /** HR interviews: the HR user who owns the final decision (scheduler by default). */
  responsibleUserId?: string | null;
  responsibleName?: string;
  /** who booked it */
  scheduledBy?: string;
  /** optional notes for the interviewer (internal) */
  notes?: string;
}

export interface Feedback {
  id: string;
  interviewId: string;
  applicationId: string;
  candidateId: string;
  interviewerId: string;
  interviewer: string;
  round: string;
  ratings: { skill: string; score: number }[];
  overall: number;
  recommendation: Recommendation;
  strengths: string;
  weaknesses: string;
  notes: string;
  submittedAt: string;
  updatedAt?: string;
}

export interface Offer {
  id: string;
  candidateId: string;
  applicationId: string;
  jobId: string;
  ctc: string;
  joining: string;
  status: "Draft" | "Sent" | "Accepted" | "Declined" | "Negotiating";
  sentAt?: string;
}

export type NotificationKind =
  | "application"
  | "screening"
  | "assessment_invite"
  | "assessment_submitted"
  | "interview_scheduled"
  | "interview_rescheduled"
  | "interview_cancelled"
  | "feedback"
  | "decision"
  | "offer"
  | "system";

export interface AppNotification {
  id: string;
  /** "hr" or an interviewer id such as "IV-1". */
  audience: string;
  kind: NotificationKind;
  title: string;
  body: string;
  type: "info" | "success" | "warning" | "error";
  at: string;
  read: boolean;
  link?: string;
}

export interface ActivityEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string;
  candidateId?: string;
  applicationId?: string;
  ip?: string;
}

export interface DbState {
  schema: number;
  counters: Record<string, number>;
  users: User[];
  jobs: Job[];
  candidates: Candidate[];
  applications: Application[];
  questions: Question[];
  challenges: Challenge[];
  assessments: Assessment[];
  invitations: Invitation[];
  drafts: Record<string, AssessmentDraft>;
  results: AssessmentResult[];
  interviewers: Interviewer[];
  interviews: Interview[];
  feedbacks: Feedback[];
  offers: Offer[];
  notifications: AppNotification[];
  activity: ActivityEvent[];
}

/** Stored on the application after screening; see lib/server/services/invitations.ts → autoInviteAfterScreening. */
export interface AutoInviteOutcome {
  outcome: "Invited" | "Not invited" | "Not eligible";
  reason?: string;
  invitationId?: string;
  assessmentId?: string;
  delivery?: "Sent" | "Failed";
  deliveryError?: string;
  at: string;
}
