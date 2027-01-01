// Department catalog shared by the job form, the assessment form and the server.
// Each department drives: skill suggestions (required + nice-to-have), the education placeholder,
// whether a Coding round applies, how the "Technical" category is labelled (domain knowledge for
// non-technical roles) and the default number of questions per category.
import type { AssessmentCategory } from "@/lib/mock/types";

export type CategoryCounts = Partial<Record<AssessmentCategory, number>>;

export interface Department {
  name: string;
  /** technical roles get programming-oriented "Technical" questions and may include Coding */
  technical: boolean;
  /** coding challenges are offered */
  coding: boolean;
  /** label of the "Technical" category for this department, e.g. "HR domain knowledge" */
  domainLabel: string;
  skills: string[];
  optionalSkills: string[];
  educationPlaceholder: string;
}

const tech = (name: string, skills: string[], optionalSkills: string[], educationPlaceholder = "e.g. B.E./B.Tech in Computer Science or equivalent", coding = true): Department => ({
  name, technical: true, coding, domainLabel: "Technical", skills, optionalSkills, educationPlaceholder,
});
const domain = (name: string, domainLabel: string, skills: string[], optionalSkills: string[], educationPlaceholder: string): Department => ({
  name, technical: false, coding: false, domainLabel, skills, optionalSkills, educationPlaceholder,
});

export const DEPARTMENTS: Department[] = [
  tech("Information Technology",
    ["Networking", "Windows Server", "Linux Administration", "Active Directory", "IT Support", "Troubleshooting", "Hardware Maintenance", "ITIL"],
    ["Azure", "AWS", "Office 365", "PowerShell", "VMware", "Firewall Management"], "e.g. B.E./B.Tech/B.Sc in IT or Computer Science", false),
  tech("Software Engineering",
    ["JavaScript", "TypeScript", "React", "Node.js", "Java", "Python", "REST APIs", "SQL", "Git", "Data Structures"],
    ["Next.js", "Spring Boot", "GraphQL", "Docker", "Microservices", "System Design", "Unit Testing"]),
  tech("Quality Assurance & Testing",
    ["Manual Testing", "Test Case Design", "Selenium", "API Testing", "Regression Testing", "Bug Tracking", "SQL"],
    ["Playwright", "Cypress", "JMeter", "Postman", "Appium", "CI/CD"]),
  tech("Data & Analytics",
    ["SQL", "Python", "Excel", "Data Visualization", "Statistics", "Power BI", "Data Cleaning"],
    ["Tableau", "Pandas", "Machine Learning", "Spark", "ETL", "R"], "e.g. B.E./B.Tech, B.Sc in Statistics/Mathematics or equivalent"),
  tech("DevOps & Cloud",
    ["Linux", "Docker", "Kubernetes", "AWS", "CI/CD", "Terraform", "Shell Scripting", "Git"],
    ["Azure", "GCP", "Ansible", "Prometheus", "Helm", "Jenkins"]),
  tech("Cybersecurity",
    ["Network Security", "Vulnerability Assessment", "SIEM", "Incident Response", "Firewalls", "Risk Assessment"],
    ["Penetration Testing", "ISO 27001", "CEH", "Cloud Security", "Python"], "e.g. B.E./B.Tech in CS/IT; security certification preferred", false),
  domain("UI/UX Design", "Design domain knowledge",
    ["Figma", "UI Design", "UX Research", "Wireframing", "Prototyping", "Design Systems", "Usability Testing"],
    ["Adobe XD", "Illustrator", "Interaction Design", "Accessibility", "UX Writing"], "e.g. B.Des or degree in design / HCI"),
  domain("Product Management", "Product domain knowledge",
    ["Product Strategy", "Roadmapping", "Requirements Gathering", "Stakeholder Management", "Agile/Scrum", "User Stories", "Prioritization"],
    ["Jira", "Analytics", "A/B Testing", "Market Research", "SQL"], "e.g. Bachelor's degree; MBA preferred"),
  domain("Business Analysis", "Business analysis knowledge",
    ["Requirements Analysis", "Process Mapping", "Stakeholder Management", "Documentation", "SQL", "Excel", "Gap Analysis"],
    ["Power BI", "Tableau", "Jira", "UML", "Agile/Scrum"], "e.g. Bachelor's degree; MBA preferred"),
  domain("Human Resources", "HR domain knowledge",
    ["Recruitment", "Talent Sourcing", "Onboarding", "Employee Relations", "HR Policies", "Labour Law", "Payroll", "HR Operations"],
    ["HRIS", "Performance Management", "Compensation & Benefits", "Training & Development", "ATS"], "e.g. MBA (HR) / Bachelor's degree in Human Resources"),
  domain("Sales", "Sales domain knowledge",
    ["Lead Generation", "Negotiation", "B2B Sales", "CRM", "Client Relationship Management", "Sales Forecasting", "Cold Calling"],
    ["Salesforce", "Inside Sales", "Key Account Management", "Presentation Skills", "Market Research"], "e.g. Bachelor's degree; MBA (Sales/Marketing) preferred"),
  domain("Marketing", "Marketing domain knowledge",
    ["Digital Marketing", "SEO", "Social Media Marketing", "Content Marketing", "Campaign Management", "Google Analytics"],
    ["Google Ads", "Email Marketing", "Branding", "Copywriting", "Marketing Automation"], "e.g. Bachelor's degree; MBA (Marketing) preferred"),
  domain("Finance & Accounting", "Accounting & finance knowledge",
    ["Accounting", "Tally", "GST", "Accounts Payable", "Accounts Receivable", "Bank Reconciliation", "Financial Reporting", "TDS"],
    ["SAP FICO", "Excel", "Budgeting", "Auditing", "Taxation", "Ind AS"], "e.g. B.Com / M.Com / CA / CMA"),
  domain("Customer Support", "Customer support knowledge",
    ["Customer Service", "Communication", "Ticketing Systems", "Problem Solving", "Complaint Handling", "CRM"],
    ["Zendesk", "Freshdesk", "Live Chat Support", "Multilingual"], "e.g. Any graduate"),
  domain("Operations", "Operations domain knowledge",
    ["Process Improvement", "Vendor Management", "Inventory Management", "Logistics", "Reporting", "Excel"],
    ["Six Sigma", "Lean", "ERP", "Supply Chain Management"], "e.g. Bachelor's degree; MBA (Operations) preferred"),
  domain("Legal & Compliance", "Legal & compliance knowledge",
    ["Contract Drafting", "Legal Research", "Corporate Law", "Compliance", "Regulatory Affairs", "Documentation"],
    ["Intellectual Property", "Labour Law", "Data Protection", "Litigation"], "e.g. LL.B / LL.M"),
  domain("Administration", "Administration knowledge",
    ["Office Administration", "MS Office", "Scheduling", "Record Keeping", "Communication", "Facility Management"],
    ["Travel Management", "Procurement", "Front Desk"], "e.g. Any graduate"),
];

