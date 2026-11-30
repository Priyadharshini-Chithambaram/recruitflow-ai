import "server-only";
import * as nodeModule from "node:module";
import path from "node:path";
import { Worker } from "node:worker_threads";

/*
 * Runs candidate JavaScript against test cases, like a small online judge.
 *
 * Two layers of isolation:
 *  1. The code runs inside QuickJS compiled to WebAssembly — a separate JavaScript engine with no access
 *     to Node, the file system, the network, timers or this process's memory. Each test gets a fresh
 *     runtime with a time limit (interrupt handler), a memory limit and a stack limit.
 *  2. All of that happens in a short-lived worker thread with its own heap cap and a hard wall-clock
 *     deadline. If the code stalls inside a native operation (where QuickJS can't be interrupted) the
 *     thread is terminated. The server's main thread is never blocked and never affected.
 *
 * Test format: `input` is a JSON array of arguments, `expected` is the JSON of the return value.
 * Results are compared as JSON (object key order ignored, array order significant).
 */

export type TestCase = { input: string; expected: string; hidden?: boolean };
export type TestRun = { pass: boolean; actual?: string; error?: string; logs: string[]; ms: number };

const TIME_LIMIT_MS = 500; // per test, inside QuickJS
const WALL_SLACK_MS = 1500; // worker start-up + engine load
const MAX_CODE_CHARS = 20_000;

export const isIdentifier = (s: string) => /^[A-Za-z_$][\w$]{0,63}$/.test(s);

/** Canonical JSON (sorted object keys) so {a,b} equals {b,a}; arrays keep their order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
export function sameJson(a: string, b: string): boolean {
  try {
    return canonical(JSON.parse(a)) === canonical(JSON.parse(b));
  } catch {
    return false;
  }
}

// Resolved at runtime from the project's node_modules and loaded by the worker with plain require, so the
// bundler never bundles or rewrites it. In the Next.js server build `__non_webpack_require__` is Node's real
// require; elsewhere (scripts, tests) a require rooted at the project directory is used. createRequire is
// looked up dynamically so webpack doesn't try to resolve the call at build time.
declare const __non_webpack_require__: NodeJS.Require | undefined;
let qjsPath: string | null = null;
const quickjsPath = () => {
  if (qjsPath) return qjsPath;
  const req: NodeJS.Require =
    typeof __non_webpack_require__ === "function" ? __non_webpack_require__ : (nodeModule as unknown as Record<string, (p: string) => NodeJS.Require>)["createRequire"](path.join(process.cwd(), "package.json"));
  return (qjsPath = req.resolve("quickjs-emscripten"));
};

/** The worker: plain CommonJS, run with `eval: true`. Posts one message per finished test. */
const WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const { newQuickJSWASMModule, shouldInterruptAfterDeadline } = require(workerData.qjsPath);
const { code, entry, tests, timeLimit } = workerData;
const MEMORY_LIMIT = 16 * 1024 * 1024, STACK_LIMIT = 512 * 1024, MAX_LOG_LINES = 30, MAX_LOG_CHARS = 300;

function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  return JSON.stringify(v === undefined ? null : v);
}
function same(a, b) { try { return canonical(JSON.parse(a)) === canonical(JSON.parse(b)); } catch { return false; } }
function errorText(e) {
  const msg = typeof e === "string" ? e : ((e && e.name) || "Error") + ": " + ((e && e.message) || String(e));
  if (/interrupted/i.test(msg)) return "Time limit exceeded (" + timeLimit + " ms) — check for an infinite loop.";
  if (/out of memory/i.test(msg)) return "Memory limit exceeded.";
  if (/stack overflow|call stack/i.test(msg)) return "Stack overflow — check your recursion.";
  return msg.slice(0, 500);
}

