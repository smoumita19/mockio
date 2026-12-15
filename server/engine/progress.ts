// Progress items: created from feedback improvements, updated by drills and
// retests. Self-assessed status is only changed by the user; verified
// attempts are recorded separately.
import type { CustomRole, PracticeSource, ProgressItem, Role, RoundType, Session, Settings } from '../../shared/types.js';
import { ROLE_ROUNDS } from '../../shared/types.js';
import { store, uid } from '../store.js';
import { SKILLS } from '../content/skills.js';
import { getQuestion, analyzeJd, allQuestions } from './bank.js';
import { answersFor } from './demo.js';
import { fitsRole, type RoleRef } from './roles.js';
import { sameSource, sourceAvailable, SOURCE_ROUND } from './sources.js';

// ── Spaced repetition (Leitner boxes) ──────────────────────────────────
// Box 0 = struggling (review tomorrow). Each independent pass moves the skill
// up a box and pushes the next review further out; a miss drops it back to 0.
export const SR_INTERVAL_DAYS = [1, 3, 7, 14, 30, 60];
export const SR_MAX_BOX = SR_INTERVAL_DAYS.length - 1;
const DAY = 86400000;

function daysToInterview(settings?: Settings): number | undefined {
  if (!settings?.interviewDate) return undefined;
  const d = (new Date(settings.interviewDate).getTime() - Date.now()) / DAY;
  return d >= 0 ? d : undefined;
}

/** Interval for a box; squeezed so every skill gets another look before the interview. */
export function intervalDays(box: number, settings?: Settings): number {
  const base = SR_INTERVAL_DAYS[Math.max(0, Math.min(SR_MAX_BOX, box))];
  const left = daysToInterview(settings);
  return left !== undefined ? Math.max(1, Math.min(base, Math.floor(left / 2))) : base;
}

/** Fill in schedule fields for items created before spaced repetition existed. */
export function ensureSchedule(item: ProgressItem, settings?: Settings): ProgressItem {
  if (item.dueAt !== undefined && item.srBox !== undefined) return item;
  const passes = item.verified.filter((v) => v.passed && v.independent).length;
  item.srBox = Math.min(SR_MAX_BOX, passes);
  const last = item.verified[item.verified.length - 1]?.ts || item.updatedAt;
  item.dueAt = passes ? last + intervalDays(item.srBox, settings) * DAY : item.createdAt;
  return item;
}

export type ReviewOutcome = 'pass' | 'assisted' | 'miss' | 'new';
export function schedule(item: ProgressItem, outcome: ReviewOutcome, settings?: Settings) {
  ensureSchedule(item, settings);
  const now = Date.now();
  if (outcome === 'new') {
    item.srBox = 0;
    item.dueAt = now; // practise soon while it is fresh
  } else if (outcome === 'pass') {
    item.srBox = Math.min(SR_MAX_BOX, (item.srBox || 0) + 1);
    item.dueAt = now + intervalDays(item.srBox, settings) * DAY;
  } else if (outcome === 'assisted') {
    item.dueAt = now + intervalDays(0, settings) * DAY; // met with help: same box, try alone tomorrow
  } else {
    item.srBox = 0;
    item.dueAt = now + intervalDays(0, settings) * DAY;
  }
}

export function isDue(item: ProgressItem, settings?: Settings): boolean {
  return (ensureSchedule(item, settings).dueAt || 0) <= Date.now();
}

/** Everything the candidate said on one question, in order (answers to follow-ups included). */
function fullAnswer(s: Session, qid: string): string {
  return answersFor(s, qid).join('\n\n');
}

export function applyFeedbackToProgress(s: Session, settings?: Settings): string[] {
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
      const regrade = item.verified.some((v) => v.sessionId === s.id);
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
      const ro = fb.retestOutcome;
      if (!regrade) schedule(item, ro ? (ro.passed ? (ro.independent ? 'pass' : 'assisted') : 'miss') : imp ? 'miss' : 'assisted', settings);
      item.updatedAt = Date.now();
      store.put('progress', item.id, item);
      touched.push(item.id);
    }
  }

  // 2. Improvements create or update items (one open item per role + skill).
  for (const imp of fb.improvements) {
    const open = store
      .all<ProgressItem>('progress')
      .find((p) => p.role === s.role && p.customRole?.title === s.customRole?.title && sameSource(p.source, s.source) && p.skill === imp.skill && p.status !== 'passed');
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
      if (open.sourceSessionId !== s.id) schedule(open, 'miss', settings); // the weakness showed up again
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
      customRole: s.customRole,
      round: s.round,
      source: s.source,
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
    schedule(item, 'new', settings);
    store.put('progress', item.id, item);
    touched.push(item.id);
  }
  return [...new Set(touched)];
}

