// Progress items: created from feedback improvements, updated by drills and
// retests. Self-assessed status is only changed by the user; verified
// attempts are recorded separately.
import type { ProgressItem, Role, RoundType, Session, Settings } from '../../shared/types.js';
import { store, uid } from '../store.js';
import { SKILLS } from '../content/skills.js';
import { QUESTIONS } from '../content/questions.js';
import { getQuestion, analyzeJd } from './bank.js';
import { answersFor } from './demo.js';

/** Everything the candidate said on one question, in order (answers to follow-ups included). */
function fullAnswer(s: Session, qid: string): string {
  return answersFor(s, qid).join('\n\n');
}

export function applyFeedbackToProgress(s: Session): string[] {
  const fb = s.feedback!;
  const touched: string[] = [];
  const usedHint = s.hints.length > 0;

  // 1. Targeted drill / retest updates its item.
  if (s.progressItemId) {
    const item = store.get<ProgressItem>('progress', s.progressItemId);
    if (item) {
      const qids = s.plan.filter((id) => answersFor(s, id).length || getQuestion(id)?.round === 'coding');
      item.usedQuestionIds = [...new Set([...item.usedQuestionIds, ...s.plan])];
      const attempt = qids.map((id) => answersFor(s, id).join('\n')).join('\n\n');
      item.latestAttempt = (s.round === 'coding' && s.artifacts.code ? s.artifacts.code + '\n\n' : '') + (attempt || '(no answer)');
      const imp = fb.improvements.find((i) => i.skill === item.skill);
      item.latestFeedback = [fb.retestOutcome?.reason, imp?.missing].filter(Boolean).join(' ') || fb.summary;
      item.latestUsedHint = usedHint;
      if (fb.retestOutcome) {
        item.verified = item.verified.filter((v) => v.sessionId !== s.id); // re-grade replaces
        item.verified.push({
          sessionId: s.id,
          questionId: qids[0] || s.plan[0],
          ts: Date.now(),
          passed: fb.retestOutcome.passed,
          independent: fb.retestOutcome.independent,
          source: fb.source,
          evidence: fb.perQuestion
            .flatMap((q) => q.points.filter((p) => p.skill === item.skill).map((p) => `${p.met ? '✓' : '✗'} ${p.evidence}`))
            .join(' | ')
            .slice(0, 600),
        });
      }
      if (imp && !(fb.retestOutcome?.passed && fb.retestOutcome.independent)) item.nextDrill = imp.drill;
      item.updatedAt = Date.now();
      store.put('progress', item.id, item);
      touched.push(item.id);
    }
  }

  // 2. Improvements create or update items (one open item per role + skill).
  for (const imp of fb.improvements) {
    const open = store
      .all<ProgressItem>('progress')
      .find((p) => p.role === s.role && p.skill === imp.skill && p.status !== 'passed');
    if (open) {
      if (open.id === s.progressItemId) continue;
      open.latestAttempt = fullAnswer(s, imp.questionId) || imp.quote;
      if (open.sourceSessionId === s.id) {
        // Re-grade of the session that created this item: refresh its origin too.
        open.stuck = imp.missing;
        open.originalAnswer = s.round === 'coding' && s.artifacts.code ? `${s.artifacts.code}\n\n${open.latestAttempt}` : open.latestAttempt;
      }
      open.latestFeedback = imp.missing;
      open.latestUsedHint = usedHint;
      open.nextDrill = imp.drill;
      open.usedQuestionIds = [...new Set([...open.usedQuestionIds, imp.questionId])];
      open.updatedAt = Date.now();
      store.put('progress', open.id, open);
      touched.push(open.id);
      continue;
    }
    const q = getQuestion(imp.questionId);
    const said = fullAnswer(s, imp.questionId) || imp.quote;
    const original = s.round === 'coding' && s.artifacts.code ? `${s.artifacts.code}\n\n${said}` : said;
    const item: ProgressItem = {
      id: uid('p'),
      role: s.role,
      round: s.round,
      skill: imp.skill,
      skillLabel: imp.skillLabel,
      stuck: imp.missing,
      originalQuestion: q?.prompt || '',
      originalAnswer: original,
      latestAttempt: original,
      latestFeedback: imp.missing,
      latestUsedHint: usedHint,
      nextDrill: imp.drill,
      status: 'needs_work',
      notes: '',
      verified: [],
      usedQuestionIds: [imp.questionId],
      sourceSessionId: s.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    store.put('progress', item.id, item);
    touched.push(item.id);
  }
  return [...new Set(touched)];
}

/** Which round to drill a skill in, for a role. */
export function roundForSkill(role: Role, skill: string, preferred?: RoundType, exclude: string[] = []): RoundType {
  const has = (r: RoundType) =>
    QUESTIONS.some(
      (q) => q.round === r && q.roles.includes(role) && !exclude.includes(q.id) && q.skills.some((x) => (typeof x === 'string' ? x : x[0]) === skill),
    );
  if (preferred && has(preferred)) return preferred;
  const order: RoundType[] = ['technical', 'coding', 'system_design', 'project', 'behavioral', 'customer', 'recruiter'];
  return order.find(has) || preferred || 'technical';
}

export function hasFreshQuestion(item: ProgressItem): boolean {
  return QUESTIONS.some(
    (q) =>
      q.roles.includes(item.role) &&
      !item.usedQuestionIds.includes(q.id) &&
      q.skills.some((x) => (typeof x === 'string' ? x : x[0]) === item.skill),
  );
}

export function recheckDue(item: ProgressItem, settings: Settings): boolean {
  const lastPass = [...item.verified].reverse().find((v) => v.passed && v.independent);
  if (!lastPass) return false;
  const days = (Date.now() - lastPass.ts) / 86400000;
  const interviewSoon = settings.interviewDate ? (new Date(settings.interviewDate).getTime() - Date.now()) / 86400000 < 4 : false;
  return days > 7 || (interviewSoon && days > 1);
}

export interface PracticeNext {
  item?: ProgressItem;
  action: 'drill' | 'retest' | 'explore';
  role: Role;
  round: RoundType;
  skill?: string;
  reason: string;
}

export function practiceNext(settings: Settings): PracticeNext {
  const jd = analyzeJd(settings.jd);
  const daysToInterview = settings.interviewDate ? (new Date(settings.interviewDate).getTime() - Date.now()) / 86400000 : undefined;
  const urgency = daysToInterview !== undefined && daysToInterview >= 0 ? (daysToInterview < 7 ? 2.5 : daysToInterview < 21 ? 1.6 : 1.1) : 1;
  const items = store.all<ProgressItem>('progress');
  let best: { item: ProgressItem; score: number; why: string[] } | undefined;
  for (const item of items) {
    const why: string[] = [];
    const lastVerified = item.verified[item.verified.length - 1];
    const verifiedPass = item.verified.some((v) => v.passed && v.independent);
    let sc = 0;
    if (item.status === 'needs_work') sc += 3;
    if (item.status === 'practicing') sc += 2.2;
    if (item.status === 'ready_for_retest') sc += 3.5;
    if (item.status === 'passed' || verifiedPass) {
      if (recheckDue(item, settings)) {
        sc += 1.8;
        why.push('passed before — time to re-check it sticks');
      } else if (verifiedPass) continue;
    }
    if (lastVerified && !lastVerified.passed) sc += 0.8;
    if (settings.role && settings.role === item.role) sc += 1;
    if (jd.skills.includes(item.skill)) {
      sc += 3 * urgency;
      why.push(`your job description emphasises ${SKILLS[item.skill]?.label.toLowerCase()}`);
    }
    if (daysToInterview !== undefined && daysToInterview >= 0) why.push(`interview in ${Math.ceil(daysToInterview)} day(s)`);
    sc += Math.min(1, (Date.now() - item.updatedAt) / 86400000 / 10);
    if (!best || sc > best.score) best = { item, score: sc, why };
  }
  if (best) {
    const it = best.item;
    const retest = it.status === 'ready_for_retest' || it.status === 'passed' || it.verified.some((v) => v.passed && v.independent);
    return {
      item: it,
      action: retest ? 'retest' : 'drill',
      role: it.role,
      round: roundForSkill(it.role, it.skill, it.round, it.usedQuestionIds),
      skill: it.skill,
      reason: `${it.skillLabel} (${it.status.replace(/_/g, ' ')})${best.why.length ? ' — ' + best.why.join('; ') : ''}.`,
    };
  }
  // No weaknesses yet: explore the least-practised round for the target role.
  const role = settings.role || 'backend';
  const sessions = store.all<Session>('sessions').filter((s) => s.role === role);
  const rounds: RoundType[] = role === 'fde' ? ['customer', 'technical', 'coding', 'system_design', 'behavioral', 'project', 'recruiter'] : ['coding', 'technical', 'system_design', 'behavioral', 'project', 'recruiter'];
  const round = rounds.sort((a, b) => sessions.filter((s) => s.round === a).length - sessions.filter((s) => s.round === b).length)[0];
  return { action: 'explore', role, round, reason: 'No weaknesses recorded yet — a 15-minute drill on your least-practised round will find some.' };
}