export const DEPARTMENT_NAMES = DEPARTMENTS.map((d) => d.name);
export const DEFAULT_DEPARTMENT = "Software Engineering";

// Older records may use the previous short names.
const ALIASES: Record<string, string> = {
  Engineering: "Software Engineering", People: "Human Resources", HR: "Human Resources", Design: "UI/UX Design",
  Product: "Product Management", Finance: "Finance & Accounting", IT: "Information Technology",
};

export function department(name: string | null | undefined): Department {
  const n = ALIASES[name ?? ""] ?? name ?? "";
  return DEPARTMENTS.find((d) => d.name === n) ?? DEPARTMENTS.find((d) => d.name === DEFAULT_DEPARTMENT)!;
}

/** Categories a department can use (Coding only where coding applies). */
export const categoriesFor = (dept: string): AssessmentCategory[] =>
  department(dept).coding ? ["Aptitude", "Reasoning", "Technical", "Coding"] : ["Aptitude", "Reasoning", "Technical"];

/** Display label of a category for a department ("Technical" → "HR domain knowledge" for HR). */
export const categoryLabel = (cat: AssessmentCategory, dept: string) => (cat === "Technical" ? department(dept).domainLabel : cat);

/** Limits for custom question counts. Coding is a number of coding challenges, not MCQs. */
export const COUNT_LIMITS = { mcqPerCategory: 40, totalMcq: 60, coding: 5 } as const;

/** Default counts: 40 items in total. */
export function defaultCounts(dept: string): CategoryCounts {
  return department(dept).coding ? { Aptitude: 10, Reasoning: 10, Technical: 18, Coding: 2 } : { Aptitude: 10, Reasoning: 10, Technical: 20 };
}

/** Keep only categories that are allowed for the department and have a positive count. */
export function normalizeCounts(counts: CategoryCounts, dept: string): CategoryCounts {
  const allowed = categoriesFor(dept);
  const out: CategoryCounts = {};
  for (const c of allowed) {
    const n = Math.floor(Number(counts[c] ?? 0));
    if (n > 0) out[c] = Math.min(n, c === "Coding" ? COUNT_LIMITS.coding : COUNT_LIMITS.mcqPerCategory);
  }
  return out;
}

/** Validation message for a set of counts, or null when valid. */
export function countsError(counts: CategoryCounts, dept: string): string | null {
  const n = normalizeCounts(counts, dept);
  const mcq = (["Aptitude", "Reasoning", "Technical"] as const).reduce((a, c) => a + (n[c] ?? 0), 0);
  if (mcq < 1) return "Give at least one question to Aptitude, Reasoning or " + categoryLabel("Technical", dept) + ".";
  if (mcq > COUNT_LIMITS.totalMcq) return `At most ${COUNT_LIMITS.totalMcq} multiple-choice questions in total (currently ${mcq}).`;
  return null;
}

export const totalCount = (counts: CategoryCounts) => Object.values(counts).reduce((a: number, b) => a + (b ?? 0), 0);

/* ------------------------------------------------------------------ */
/* Interviewer expertise: department → domains                          */
/* ------------------------------------------------------------------ */
/**
 * Domains per department. `suggested` are selected automatically when HR picks the department for an
 * interviewer; `related` are listed first in the domain picker but not selected. Both count as a domain
 * match for a job in that department when ranking technical interviewers.
 */
