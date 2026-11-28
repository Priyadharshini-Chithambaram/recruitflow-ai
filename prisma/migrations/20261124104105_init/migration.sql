-- Sequences backing human-readable business IDs (J-101, C-2001 …)
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SEQUENCE IF NOT EXISTS job_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS candidate_id_seq START 10000;
CREATE SEQUENCE IF NOT EXISTS application_id_seq START 10000;
CREATE SEQUENCE IF NOT EXISTS question_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS challenge_id_seq START 100;
CREATE SEQUENCE IF NOT EXISTS assessment_id_seq START 100;
CREATE SEQUENCE IF NOT EXISTS result_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS interviewer_id_seq START 100;
CREATE SEQUENCE IF NOT EXISTS interview_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS feedback_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS offer_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS notification_id_seq START 1000;
CREATE SEQUENCE IF NOT EXISTS audit_id_seq START 1000;

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastLoginAt" TIMESTAMPTZ(3),
    "interviewerId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL DEFAULT ('J-'::text || nextval('job_id_seq'::regclass)),
    "title" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "minExp" INTEGER NOT NULL,
    "maxExp" INTEGER NOT NULL,
    "vacancies" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "type" TEXT NOT NULL DEFAULT 'Full-time',
    "salary" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "responsibilities" TEXT[],
    "education" TEXT NOT NULL DEFAULT '',
    "skills" TEXT[],
    "optionalSkills" TEXT[],
    "assessmentCategories" TEXT[],
    "workflow" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Candidate" (
    "id" TEXT NOT NULL DEFAULT ('C-'::text || nextval('candidate_id_seq'::regclass)),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "phoneNorm" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "designation" TEXT NOT NULL DEFAULT '',
    "experience" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "skills" TEXT[],
    "source" TEXT NOT NULL,
    "verifiedByHr" BOOLEAN NOT NULL DEFAULT false,
    "linkedin" TEXT,
    "resume" JSONB NOT NULL DEFAULT '{}',
    "resumeFileKey" TEXT,
    "addedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateNote" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "byUserId" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Application" (
    "id" TEXT NOT NULL DEFAULT ('APP-'::text || nextval('application_id_seq'::regclass)),
    "candidateId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "appliedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage" TEXT NOT NULL DEFAULT 'Applied',
    "status" TEXT NOT NULL DEFAULT 'New',
    "match" INTEGER NOT NULL DEFAULT 0,
    "screening" JSONB,
    "rejectionReason" TEXT,
    "hrEvaluation" JSONB,
    "decision" JSONB,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageEvent" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "actor" TEXT NOT NULL,

    CONSTRAINT "StageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL DEFAULT ('Q-'::text || nextval('question_id_seq'::regclass)),
    "text" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "options" TEXT[],
    "answer" INTEGER,
    "skill" TEXT,
    "source" TEXT NOT NULL DEFAULT 'bank',
    "assessmentId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Challenge" (
    "id" TEXT NOT NULL DEFAULT ('CH-'::text || nextval('challenge_id_seq'::regclass)),
    "title" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "languages" TEXT[],
    "timeLimit" INTEGER NOT NULL,
    "tags" TEXT[],
    "skills" TEXT[],
    "description" TEXT NOT NULL,
    "starter" TEXT NOT NULL,
    "signals" TEXT[],
    "tests" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assessment" (
    "id" TEXT NOT NULL DEFAULT ('A-'::text || nextval('assessment_id_seq'::regclass)),
    "name" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "categories" TEXT[],
    "questionCount" INTEGER NOT NULL,
    "duration" INTEGER NOT NULL,
    "passScore" INTEGER NOT NULL DEFAULT 70,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "generatedBy" TEXT NOT NULL DEFAULT 'AI',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentQuestion" (
    "assessmentId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "AssessmentQuestion_pkey" PRIMARY KEY ("assessmentId","questionId")
);

