// Progress over time: per-session scores and delivery metrics, and how often
// each rubric skill was met across sessions.
import type { Session, TrendSession, TrendSkill, Trends } from '../../shared/types.js';
import { store } from '../store.js';
import { SKILLS } from '../content/skills.js';

const avg = (xs: (number | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : undefined;
};

export function trends(): Trends {
  const done = store
    .all<Session>('sessions')
    .filter((s) => s.status === 'completed' && s.feedback)
    .sort((a, b) => (a.endedAt || a.startedAt) - (b.endedAt || b.startedAt));

  const sessions: TrendSession[] = done.map((s) => {
    const fb = s.feedback!;
    const ans = fb.delivery?.answers || [];
    return {
      id: s.id,
      ts: s.endedAt || s.startedAt,
      role: s.role,
      round: s.round,
      technical: fb.technical.score,
      reasoning: fb.reasoning.score,
      clarity: fb.clarity.score,
      delivery: fb.delivery?.score?.score,
      wpm: avg(ans.map((a) => a.wpm)),
      fillersPerMin: avg(ans.map((a) => a.fillersPerMin)),
      thinkingSec: avg(ans.map((a) => a.thinkingSec)),
      longPauses: avg(ans.map((a) => a.longPauses)),
    };
  });

  const bySkill = new Map<string, TrendSkill>();
  for (const s of done) {
    const tally = new Map<string, { met: number; total: number }>();
    for (const q of s.feedback!.perQuestion)
      for (const p of q.points) {
        const t = tally.get(p.skill) || { met: 0, total: 0 };
        t.total++;
        if (p.met) t.met++;
        tally.set(p.skill, t);
      }
    for (const [skill, t] of tally) {
      if (!SKILLS[skill]) continue;
      const entry = bySkill.get(skill) || { skill, label: SKILLS[skill].label, attempts: [] };
      entry.attempts.push({ ts: s.endedAt || s.startedAt, sessionId: s.id, ...t });
      bySkill.set(skill, entry);
    }
  }
  return { sessions, skills: [...bySkill.values()].sort((a, b) => b.attempts.length - a.attempts.length) };
}
