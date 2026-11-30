// Mock question datasets + SIMULATED "AI" assessment generation.
// Generation is deterministic (seeded by assessment id) and uses only local datasets — no AI API is called.
import { department } from "@/lib/departments";
import { hash, hasSkill, skillMatches } from "./logic";
import type { AssessmentCategory, Challenge, Difficulty, Job, Question } from "./types";

/* ------------------------------------------------------------------ */
/* Seeded RNG helpers                                                   */
/* ------------------------------------------------------------------ */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T,>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)] as T;

/** Shuffle options and return the new index of the correct answer (canonical answer is index 0). */
function shuffleOptions(r: () => number, options: string[]): { options: string[]; answer: number } {
  const idx = options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [idx[i], idx[j]] = [idx[j] as number, idx[i] as number];
  }
  return { options: idx.map((i) => options[i] as string), answer: idx.indexOf(0) };
}

function numericOptions(r: () => number, correct: number, suffix = ""): string[] {
  const step = Math.max(1, Math.round(Math.abs(correct) * 0.12));
  const pool = [correct + step, correct - step, correct + 2 * step, correct - 2 * step, correct + 3 * step].filter((x) => x > 0 && x !== correct);
  const out = new Set<number>();
  while (out.size < 3 && pool.length) out.add(pool.splice(Math.floor(r() * pool.length), 1)[0] as number);
  return [correct, ...out].map((n) => `${n}${suffix}`);
}

type Draft = { text: string; options: string[]; difficulty: Difficulty; skill?: string };

/* ------------------------------------------------------------------ */
/* Parametric aptitude questions (answers computed, always correct)     */
/* ------------------------------------------------------------------ */
const aptitudeTemplates: ((r: () => number) => Draft)[] = [
  (r) => {
    const p = pick(r, [10, 15, 20, 25, 30, 40]);
    const n = pick(r, [80, 120, 240, 360, 480, 600]);
    return { text: `What is ${p}% of ${n}?`, options: numericOptions(r, (p * n) / 100), difficulty: "Easy" };
  },
  (r) => {
    const kmh = pick(r, [36, 54, 72, 90]);
    const t = pick(r, [8, 10, 12, 15, 18]);
    const L = (kmh / 3.6) * t;
    return { text: `A train ${L} m long passes a pole in ${t} seconds. What is its speed in km/h?`, options: numericOptions(r, kmh), difficulty: "Easy" };
  },
  (r) => {
    const P = pick(r, [5000, 8000, 12000, 15000]);
    const rate = pick(r, [5, 6, 8, 10]);
    const y = pick(r, [2, 3, 4]);
    return {
      text: `What is the simple interest on ₹${P} at ${rate}% per annum for ${y} years?`,
      options: numericOptions(r, (P * rate * y) / 100).map((x) => `₹${x}`),
      difficulty: "Medium",
    };
  },
  (r) => {
    const [a, b, ans] = pick(r, [[12, 6, 4], [10, 15, 6], [20, 30, 12], [6, 3, 2], [8, 24, 6], [18, 9, 6], [15, 10, 6]] as const);
    return { text: `A can finish a job in ${a} days and B in ${b} days. Working together, how many days will they take?`, options: numericOptions(r, ans), difficulty: "Medium" };
  },
  (r) => {
    const pairs = ([[1, 2], [2, 3], [3, 5], [1, 3], [3, 4]] as const).slice();
    const [a, b] = pick(r, pairs);
    const T = pick(r, [1200, 1600, 2400, 3200, 4800].filter((t) => t % (a + b) === 0));
    return { text: `₹${T} is divided between two people in the ratio ${a}:${b}. What is the larger share?`, options: numericOptions(r, (T * b) / (a + b)).map((x) => `₹${x}`), difficulty: "Easy" };
  },
  (r) => {
    const A = pick(r, [24, 36, 42, 55, 68, 73]);
    const nums = [-6, -2, 0, 3, 5].map((o) => A + o);
    return { text: `What is the average of ${nums.join(", ")}?`, options: numericOptions(r, A), difficulty: "Easy" };
  },
  (r) => {
    const c = pick(r, [400, 500, 800, 1000, 1200]);
    const pct = pick(r, [10, 20, 25, 30]);
    return { text: `An item bought for ₹${c} is sold for ₹${(c * (100 + pct)) / 100}. What is the profit percentage?`, options: numericOptions(r, pct, "%"), difficulty: "Medium" };
  },
  (r) => {
    const B = pick(r, [18, 22, 25, 30, 34]);
    const d = pick(r, [4, 6, 8, 10]);
    return { text: `The sum of the ages of A and B is ${2 * B + d}. A is ${d} years older than B. How old is B?`, options: numericOptions(r, B), difficulty: "Medium" };
  },
];

