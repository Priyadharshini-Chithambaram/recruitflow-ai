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
