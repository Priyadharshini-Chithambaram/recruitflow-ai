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