/* ------------------------------------------------------------------ */
/* Parametric + fixed reasoning questions                               */
/* ------------------------------------------------------------------ */
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const shiftWord = (w: string, k: number) => w.split("").map((c) => L[(L.indexOf(c) + k + 26) % 26]).join("");
const reasoningTemplates: ((r: () => number) => Draft)[] = [
  (r) => {
    const a = 2 + Math.floor(r() * 18);
    const d = 3 + Math.floor(r() * 7);
    return { text: `Find the next number: ${[0, 1, 2, 3].map((i) => a + i * d).join(", ")}, ?`, options: numericOptions(r, a + 4 * d), difficulty: "Easy" };
  },
  (r) => {
    const a = pick(r, [2, 3, 5]);
    const q = pick(r, [2, 3]);
    return { text: `Find the next number: ${[0, 1, 2, 3].map((i) => a * q ** i).join(", ")}, ?`, options: numericOptions(r, a * q ** 4), difficulty: "Medium" };
  },
  (r) => {
    const k = 1 + Math.floor(r() * 4);
    return { text: `Find the next number: ${[0, 1, 2, 3, 4].map((i) => (k + i) * (k + i + 1)).join(", ")}, ?`, options: numericOptions(r, (k + 5) * (k + 6)), difficulty: "Medium" };
  },
  (r) => {
    const s = Math.floor(r() * 8);
    const k = 2 + Math.floor(r() * 3);
    const seq = [0, 1, 2, 3].map((i) => L[s + i * k]);
    const ans = L[s + 4 * k] as string;
    const wrong = [L[s + 4 * k + 1], L[s + 4 * k - 1], L[s + 3 * k + 1]].filter(Boolean) as string[];
    return { text: `Find the next letter: ${seq.join(", ")}, ?`, options: [ans, ...new Set(wrong)].slice(0, 4), difficulty: "Easy" };
  },
  (r) => {
    const words = ["CAT", "DOG", "SUN", "PEN", "MAP", "BOX", "CUP", "KEY"];
    const w1 = pick(r, words);
    const w2 = pick(r, words.filter((w) => w !== w1));
    const k = 1 + Math.floor(r() * 3);
    return {
      text: `If ${w1} is coded as ${shiftWord(w1, k)}, how is ${w2} coded?`,
      options: [shiftWord(w2, k), shiftWord(w2, k + 1), shiftWord(w2, k - 1 || 4), shiftWord(w2, k).split("").reverse().join("")],
      difficulty: "Medium",
    };
  },
  (r) => {
    const k = pick(r, [3, 4, 6, 7]);
    const m = [2, 3, 5].map((x) => x * k);
    const odd = 4 * k + 1;
    return { text: `Which number is the odd one out?`, options: [String(odd), ...m.map(String)], difficulty: "Easy" };
  },
];
const fixedReasoning: Draft[] = [
  { text: "If all Bloops are Razzies and all Razzies are Lazzies, are all Bloops definitely Lazzies?", options: ["Yes", "No", "Cannot say", "Only some"], difficulty: "Easy" },
  { text: "Ravi walks 4 km north, turns right and walks 3 km. How far is he from the start?", options: ["5 km", "7 km", "1 km", "4 km"], difficulty: "Medium" },
  { text: "Statement: Some pens are books. All books are tables. Conclusion: Some pens are tables.", options: ["Follows", "Does not follow", "Cannot be determined", "Only if all pens are books"], difficulty: "Medium" },
  { text: "Pointing to a man, Asha says, 'He is the son of my mother's only son.' How is he related to Asha?", options: ["Nephew", "Brother", "Son", "Cousin"], difficulty: "Hard" },
  { text: "If today is Friday, what day will it be 45 days from today?", options: ["Monday", "Thursday", "Friday", "Tuesday"], difficulty: "Medium" },
  { text: "Which word does NOT belong: Apple, Mango, Carrot, Banana?", options: ["Carrot", "Apple", "Mango", "Banana"], difficulty: "Easy" },
];

