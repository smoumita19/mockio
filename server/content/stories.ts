// Starter story templates for a new user. Deliberately sparse: no invented
// metrics, responsibilities or outcomes — prompts ask the user to fill in
// what they can substantiate. Users replace them with their own stories.
import type { Story } from '../../shared/types.js';
import { store, uid } from '../store.js';

const ASK_OWN = '(Fill in: what did YOU personally own?)';
const ASK_OUT = '(Fill in: what outcome can you substantiate? If you did not measure it, say so.)';

const STARTERS: Omit<Story, 'id' | 'usedIn' | 'updatedAt'>[] = [
  {
    title: 'Example — a feature you owned end to end',
    source: '(Company or project)',
    situation: '(Fill in: what the feature or service did, and for whom.)',
    responsibility: ASK_OWN,
    decision: '(Fill in: the key technical decision and the options you considered.)',
    tradeoffs: '(Fill in: what you gave up or rejected.)',
    outcome: ASK_OUT,
    tags: ['ownership', 'decisions'],
  },
  {
    title: 'Example — a production problem you debugged',
    source: '(Company or project)',
    situation: '(Fill in: what broke, how you found out, and the impact.)',
    responsibility: ASK_OWN,
    decision: '(Fill in: how you narrowed it down and what you changed.)',
    tradeoffs: '(Fill in: quick fix vs proper fix.)',
    outcome: ASK_OUT,
    tags: ['debugging', 'reliability', 'ownership'],
  },
  {
    title: 'Example — login, permissions or an integration',
    source: '(Company or project)',
    situation: '(Fill in: the system you connected or secured.)',
    responsibility: ASK_OWN,
    decision: '(Fill in: how roles or data mapped across systems; where checks live.)',
    tradeoffs: '(Fill in.)',
    outcome: ASK_OUT,
    tags: ['auth', 'integrations', 'decisions'],
  },
  {
    title: 'Example — an AI or LLM feature',
    source: '(Company or project)',
    situation: '(Fill in: what it did and which models or services it used.)',
    responsibility: ASK_OWN,
    decision: '(Fill in: architecture and how you judged quality.)',
    tradeoffs: '(Fill in.)',
    outcome: ASK_OUT,
    tags: ['applied-ai', 'decisions'],
  },
  {
    title: 'Example — a disagreement or mistake you learned from',
    source: '(Company or project)',
    situation: '(Fill in: the situation, briefly.)',
    responsibility: ASK_OWN,
    decision: '(Fill in: what you did and why.)',
    tradeoffs: '(Fill in.)',
    outcome: '(Fill in: the result, and what you do differently now.)',
    tags: ['conflict', 'mistakes', 'reflection'],
  },
  {
    title: 'Example — a side project',
    source: 'Personal project',
    situation: '(Fill in: what you built and why.)',
    responsibility: 'Personal project — sole author.',
    decision: '(Fill in: the main design choices.)',
    tradeoffs: '(Fill in.)',
    outcome: '(Fill in: what you tested or learned — be precise about what was measured.)',
    tags: ['decisions', 'reflection'],
  },
];

export function seedStories() {
  if (store.all<Story>('stories').length) return;
  if (store.get('settings', 'seeded')) return;
  for (const s of STARTERS) {
    const id = uid('st');
    store.put('stories', id, { ...s, id, usedIn: [], updatedAt: Date.now() });
  }
  store.put('settings', 'seeded', { at: Date.now() } as any);
}
