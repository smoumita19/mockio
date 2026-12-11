// Starter story notes from the user's background. Deliberately sparse:
// no invented metrics, responsibilities or outcomes — prompts ask the user
// to fill in what they can substantiate.
import type { Story } from '../../shared/types.js';
import { store, uid } from '../store.js';

const ASK_OWN = '(Fill in: what did YOU personally own?)';
const ASK_OUT = '(Fill in: what outcome can you substantiate? If you did not measure it, say so.)';

const STARTERS: Omit<Story, 'id' | 'usedIn' | 'updatedAt'>[] = [
  {
    title: 'Example — assessment scheduling with Quartz',
    source: 'Example Co',
    situation: 'Assessment scheduling and notifications built with Quartz in a Java/Spring Boot backend.',
    responsibility: ASK_OWN,
    decision: '(Fill in: e.g. why Quartz, how jobs/notifications were structured.)',
    tradeoffs: '(Fill in: what you gave up or rejected.)',
    outcome: ASK_OUT,
    tags: ['ownership', 'decisions', 'reliability', 'spring-boot'],
  },
  {
    title: 'Example — Microsoft Entra ID integration and RBAC',
    source: 'Example Co',
    situation: 'Login via Microsoft Entra ID and role-based access control.',
    responsibility: ASK_OWN,
    decision: '(Fill in: how roles/claims mapped to permissions; where checks live.)',
    tradeoffs: '(Fill in.)',
    outcome: ASK_OUT,
    tags: ['auth', 'decisions', 'ownership'],
  },
  {
    title: 'Example — AI-assisted summaries (FastAPI + Azure OpenAI)',
    source: 'Example Co',
    situation: 'AI-assisted summaries using FastAPI and Azure OpenAI.',
    responsibility: ASK_OWN,
    decision: '(Fill in: architecture and prompt/quality decisions.)',
    tradeoffs: '(Fill in.)',
    outcome: ASK_OUT,
    tags: ['applied-ai', 'decisions'],
  },
  {
    title: 'AI assistant project',
    source: 'AI assistant project',
    situation: 'AI agent built with FastAPI, Azure OpenAI, Azure AI Search, deployed on Azure App Service.',
    responsibility: ASK_OWN,
    decision: '(Fill in: why this architecture; retrieval choices.)',
    tradeoffs: '(Fill in.)',
    outcome: ASK_OUT,
    tags: ['applied-ai', 'decisions', 'ownership'],
  },
  {
    title: 'side project (personal project)',
    source: 'Personal project',
    situation: 'Personal project: a side project.',
    responsibility: 'Personal project — sole author.',
    decision: '(Fill in: scheduling, leasing, retry design.)',
    tradeoffs: '(Fill in.)',
    outcome: '(Fill in: what you tested or learned — be precise about what was measured.)',
    tags: ['decisions', 'reliability', 'reflection'],
  },
  {
    title: 'side project (system design project)',
    source: 'Personal project',
    situation: 'Personal system design for side project.',
    responsibility: 'Personal project — sole author.',
    decision: '(Fill in.)',
    tradeoffs: '(Fill in.)',
    outcome: '(Fill in.)',
    tags: ['decisions', 'sd-data-model'],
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
