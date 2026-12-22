// Search and filters for the Study Hub. They run in the browser on the loaded
// bank, so results appear while typing.
import type { StudyConfidence, StudyLevel, StudyProgress, StudyQuestion, StudyType } from './types';

export interface StudyFilter {
  text: string;
  technology: string;
  topic: string;
  subtopic: string;
  difficulty: string;
  level: StudyLevel | '';
  type: StudyType | '';
  confidence: StudyConfidence | '';
  priority: string;
  status: 'due' | 'bookmarked' | 'missed' | 'imported' | 'mine' | '';
}

export const NO_FILTER: StudyFilter = { text: '', technology: '', topic: '', subtopic: '', difficulty: '', level: '', type: '', confidence: '', priority: '', status: '' };

export const isDue = (p?: StudyProgress) => p?.dueAt !== undefined && p.dueAt <= Date.now();

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) || [];

const FILLER = new Set('a an and are as at be between can difference do does explain fix for from how i if in is it my not of on or that the to use versus vs was what when which why with you your'.split(' '));
/** "working" also finds "works": compare without common endings. */
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|al|es|s)$/, '') : w);

/** The words that matter in what the user typed, or all of them if there is nothing else. */
function searchWords(text: string): string[] {
  const all = [...new Set(words(text))];
  const useful = all.filter((w) => !FILLER.has(w));
  return useful.length ? useful : all;
}

/** How well each search word matches a question. The question text counts most; 0 = not found. */
function wordScores(q: StudyQuestion, search: string[]): number[] {
  const fields: [string, number][] = [
    [q.question, 10], [q.id, 8], [`${q.keywords.join(' ')} ${q.subtopic}`, 6], [`${q.topic} ${q.technology}`, 4], [q.answer, 3],
    [[q.simple, q.internals, q.example, q.alternatives, ...q.mistakes, ...q.followUps.flatMap((f) => [f.question, f.answer])].join(' '), 1],
  ];
  const text = fields.map(([t, w]) => [words(t), w] as const);
  return search.map((s) => {
    const base = stem(s);
    return Math.max(0, ...text.map(([ws, w]) => (ws.includes(s) ? w : ws.some((x) => x.startsWith(base)) ? w * 0.7 : s.length > 3 && ws.some((x) => x.includes(s)) ? w * 0.4 : 0)));
  });
}

/** Best match first. A word that few questions contain counts more than a common one; with three or more words, one in three may be missing. */
function rank(list: StudyQuestion[], search: string[]): StudyQuestion[] {
  const scored = list.map((q) => [q, wordScores(q, search)] as const);
  const weight = search.map((_, i) => Math.log(1 + list.length / Math.max(1, scored.filter(([, s]) => s[i]).length)));
  return scored
    .map(([q, s]) => {
      const missing = s.filter((x) => !x).length;
      return [q, missing > Math.floor(search.length / 3) ? 0 : s.reduce((sum, x, i) => sum + x * weight[i], 0) / (1 + missing)] as const;
    })
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([q]) => q);
}

/** Matching questions: best match first when searching, otherwise in the bank's order. */
export function filterStudy(questions: StudyQuestion[], progress: Record<string, StudyProgress>, f: StudyFilter): StudyQuestion[] {
  const search = searchWords(f.text);
  const list = questions.filter((q) => {
    const p = progress[q.id];
    return (!f.technology || q.technology === f.technology)
      && (!f.topic || q.topic === f.topic)
      && (!f.subtopic || q.subtopic === f.subtopic)
      && (!f.difficulty || q.difficulty === Number(f.difficulty))
      && (!f.level || q.levels.includes(f.level))
      && (!f.type || q.type === f.type)
      && (!f.confidence || (p?.confidence || 'not_started') === f.confidence)
      && (!f.priority || q.priority === f.priority)
      && (f.status !== 'due' || isDue(p))
      && (f.status !== 'bookmarked' || !!p?.bookmarked)
      && (f.status !== 'missed' || p?.attempts.at(-1)?.result === 'wrong')
      && (f.status !== 'imported' || q.origin === 'import')
      && (f.status !== 'mine' || q.origin === 'manual');
  });
  return search.length ? rank(list, search) : list;
}
