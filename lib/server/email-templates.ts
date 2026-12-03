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

/* ------------------------- interviewer account activation ------------------------- */
export type ActivationEmailInput = {
  name: string;
  email: string;
  title: string;
  invitedBy: string;
  /** pre-formatted expiry, e.g. "05 Dec 2026, 18:30 IST" */
  expiresAt: string;
  link: string;
};

/** Sent when HR adds an interviewer: the link opens /activate where they set their password. */
export function activationEmail(i: ActivationEmailInput) {
  const name = firstName(i.name);
  const subject = "Activate your TalentFlow interviewer account";
  const text = [
    `Hi ${name},`,
    "",
    `${i.invitedBy} has added you to the TalentFlow interview panel${i.title ? ` as ${i.title}` : ""}.`,
    "To activate your account, open the link below and create your password:",
    "",
    i.link,
    "",
    `This link is valid until ${i.expiresAt} and can be used once.`,
    `After activation, sign in with ${i.email} and your new password.`,
    "",
    "If you weren't expecting this invitation, you can ignore this email.",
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
<p style="margin:0 0 16px;font-size:15px;line-height:1.55;"><strong>${esc(i.invitedBy)}</strong> has added you to the TalentFlow interview panel${i.title ? ` as <strong>${esc(i.title)}</strong>` : ""}. Activate your account by creating a password.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:14px;background:#f8f9fb;border-radius:8px;width:100%;">
<tr><td style="padding:12px 16px;color:#52606d;">Sign-in email</td><td style="padding:12px 16px;font-weight:600;">${esc(i.email)}</td></tr>
<tr><td style="padding:0 16px 12px;color:#52606d;">Link valid until</td><td style="padding:0 16px 12px;font-weight:600;">${esc(i.expiresAt)}</td></tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr><td style="border-radius:8px;background:#4338ca;">
<a href="${esc(i.link)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">Activate account</a>
</td></tr></table>
<p style="margin:0 0 6px;font-size:12px;color:#7b8794;">If the button doesn't work, copy this link into your browser:</p>
<p style="margin:0 0 24px;font-size:12px;word-break:break-all;"><a href="${esc(i.link)}" style="color:#4338ca;">${esc(i.link)}</a></p>
<p style="margin:0;font-size:13px;color:#7b8794;">The link can be used once. If you weren't expecting this invitation, you can ignore this email.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e4e7eb;font-size:12px;color:#9aa5b1;">Best regards, the TalentFlow Recruiting Team</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}

/* ------------------------------ interview scheduling ------------------------------ */
export type InterviewEmailInput = {
  audience: "candidate" | "interviewer";
  event: "scheduled" | "rescheduled" | "cancelled";
  recipientName: string;
  candidateName: string;
  interviewerName: string;
  jobTitle: string;
  round: string;
  /** e.g. "Wed, 03 Dec 2026" */
  date: string;
  /** e.g. "10:00 – 11:00 IST" */
  time: string;
  platform: string;
  link: string;
  /** previous "date · time" (reschedule only) */
  previous?: string;
  reason?: string;
};

/** Interview invitation (candidate) / assignment notice (interviewer), plus reschedule and cancellation updates. */
export function interviewEmail(i: InterviewEmailInput) {
  const name = firstName(i.recipientName);
  const forCandidate = i.audience === "candidate";
  const subject =
    i.event === "cancelled"
      ? `Cancelled: ${i.round} · ${forCandidate ? i.jobTitle : i.candidateName}`
      : i.event === "rescheduled"
        ? `Rescheduled: ${i.round} · ${forCandidate ? i.jobTitle : i.candidateName} on ${i.date}`
        : forCandidate
          ? `Interview invitation: ${i.round} for ${i.jobTitle}`
          : `New interview assigned: ${i.candidateName} · ${i.date}`;
  const intro =
    i.event === "cancelled"
      ? forCandidate
        ? `Your ${i.round} for the ${i.jobTitle} role, planned for ${i.date} at ${i.time}, has been cancelled. Our recruiting team will contact you about next steps.`
        : `The ${i.round} with ${i.candidateName} (${i.jobTitle}) on ${i.date} at ${i.time} has been cancelled. The time slot is free again.`
      : i.event === "rescheduled"
        ? forCandidate
          ? `Your ${i.round} for the ${i.jobTitle} role has been moved to a new time. The updated details are below.`
          : `Your ${i.round} with ${i.candidateName} (${i.jobTitle}) has been moved to a new time. The updated details are below.`
        : forCandidate
          ? `We'd like to invite you to the ${i.round} for the ${i.jobTitle} role. Please join using the meeting link below at the scheduled time.`
          : `You have been assigned to interview ${i.candidateName} for the ${i.jobTitle} role. The candidate's profile and scorecard are in your TalentFlow interviewer portal.`;
  const rows: [string, string][] =
    i.event === "cancelled"
      ? [["Interview", i.round], ["Was scheduled for", `${i.date} · ${i.time}`], ...(i.reason ? ([["Reason", i.reason]] as [string, string][]) : [])]
      : [
          ["Interview", i.round],
          [forCandidate ? "Interviewer" : "Candidate", forCandidate ? i.interviewerName : i.candidateName],
          ["Date", i.date],
          ["Time", i.time],
          ["Meeting provider", i.platform],
          ["Meeting link", i.link],
          ...(i.previous ? ([["Previously", i.previous]] as [string, string][]) : []),
        ];
  const text = [
    `Hi ${name},`,
    "",
    intro,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    ...(i.event !== "cancelled" ? [forCandidate ? "Please join a few minutes early from a quiet place with a stable connection." : "Please submit your scorecard in TalentFlow after the interview.", ""] : []),
    "Best regards,",
    "The TalentFlow Recruiting Team",
  ].join("\n");

  const rowHtml = rows
    .map(([k, v]) => `<tr><td style="padding:8px 16px;color:#52606d;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:8px 16px;font-weight:600;word-break:break-all;">${k === "Meeting link" ? `<a href="${esc(v)}" style="color:#4338ca;">${esc(v)}</a>` : esc(v)}</td></tr>`)
    .join("");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2933;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e7eb;">
<tr><td style="background:#4338ca;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:600;">TalentFlow</td></tr>
<tr><td style="padding:28px;">
<p style="margin:0 0 16px;font-size:16px;">Hi ${esc(name)},</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.55;">${esc(intro)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;font-size:14px;background:#f8f9fb;border-radius:8px;width:100%;">${rowHtml}</table>
${i.event !== "cancelled" ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px;"><tr><td style="border-radius:8px;background:#4338ca;"><a href="${esc(i.link)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">Join on ${esc(i.platform)}</a></td></tr></table>` : ""}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e4e7eb;font-size:12px;color:#9aa5b1;">Best regards, the TalentFlow Recruiting Team</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}