/* ------------------------------------------------------------------ */
/* Technical questions tagged by skill (canonical answer = option 0)    */
/* ------------------------------------------------------------------ */
const T = (skill: string, difficulty: Difficulty, text: string, options: string[]): Draft => ({ skill, difficulty, text, options });
export const technicalPool: Draft[] = [
  T("React", "Easy", "What does the dependency array of useEffect control?", ["When the effect re-runs", "The order of rendering", "Which props are memoised", "The initial state"]),
  T("React", "Medium", "Which hook memoises an expensive computed value?", ["useMemo", "useRef", "useEffect", "useReducer"]),
  T("React", "Easy", "What is the purpose of the key prop when rendering lists?", ["Helps React identify which items changed", "Sets the CSS class", "Encrypts list data", "Defines tab order"]),
  T("React", "Medium", "Which API shares state deeply without prop drilling?", ["Context API", "Portals", "Ref forwarding", "Suspense"]),
  T("React", "Hard", "What does React.StrictMode do in development?", ["Double-invokes some functions to surface side effects", "Minifies the bundle", "Disables hooks", "Enables SSR"]),
  T("React", "Medium", "What triggers a re-render of a function component?", ["A state or prop change", "Any console.log call", "A CSS change", "Calling a ref"]),
  T("TypeScript", "Easy", "Which type represents a value that can never occur?", ["never", "void", "unknown", "null"]),
  T("TypeScript", "Easy", "What does Partial<T> do?", ["Makes all properties of T optional", "Makes all properties readonly", "Removes undefined from T", "Picks one property"]),
  T("TypeScript", "Medium", "Which type is the safer choice for values of unknown shape?", ["unknown", "any", "object", "never"]),
  T("TypeScript", "Medium", "What does the keyof operator produce?", ["A union of a type's property names", "An array of values", "The number of keys", "A new interface"]),
  T("TypeScript", "Hard", "What is a discriminated union?", ["A union whose members share a literal tag property", "A union of numbers only", "A string enum", "A class hierarchy"]),
  T("JavaScript", "Easy", "What does typeof null return?", ["'object'", "'null'", "'undefined'", "'number'"]),
  T("JavaScript", "Easy", "Which method returns a new array by transforming every element?", ["map", "forEach", "some", "find"]),
  T("JavaScript", "Easy", "What does === compare?", ["Value and type without coercion", "Value with coercion", "Only references", "String length"]),
  T("JavaScript", "Medium", "A closure is…", ["A function bundled with its lexical scope", "A sealed object", "A settled promise", "A block-scoped variable"]),
  T("JavaScript", "Hard", "Which runs first: a resolved Promise callback or setTimeout(fn, 0)?", ["The Promise callback (microtask)", "The setTimeout callback", "Random order", "Neither"]),
  T("JavaScript", "Medium", "What does Array.prototype.reduce return?", ["A single accumulated value", "A filtered array", "A boolean", "The original array"]),
  T("Node.js", "Easy", "Which core module creates an HTTP server?", ["http", "fs", "path", "os"]),
  T("Node.js", "Medium", "What is the purpose of the Node.js event loop?", ["Process async callbacks on a single thread", "Compile JS to C++", "Manage npm packages", "Render HTML"]),
  T("Node.js", "Easy", "Which call reads a file without blocking the event loop?", ["fs.promises.readFile", "fs.readFileSync", "require", "process.exit"]),
  T("Node.js", "Easy", "What does process.env contain?", ["Environment variables", "Installed packages", "Open sockets", "CPU registers"]),
  T("Node.js", "Hard", "How do you use all CPU cores for a Node HTTP service?", ["Run multiple processes (cluster/PM2)", "Increase setTimeout", "Use synchronous loops", "Raise heap size"]),
  T("Node.js", "Medium", "What does npm ci do?", ["Clean install exactly from the lockfile", "Commit and push", "Create an index", "Check imports"]),
  T("Express", "Easy", "In Express, what does calling next() do?", ["Passes control to the next middleware", "Ends the response", "Restarts the server", "Skips all routes"]),
  T("Express", "Easy", "How do you read the :id param in /users/:id?", ["req.params.id", "req.query.id", "req.body.id", "res.locals.id"]),
  T("Express", "Medium", "How many arguments does an Express error-handling middleware take?", ["4", "2", "3", "1"]),
  T("PostgreSQL", "Easy", "Which SQL clause filters rows after aggregation?", ["HAVING", "WHERE", "ORDER BY", "LIMIT"]),
  T("PostgreSQL", "Medium", "Which index type is the PostgreSQL default?", ["B-tree", "Hash", "GIN", "BRIN"]),
  T("PostgreSQL", "Easy", "Which JOIN returns only rows that match in both tables?", ["INNER JOIN", "LEFT JOIN", "FULL OUTER JOIN", "CROSS JOIN"]),
  T("PostgreSQL", "Medium", "In ACID, what does the 'I' stand for?", ["Isolation", "Integrity", "Indexing", "Idempotency"]),
  T("PostgreSQL", "Medium", "Which command shows a query's execution plan?", ["EXPLAIN", "DESCRIBE PLAN", "SHOW QUERY", "TRACE"]),
  T("REST APIs", "Medium", "Which HTTP status code means 'Unprocessable Entity'?", ["422", "400", "409", "429"]),
  T("REST APIs", "Medium", "Which HTTP method is idempotent by definition?", ["PUT", "POST", "CONNECT", "None of them"]),
  T("REST APIs", "Easy", "What does a 201 response indicate?", ["Resource created", "No content", "Redirect", "Unauthorised"]),
  T("REST APIs", "Hard", "Cursor pagination is preferred over offset pagination when…", ["Data changes often and sets are large", "There are under 10 rows", "No sorting is needed", "Only GraphQL is used"]),
  T("Redux", "Easy", "Redux reducers must be…", ["Pure functions", "Async functions", "Classes", "Event listeners"]),
  T("Redux", "Medium", "What does Redux Toolkit's createSlice generate?", ["Action creators and a reducer", "A React component", "A REST client", "CSS modules"]),
  T("Redux", "Medium", "Where should API side effects live in a Redux app?", ["Thunks or middleware", "Reducers", "Selectors", "Action type constants"]),
  T("CSS", "Easy", "Which declaration creates a flex container?", ["display: flex", "position: flex", "float: flex", "flex: container"]),
  T("CSS", "Medium", "What does box-sizing: border-box do?", ["Includes padding and border in the width", "Removes margins", "Adds a border", "Clips overflow"]),
  T("CSS", "Easy", "Which unit is relative to the root font size?", ["rem", "em", "px", "vh"]),
  T("CSS", "Medium", "Which selector has the highest specificity?", ["#id", ".class", ".a .b", "div"]),
  T("Docker", "Easy", "What does a Dockerfile FROM instruction set?", ["The base image", "The working directory", "Exposed ports", "Environment variables"]),
  T("Docker", "Easy", "Which command lists running containers?", ["docker ps", "docker images", "docker build", "docker logs"]),
  T("Docker", "Medium", "Why use multi-stage builds?", ["Smaller final images", "Faster networking", "Root access", "GPU support"]),
  T("AWS", "Easy", "Which AWS service is object storage?", ["S3", "EC2", "RDS", "Lambda"]),
  T("AWS", "Easy", "AWS Lambda is an example of…", ["Serverless compute", "Block storage", "A CDN", "A relational database"]),
  T("AWS", "Medium", "Which AWS service manages relational databases?", ["RDS", "SQS", "CloudFront", "Route 53"]),
  T("MongoDB", "Easy", "MongoDB stores records as…", ["BSON documents", "Rows and columns", "XML files", "Key-only blobs"]),
  T("MongoDB", "Medium", "Which operator matches any value in a list?", ["$in", "$all", "$exists", "$regex"]),
  T("GraphQL", "Easy", "In GraphQL, a mutation is used to…", ["Modify server-side data", "Fetch the schema", "Only subscribe to events", "Define types"]),
  T("GraphQL", "Hard", "What problem does DataLoader typically solve?", ["N+1 query batching", "Authentication", "Schema stitching", "File uploads"]),
  T("Figma", "Easy", "In Figma, Variants are used to…", ["Group component states into one set", "Export PDFs", "Version files", "Write CSS"]),
  T("Figma", "Medium", "Figma Auto Layout is closest to which CSS concept?", ["Flexbox", "Floats", "Tables", "z-index"]),
  T("Design Systems", "Easy", "A design token is…", ["A named value such as a colour or spacing step", "A login credential", "A Figma plugin", "An icon file"]),
  T("Design Systems", "Medium", "The main benefit of a design system is…", ["Consistency and reuse across products", "Faster servers", "Better SEO", "Fewer users"]),
  T("Prototyping", "Easy", "Low-fidelity prototypes are best for…", ["Testing flows early and cheaply", "Pixel-perfect handoff", "Load testing", "Brand guidelines"]),
  T("User Research", "Medium", "Which method best uncovers why users behave a certain way?", ["Contextual interviews", "A/B tests alone", "Page-view analytics", "Heatmaps only"]),
  T("User Research", "Medium", "Roughly how many users reveal most usability issues in one round?", ["About 5", "1", "50", "500"]),
  T("UI/UX", "Hard", "WCAG AA requires a normal-text contrast ratio of at least…", ["4.5:1", "2:1", "3:1", "7:1"]),
  T("Figma", "Easy", "Which Figma feature lets many files share the same components?", ["Team libraries", "Frames", "Comments", "Prototype mode"]),
  T("Figma", "Medium", "Figma constraints control…", ["How layers resize relative to their frame", "File permissions", "Export formats", "Plugin access"]),
  T("Design Systems", "Medium", "Which is the best first step when creating a design system?", ["Audit existing UI for patterns and inconsistencies", "Pick a brand colour", "Write the docs site", "Choose an icon set"]),
  T("Design Systems", "Hard", "Semantic tokens (e.g. color.text.danger) are preferred over raw tokens because they…", ["Encode intent, so themes can change values safely", "Load faster", "Need no documentation", "Work only in dark mode"]),
  T("Prototyping", "Medium", "A high-fidelity interactive prototype is most useful for…", ["Validating detailed interactions before build", "Brainstorming many ideas quickly", "Estimating server costs", "Writing release notes"]),
  T("Prototyping", "Easy", "Which artefact maps the screens and paths a user can take?", ["User flow diagram", "Mood board", "Style tile", "Persona"]),
  T("User Research", "Easy", "A persona represents…", ["An archetype of a target user based on research", "A real customer's account", "A marketing slogan", "A test script"]),
  T("User Research", "Hard", "Which bias occurs when participants act differently because they are observed?", ["Hawthorne effect", "Anchoring", "Survivorship bias", "Recency effect"]),
  T("UI/UX", "Easy", "Fitts's law states that time to reach a target depends on…", ["Its size and distance", "Its colour", "Its label length", "The number of menu items"]),
  T("UI/UX", "Medium", "Progressive disclosure means…", ["Showing advanced options only when needed", "Loading images lazily", "Revealing prices at checkout", "Animating every transition"]),
  T("Onboarding", "Easy", "A 30-60-90 day plan is used to…", ["Set milestones for a new hire's first three months", "Schedule payroll", "Plan exit interviews", "Track leave balances"]),
  T("Talent Sourcing", "Medium", "Which metric best measures sourcing channel effectiveness?", ["Source-of-hire quality and conversion rate", "Number of job posts", "Office footfall", "Email open rate only"]),
  T("ATS", "Medium", "Why should recruiters keep ATS stages up to date?", ["Accurate pipeline reporting and candidate experience", "To increase salaries", "To bypass interviews", "Legal requirement to delete data"]),
  T("ATS", "Easy", "Knock-out questions in an ATS are used to…", ["Filter applicants on must-have criteria", "Schedule interviews", "Send offer letters", "Run background checks"]),
  T("HR Operations", "Easy", "An employee handbook primarily communicates…", ["Company policies and expectations", "Quarterly revenue", "Product roadmap", "Server credentials"]),
  T("Payroll", "Easy", "CTC (cost to company) typically includes…", ["Gross salary plus employer contributions and benefits", "Only basic salary", "Only bonuses", "Net take-home pay"]),
  T("Payroll", "Medium", "TDS on salary in India is deducted by…", ["The employer", "The employee's bank", "The labour court", "The gratuity trust"]),
  T("Jira", "Medium", "In Scrum, who owns the product backlog?", ["Product Owner", "Scrum Master", "QA lead", "Stakeholders collectively"]),
  T("Tableau", "Hard", "A Tableau LOD expression such as FIXED is used to…", ["Compute aggregates at a specified level of detail", "Format numbers", "Schedule extracts", "Create user groups"]),
  T("SQL", "Medium", "Which clause sorts a result set?", ["ORDER BY", "GROUP BY", "SORT", "ARRANGE"]),
  T("SQL", "Hard", "A LEFT JOIN returns…", ["All rows from the left table plus matches from the right", "Only matching rows", "All rows from both tables", "Only unmatched rows"]),
  T("Requirements Analysis", "Hard", "Acceptance criteria are best written so they are…", ["Testable and unambiguous", "As long as possible", "Implementation-specific", "Optional for developers"]),
  T("Stakeholder Management", "Easy", "A stakeholder power/interest grid helps you…", ["Decide how closely to engage each stakeholder", "Estimate story points", "Write SQL", "Plan sprints"]),
  T("Onboarding", "Easy", "The primary goal of structured onboarding is…", ["Faster productivity and better retention", "Reducing salaries", "Avoiding paperwork", "Skipping probation"]),
  T("Onboarding", "Medium", "Which document is typically collected on day one for payroll in India?", ["PAN / ID proof", "Performance review", "Exit interview form", "Offer rejection letter"]),
  T("Talent Sourcing", "Medium", "The Boolean string 'Java AND (Spring OR Hibernate) NOT intern' finds…", ["Java profiles with Spring or Hibernate, excluding interns", "Only interns", "Anyone mentioning Java or interns", "Profiles without Java"]),
  T("Talent Sourcing", "Easy", "Passive candidates are…", ["People not actively job hunting", "Rejected applicants", "Contract workers", "Internal employees only"]),
  T("ATS", "Easy", "An ATS is primarily used to…", ["Track applicants through hiring stages", "Run payroll", "Manage office assets", "Run coding tests"]),
  T("HR Operations", "Medium", "Which Act governs provident fund contributions in India?", ["EPF Act", "ESI Act", "Gratuity Act", "Factories Act"]),
  T("HR Operations", "Medium", "Attrition rate is calculated as…", ["Separations ÷ average headcount × 100", "Hires ÷ applicants", "Offers ÷ interviews", "Salary ÷ revenue"]),
  T("Payroll", "Medium", "Gratuity in India is generally payable after how many years of continuous service?", ["5", "1", "3", "10"]),
  T("Jira", "Easy", "In Jira, an Epic is…", ["A large body of work broken into stories", "A single bug", "A sprint report", "A user role"]),
  T("Jira", "Easy", "A sprint burndown chart shows…", ["Remaining work over time", "Team salaries", "Server load", "Bug severity"]),
  T("Tableau", "Medium", "In Tableau, a measure is typically…", ["A quantitative field that can be aggregated", "A filter", "A categorical label", "A dashboard title"]),
  T("Tableau", "Easy", "Which chart best shows a trend over time?", ["Line chart", "Pie chart", "Treemap", "Word cloud"]),
  T("SQL", "Easy", "Which SQL keyword removes duplicate rows from a result?", ["DISTINCT", "UNIQUE", "GROUP", "FILTER"]),
  T("Requirements Analysis", "Easy", "A well-formed user story reads…", ["As a <user>, I want <goal> so that <benefit>", "Bug ID and severity", "Title and price", "Only acceptance tests"]),
  T("Requirements Analysis", "Medium", "MoSCoW prioritisation stands for…", ["Must, Should, Could, Won't", "Major, Small, Critical, Weak", "Model, Scope, Cost, Work", "Monday to Sunday"]),
  T("Stakeholder Management", "Medium", "A RACI matrix clarifies…", ["Who is Responsible, Accountable, Consulted, Informed", "The project budget", "Code ownership only", "Release dates"]),
  T("General", "Easy", "What is the time complexity of binary search?", ["O(log n)", "O(n)", "O(n log n)", "O(1)"]),
  T("General", "Easy", "Which data structure uses FIFO ordering?", ["Queue", "Stack", "Tree", "Heap"]),
  T("General", "Medium", "What does git rebase do?", ["Re-applies commits on top of another base", "Deletes a branch", "Creates a tag", "Reverts a merge"]),
  T("General", "Easy", "Which HTTP header carries a bearer token?", ["Authorization", "Accept", "Host", "Content-Type"]),
  T("General", "Easy", "The main benefit of unit tests is…", ["Catching regressions early in isolated code", "Faster production servers", "Replacing code review", "Encrypting data"]),
  T("General", "Medium", "Which SOLID principle says a class should have one reason to change?", ["Single Responsibility", "Open/Closed", "Liskov Substitution", "Dependency Inversion"]),
  T("General", "Easy", "What does CI stand for in CI/CD?", ["Continuous Integration", "Code Inspection", "Container Isolation", "Central Index"]),
  T("General", "Medium", "Average lookup time in a hash map is…", ["O(1)", "O(n)", "O(log n)", "O(n²)"]),
];

