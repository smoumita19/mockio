// Demo interviewer: rule-based follow-ups, hints and keyword-rubric grading.
// Used when Claude is unavailable or demo mode is forced, and as a fallback
// when an AI call fails.
import { activeMs } from '../../shared/types.js';
import type { Feedback, Improvement, PointResult, QuestionResult, Session, Story, Turn } from '../../shared/types.js';
import { getQuestion, rubricFor, analyzeJd, type RubricPoint } from './bank.js';
import { getProblem } from '../content/coding.js';
import { SKILLS } from '../content/skills.js';
import type { Question } from '../content/questions.js';

/**
 * A short question back to the interviewer ("Could you be more specific about the
 * requirement?") rather than an answer. Asking one is good practice, so it must
 * never be graded as a thin answer. Browser speech-to-text drops the "?", so we
 * also look at how the sentence starts.
 */
export function isClarifyingQuestion(text: string): boolean {
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  if (!t || words > 40) return false;
  if (/\?\s*$/.test(t)) return true;
  return /^(?:(?:so|okay|ok|sorry|just|um|uh)[,\s]+)*(?:could|can|would|should|may|do|does|did|is|are|am|will|what|which|how|when|who|where|to clarify|just to clarify|let me clarify|i want to clarify)\b/i.test(t);
}

/** The text to judge a candidate turn by: Whisper's verbatim transcript when available. */
export function bestText(t: Turn): string {
  return t.audio?.whisper?.status === 'done' && t.audio.whisper.text ? t.audio.whisper.text : t.text;
}

export function answersFor(session: Session, qid: string): string[] {
  return session.turns.filter((t) => t.who === 'candidate' && t.kind === 'answer' && t.questionId === qid).map((t) => t.text);
}

