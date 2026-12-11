// Runs the candidate's code against a problem's tests with the local
// toolchain: javac/java, python3 or node. Single-user local tool: we still use
// a temp dir, memory caps and timeouts so a runaway loop cannot hang the server.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getProblem, harnessSource, type CaseSpec, type CodingProblem } from './content/coding.js';
import type { Language, RunResult } from '../shared/types.js';

function run(cmd: string, args: string[], cwd: string, timeout: number) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    execFile(cmd, args, { cwd, timeout, maxBuffer: 1 << 20 }, (err: any, stdout, stderr) => {
      const out = (stdout || '') + (stderr || '');
      if (err?.killed) resolve({ code: -1, out: out + '\n[Timed out]' });
      else resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out });
    });
  });
}

const available: Partial<Record<Language, boolean>> = {};
export async function runtimes(): Promise<Record<Language, boolean>> {
  const probe = async (lang: Language, cmd: string, args: string[]) => {
    if (available[lang] === undefined) {
      const r = await run(cmd, args, os.tmpdir(), 10000).catch(() => ({ code: 1, out: '' }));
      available[lang] = r.code === 0;
    }
    return available[lang]!;
  };
  return {
    java: await probe('java', 'javac', ['-version']),
    python: await probe('python', 'python3', ['--version']),
    javascript: true, // the server itself runs on Node
  };
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64');

function pythonHarness(spec: CaseSpec): string {
  return `

# ---- test harness (appended after your code) ----
import json as _json, base64 as _b64, copy as _copy
_SPEC = _json.loads(_b64.b64decode("${b64(spec)}").decode())
_passed = 0
_total = 0
def _norm(v):
    if isinstance(v, (set, frozenset)): return [_norm(x) for x in v]
    if isinstance(v, (list, tuple)): return [_norm(x) for x in v]
    if isinstance(v, dict): return {str(k): _norm(x) for k, x in v.items()}
    return v
def _canon(v, mode=None):
    v = _norm(v)
    if mode == "sorted" and isinstance(v, list): v = sorted(v, key=lambda x: _json.dumps(x, sort_keys=True))
    return _json.dumps(v, sort_keys=True, separators=(",", ":"))
def _check(name, expected, actual, mode=None):
    global _passed, _total
    _total += 1
    e, a = _canon(expected, mode), _canon(actual, mode)
    if e == a:
        _passed += 1
        print("PASS " + name)
    else:
        print("FAIL " + name + ": expected " + e + " but got " + a)
if _SPEC["kind"] == "fn":
    for c in _SPEC["cases"]:
        try:
            _check(c["name"], c["expected"], getattr(Solution(), _SPEC["method"])(*_copy.deepcopy(c["args"])), c.get("compare"))
        except Exception as ex:
            _total += 1
            print("FAIL " + c["name"] + ": threw " + type(ex).__name__ + ": " + str(ex))
else:
    for sc in _SPEC["scenarios"]:
        try:
            obj = globals()[_SPEC["className"]](*sc["ctor"])
            for i, call in enumerate(sc["calls"]):
                r = getattr(obj, call["method"])(*_copy.deepcopy(call["args"]))
                if "expected" in call:
                    _check(sc["name"] + " #" + str(i + 1) + " " + call["method"] + str(tuple(call["args"])), call["expected"], r)
        except Exception as ex:
            _total += 1
            print("FAIL " + sc["name"] + ": threw " + type(ex).__name__ + ": " + str(ex))
print("RESULT " + str(_passed) + "/" + str(_total))
`;
}

function jsHarness(spec: CaseSpec, className: string): string {
  return `

// ---- test harness (appended after your code) ----
;(() => {
const SPEC = JSON.parse(Buffer.from("${b64(spec)}", "base64").toString());
const CLASSES = { ${className}: typeof ${className} !== "undefined" ? ${className} : undefined };
let passed = 0, total = 0;
const norm = (v) => {
  if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), norm(x)]));
  if (v instanceof Set) return [...v].map(norm);
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).map((k) => [k, norm(v[k])]));
  return v === undefined ? null : v;
};
const stable = (v) => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]" : v && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}" : JSON.stringify(v);
const canon = (v, mode) => { v = norm(v); if (mode === "sorted" && Array.isArray(v)) v = [...v].sort((a, b) => (stable(a) < stable(b) ? -1 : 1)); return stable(v); };
const check = (name, expected, actual, mode) => {
  total++;
  const e = canon(expected, mode), a = canon(actual, mode);
  if (e === a) { passed++; console.log("PASS " + name); } else console.log("FAIL " + name + ": expected " + e + " but got " + a);
};
const copy = (v) => JSON.parse(JSON.stringify(v));
if (SPEC.kind === "fn") {
  for (const c of SPEC.cases) {
    try { check(c.name, c.expected, new CLASSES.Solution()[SPEC.method](...copy(c.args)), c.compare); }
    catch (e) { total++; console.log("FAIL " + c.name + ": threw " + e); }
  }
} else {
  for (const sc of SPEC.scenarios) {
    try {
      const obj = new CLASSES[SPEC.className](...sc.ctor);
      sc.calls.forEach((call, i) => {
        const r = obj[call.method](...copy(call.args));
        if ("expected" in call) check(sc.name + " #" + (i + 1) + " " + call.method + "(" + call.args.map((a) => JSON.stringify(a)).join(", ") + ")", call.expected, r);
      });
    } catch (e) { total++; console.log("FAIL " + sc.name + ": threw " + e); }
  }
}
console.log("RESULT " + passed + "/" + total);
})();
`;
}

function result(language: Language, out: string, ts: number): RunResult {
  const m = out.match(/RESULT (\d+)\/(\d+)\s*$/);
  const passed = m ? Number(m[1]) : 0;
  const total = m ? Number(m[2]) : 0;
  return { language, ok: !!m && passed === total && total > 0, compiled: true, passed, total, output: out.trim(), ts };
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stripDir = (out: string, dir: string) => out.replace(new RegExp(`(/private)?${esc(dir)}/?|${esc(fs.realpathSync(dir))}/?`, 'g'), '');

/** Run code for a problem object (used directly to validate AI-generated problems). */
export async function runProblem(problem: CodingProblem, language: Language, code: string): Promise<RunResult> {
  const ts = Date.now();
  const fail = (output: string, compiled = false): RunResult => ({ language, ok: false, compiled, passed: 0, total: 0, output, ts });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockio-code-'));
  try {
    if (language === 'java') {
      if (!problem.harness) return fail('This problem has no Java tests.');
      fs.writeFileSync(path.join(dir, 'Solution.java'), code);
      fs.writeFileSync(path.join(dir, 'Main.java'), harnessSource(problem));
      const c = await run('javac', ['-encoding', 'UTF-8', 'Solution.java', 'Main.java'], dir, 30000);
      if (c.code !== 0) return fail(stripDir(c.out, dir).trim() || 'Compilation failed');
      const r = await run('java', ['-Xmx128m', '-cp', '.', 'Main'], dir, 8000);
      return result(language, r.out, ts);
    }
    if (!problem.spec) return fail(`This problem has no ${language} tests.`);
    const cls = problem.spec.kind === 'fn' ? 'Solution' : problem.spec.className;
    // No RESULT line means the file never got to the tests (syntax error, crash at load, timeout).
    const finish = (raw: string) => {
      const out = stripDir(raw, dir);
      return /RESULT \d+\/\d+\s*$/.test(out) ? result(language, out, ts) : fail(out.trim() || 'No output', /\[Timed out\]/.test(out));
    };
    if (language === 'python') {
      fs.writeFileSync(path.join(dir, 'main.py'), code + pythonHarness(problem.spec));
      const r = await run('python3', ['-I', 'main.py'], dir, 8000);
      return finish(r.out);
    }
    fs.writeFileSync(path.join(dir, 'main.js'), code + jsHarness(problem.spec, cls));
    const r = await run(process.execPath, ['--max-old-space-size=128', 'main.js'], dir, 8000);
    return finish(r.out);
  } catch (e: any) {
    return fail(`${language} is not available: ${e.message}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function runCode(problemId: string, language: Language, code: string): Promise<RunResult> {
  const problem = getProblem(problemId);
  if (!problem) return { language, ok: false, compiled: false, passed: 0, total: 0, output: 'Unknown problem', ts: Date.now() };
  return runProblem(problem, language, code);
}
