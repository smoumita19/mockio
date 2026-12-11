// Interview styles. A profile changes which questions are picked, how the
// interviewer behaves, and how strict the grader is. It never claims to be a
// specific company; the free-text "company" field only steers question search.
import type { Profile } from '../../shared/types.js';

export const PROFILES: Profile[] = [
  {
    id: 'general',
    label: 'Balanced',
    blurb: 'A typical mid-size tech company: fair bar, mixed question styles.',
    interviewer: '',
    bar: '',
    difficultyBias: 0,
    boostSkills: [],
    boostTags: [],
    followupDelta: 0,
  },
  {
    id: 'bigtech',
    label: 'Big Tech (FAANG-style)',
    blurb: 'High bar, structured rounds, optimal solutions, scale and quantified impact.',
    interviewer:
      'Interview in the style of a large tech company: structured and time-boxed, push for the optimal solution and explicit time/space complexity, probe scale (millions of users, failure at scale), and in behavioral questions insist on specific personal actions and measurable results.',
    bar: 'Hold a high bar. "Lean hire" needs a near-optimal approach with complexity stated, clear trade-offs and specific, substantiated impact; vague or "we"-heavy answers are "Lean no hire".',
    difficultyBias: 1,
    boostSkills: ['dsa-complexity', 'dsa-pattern', 'sd-scaling', 'sd-failure-modes', 'evidence', 'ownership', 'leadership'],
    boostTags: ['scale', 'distributed'],
    followupDelta: 1,
  },
  {
    id: 'startup',
    label: 'Startup',
    blurb: 'Pragmatic: shipping fast, breadth, ownership and product sense over theory.',
    interviewer:
      'Interview like an early-stage startup engineer: conversational, pragmatic, care about what the candidate shipped end to end, how they scope and cut corners safely, debugging in production, and product judgment. Less interest in textbook theory.',
    bar: 'Reward pragmatic, shippable solutions, ownership and good judgment about scope. Do not penalise a simpler solution if they explain why it is enough for now.',
    difficultyBias: 0,
    boostSkills: ['delivery', 'ownership', 'decisions', 'debugging', 'api-design', 'tradeoffs'],
    boostTags: ['startup', 'product'],
    followupDelta: 0,
  },
  {
    id: 'enterprise',
    label: 'Enterprise / fintech',
    blurb: 'Correctness, transactions, reliability, security and compliance.',
    interviewer:
      'Interview like an enterprise or fintech backend team: focus on correctness, data integrity, transactions and isolation, idempotency, auditability, security and operating reliably. Ask what happens when things fail halfway.',
    bar: 'Be strict on correctness and failure handling: an answer that ignores data integrity, retries/idempotency or security where they matter cannot score above 2 on technical accuracy.',
    difficultyBias: 0,
    boostSkills: ['transactions', 'reliability', 'auth', 'sql-performance', 'sd-failure-modes', 'sd-data-model'],
    boostTags: ['payments', 'fintech', 'banking', 'compliance'],
    followupDelta: 0,
  },
  {
    id: 'customer',
    label: 'Customer-facing (FDE / solutions)',
    blurb: 'Discovery, integrations, rollout and explaining trade-offs to non-engineers.',
    interviewer:
      'Interview like a forward-deployed or solutions engineering team: probe how they would clarify a vague customer need, integrate with messy existing systems, define success, roll out safely and explain trade-offs to a non-technical stakeholder.',
    bar: 'Weigh communication and judgment as heavily as technical depth: tailoring the message to the audience and defining success are required for a hire signal.',
    difficultyBias: 0,
    boostSkills: ['fde-discovery', 'fde-success', 'fde-rollout', 'fde-communication', 'integrations', 'collaboration', 'clarify'],
    boostTags: ['customer', 'integration'],
    followupDelta: 0,
  },
];

export const PROFILE_MAP: Record<string, Profile> = Object.fromEntries(PROFILES.map((p) => [p.id, p]));

export function profileFor(id?: string): Profile {
  return PROFILE_MAP[id || 'general'] || PROFILES[0];
}