/* ------------------------------------------------------------------ */
/* Coding challenges (shared by assessments and live interviews)        */
/* ------------------------------------------------------------------ */
export const challengeSeed: Challenge[] = [
  { id: "CH-1", title: "Two Sum", difficulty: "Easy", languages: ["JavaScript", "Python", "Java"], timeLimit: 20, attempts: 64, passRate: 82, tags: ["Arrays", "Hash map"], skills: ["JavaScript", "Python", "Java"], signals: ["map", "for", "target"], description: "Given an array of integers nums and a target, return indices of the two numbers that add up to target.", starter: "function twoSum(nums, target) {\n  // your code here\n}", tests: [{ input: "[2,7,11,15], 9", expected: "[0,1]" }, { input: "[3,2,4], 6", expected: "[1,2]" }, { input: "[3,3], 6", expected: "[0,1]" }] },
  { id: "CH-2", title: "Debounce Function", difficulty: "Medium", languages: ["JavaScript", "TypeScript"], timeLimit: 30, attempts: 41, passRate: 58, tags: ["Closures", "Timers"], skills: ["JavaScript", "TypeScript", "React"], signals: ["settimeout", "cleartimeout", "apply"], description: "Implement debounce(fn, wait) that delays invoking fn until wait ms have elapsed since the last call.", starter: "function debounce(fn, wait) {\n  // your code here\n}", tests: [{ input: "calls at 0,50,100ms (wait 200)", expected: "1 call at 300ms" }, { input: "single call", expected: "1 call" }] },
  { id: "CH-3", title: "LRU Cache", difficulty: "Hard", languages: ["JavaScript", "Python", "Java", "Go"], timeLimit: 45, attempts: 29, passRate: 34, tags: ["Design", "Linked list"], skills: ["JavaScript", "Java", "System Design"], signals: ["map", "delete", "size"], description: "Design a data structure that follows Least Recently Used cache constraints with O(1) get and put.", starter: "class LRUCache {\n  constructor(capacity) {}\n  get(key) {}\n  put(key, value) {}\n}", tests: [{ input: "cap 2; put1,put2,get1,put3,get2", expected: "1, -1" }, { input: "cap 1; put1,put2,get1", expected: "-1" }] },
  { id: "CH-4", title: "Valid Parentheses", difficulty: "Easy", languages: ["JavaScript", "Python"], timeLimit: 15, attempts: 77, passRate: 88, tags: ["Stack", "Strings"], skills: ["JavaScript", "Python"], signals: ["push", "pop", "stack"], description: "Determine if the input string of brackets is valid.", starter: "function isValid(s) {\n  // your code here\n}", tests: [{ input: "'()[]{}'", expected: "true" }, { input: "'(]'", expected: "false" }] },
  { id: "CH-5", title: "REST Pagination API", difficulty: "Medium", languages: ["Node.js", "Python"], timeLimit: 40, attempts: 22, passRate: 61, tags: ["API", "Backend"], skills: ["Node.js", "Express", "REST APIs"], signals: ["limit", "cursor", "slice"], description: "Build a cursor-based paginated endpoint for a list of products.", starter: "app.get('/products', (req, res) => {\n  // your code here\n})", tests: [{ input: "GET /products?limit=2", expected: "2 items + nextCursor" }] },
];