-- CreateTable
CREATE TABLE "AssessmentChallenge" (
    "assessmentId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "AssessmentChallenge_pkey" PRIMARY KEY ("assessmentId","challengeId")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "sentAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "startedAt" TIMESTAMPTZ(3),
    "deadlineAt" TIMESTAMPTZ(3),
    "submittedAt" TIMESTAMPTZ(3),
    "draft" JSONB,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentResult" (
    "id" TEXT NOT NULL DEFAULT ('R-'::text || nextval('result_id_seq'::regclass)),
    "invitationId" TEXT,
    "applicationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "code" JSONB NOT NULL DEFAULT '{}',
    "codingTests" JSONB NOT NULL DEFAULT '{}',
    "sections" JSONB NOT NULL DEFAULT '[]',
    "objectiveScore" INTEGER NOT NULL,
    "codingScore" INTEGER,
    "overall" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "passScore" INTEGER NOT NULL,
    "skillScores" JSONB NOT NULL DEFAULT '{}',
    "codingEvaluator" TEXT NOT NULL DEFAULT 'heuristic',
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timeTakenMin" INTEGER NOT NULL,
    "seeded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "AssessmentResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Interviewer" (
    "id" TEXT NOT NULL DEFAULT ('IV-'::text || nextval('interviewer_id_seq'::regclass)),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "skills" TEXT[],
    "domains" TEXT[],
    "experienceYears" INTEGER NOT NULL,
    "availability" TEXT[],
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "maxPerWeek" INTEGER NOT NULL DEFAULT 5,
    "bio" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Interviewer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Interview" (
    "id" TEXT NOT NULL DEFAULT ('I-'::text || nextval('interview_id_seq'::regclass)),
    "applicationId" TEXT NOT NULL,
    "interviewerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "round" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "duration" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "meetingLink" TEXT,
    "meetingSource" TEXT NOT NULL DEFAULT 'none',
    "status" TEXT NOT NULL DEFAULT 'Scheduled',
    "feedback" TEXT NOT NULL DEFAULT 'Pending',
    "recommendationScore" INTEGER,
    "rescheduledFrom" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Interview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL DEFAULT ('F-'::text || nextval('feedback_id_seq'::regclass)),
    "interviewId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "interviewerId" TEXT NOT NULL,
    "round" TEXT NOT NULL,
    "ratings" JSONB NOT NULL,
    "overall" DOUBLE PRECISION NOT NULL,
    "recommendation" TEXT NOT NULL,
    "strengths" TEXT NOT NULL,
    "weaknesses" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL DEFAULT ('O-'::text || nextval('offer_id_seq'::regclass)),
    "applicationId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "ctc" TEXT NOT NULL,
    "joining" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "sentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL DEFAULT ('N-'::text || nextval('notification_id_seq'::regclass)),
    "audience" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'info',
    "link" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailOutbox" (
    "id" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "html" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(3),

    CONSTRAINT "EmailOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL DEFAULT ('L-'::text || nextval('audit_id_seq'::regclass)),
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "candidateId" TEXT,
    "applicationId" TEXT,
    "ip" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_interviewerId_key" ON "User"("interviewerId");

-- CreateIndex
CREATE INDEX "Job_status_idx" ON "Job"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_email_key" ON "Candidate"("email");

-- CreateIndex
CREATE INDEX "Candidate_phoneNorm_idx" ON "Candidate"("phoneNorm");

-- CreateIndex
CREATE INDEX "CandidateNote_candidateId_idx" ON "CandidateNote"("candidateId");

-- CreateIndex
CREATE INDEX "Application_jobId_stage_idx" ON "Application"("jobId", "stage");

-- CreateIndex
CREATE INDEX "Application_stage_idx" ON "Application"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "Application_candidateId_jobId_key" ON "Application"("candidateId", "jobId");

-- CreateIndex
CREATE INDEX "StageEvent_applicationId_at_idx" ON "StageEvent"("applicationId", "at");

-- CreateIndex
CREATE INDEX "Question_source_category_idx" ON "Question"("source", "category");

-- CreateIndex
CREATE INDEX "Assessment_jobId_idx" ON "Assessment"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentQuestion_assessmentId_position_key" ON "AssessmentQuestion"("assessmentId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_applicationId_idx" ON "Invitation"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentResult_invitationId_key" ON "AssessmentResult"("invitationId");

-- CreateIndex
CREATE INDEX "AssessmentResult_applicationId_idx" ON "AssessmentResult"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "Interviewer_email_key" ON "Interviewer"("email");

-- CreateIndex
CREATE INDEX "Interview_interviewerId_startsAt_idx" ON "Interview"("interviewerId", "startsAt");

-- CreateIndex
CREATE INDEX "Interview_applicationId_idx" ON "Interview"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_interviewId_key" ON "Feedback"("interviewId");

-- CreateIndex
CREATE INDEX "Notification_audience_read_at_idx" ON "Notification"("audience", "read", "at");

-- CreateIndex
CREATE INDEX "EmailOutbox_status_createdAt_idx" ON "EmailOutbox"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at");

-- CreateIndex
CREATE INDEX "AuditLog_candidateId_idx" ON "AuditLog"("candidateId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_interviewerId_fkey" FOREIGN KEY ("interviewerId") REFERENCES "Interviewer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateNote" ADD CONSTRAINT "CandidateNote_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateNote" ADD CONSTRAINT "CandidateNote_byUserId_fkey" FOREIGN KEY ("byUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageEvent" ADD CONSTRAINT "StageEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentQuestion" ADD CONSTRAINT "AssessmentQuestion_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentQuestion" ADD CONSTRAINT "AssessmentQuestion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentChallenge" ADD CONSTRAINT "AssessmentChallenge_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentChallenge" ADD CONSTRAINT "AssessmentChallenge_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResult" ADD CONSTRAINT "AssessmentResult_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "Invitation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResult" ADD CONSTRAINT "AssessmentResult_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentResult" ADD CONSTRAINT "AssessmentResult_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_interviewerId_fkey" FOREIGN KEY ("interviewerId") REFERENCES "Interviewer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_interviewerId_fkey" FOREIGN KEY ("interviewerId") REFERENCES "Interviewer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Domain constraints (values match lib/mock/types.ts)
ALTER TABLE "User" ADD CONSTRAINT user_role_chk CHECK (role IN ('admin','hr','interviewer'));
ALTER TABLE "User" ADD CONSTRAINT user_email_lower_chk CHECK (email = lower(email));
ALTER TABLE "Job" ADD CONSTRAINT job_status_chk CHECK (status IN ('Active','Draft','Closed','Archived'));
ALTER TABLE "Job" ADD CONSTRAINT job_exp_chk CHECK ("minExp" >= 0 AND "maxExp" >= "minExp" AND "maxExp" <= 50);
ALTER TABLE "Job" ADD CONSTRAINT job_vacancies_chk CHECK (vacancies BETWEEN 1 AND 1000);
ALTER TABLE "Candidate" ADD CONSTRAINT candidate_email_lower_chk CHECK (email = lower(email));
ALTER TABLE "Candidate" ADD CONSTRAINT candidate_source_chk CHECK (source IN ('LinkedIn','Referral','Careers page','Job board','Resume upload','Manual entry'));
ALTER TABLE "Application" ADD CONSTRAINT application_stage_chk CHECK (stage IN ('Applied','Screening','Assessment','Technical','HR Round','Offer','Hired','Rejected'));
ALTER TABLE "Application" ADD CONSTRAINT application_status_chk CHECK (status IN ('New','In Progress','On Hold','Selected','Rejected'));
ALTER TABLE "Application" ADD CONSTRAINT application_match_chk CHECK (match BETWEEN 0 AND 100);
ALTER TABLE "Question" ADD CONSTRAINT question_type_chk CHECK (type IN ('MCQ','Descriptive','Coding'));
ALTER TABLE "Question" ADD CONSTRAINT question_source_chk CHECK (source IN ('bank','generated'));
ALTER TABLE "Question" ADD CONSTRAINT question_difficulty_chk CHECK (difficulty IN ('Easy','Medium','Hard'));
ALTER TABLE "Challenge" ADD CONSTRAINT challenge_difficulty_chk CHECK (difficulty IN ('Easy','Medium','Hard'));
ALTER TABLE "Assessment" ADD CONSTRAINT assessment_status_chk CHECK (status IN ('Active','Draft','Closed'));
ALTER TABLE "Assessment" ADD CONSTRAINT assessment_pass_chk CHECK ("passScore" BETWEEN 0 AND 100 AND duration > 0);
ALTER TABLE "Invitation" ADD CONSTRAINT invitation_status_chk CHECK (status IN ('Pending','Started','Submitted','Expired','Revoked'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_kind_chk CHECK (kind IN ('Technical','HR'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_status_chk CHECK (status IN ('Scheduled','Completed','Cancelled'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_time_chk CHECK ("endsAt" > "startsAt");
ALTER TABLE "Feedback" ADD CONSTRAINT feedback_rec_chk CHECK (recommendation IN ('Strong Hire','Hire','No Hire','Strong No Hire'));
ALTER TABLE "Offer" ADD CONSTRAINT offer_status_chk CHECK (status IN ('Draft','Sent','Accepted','Declined','Negotiating'));
ALTER TABLE "EmailOutbox" ADD CONSTRAINT email_status_chk CHECK (status IN ('Pending','Sent','Failed'));

-- An interviewer can never hold two overlapping scheduled interviews (race-proof, enforced by Postgres).
ALTER TABLE "Interview" ADD CONSTRAINT interview_no_overlap
  EXCLUDE USING gist ("interviewerId" WITH =, tstzrange("startsAt", "endsAt") WITH &&)
  WHERE (status = 'Scheduled');
