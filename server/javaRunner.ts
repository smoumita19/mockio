// Compiles the candidate's Solution.java with the problem harness and runs
// it with the local JDK. Single-user local tool: we still use a temp dir,
// a heap cap and timeouts so a runaway loop cannot hang the server.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CODING_MAP, harnessSource } from './content/coding.js';
import type { RunResult } from '../shared/types.js';

function run(cmd: string, args: string[], cwd: string, timeout: number) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    execFile(cmd, args, { cwd, timeout, maxBuffer: 1 << 20 }, (err: any, stdout, stderr) => {
      const out = (stdout || '') + (stderr || '');
      if (err?.killed) resolve({ code: -1, out: out + '\n[Timed out]' });
      else resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out });
    });
  });
}

export async function javaAvailable(): Promise<boolean> {
  const r = await run('javac', ['-version'], os.tmpdir(), 10000).catch(() => ({ code: 1, out: '' }));
  return r.code === 0;
}

export async function runJava(problemId: string, code: string): Promise<RunResult> {
  const problem = CODING_MAP[problemId];
  const ts = Date.now();
  if (!problem) return { ok: false, compiled: false, passed: 0, total: 0, output: 'Unknown problem', ts };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iprep-java-'));
  try {
    fs.writeFileSync(path.join(dir, 'Solution.java'), code);
    fs.writeFileSync(path.join(dir, 'Main.java'), harnessSource(problem));
    const c = await run('javac', ['-encoding', 'UTF-8', 'Solution.java', 'Main.java'], dir, 30000);
    if (c.code !== 0) {
      const out = c.out.replace(new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/?', 'g'), '');
      return { ok: false, compiled: false, passed: 0, total: 0, output: out.trim() || 'Compilation failed', ts };
    }
    const r = await run('java', ['-Xmx128m', '-cp', '.', 'Main'], dir, 8000);
    const m = r.out.match(/RESULT (\d+)\/(\d+)/);
    const passed = m ? Number(m[1]) : 0;
    const total = m ? Number(m[2]) : 0;
    return { ok: !!m && passed === total && total > 0, compiled: true, passed, total, output: r.out.trim(), ts };
  } catch (e: any) {
    return { ok: false, compiled: false, passed: 0, total: 0, output: 'Java is not available: ' + e.message, ts };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