/** Curated question bank shown on the Question Bank page (in addition to generated questions). */
export function bankQuestions(): Question[] {
  const r = rng(42);
  const out: Question[] = [];
  let n = 1;
  const push = (d: Draft, category: Question["category"]) => {
    const s = shuffleOptions(r, d.options);
    out.push({ id: `Q-${String(n++).padStart(3, "0")}`, text: d.text, category, type: "MCQ", difficulty: d.difficulty, options: s.options, answer: s.answer, skill: d.skill, source: "bank" });
  };
  aptitudeTemplates.forEach((t) => push(t(r), "Aptitude"));
  fixedReasoning.forEach((d) => push(d, "Reasoning"));
  technicalPool.forEach((d) =>
    push(d, ["Figma", "Design Systems", "Prototyping", "User Research", "UI/UX"].includes(d.skill ?? "") ? "Design" : ["Onboarding", "Talent Sourcing", "ATS", "HR Operations", "Payroll"].includes(d.skill ?? "") ? "HR" : "Technical")
  );
  out.push(
    { id: `Q-${String(n++).padStart(3, "0")}`, text: "Explain the Node.js event loop and its phases.", category: "Technical", type: "Descriptive", difficulty: "Hard", skill: "Node.js", source: "bank" },
    { id: `Q-${String(n++).padStart(3, "0")}`, text: "How would you handle a conflict between two team members?", category: "HR", type: "Descriptive", difficulty: "Easy", source: "bank" },
    { id: `Q-${String(n++).padStart(3, "0")}`, text: "Design a rate limiter for a public API.", category: "Technical", type: "Descriptive", difficulty: "Hard", skill: "System Design", source: "bank" }
  );
  return out;
}