(async () => {
  let Q = null;
  for (let i = 0; i < tests.length; i++) {
    const t = tests[i];
    const started = Date.now();
    const logs = [];
    let out;
    try {
      if (!Q) Q = await newQuickJSWASMModule();
      const rt = Q.newRuntime();
      rt.setMemoryLimit(MEMORY_LIMIT);
      rt.setMaxStackSize(STACK_LIMIT);
      rt.setInterruptHandler(shouldInterruptAfterDeadline(started + timeLimit));
      const vm = rt.newContext();
      try {
        const log = vm.newFunction("log", (...args) => {
          if (logs.length >= MAX_LOG_LINES) return;
          logs.push(args.map((h) => { const v = vm.dump(h); return typeof v === "string" ? v : JSON.stringify(v); }).join(" ").slice(0, MAX_LOG_CHARS));
        });
        const con = vm.newObject();
        vm.setProp(con, "log", log);
        vm.setProp(con, "error", log);
        vm.setProp(vm.global, "console", con);
        log.dispose();
        con.dispose();
        const harness = code + "\n;(function () {\n" +
          "  var __args = JSON.parse(" + JSON.stringify(t.input) + ");\n" +
          "  if (!Array.isArray(__args)) throw new Error('Test input must be an array of arguments');\n" +
          "  if (typeof " + entry + " !== 'function') throw new Error('Function " + entry + " is not defined');\n" +
          "  var __r = " + entry + ".apply(null, __args);\n" +
          "  return JSON.stringify(__r === undefined ? null : __r);\n" +
          "})()";
        const res = vm.evalCode(harness, "solution.js");
        if (res.error) {
          const err = vm.dump(res.error);
          res.error.dispose();
          out = { pass: false, error: errorText(err), logs, ms: Date.now() - started };
        } else {
          const actual = vm.typeof(res.value) === "string" ? vm.getString(res.value) : "null";
          res.value.dispose();
          out = { pass: same(actual, t.expected), actual, logs, ms: Date.now() - started };
        }
      } catch (e) {
        out = { pass: false, error: errorText(e && e.message ? e.message : e), logs, ms: Date.now() - started };
      }
      try { vm.dispose(); rt.dispose(); } catch { Q = null; } // aborted wasm instance: use a fresh one
    } catch (e) {
      Q = null;
      out = { pass: false, error: errorText(e && e.message ? e.message : e), logs, ms: Date.now() - started };
    }
    parentPort.postMessage({ i, out });
  }
  parentPort.postMessage({ done: true });
})();
`;

/** Run `code` against every test case. Never throws for candidate mistakes — each test reports its own error. */
export async function runJsTests(code: string, entry: string, tests: TestCase[]): Promise<TestRun[]> {
  if (!isIdentifier(entry)) throw new Error(`Invalid entry function name: ${entry}`);
  if (!tests.length) return [];
  if (code.length > MAX_CODE_CHARS) return tests.map(() => ({ pass: false, error: `Code is longer than ${MAX_CODE_CHARS} characters.`, logs: [], ms: 0 }));

  const results: (TestRun | undefined)[] = new Array(tests.length).fill(undefined);
  const budget = tests.length * (TIME_LIMIT_MS + 200) + WALL_SLACK_MS;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve();
    };
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { qjsPath: quickjsPath(), code, entry, tests: tests.map((t) => ({ input: t.input, expected: t.expected })), timeLimit: TIME_LIMIT_MS },
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16 },
    });
    const timer = setTimeout(finish, budget);
    worker.on("message", (m: { i?: number; out?: TestRun; done?: boolean }) => {
      if (m.done) return finish();
      if (typeof m.i === "number" && m.out) results[m.i] = m.out;
    });
    worker.on("error", finish);
    worker.on("exit", finish);
  });
  // Tests the worker never reported on were cut off by the wall-clock deadline (or a crash).
  return results.map((r) => r ?? { pass: false, error: "Time limit exceeded — the code didn't finish in time.", logs: [], ms: 0 });
}
