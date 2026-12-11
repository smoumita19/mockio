// End-to-end API verification. Starts the real server (production build)
// against a throwaway data directory, in demo mode by default.
//   npm run build && npm run e2e            (demo interviewer)
//   E2E_AI=1 npm run e2e                     (also one round through Claude)
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5299;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'iprep-e2e-'));
let server: ChildProcess | null = null;
let failures = 0;

function ok(cond: any, msg: string) {
  if (cond) console.log('  ✓ ' + msg);
  else {
    failures++;
    console.log('  ✗ ' + msg);
  }
}

async function startServer() {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(BASE + '/api/status');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error('server did not start');
}
async function stopServer() {
  if (!server) return;
  const s = server;
  server = null;
  await new Promise<void>((r) => {
    s.on('exit', () => r());
    s.kill('SIGTERM');
  });
}

async function call(method: string, url: string, body?: unknown): Promise<any> {
  const r = await fetch(BASE + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${url}: ${j.error}`);
  return j;
}

let SKILLS: Record<string, { keywords: string[]; label: string }> = {};
function strongAnswer(skills: string[]): string {
  const words = skills.flatMap((s) => (SKILLS[s]?.keywords || []).slice(0, 3));
  return `First, I would clarify the requirements and assumptions. I built and owned this part myself. ${words
    .map((w) => `We relied on ${w} because it addresses the problem directly.`)
    .join(' ')} The trade-off is extra complexity instead of a simpler approach. We measured it on a dashboard against a baseline. In hindsight I learned to state the result early.`;
}

/** Answer every question until the closing phase, then optionally ask a question and end. */
async function completeRound(sid: string, answerFor: (v: any) => string, maxSteps = 30) {
  let v = await call('GET', `/api/sessions/${sid}`);
  for (let i = 0; i < maxSteps && (v.session.phase === 'question' || v.session.phase === 'closing'); i++) {
    v = await call('POST', `/api/sessions/${sid}/answer`, { text: v.session.phase === 'closing' ? 'How do you measure success in the first 90 days for this team?' : answerFor(v) });
  }
  return call('POST', `/api/sessions/${sid}/end`);
}

async function main() {
  await startServer();
  await call('PUT', '/api/settings', { forceDemo: true });
  SKILLS = await call('GET', '/api/skills');
  const status = await call('GET', '/api/status');
  console.log(`AI status: ${status.ai.active} (${status.ai.detail})`);

  // 1. Each role starts each round with relevant questions.
  console.log('\n1. Every role × round starts with a relevant question');
  const ROUNDS: Record<string, string[]> = {
    backend: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
    sde2: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
    fde: ['recruiter', 'coding', 'technical', 'customer', 'system_design', 'project', 'behavioral'],
  };
  for (const [role, rounds] of Object.entries(ROUNDS)) {
    for (const round of rounds) {
      const v = await call('POST', '/api/sessions', { role, round, format: 'round', mode: 'mock' });
      const q = v.session.turns.find((t: any) => t.kind === 'question');
      const extra = round === 'coding' ? !!v.problem : round === 'customer' ? !!v.brief && v.session.plan.length === 4 : true;
      ok(q && v.session.round === round && v.session.plan.length > 0 && extra, `${role}/${round}: "${q.text.slice(0, 70)}…" (${v.session.plan.length} q)`);
      await call('DELETE', `/api/sessions/${v.session.id}`);
    }
  }
  const fdeJd = await call('POST', '/api/sessions', {
    role: 'fde', round: 'technical', format: 'round', mode: 'mock',
    jd: 'Forward Deployed Engineer. Build LLM and RAG solutions with Azure OpenAI for enterprise customers; OAuth/SSO integrations.',
  });
  ok(fdeJd.session.plan.some((id: string) => id.startsWith('fde-rag') || id.startsWith('fde-llm')), `FDE + AI-heavy JD includes an Applied AI question (${fdeJd.session.plan.join(', ')})`);
  await call('DELETE', `/api/sessions/${fdeJd.session.id}`);

  // 2. Mock mode: no feedback until end; follow-ups happen.
  console.log('\n2. Mock mode holds feedback until the end; follow-ups probe unsupported claims');
  let m = await call('POST', '/api/sessions', { role: 'backend', round: 'project', format: 'round', mode: 'mock' });
  const mid = m.session.id;
  m = await call('POST', `/api/sessions/${mid}/answer`, { text: 'I improved the scheduler performance by 40% and made it much more scalable.' });
  const fu = m.session.turns[m.session.turns.length - 1];
  ok(fu.kind === 'followup' && /measure|baseline|know/i.test(fu.text), `unsupported claim triggers evidence follow-up: "${fu.text.slice(0, 90)}"`);
  ok(!m.session.feedback && !m.session.turns.some((t: any) => t.who === 'coach'), 'no feedback or coach notes during a mock round');
  const mEnd = await completeRound(mid, () => 'We used Quartz. It worked fine.');
  ok(!!mEnd.session.feedback && mEnd.session.status === 'completed', `feedback produced at end: ${mEnd.session.feedback.signal}, ${mEnd.session.feedback.improvements.length} improvement(s)`);
  ok(mEnd.session.feedback.improvements.every((i: any) => i.quote && i.drill && i.missing), 'each improvement has quote, what was missing, and a drill');

  // 3. Coaching mode records hints, gates explanation behind a retry.
  console.log('\n3. Coaching mode records hint types and requires a retry before the explanation');
  let c = await call('POST', '/api/sessions', { role: 'sde2', round: 'coding', format: 'round', mode: 'coaching' });
  const cid = c.session.id;
  c = await call('POST', `/api/sessions/${cid}/answer`, { text: 'Can the input be empty? I assume ASCII.' });
  ok(c.session.turns.some((t: any) => t.who === 'coach' && t.kind === 'coach_note'), 'coach note after an answer in coaching mode');
  for (let i = 0; i < 3; i++) c = await call('POST', `/api/sessions/${cid}/hint`);
  c = await call('POST', `/api/sessions/${cid}/hint`); // level 4 without retry → refused
  ok(c.session.hints.length === 3 && /try once more/i.test(c.session.turns.at(-1).text), 'explanation withheld until the candidate retries');
  c = await call('POST', `/api/sessions/${cid}/answer`, { text: 'Retry: I would use the approach from the hint.' });
  c = await call('POST', `/api/sessions/${cid}/hint`);
  const kinds = c.session.hints.map((h: any) => h.kind).join(',');
  ok(kinds === 'nudge,pattern,strategy,explanation', `hint ladder recorded: ${kinds}`);
  ok(c.session.hints.some((h: any) => h.namedPattern) && c.session.hints.some((h: any) => h.gaveStrategy), 'records that the coach named the pattern and supplied the strategy');
  const cEnd = await completeRound(cid, () => 'Done.');
  ok(/named the DSA pattern/.test(cEnd.session.feedback.helpSummary), `review shows help: "${cEnd.session.feedback.helpSummary}"`);

  // 4. Java code runner.
  console.log('\n4. Java editor: compile and run tests');
  const good = `import java.util.*;\nclass Solution {\n  public int lengthOfLongestSubstring(String s) {\n    Map<Character,Integer> last = new HashMap<>(); int best = 0, left = 0;\n    for (int r = 0; r < s.length(); r++) { Character ch = s.charAt(r); if (last.containsKey(ch)) left = Math.max(left, last.get(ch) + 1); last.put(ch, r); best = Math.max(best, r - left + 1); }\n    return best;\n  }\n}\n`;
  const run1 = await call('POST', '/api/code/run', { problemId: 'code-longest-substring', code: good });
  ok(run1.ok && run1.passed === run1.total && run1.total > 0, `correct solution passes ${run1.passed}/${run1.total}`);
  const run2 = await call('POST', '/api/code/run', { problemId: 'code-longest-substring', code: good.replace('Math.max(left, last.get(ch) + 1)', 'last.get(ch) + 1') });
  ok(run2.compiled && !run2.ok, `buggy solution fails some tests (${run2.passed}/${run2.total})`);
  const run3 = await call('POST', '/api/code/run', { problemId: 'code-longest-substring', code: 'class Solution { int x( }' });
  ok(!run3.compiled, 'compile error is reported');

  // 5. Text-only full round → progress item, survives reload.
  console.log('\n5. Text fallback completes a full round; feedback creates progress items that survive a restart');
  const t = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'round', mode: 'mock' });
  const tEnd = await completeRound(t.session.id, () => 'I would look at it and fix the issue, it depends on the situation.');
  const created = tEnd.session.feedback.createdProgressIds;
  ok(tEnd.session.turns.filter((x: any) => x.who === 'candidate').length >= t.session.plan.length, `all ${t.session.plan.length} questions answered by text`);
  ok(created.length > 0, `${created.length} progress item(s) created`);
  await stopServer();
  await startServer();
  const progress = await call('GET', '/api/progress');
  const item = progress.find((p: any) => p.id === created[0]);
  ok(!!item, `progress item "${item?.skillLabel}" survives a server restart`);
  const upd = await call('PUT', `/api/progress/${item.id}`, { status: 'ready_for_retest', notes: 'Lead with the timeout + retry policy.' });
  ok(upd.status === 'ready_for_retest' && upd.notes.startsWith('Lead'), 'status and notes are editable');

  // 6. Fresh retest → verified independent pass.
  console.log('\n6. Fresh retest records an independent pass when the rubric is met without hints');
  const r = await call('POST', `/api/progress/${item.id}/start`, { kind: 'retest' });
  ok(!item.usedQuestionIds.some((q: string) => r.session.plan.includes(q)), `retest uses a fresh question (${r.session.plan[0]} not in ${item.usedQuestionIds.join(', ')})`);
  ok(r.session.mode === 'mock' && r.session.isRetest, 'retest runs in mock mode');
  const rEnd = await completeRound(r.session.id, (v) => strongAnswer([item.skill, ...(v.current?.rubric ? Object.keys(SKILLS).filter((k) => v.current.rubric.includes(SKILLS[k].label)) : [])]));
  const ro = rEnd.session.feedback.retestOutcome;
  ok(ro?.passed && ro?.independent, `retest outcome: ${ro?.reason}`);
  const after = (await call('GET', '/api/progress')).find((p: any) => p.id === item.id);
  ok(after.verified.some((v: any) => v.passed && v.independent), 'verified independent pass stored on the item');
  ok(after.status === 'ready_for_retest', 'self-assessed status kept separate (unchanged)');
  // A retest with a hint must not count as independent.
  const r2 = await call('POST', `/api/progress/${item.id}/start`, { kind: 'drill' });
  await call('POST', `/api/sessions/${r2.session.id}/hint`);
  const r2End = await completeRound(r2.session.id, (v) => strongAnswer([item.skill]));
  ok(r2End.session.feedback.retestOutcome && !r2End.session.feedback.retestOutcome.independent, 'a drill with hints is recorded as not independent');

  // 7. Practice next.
  console.log('\n7. Practice next picks a weakness, weighted by JD + interview date');
  await call('PUT', '/api/settings', { role: 'backend', jd: 'Senior Java engineer: PostgreSQL, transactions, Spring Boot', interviewDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
  const pn = await call('GET', '/api/practice-next');
  ok(pn.action && pn.round && pn.reason, `practice next: ${pn.action} — ${pn.reason}`);
  const pns = await call('POST', '/api/practice-next/start');
  ok(pns.session.format === 'drill' && pns.session.durationMin === 15, '15-minute drill started from Practice next');
  await call('DELETE', `/api/sessions/${pns.session.id}`);

  // 8. Multi-round loop resumes in the right place.
  console.log('\n8. Multi-round loop resumes in the right place across restarts');
  const loop = await call('POST', '/api/loops', { role: 'fde', mode: 'mock', rounds: ['recruiter', 'customer', 'behavioral'] });
  const l1 = await call('POST', `/api/loops/${loop.id}/continue`);
  ok(l1.session.round === 'recruiter', 'loop starts at round 1 (recruiter)');
  await call('POST', `/api/sessions/${l1.session.id}/answer`, { text: 'I have about five years in Java backend work, most recently on a scheduling service.' });
  const before = await call('GET', `/api/sessions/${l1.session.id}`);
  await stopServer();
  await startServer();
  const l1b = await call('POST', `/api/loops/${loop.id}/continue`);
  ok(l1b.session.id === l1.session.id && l1b.session.turns.length === before.session.turns.length, 'mid-round resume returns the same session with its transcript');
  await completeRound(l1.session.id, () => 'Answer.');
  // Reorder: move behavioral before customer, then skip customer.
  let lp = (await call('GET', '/api/loops')).find((x: any) => x.id === loop.id);
  lp = await call('PUT', `/api/loops/${loop.id}`, { rounds: [lp.rounds[0], lp.rounds[2], { ...lp.rounds[1], status: 'skipped' }] });
  const l2 = await call('POST', `/api/loops/${loop.id}/continue`);
  ok(l2.session.round === 'behavioral', 'after reorder + skip, the loop continues with behavioral');
  await completeRound(l2.session.id, () => 'Answer.');
  lp = (await call('GET', '/api/loops')).find((x: any) => x.id === loop.id);
  ok(lp.status === 'completed' && lp.rounds.map((x: any) => x.status).join(',') === 'done,done,skipped', `loop complete: ${lp.rounds.map((x: any) => `${x.round}=${x.status}`).join(', ')}`);

  // 9. Grading fairness: partial rounds, closing stage, full answers saved.
  console.log('\n9. Partial rounds are provisional; unreached closing is not criticised; full answers saved');
  const pr = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'round', mode: 'mock' });
  const longAnswer = 'It depends. I would look into it.\nSecond line of the same answer.';
  await call('POST', `/api/sessions/${pr.session.id}/answer`, { text: longAnswer, viaVoice: true });
  const prEnd = await call('POST', `/api/sessions/${pr.session.id}/end`);
  const pf = prEnd.session.feedback;
  ok(pf.partial && pf.partial.answered === 1 && pf.partial.total === 3, `partial round flagged: ${JSON.stringify(pf.partial)}`);
  ok(!pf.interviewerQuestions, 'no comment on interviewer questions when that stage was never reached');
  const pItems = (await call('GET', '/api/progress')).filter((p: any) => pf.createdProgressIds.includes(p.id) && p.sourceSessionId === pr.session.id);
  ok(pItems.length > 0 && pItems.every((p: any) => p.originalAnswer.includes('Second line')), 'progress item stores the full original answer');

  // 10. Recording → delivery analysis (+ Whisper when installed).
  console.log('\n10. Recorded answer produces delivery feedback');
  let wav: Buffer | null = null;
  try {
    const { execFileSync } = await import('node:child_process');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iprep-wav-'));
    execFileSync('say', ['-o', path.join(dir, 'a.aiff'), 'Um, so, Spring creates a proxy around the bean. Basically, uh, the proxy opens a transaction and, um, commits after the call.']);
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', path.join(dir, 'a.aiff'), path.join(dir, 'a.wav')]);
    wav = fs.readFileSync(path.join(dir, 'a.wav'));
  } catch {
    console.log('  (skipped: macOS say/afconvert not available)');
  }
  if (wav) {
    const st = await call('GET', '/api/status');
    const au = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
    const up = await fetch(`${BASE}/api/sessions/${au.session.id}/audio`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(wav) });
    const { audioId } = await up.json();
    ok(!!audioId, 'recording uploaded');
    const metrics = { recordedSec: 9, speechSec: 8.5, leadingSilenceSec: 0.3, thinkingSec: 4.2, longPauses: 0, longestPauseSec: 0.8, pitchVarSemitones: 2.6, volumeDropPct: 10, trailingOff: false };
    await call('POST', `/api/sessions/${au.session.id}/answer`, { text: 'Spring creates a proxy around the bean; the proxy opens a transaction and commits after the call.', viaVoice: true, audioId, metrics });
    const auEnd = await call('POST', `/api/sessions/${au.session.id}/end`);
    const d = auEnd.session.feedback.delivery;
    ok(d && d.answers.length === 1 && d.score, `delivery section: score ${d?.score?.score}/4, ${d?.notes.length} note(s)`);
    const audioRes = await fetch(`${BASE}/api/audio/${au.session.id}/${audioId}`);
    ok(audioRes.ok && audioRes.headers.get('content-type')?.includes('audio/wav'), 'recording can be replayed');
    if (st.whisper.available) {
      ok(d.whisperUsed && (d.answers[0].fillerCount ?? 0) >= 2, `Whisper verbatim: "${d.answers[0].whisperText}" — ${d.answers[0].fillerCount} fillers`);
    } else console.log('  (Whisper not installed — filler analysis skipped)');
  }

  // 11. Optional: one real Claude-backed drill.
  if (process.env.E2E_AI) {
    console.log('\n11. Claude-backed drill (uses your Claude plan)');
    await call('PUT', '/api/settings', { forceDemo: false });
    const a = await call('POST', '/api/sessions', { role: 'fde', round: 'technical', format: 'drill', mode: 'mock' });
    ok(!a.session.demo, 'session is AI-backed');
    const a1 = await call('POST', `/api/sessions/${a.session.id}/answer`, { text: 'I would use OAuth and it reduced login problems by 50%.' });
    const last = a1.session.turns.at(-1);
    console.log(`    interviewer (${last.source}): ${last.text}`);
    ok(last.source === 'ai', 'follow-up generated by Claude');
    const aEnd = await completeRound(a.session.id, () => 'I would validate the token issuer, audience and expiry, and map app roles to RBAC permissions.', 6);
    ok(aEnd.session.feedback.source === 'ai', `graded by Claude: ${aEnd.session.feedback.signal} — ${aEnd.session.feedback.summary}`);
  }

  await stopServer();
  fs.rmSync(DATA, { recursive: true, force: true });
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await stopServer();
  process.exit(1);
});