export const DEPARTMENT_DOMAINS: Record<string, { suggested: string[]; related: string[] }> = {
  "Information Technology": { suggested: ["IT Infrastructure", "IT Support"], related: ["Networking", "System Administration"] },
  "Software Engineering": { suggested: ["Web Development", "API Development"], related: ["Frontend Development", "Backend Development", "Full Stack Development", "Mobile Application Development", "Software Architecture"] },
  "Quality Assurance & Testing": { suggested: ["Software Testing", "Test Automation"], related: ["Performance Testing", "Mobile Testing"] },
  "Data & Analytics": { suggested: ["Data Science", "Data Analytics"], related: ["Machine Learning", "Business Intelligence", "Data Engineering"] },
  "DevOps & Cloud": { suggested: ["DevOps", "Cloud Infrastructure"], related: ["Site Reliability Engineering", "Platform Engineering"] },
  Cybersecurity: { suggested: ["Cybersecurity", "Information Security"], related: ["Network Security", "Cloud Security"] },
  "UI/UX Design": { suggested: ["Product Design", "UI/UX Design"], related: ["User Research", "Interaction Design"] },
  "Product Management": { suggested: ["Product Management"], related: ["Product Strategy", "Product Analytics"] },
  "Business Analysis": { suggested: ["Business Analysis"], related: ["Process Improvement", "Requirements Engineering"] },
  "Human Resources": { suggested: ["Human Resources", "Recruitment"], related: ["Talent Acquisition", "HR Operations"] },
  Sales: { suggested: ["Sales", "Business Development"], related: ["Account Management"] },
  Marketing: { suggested: ["Marketing", "Digital Marketing"], related: ["Brand Management", "Content Strategy"] },
  "Finance & Accounting": { suggested: ["Finance", "Accounting"], related: ["Taxation", "Auditing"] },
  "Customer Support": { suggested: ["Customer Support", "Customer Experience"], related: ["Technical Support"] },
  Operations: { suggested: ["Operations", "Supply Chain"], related: ["Logistics", "Procurement"] },
  "Legal & Compliance": { suggested: ["Legal", "Compliance"], related: ["Corporate Law", "Data Protection"] },
  Administration: { suggested: ["Administration", "Office Management"], related: ["Facility Management"] },
};

/** Catalogue department for a name or an older alias; undefined when it isn't in the catalogue (no fallback). */
export function knownDepartment(name: string | null | undefined): Department | undefined {
  const n = (name ?? "").trim();
  const canonical = ALIASES[n] ?? n;
  return DEPARTMENTS.find((d) => d.name.toLowerCase() === canonical.toLowerCase());
}

/** Suggested + related domains of a department ([] for names outside the catalogue). */
export function departmentDomains(name: string | null | undefined): { suggested: string[]; related: string[] } {
  const d = knownDepartment(name);
  return d ? (DEPARTMENT_DOMAINS[d.name] ?? { suggested: [], related: [] }) : { suggested: [], related: [] };
}

/** Comparison key for skills/domains: case- and whitespace-insensitive. */
export const termKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
/** Tidy a custom term: trimmed, single spaces. */
export const tidyTerm = (s: string) => s.trim().replace(/\s+/g, " ");

/** Unique terms in order (case-insensitive); each takes the spelling of `known` when it matches one. */
export function uniqueTerms(list: string[], known: string[] = []): string[] {
  const canon = new Map(known.map((k) => [termKey(k), tidyTerm(k)]));
  const out = new Map<string, string>();
  for (const raw of list) {
    const t = tidyTerm(raw);
    if (!t) continue;
    const k = termKey(t);
    if (!out.has(k)) out.set(k, canon.get(k) ?? t);
  }
  return [...out.values()];
}

/** Every skill and domain the catalogue knows (all departments). */
export const CATALOGUE_SKILLS = uniqueTerms(DEPARTMENTS.flatMap((d) => [...d.skills, ...d.optionalSkills]));
export const CATALOGUE_DOMAINS = uniqueTerms(Object.values(DEPARTMENT_DOMAINS).flatMap((d) => [...d.suggested, ...d.related]));

/**
 * Domains after a department change: the previous department's automatic picks are replaced by the new
 * department's suggestions; anything HR added by hand stays. Returns the new list and which of its
 * entries are automatic.
 */
export function swapAutoDomains(current: string[], auto: string[], suggested: string[]): { domains: string[]; auto: string[] } {
  const autoKeys = new Set(auto.map(termKey));
  const manual = current.filter((d) => !autoKeys.has(termKey(d)));
  const manualKeys = new Set(manual.map(termKey));
  const added = suggested.filter((d) => !manualKeys.has(termKey(d)));
  return { domains: [...manual, ...added], auto: added };
}

/** The department whose interviewers may host HR interviews. */
export const HR_DEPARTMENT = "Human Resources";
/** A catalogue department's name plus the older names that resolve to it. */
export const departmentNamesFor = (name: string) => [name, ...Object.entries(ALIASES).filter(([, v]) => v === name).map(([k]) => k)];
