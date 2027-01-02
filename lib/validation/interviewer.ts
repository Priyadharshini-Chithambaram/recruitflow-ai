import { z } from "zod";

/** Activation links are valid for 72 hours. */
export const ACTIVATION_TTL_HOURS = 72;
export const MIN_PASSWORD = 10;

const name = z.string().trim().min(2, "Enter the interviewer's full name (at least 2 characters).").max(120);
const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const phone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === "" || /^\+?[0-9 ()-]{7,30}$/.test(v), "Enter a valid phone number (digits, spaces, + - ( ) only).")
  .default("");
const list = (label: string) =>
  z
    .array(z.string().trim().min(1).max(60))
    .max(40)
    .transform((a) => [...new Map(a.map((s) => [s.toLowerCase(), s])).values()])
    .refine((a) => a.length > 0, `Add at least one ${label}.`);
const slot = z.string().regex(/^(Mon|Tue|Wed|Thu|Fri)-(09|1[0-7]):00$/, "Availability slots look like Mon-10:00 (Mon–Fri, 09:00–17:00).");

const profile = {
  name,
  phone,
  title: z.string().trim().min(2, "Enter the designation.").max(120),
  department: z.string().trim().min(2, "Choose a department.").max(80),
  skills: list("technical skill"),
  domains: list("domain"),
  experienceYears: z.coerce.number().int("Use whole years.").min(0).max(50),
  maxPerWeek: z.coerce.number().int().min(1).max(40).default(5),
  bio: z.string().trim().max(1000).default(""),
  /** may approve job postings of their department; HR/admin only (not in myInterviewerSchema) */
  canApproveJobs: z.boolean().optional(),
};

export const interviewerCreateSchema = z.object({ ...profile, email }).strict();
export type InterviewerCreateDTO = z.infer<typeof interviewerCreateSchema>;

/** `email` can change only before activation; `active` only after (deactivate / reactivate). */
export const interviewerUpdateSchema = z
  .object({
    name: profile.name.optional(),
    email: email.optional(),
    phone: z
      .string()
      .trim()
      .max(30)
      .refine((v) => v === "" || /^\+?[0-9 ()-]{7,30}$/.test(v), "Enter a valid phone number (digits, spaces, + - ( ) only).")
      .optional(),
    title: profile.title.optional(),
    department: profile.department.optional(),
    skills: list("technical skill").optional(),
    domains: list("domain").optional(),
    experienceYears: profile.experienceYears.optional(),
    maxPerWeek: z.coerce.number().int().min(1).max(40).optional(),
    bio: z.string().trim().max(1000).optional(),
    canApproveJobs: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");
export type InterviewerUpdateDTO = z.infer<typeof interviewerUpdateSchema>;

export const interviewerListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["Pending activation", "Active", "Inactive"]).optional(),
  skill: z.string().trim().max(60).optional(),
  domain: z.string().trim().max(80).optional(),
});

/** What an interviewer may change about themselves. */
export const myInterviewerSchema = z
  .object({
    skills: list("technical skill").optional(),
    domains: list("domain").optional(),
    bio: z.string().trim().max(1000).optional(),
    maxPerWeek: z.coerce.number().int().min(1).max(40).optional(),
    availability: z.array(slot).max(45).transform((a) => [...new Set(a)].sort()).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");

export const activationTokenSchema = z.string().trim().min(20, "This activation link is invalid.").max(200, "This activation link is invalid.");

export const activateSchema = z
  .object({
    token: activationTokenSchema,
    password: z.string().min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`).max(200),
    confirmPassword: z.string().max(200),
  })
  .strict()
  .refine((v) => v.password === v.confirmPassword, { message: "The passwords don't match.", path: ["confirmPassword"] })
  .refine((v) => /[A-Za-z]/.test(v.password) && /[0-9]/.test(v.password), { message: "Use at least one letter and one number.", path: ["password"] });
export type ActivateDTO = z.infer<typeof activateSchema>;