/* ------------------------------------------------------------------ */
/* Simulated AI generation                                              */
/* ------------------------------------------------------------------ */
/** Coding challenges apply only to departments where coding is part of the role (see lib/departments.ts). */
export function codingSupported(job: Pick<Job, "department">) {
  return department(job.department).coding;
}

export function pickChallenges(job: Job, challenges: Challenge[], n = 2): string[] {
  const wanted = [...job.skills, ...job.optionalSkills];
  return challenges
    .map((c) => ({ id: c.id, s: c.skills.filter((sk) => hasSkill(wanted, sk)).length }))
    .sort((a, b) => b.s - a.s || a.id.localeCompare(b.id))
    .slice(0, n)
    .map((x) => x.id);
}

export function allocate(categories: AssessmentCategory[], total: number, codingCount: number) {
  const mcq = categories.filter((c) => c !== "Coding");
  const remaining = total - codingCount;
  const weights = mcq.map((c) => (c === "Technical" ? 2 : 1));
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const alloc: Record<string, number> = {};
  let used = 0;
  mcq.forEach((c, i) => {
    alloc[c] = Math.floor((remaining * (weights[i] ?? 1)) / wsum);
    used += alloc[c] ?? 0;
  });
  const first = mcq.includes("Technical") ? "Technical" : mcq[0];
  if (first) alloc[first] = (alloc[first] ?? 0) + (remaining - used);
  if (codingCount) alloc.Coding = codingCount;
  return alloc as Partial<Record<AssessmentCategory, number>>;
}

