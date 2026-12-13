// AI interviewer backed by the local Claude Code CLI (`claude -p`).
// Uses the user's existing Claude login — no API key is stored by this app.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let cachedBin: string | null | undefined;

export function findClaudeBinary(): string | null {
  if (cachedBin !== undefined) return cachedBin;
  const candidates: string[] = [];
  if (process.env.CLAUDE_BIN) candidates.push(process.env.CLAUDE_BIN);
  try {
    const p = execFileSync('/usr/bin/which', ['claude'], { encoding: 'utf8' }).trim();
    if (p) candidates.push(p);
  } catch {}
  const home = os.homedir();
  candidates.push(path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude');
  // The VS Code / Cursor extension ships a native binary.
  for (const extRoot of ['.vscode/extensions', '.cursor/extensions', '.vscode-insiders/extensions']) {
    const dir = path.join(home, extRoot);
    try {
      const exts = fs
        .readdirSync(dir)
        .filter((d) => d.startsWith('anthropic.claude-code-'))
        .map((d) => path.join(dir, d, 'resources/native-binary/claude'))
        .filter((p) => fs.existsSync(p))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      candidates.push(...exts);
    } catch {}
  }
  cachedBin = candidates.find((c) => {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }) ?? null;
  return cachedBin;
}

const WORKDIR = path.join(os.tmpdir(), 'mockio-claude');

/** `web: true` lets the model use WebSearch/WebFetch (read-only) to look up current interview questions. */
export async function callClaude(system: string, prompt: string, model: string, timeoutMs = 90000, opts: { web?: boolean } = {}): Promise<any> {
  const bin = findClaudeBinary();
  if (!bin) throw new Error('Claude CLI not found');
  fs.mkdirSync(WORKDIR, { recursive: true });
  const tools = opts.web ? ['--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch'] : ['--tools', ''];
  const args = ['-p', '--output-format', 'json', ...tools, '--no-session-persistence', '--strict-mcp-config', '--system-prompt', system];
  if (model) args.push('--model', model);
  const raw = await new Promise<string>((resolve, reject) => {
    const child = spawn(bin, args, { cwd: WORKDIR, env: process.env });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Claude call timed out'));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 300)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  let envelope: any;
  try {
    envelope = JSON.parse(raw);
  } catch {
    throw new Error('Unexpected CLI output: ' + raw.slice(0, 200));
  }
  if (envelope.is_error) throw new Error('Claude error: ' + String(envelope.result).slice(0, 300));
  return extractJson(String(envelope.result ?? ''));
}

export function extractJson(text: string): any {
  // The reply itself may contain ``` blocks (code in an answer), so try the outermost braces first.
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {}
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON in model reply: ' + text.slice(0, 200));
  return JSON.parse(body.slice(start, end + 1));
}