/** Everything the candidate produced for one question: spoken/typed answers plus workspace artifacts. */
export function evidenceText(session: Session, q: Question): string {
  const parts = answersFor(session, q.id);
  const a = session.artifacts;
  if (q.round === 'coding' && a.code) parts.push(a.code);
  if (q.round === 'system_design') {
    if (a.design) parts.push(Object.values(a.design).join('\n'));
    if (a.sketch) parts.push(a.sketch.boxes.map((b) => b.label).join(' ') + ' ' + a.sketch.edges.map((e) => e.label || '').join(' '));
  }
  if (q.round === 'customer' && a.briefNotes) parts.push(a.briefNotes);
  return parts.join('\n');
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

export function matchPoint(p: RubricPoint, text: string): { met: boolean; evidence: string } {
  const lower = ' ' + text.toLowerCase() + ' ';
  const hit = p.keywords.find((k) => lower.includes(k.toLowerCase()));
  if (!hit) return { met: false, evidence: '' };
  const s = sentences(text).find((x) => (' ' + x.toLowerCase() + ' ').includes(hit.toLowerCase())) || '';
  return { met: true, evidence: s.length > 200 ? s.slice(0, 197) + '…' : s };
}

const CLAIM_RE = /(\b\d+(\.\d+)?\s?(%|percent|x\b|times)|\b(improved|reduced|faster|significantly|dramatically|scalable|optimi[sz]ed|increased|cut down|saved)\b)/i;
const EVIDENCE_RE = /\b(measured|baseline|metric|dashboard|monitor(ed|ing)?|from \d|to \d|p\d\d|benchmark|load test|grafana|app insights|application insights)\b/i;

const STORY_ANGLES = [
  'In that story, what exactly was your responsibility versus the rest of the team?',
  'What alternative did you consider at the key decision point, and why did you reject it?',
  'What part of the outcome can you actually substantiate, and how?',
  'If you ran that project again, what would you do differently?',
];

/** Decide the next demo follow-up for the current question, or null to move on. */
export function demoFollowup(session: Session, q: Question, latest: string, story?: Story): { text: string; probe: string } | null {
  const asked = session.probesAsked[q.id] || [];
  // 1. Unsupported claim → ask for evidence.
  if (!asked.includes('claim') && CLAIM_RE.test(latest) && !EVIDENCE_RE.test(latest)) {
    const quote = sentences(latest).find((s) => CLAIM_RE.test(s)) || latest;
    return {
      probe: 'claim',
      text: `You said: “${quote.length > 140 ? quote.slice(0, 137) + '…' : quote}” How did you measure that, and what was the baseline?`,
    };
  }
  // 2. A reused story gets probed from a new angle.
  if (story && !asked.includes('story')) {
    const uses = story.usedIn.filter((u) => u.sessionId !== session.id).length;
    if (uses > 0) return { probe: 'story', text: STORY_ANGLES[uses % STORY_ANGLES.length] };
  }
  // 3. Probe the most important uncovered rubric point.
  const text = evidenceText(session, q);
  const order = { domain: 0, reasoning: 1, communication: 2 } as const;
  const missing = rubricFor(q)
    .filter((p) => !asked.includes(p.skill) && !matchPoint(p, text).met)
    .sort((a, b) => order[a.kind] - order[b.kind]);
  if (q.round === 'coding') {
    // For DSA always probe pattern → correctness → edge cases → complexity if missing.
    const dsa = ['dsa-pattern', 'dsa-correctness', 'dsa-edge-cases', 'dsa-complexity', 'testing', 'clarify'];
    const rank = (s: string) => (dsa.includes(s) ? dsa.indexOf(s) : 99);
    missing.sort((a, b) => rank(a.skill) - rank(b.skill));
  }
  const p = missing[0];
  if (!p) return null;
  return { probe: p.skill, text: p.probe };
}

export function demoHint(session: Session, q: Question, level: number): string {
  const problem = q.problemId ? getProblem(q.problemId) : undefined;
  const text = evidenceText(session, q);
  const firstMissing = rubricFor(q).find((p) => !matchPoint(p, text).met);
  if (level === 1) return q.nudge;
  if (level === 2) {
    if (problem) return problem.pattern;
    return firstMissing ? `Focus area: ${firstMissing.label}. ${firstMissing.probe}` : 'You have covered the main areas. Tighten the structure: headline first, then reasoning, then an example.';
  }
  if (level === 3) {
    if (problem) return problem.strategy;
    const pieces = q.outline.split(/;\s*/);
    return `A structure that works: ${pieces.slice(0, Math.ceil(pieces.length / 2)).join('; ')}…`;
  }
  return `Explanation: ${q.outline}`;
}

export function demoCoachNote(session: Session, q: Question): string {
  const text = evidenceText(session, q);
  const res = rubricFor(q).map((p) => ({ p, ...matchPoint(p, text) }));
  const covered = res.filter((r) => r.met).map((r) => r.p.label);
  const missing = res.filter((r) => !r.met);
  if (!missing.length) return `Coach: you covered ${covered.join(', ')}. Good — move on, or tighten it into a shorter answer.`;
  return `Coach: covered — ${covered.length ? covered.join(', ') : 'nothing from the rubric yet'}. Missing — ${missing
    .slice(0, 2)
    .map((m) => m.p.label)
    .join(', ')}. ${missing[0].p.probe} Retry, ask for a hint, or move on.`;
}

// ── Grading ────────────────────────────────────────────────────────────
const FILLERS = /\b(um+|uh+|like|basically|you know|kind of|sort of|actually)\b/gi;
const STRUCTURE = /\b(first|second|third|finally|so the|in short|to summarize|the trade-off|situation|result)\b/i;
const CAUSAL = /\b(because|so that|which means|therefore|the reason|trade-?off|instead|downside)\b/gi;

function clamp(n: number) {
  return Math.max(1, Math.min(4, Math.round(n)));
}

export function questionResults(session: Session): QuestionResult[] {
  return session.plan
    .map((id) => getQuestion(id)!)
    .filter((q) => answersFor(session, q.id).length || (q.round === 'coding' && session.artifacts.code))
    .map((q) => {
      const text = evidenceText(session, q);
      return {
        questionId: q.id,
        prompt: q.prompt,
        points: rubricFor(q).map<PointResult>((p) => {
          const m = matchPoint(p, text);
          return { skill: p.skill, label: p.label, met: m.met, evidence: m.met ? m.evidence : 'Not addressed in your answers.' };
        }),
      };
    });
}

export function helpSummary(session: Session): string {
  if (!session.hints.length && !session.coachNotes) return 'No hints or coaching used.';
  const kinds = session.hints.map((h) => h.kind);
  const parts = [`${session.hints.length} hint(s): ${[...new Set(kinds)].join(', ') || 'none'}`];
  if (session.hints.some((h) => h.namedPattern)) parts.push('the coach named the DSA pattern');
  if (session.hints.some((h) => h.gaveStrategy)) parts.push('the coach supplied the implementation strategy');
  if (session.coachNotes) parts.push(`${session.coachNotes} coach note(s) after answers`);
  return parts.join('; ') + '.';
}

export function pacingNotes(session: Session): string[] {
  const notes: string[] = [];
  const answers = session.turns.filter((t) => t.who === 'candidate' && t.kind === 'answer');
  answers.forEach((t) => {
    const words = t.text.split(/\s+/).filter(Boolean).length;
    const mins = t.durationSec ? t.durationSec / 60 : words / 140;
    if (mins > 3 && session.round !== 'coding' && session.round !== 'system_design')
      notes.push(`One answer ran about ${mins.toFixed(1)} min (${words} words). Aim for under 2–2.5 min and let the interviewer pull detail.`);
    else if (words < 25 && t.questionId && !isClarifyingQuestion(bestText(t))) notes.push(`A ${words}-word answer was too thin to assess — add your reasoning and one concrete example.`);
  });
  const elapsed = activeMs(session, session.endedAt || Date.now()) / 60000;
  if (elapsed > session.durationMin * 1.15) notes.push(`The round took ${Math.round(elapsed)} min against a ${session.durationMin}-min budget.`);
  return [...new Set(notes)].slice(0, 3);
}

export function demoGrade(session: Session): Omit<Feedback, 'createdProgressIds' | 'retestOutcome'> {
  const perQuestion = questionResults(session);
  const all = perQuestion.flatMap((q) => q.points.map((p) => ({ ...p, qid: q.questionId })));
  const kindOf = (skill: string) => SKILLS[skill]?.kind ?? 'domain';
  const ratio = (xs: typeof all) => (xs.length ? xs.filter((x) => x.met).length / xs.length : 0);

  const domain = all.filter((p) => kindOf(p.skill) === 'domain');
  let techRatio = ratio(domain.length ? domain : all);
  let techWhy = `${domain.filter((p) => p.met).length}/${domain.length} domain rubric points evidenced.`;
  const run = session.artifacts.lastRun;
  if (session.round === 'coding') {
    const testRatio = run && run.total ? run.passed / run.total : 0;
    techRatio = 0.5 * techRatio + 0.5 * testRatio;
    techWhy += run ? ` Tests: ${run.passed}/${run.total} passing${run.compiled ? '' : ' (did not compile)'}.` : ' Tests were never run.';
  }

  const candidateText = session.turns.filter((t) => t.who === 'candidate').map((t) => t.text).join(' ');
  const reasoningPts = all.filter((p) => kindOf(p.skill) === 'reasoning');
  const causal = (candidateText.match(CAUSAL) || []).length;
  const reasoningRatio = Math.min(1, ratio(reasoningPts) * 0.75 + Math.min(causal, 6) / 24);

  const words = candidateText.split(/\s+/).filter(Boolean).length;
  const answers = session.turns.filter((t) => t.who === 'candidate' && t.kind === 'answer');
  const avg = answers.length ? words / answers.length : 0;
  const fillerRate = words ? (candidateText.match(FILLERS) || []).length / words : 0;
  let clarity = 3;
  const clarityWhy: string[] = [];
  if (avg < 35) { clarity -= 1; clarityWhy.push(`answers averaged ${Math.round(avg)} words — too brief to show reasoning`); }
  if (avg > 380) { clarity -= 1; clarityWhy.push(`answers averaged ${Math.round(avg)} words — long; lead with the headline`); }
  if (fillerRate > 0.03) { clarity -= 1; clarityWhy.push(`filler words were ${(fillerRate * 100).toFixed(1)}% of your words`); }
  if (STRUCTURE.test(candidateText)) { clarity += 0.6; clarityWhy.push('you signposted structure'); }
  if (avg < 35) clarity = Math.min(clarity, 2); // keyword hits in thin answers are not depth
  if (!clarityWhy.length) clarityWhy.push('answers were a reasonable length with few filler words');

  const technical = { score: clamp(1 + techRatio * 3), why: techWhy };
  const reasoning = {
    score: clamp(1 + reasoningRatio * 3),
    why: `${reasoningPts.filter((p) => p.met).length}/${reasoningPts.length} reasoning points (trade-offs, evidence, clarification, reflection) evidenced; ${causal} explicit "because / trade-off / instead" statements.`,
  };
  const clarityDim = { score: clamp(clarity), why: clarityWhy.join('; ') + '.' };
  const avgScore = (technical.score + reasoning.score + clarityDim.score) / 3;
  let signal: Feedback['signal'] = avgScore >= 3.4 ? 'Strong hire' : avgScore >= 2.7 ? 'Lean hire' : avgScore >= 2 ? 'Lean no hire' : 'No hire';
  if (avg < 35 && signal === 'Strong hire') signal = 'Lean hire';

  // Improvements: biggest-impact missing points, weighted by kind and JD.
  const jd = analyzeJd(session.jd);
  const weights = { domain: 3, reasoning: 2, communication: 1 } as const;
  const missing = all
    .filter((p) => !p.met)
    .map((p) => ({ p, w: weights[kindOf(p.skill)] + (jd.skills.includes(p.skill) ? 2 : 0) + (p.skill === session.targetSkill ? 3 : 0) }))
    .sort((a, b) => b.w - a.w);
  const improvements: Improvement[] = [];
  for (const { p } of missing) {
    if (improvements.some((i) => i.skill === p.skill)) continue;
    const q = getQuestion(p.qid)!;
    const ans = answersFor(session, p.qid).join(' ');
    const sk = SKILLS[p.skill];
    const kw = rubricFor(q).find((r) => r.skill === p.skill)?.keywords || sk.keywords;
    improvements.push({
      skill: p.skill,
      skillLabel: sk.label,
      questionId: p.qid,
      missing: `On “${q.prompt.slice(0, 90)}${q.prompt.length > 90 ? '…' : ''}” your answer did not show ${sk.label.toLowerCase()}. A strong answer would cover things like: ${kw.slice(0, 4).join(', ')}.`,
      quote: ans ? (ans.length > 260 ? ans.slice(0, 257) + '…' : ans) : 'No answer recorded.',
      drill: sk.drill,
    });
    if (improvements.length >= 2) break;
  }

  const closing = session.turns.filter((t) => t.kind === 'answer' && !t.questionId).map((t) => t.text).join(' ');
  const interviewerQuestions = !session.reachedClosing
    ? undefined
    : closing
    ? /\b(team|on-call|success|first (90|six|6)|challenge|roadmap|customer|measure|how do you)\b/i.test(closing)
      ? 'Your questions for the interviewer were specific to the role — good.'
      : 'Your questions for the interviewer were generic. Ask about how success is measured in the first 90 days, the team’s biggest current problem, or on-call/customer realities.'
    : 'You did not ask the interviewer any questions. Always prepare two.';

  const met = all.filter((p) => p.met).length;
  return {
    source: 'demo',
    summary: `Demo grading (keyword rubric): ${met}/${all.length} rubric points evidenced across ${perQuestion.length} question(s). ${signal}.`,
    signal,
    technical,
    reasoning,
    clarity: clarityDim,
    perQuestion,
    improvements,
    pacing: pacingNotes(session),
    interviewerQuestions,
    helpSummary: helpSummary(session),
  };
}