/** Which round to drill a skill in, for a role. */
export function roundForSkill(role: RoleRef, skill: string, preferred?: RoundType, exclude: string[] = []): RoundType {
  const QUESTIONS = allQuestions();
  const has = (r: RoundType) =>
    QUESTIONS.some(
      (q) => q.round === r && fitsRole(q, role) && !exclude.includes(q.id) && q.skills.some((x) => (typeof x === 'string' ? x : x[0]) === skill),
    );
  if (preferred && has(preferred)) return preferred;
  const order: RoundType[] = ['technical', 'coding', 'system_design', 'project', 'behavioral', 'customer', 'recruiter'];
  return order.find(has) || preferred || 'technical';
}

/** Questions about deleted notes or removed Study Hub questions cannot be asked any more. */
export const canPractice = (item: ProgressItem) => !['notes-knowledge', 'study-knowledge'].includes(item.skill) || (!!item.source && sourceAvailable(item.source));

export function hasFreshQuestion(item: ProgressItem): boolean {
  if (item.source && sourceAvailable(item.source)) return true;
  return allQuestions().some(
    (q) =>
      fitsRole(q, item) &&
      !item.usedQuestionIds.includes(q.id) &&
      q.skills.some((x) => (typeof x === 'string' ? x : x[0]) === item.skill),
  );
}

/** A skill you have passed before is due for a re-check (spaced repetition). */
export function recheckDue(item: ProgressItem, settings: Settings): boolean {
  return item.verified.some((v) => v.passed && v.independent) && isDue(item, settings);
}

export interface ReviewQueue {
  dueNow: number;
  next?: { at: number; skillLabel: string };
  items: { id: string; skillLabel: string; dueAt: number; box: number }[];
}

export function reviewQueue(settings: Settings): ReviewQueue {
  const items = store
    .all<ProgressItem>('progress')
    .map((p) => ensureSchedule(p, settings))
    .map((p) => ({ id: p.id, skillLabel: p.skillLabel, dueAt: p.dueAt!, box: p.srBox! }))
    .sort((a, b) => a.dueAt - b.dueAt);
  const now = Date.now();
  const upcoming = items.find((i) => i.dueAt > now);
  return { dueNow: items.filter((i) => i.dueAt <= now).length, next: upcoming && { at: upcoming.dueAt, skillLabel: upcoming.skillLabel }, items };
}

export interface PracticeNext {
  item?: ProgressItem;
  action: 'drill' | 'retest' | 'explore';
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  source?: PracticeSource;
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
    if (!canPractice(item)) continue;
    ensureSchedule(item, settings);
    const why: string[] = [];
    const lastVerified = item.verified[item.verified.length - 1];
    const verifiedPass = item.verified.some((v) => v.passed && v.independent);
    const overdueDays = (Date.now() - item.dueAt!) / DAY;
    let sc = 0;
    if (item.status === 'needs_work') sc += 3;
    if (item.status === 'practicing') sc += 2.2;
    if (item.status === 'ready_for_retest') sc += 3.5;
    if (overdueDays >= 0) {
      sc += 3 + Math.min(2, overdueDays / 3);
      why.push(verifiedPass ? 'passed before — due for a spaced re-check' : overdueDays >= 1 ? `review overdue by ${Math.floor(overdueDays)} day(s)` : 'due for review');
    } else if (verifiedPass || item.status === 'passed') continue; // not due yet: let it rest
    else sc -= 2;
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
      customRole: it.customRole,
      source: it.source && sourceAvailable(it.source) ? it.source : undefined,
      round: it.source && sourceAvailable(it.source) ? SOURCE_ROUND[it.source.kind] : roundForSkill(it, it.skill, it.round, it.usedQuestionIds),
      skill: it.skill,
      reason: `${it.skillLabel} (${it.status.replace(/_/g, ' ')})${best.why.length ? ' — ' + best.why.join('; ') : ''}.`,
    };
  }
  // No weaknesses yet: explore the least-practised round for the target role.
  const custom = settings.role === 'custom' ? settings.customRole : undefined;
  const role = settings.role === 'custom' && !custom ? 'backend' : settings.role || 'backend';
  const sessions = store.all<Session>('sessions').filter((s) => s.role === role);
  const order: RoundType[] = role === 'fde' ? ['customer', 'technical', 'coding', 'system_design', 'behavioral', 'project', 'recruiter'] : ['coding', 'technical', 'system_design', 'behavioral', 'project', 'recruiter'];
  const rounds = order.filter((r) => ROLE_ROUNDS[role].includes(r) && !(custom?.level === 'fresher' && r === 'system_design'));
  const round = rounds.sort((a, b) => sessions.filter((s) => s.round === a).length - sessions.filter((s) => s.round === b).length)[0];
  return { action: 'explore', role, customRole: custom, round, reason: 'No weaknesses recorded yet — a 15-minute drill on your least-practised round will find some.' };
}