export function generateAssessmentQuestions(
  job: Job,
  categories: AssessmentCategory[],
  total: number,
  assessmentId: string,
  challenges: Challenge[]
): { questions: Question[]; challengeIds: string[] } {
  const r = rng(hash(assessmentId + job.id + categories.join()));
  const coding = categories.includes("Coding") && codingSupported(job);
  const challengeIds = coding ? pickChallenges(job, challenges, 2) : [];
  const alloc = allocate(categories.filter((c) => c !== "Coding" || coding), total, challengeIds.length);
  const questions: Question[] = [];
  let n = 1;
  const add = (d: Draft, category: Question["category"]) => {
    const s = shuffleOptions(r, d.options);
    questions.push({
      id: `GQ-${assessmentId}-${String(n++).padStart(2, "0")}`,
      text: d.text,
      category,
      type: "MCQ",
      difficulty: d.difficulty,
      options: s.options,
      answer: s.answer,
      skill: d.skill,
      source: "generated",
      assessmentId,
    });
  };
  const seen = new Set<string>();
  const addUnique = (gen: () => Draft, category: Question["category"]) => {
    for (let tries = 0; tries < 30; tries++) {
      const d = gen();
      if (!seen.has(d.text)) {
        seen.add(d.text);
        add(d, category);
        return;
      }
    }
    add(gen(), category);
  };

  const techTarget = alloc.Technical ?? 0;
  if (techTarget) {
    // Round-robin over required skills, then optional skills, then general fundamentals.
    const buckets = [...job.skills, ...job.optionalSkills].map((sk) => technicalPool.filter((q) => q.skill && skillMatches(q.skill, sk)));
    const ordered: Draft[] = [];
    const maxLen = Math.max(0, ...buckets.map((b) => b.length));
    for (let i = 0; i < maxLen; i++) buckets.forEach((b) => b[i] && ordered.push(b[i] as Draft));
    if (codingSupported(job)) ordered.push(...technicalPool.filter((q) => q.skill === "General"));
    const unique = ordered.filter((q) => (seen.has(q.text) ? false : (seen.add(q.text), true)));
    unique.slice(0, techTarget).forEach((q) => add(q, "Technical"));
    // Top up with aptitude if the technical dataset is exhausted for this job.
    for (let i = unique.length; i < techTarget; i++) addUnique(() => pick(r, aptitudeTemplates)(r), "Aptitude");
  }
  for (let i = 0; i < (alloc.Aptitude ?? 0); i++) addUnique(() => (aptitudeTemplates[i % aptitudeTemplates.length] as (r: () => number) => Draft)(r), "Aptitude");
  for (let i = 0; i < (alloc.Reasoning ?? 0); i++)
    addUnique(() => (i < fixedReasoning.length && r() > 0.5 ? (fixedReasoning[i] as Draft) : (reasoningTemplates[i % reasoningTemplates.length] as (r: () => number) => Draft)(r)), "Reasoning");

  return { questions, challengeIds };
}
