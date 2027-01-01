/**
 * Candidate-facing email templates. They contain only what the candidate needs: name, role,
 * instructions, duration, expiry and the secure link. Never answers, scores or screening details.
 */
export type InvitationEmailInput = {
  candidateName: string;
  jobTitle: string;
  assessmentName: string;
  durationMin: number;
  questionCount: number;
  /** pre-formatted expiry, e.g. "02 Dec 2026, 18:30 IST" */
  expiresAt: string;
  link: string;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";

export const INVITATION_INSTRUCTIONS = (d: number) => [
  `The assessment takes ${d} minutes. The timer starts when you press "Start assessment" and can't be paused.`,
  "Use a laptop or desktop with a stable internet connection, in a quiet place.",
  "Your answers are saved automatically as you go. If time runs out, your saved answers are submitted for you.",
  "You can take the assessment once. No account or password is needed.",
  "Please don't share or forward this link. It is personal to you.",
];

export function invitationEmail(i: InvitationEmailInput) {
  const name = firstName(i.candidateName);
  const steps = INVITATION_INSTRUCTIONS(i.durationMin);
  const subject = `Your TalentFlow assessment for ${i.jobTitle}`;
  const text = [
    `Hi ${name},`,
    "",
    `Thank you for applying for the ${i.jobTitle} role. Your profile has been shortlisted, and we'd like to invite you to the next step: the ${i.assessmentName}.`,
    "",
    `Duration: ${i.durationMin} minutes · ${i.questionCount} question${i.questionCount === 1 ? "" : "s"}`,
    `Link valid until: ${i.expiresAt}`,
    "",
    "Before you start:",
    ...steps.map((s) => `  - ${s}`),
    "",
    "Start your assessment:",
    i.link,
    "",
    "If you didn't apply for this role, you can ignore this email.",
    "",
    "Best regards,",
    "The TalentFlow Recruiting Team",
  ].join("\n");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2933;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e7eb;">
<tr><td style="background:#4338ca;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:600;">TalentFlow</td></tr>
<tr><td style="padding:28px;">
<p style="margin:0 0 16px;font-size:16px;">Hi ${esc(name)},</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.55;">Thank you for applying for the <strong>${esc(i.jobTitle)}</strong> role. Your profile has been shortlisted, and we'd like to invite you to the next step: the <strong>${esc(i.assessmentName)}</strong>.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:14px;background:#f8f9fb;border-radius:8px;width:100%;">
<tr><td style="padding:12px 16px;color:#52606d;">Duration</td><td style="padding:12px 16px;font-weight:600;">${i.durationMin} minutes · ${i.questionCount} question${i.questionCount === 1 ? "" : "s"}</td></tr>
<tr><td style="padding:0 16px 12px;color:#52606d;">Link valid until</td><td style="padding:0 16px 12px;font-weight:600;">${esc(i.expiresAt)}</td></tr>
</table>
<p style="margin:0 0 8px;font-size:15px;font-weight:600;">Before you start</p>
<ul style="margin:0 0 24px;padding-left:20px;font-size:14px;line-height:1.6;color:#323f4b;">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr><td style="border-radius:8px;background:#4338ca;">
<a href="${esc(i.link)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">Start assessment</a>
</td></tr></table>
<p style="margin:0 0 6px;font-size:12px;color:#7b8794;">If the button doesn't work, copy this link into your browser:</p>
<p style="margin:0 0 24px;font-size:12px;word-break:break-all;"><a href="${esc(i.link)}" style="color:#4338ca;">${esc(i.link)}</a></p>
<p style="margin:0;font-size:13px;color:#7b8794;">If you didn't apply for this role, you can ignore this email.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e4e7eb;font-size:12px;color:#9aa5b1;">Best regards, the TalentFlow Recruiting Team</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}

/* ------------------------------------------------------------------ */
/* Shared layout for staff and interview emails                         */
/* ------------------------------------------------------------------ */
type Row = [label: string, value: string];
function layout(o: { subject: string; greeting: string; paragraphs: string[]; rows?: Row[]; button?: { label: string; href: string }; footnote?: string }) {
  const rows = o.rows?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:14px;background:#f8f9fb;border-radius:8px;width:100%;">${o.rows
        .map(([k, v]) => `<tr><td style="padding:8px 16px;color:#52606d;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:8px 16px;font-weight:600;word-break:break-word;">${esc(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const button = o.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;"><tr><td style="border-radius:8px;background:#4338ca;"><a href="${esc(o.button.href)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">${esc(o.button.label)}</a></td></tr></table>
<p style="margin:0 0 6px;font-size:12px;color:#7b8794;">If the button doesn't work, copy this link into your browser:</p>
<p style="margin:0 0 20px;font-size:12px;word-break:break-all;"><a href="${esc(o.button.href)}" style="color:#4338ca;">${esc(o.button.href)}</a></p>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2933;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e7eb;">
<tr><td style="background:#4338ca;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:600;">TalentFlow</td></tr>
<tr><td style="padding:28px;">
<p style="margin:0 0 16px;font-size:16px;">${esc(o.greeting)}</p>
${o.paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;">${esc(p)}</p>`).join("\n")}
${rows}
${button}
${o.footnote ? `<p style="margin:0;font-size:13px;color:#7b8794;">${esc(o.footnote)}</p>` : ""}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e4e7eb;font-size:12px;color:#9aa5b1;">Best regards, the TalentFlow Recruiting Team</td></tr>
</table></td></tr></table>
</body></html>`;
}
const textOf = (o: { greeting: string; paragraphs: string[]; rows?: Row[]; button?: { label: string; href: string }; footnote?: string }) =>
  [o.greeting, "", ...o.paragraphs.flatMap((p) => [p, ""]), ...(o.rows ?? []).map(([k, v]) => `${k}: ${v}`), ...(o.rows?.length ? [""] : []), ...(o.button ? [`${o.button.label}:`, o.button.href, ""] : []), ...(o.footnote ? [o.footnote, ""] : []), "Best regards,", "The TalentFlow Recruiting Team"].join("\n");

/* ------------------------------ interviewer account activation ------------------------------ */
export type ActivationEmailInput = { name: string; email: string; invitedBy: string; companyName?: string; expiresAt: string; link: string };

export function activationEmail(i: ActivationEmailInput) {
  const company = i.companyName?.trim();
  const workspace = company && company.toLowerCase() !== "talentflow" ? `${company}'s TalentFlow recruiting workspace` : "the TalentFlow recruiting workspace";
  const subject = `Activate your ${company || "TalentFlow"} interviewer account`;
  const o = {
    subject,
    greeting: `Hi ${firstName(i.name)},`,
    paragraphs: [
      `${i.invitedBy} has added you as an interviewer on ${workspace}. Set your password to activate your account; you'll then be able to see the interviews assigned to you and submit feedback.`,
    ],
    rows: [["Sign-in email", i.email], ["Link valid until", i.expiresAt]] as Row[],
    button: { label: "Activate account", href: i.link },
    footnote: "The link works once. If it has expired, ask your HR team to send a new invitation. If you weren't expecting this email, you can ignore it.",
  };
  return { subject, text: textOf(o), html: layout(o) };
}

/* ------------------------------ interview notifications ------------------------------ */
export type InterviewEmailInput = {
  event: "scheduled" | "rescheduled" | "cancelled";
  audience: "candidate" | "interviewer";
  recipientName: string;
  candidateName: string;
  jobTitle: string;
  round: string;
  /** pre-formatted, e.g. "Mon, 04 Jan 2027" and "10:00 – 11:00 IST" */
  when: string;
  previousWhen?: string;
  withName: string;
  provider: string;
  meetingLink?: string | null;
  reason?: string;
  /** interviewer portal link for the interviewer's copy */
  portalLink?: string;
  /** internal notes for the interviewer; never shown in the candidate's copy */
  notes?: string;
};

export function interviewEmail(i: InterviewEmailInput) {
  const verb = i.event === "scheduled" ? "scheduled" : i.event === "rescheduled" ? "rescheduled" : "cancelled";
  const subject =
    i.audience === "candidate"
      ? `${i.event === "cancelled" ? "Cancelled: " : i.event === "rescheduled" ? "Updated: " : ""}Your ${i.round} for ${i.jobTitle}`
      : `${i.event === "cancelled" ? "Cancelled" : i.event === "rescheduled" ? "Rescheduled" : "New interview"}: ${i.candidateName} · ${i.round}`;
  const intro =
    i.audience === "candidate"
      ? i.event === "scheduled"
        ? `Your ${i.round} for the ${i.jobTitle} role has been scheduled. Please find the details below.`
        : i.event === "rescheduled"
          ? `Your ${i.round} for the ${i.jobTitle} role has been moved to a new time. Please find the updated details below.`
          : `Your ${i.round} for the ${i.jobTitle} role has been cancelled. Our recruiting team will be in touch about next steps.`
      : `The ${i.round} with ${i.candidateName} (${i.jobTitle}) has been ${verb}.`;
  const rows: Row[] = [
    [i.event === "cancelled" ? "Was scheduled for" : "When", i.when],
    ...(i.previousWhen ? ([["Previously", i.previousWhen]] as Row[]) : []),
    [i.audience === "candidate" ? "Interviewer" : "Candidate", i.audience === "candidate" ? i.withName : i.candidateName],
    ["Where", i.provider === "Onsite" ? "Onsite (office)" : i.provider],
    ...(i.event !== "cancelled" && i.meetingLink ? ([["Meeting link", i.meetingLink]] as Row[]) : []),
    ...(i.event === "cancelled" && i.reason && i.audience === "interviewer" ? ([["Reason", i.reason]] as Row[]) : []),
    ...(i.event !== "cancelled" && i.notes && i.audience === "interviewer" ? ([["Notes", i.notes]] as Row[]) : []),
  ];
  const button =
    i.event === "cancelled"
      ? i.audience === "interviewer" && i.portalLink
        ? { label: "Open my interviews", href: i.portalLink }
        : undefined
      : i.meetingLink
        ? { label: "Join meeting", href: i.meetingLink }
        : i.audience === "interviewer" && i.portalLink
          ? { label: "Open interview", href: i.portalLink }
          : undefined;
  const o = {
    subject,
    greeting: `Hi ${firstName(i.recipientName)},`,
    paragraphs: [intro],
    rows,
    button,
    footnote: i.event === "cancelled" ? undefined : i.audience === "candidate" ? "Please join a few minutes early. If you need to change the time, reply to this email." : "Feedback can be submitted in TalentFlow once the interview has started.",
  };
  return { subject, text: textOf(o), html: layout(o) };
}

/* ------------------------------ HR feedback submitted (to the responsible HR) ------------------------------ */
export type HrFeedbackEmailInput = { recipientName: string; interviewerName: string; candidateName: string; jobTitle: string; round: string; when: string; link: string };

/** Internal notice: tells the responsible HR that feedback is ready. The evaluation itself stays in TalentFlow. */
export function hrFeedbackSubmittedEmail(i: HrFeedbackEmailInput) {
  const subject = `Feedback submitted: ${i.candidateName} · ${i.round}`;
  const o = {
    subject,
    greeting: `Hi ${firstName(i.recipientName)},`,
    paragraphs: [`${i.interviewerName} has submitted the ${i.round} feedback for ${i.candidateName} (${i.jobTitle}). Review it and record the final hiring decision in TalentFlow.`],
    rows: [["Candidate", i.candidateName], ["Interview", i.when], ["Interviewer", i.interviewerName]] as Row[],
    button: { label: "Review feedback", href: i.link },
  };
  return { subject, text: textOf(o), html: layout(o) };
}

/* ------------------------------ job approval ------------------------------ */
export type JobApprovalEmailInput = {
  recipientName: string;
  jobTitle: string;
  department: string;
  actorName: string;
  event: "requested" | "withdrawn" | "approved" | "changes_requested" | "rejected" | "override";
  note?: string;
  link: string;
};

/** Approval request (to the approver) and its outcome (to the HR who asked). */
export function jobApprovalEmail(i: JobApprovalEmailInput) {
  const t = `${i.jobTitle} (${i.department})`;
  const copy = {
    requested: { subject: `Approval needed: ${i.jobTitle}`, text: `${i.actorName} asks you to review the job posting ${t}. It goes live only after you approve it.`, button: "Review job" },
    withdrawn: { subject: `Approval request withdrawn: ${i.jobTitle}`, text: `${i.actorName} withdrew the approval request for ${t}. No action is needed.`, button: "Open my approvals" },
    approved: { subject: `Job approved: ${i.jobTitle}`, text: `${i.actorName} approved ${t}. The job is now active.`, button: "Open job" },
    changes_requested: { subject: `Changes requested: ${i.jobTitle}`, text: `${i.actorName} asked for changes to ${t}. Update the job and submit it for approval again.`, button: "Open job" },
    rejected: { subject: `Job not approved: ${i.jobTitle}`, text: `${i.actorName} did not approve ${t}. It stays a draft.`, button: "Open job" },
    override: { subject: `Job approved by admin: ${i.jobTitle}`, text: `${i.actorName} (admin) approved ${t} without the assigned approver. The job is now active.`, button: "Open job" },
  }[i.event];
  const o = {
    subject: copy.subject,
    greeting: `Hi ${firstName(i.recipientName)},`,
    paragraphs: [copy.text],
    rows: (i.note ? [["Comment", i.note]] : []) as Row[],
    button: { label: copy.button, href: i.link },
  };
  return { subject: o.subject, text: textOf(o), html: layout(o) };
}
