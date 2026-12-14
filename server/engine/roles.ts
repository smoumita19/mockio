// What each role means for questions and grading, including the role the user
// describes themselves.
import type { CustomRole, Level, Role } from '../../shared/types.js';
import { LEVEL_LABELS, roleLabel } from '../../shared/types.js';
import type { Question } from '../content/questions.js';

export interface RoleRef {
  role: Role;
  customRole?: CustomRole;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function cleanCustomRole(raw: any): CustomRole | undefined {
  const title = str(raw?.title, 80);
  if (!title) return undefined;
  const skills = (Array.isArray(raw.skills) ? raw.skills : []).map((s: unknown) => str(s, 40)).filter(Boolean);
  return { title, level: raw.level in LEVEL_LABELS ? (raw.level as Level) : 'mid', skills: [...new Set<string>(skills)].slice(0, 20) };
}

/** Built-in questions a role can use. A custom role borrows the closest built-in set for rounds that do not depend on the job. */
export function bankRole(r: RoleRef): Role {
  if (r.role !== 'custom') return r.role;
  return r.customRole?.level === 'fresher' ? 'fresher' : 'sde2';
}

/** Is this question meant for the role? AI-written ones for a custom role match by its title. */
export function fitsRole(q: Question, r: RoleRef): boolean {
  if (q.generated?.source) return false; // written for one resume or notes interview
  if (r.role !== 'custom') return q.roles.includes(r.role);
  if (q.roles.includes('custom')) return q.generated?.roleTitle === r.customRole?.title;
  return !q.generated && q.roles.includes(bankRole(r));
}

const LEVEL_NOTES: Record<Level, string> = {
  fresher:
    'LEVEL: the candidate is applying for a first job. Expect correct basics, clear thinking, honesty about what they do not know, and willingness to learn. College, internship and personal projects count as experience. Do not expect production experience, large scale, business metrics or leadership, and do not mark them down for lacking these. A score of 4 means a strong hire for an entry-level job. Keep questions and follow-ups at that level.',
  junior:
    'LEVEL: the candidate has up to two years of experience. Expect solid basics and hands-on work on features with some guidance. Do not expect ownership of large systems. Judge scores against a junior hire.',
  mid: 'LEVEL: the candidate has about three to five years of experience. Expect independent delivery, sound trade-offs and some design work.',
  senior: 'LEVEL: the candidate is senior. Expect depth, ownership, design of larger systems and clear trade-offs.',
};

/** Extra instructions for the interviewer, the grader and the question writer. */
export function roleNote(r: RoleRef): string {
  if (r.role === 'fresher') return LEVEL_NOTES.fresher;
  if (r.role === 'ai')
    return 'ROLE FOCUS: building products with large language models: retrieval, prompts, agents and tools, evaluation, safety, cost and latency, and the software around them. This is an applied engineering job, not machine-learning research. Technical claims must be current and correct.';
  if (r.role !== 'custom' || !r.customRole) return '';
  const c = r.customRole;
  return `THE JOB: ${c.title}.${c.skills.length ? ` Main skills: ${c.skills.join(', ')}.` : ''} Keep everything relevant to this job, even if it is not a backend or software job. If a reference outline assumes another technology, accept the equivalent for this job.\n${LEVEL_NOTES[c.level]}`;
}

export { roleLabel };
