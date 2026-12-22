// Flip cards for the Study Hub, Anki style. Every question gives cards at
// once, made from its own content: the question itself and each follow-up.
// When the AI has written smaller cards for a question, those are used
// instead. Shared so the browser and the server agree on the card ids.
import type { StudyCard, StudyCardProgress, StudyExtras, StudyQuestion } from './types.js';

const letter = (i: number) => String.fromCharCode(65 + i);

/** The cards of one question. */
export function cardsFor(q: StudyQuestion, extras?: StudyExtras): StudyCard[] {
  if (extras?.cards?.length) return extras.cards.map((c, i) => ({ id: `${q.id}~a${i}`, questionId: q.id, front: c.front, back: c.back, by: 'ai' }));
  const choice = q.type === 'choice' && q.choices?.length && q.correct !== undefined && q.choices[q.correct];
  const main: StudyCard = choice
    ? { id: `${q.id}~q`, questionId: q.id, front: `${q.question}\n\n${q.choices!.map((c, i) => `- **${letter(i)}.** ${c}`).join('\n')}`, back: q.answer || `**${letter(q.correct!)}. ${q.choices![q.correct!]}**`, by: 'question' }
    : { id: `${q.id}~q`, questionId: q.id, front: q.question, back: q.simple && !q.answer ? q.simple : q.answer, by: 'question' };
  const follow = q.followUps.map((f, i): StudyCard => ({ id: `${q.id}~f${i}`, questionId: q.id, front: f.question, back: f.answer, by: 'question' }));
  return [main, ...follow].filter((c) => c.front && c.back);
}

export const questionOfCard = (cardId: string) => cardId.split('~')[0];

/** Cards to study now: the ones due, oldest first, then up to `newLimit` never seen, in list order. */
export function deckFor(cards: StudyCard[], progress: Record<string, StudyCardProgress>, newLimit: number, now = Date.now()): StudyCard[] {
  const due = cards.filter((c) => progress[c.id] && progress[c.id].dueAt <= now).sort((a, b) => progress[a.id].dueAt - progress[b.id].dueAt);
  const fresh = cards.filter((c) => !progress[c.id]).slice(0, newLimit);
  return [...due, ...fresh];
}

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Markdown as the little HTML Anki shows: bold, code and line breaks. */
function ankiHtml(md: string): string {
  return html(md.trim())
    .replace(/```\w*\n([\s\S]*?)```/g, (_, code: string) => `<pre>${code.replace(/\n/g, '&#10;')}</pre>`)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/[\t\r]/g, ' ')
    .replace(/\n/g, '<br>');
}
const tag = (s: string) => s.trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_:-]/gu, '');

/** A text file that Anki imports (File › Import): front, back and tags, separated by tabs. */
export function ankiExport(cards: StudyCard[], questions: Map<string, StudyQuestion>): string {
  const lines = ['#separator:tab', '#html:true', '#tags column:3'];
  for (const c of cards) {
    const q = questions.get(c.questionId);
    const tags = q ? ['mockio', `${tag(q.technology)}::${tag(q.topic)}`].join(' ') : 'mockio';
    lines.push([ankiHtml(c.front), ankiHtml(c.back), tags].join('\t'));
  }
  return lines.join('\n') + '\n';
}
