// Delivery (spoken communication) analysis from recordings: browser signal
// metrics + Whisper verbatim transcript. Rule-based notes; Claude may add a
// judgment on top when AI grading is active.
import type { Delivery, DeliveryAnswer, ScoreDim, Session } from '../../shared/types.js';

export function deliveryAnswers(s: Session): DeliveryAnswer[] {
  return s.turns
    .filter((t) => t.who === 'candidate' && t.audio?.metrics)
    .map((t) => {
      const m = t.audio!.metrics!;
      const w = t.audio!.whisper;
      const ok = w?.status === 'done';
      // Timing comes from the browser's signal analysis; words and fillers from Whisper when present.
      const words = ok && w!.words ? w!.words : t.text.split(/\s+/).filter(Boolean).length;
      const speakingMin = m.speechSec / 60;
      return {
        turnId: t.id,
        questionId: t.questionId,
        audioId: t.audio!.id,
        durationSec: Math.round(m.recordedSec),
        wpm: m.speechSec > 3 ? Math.round(words / speakingMin) : undefined,
        thinkingSec: m.thinkingSec !== undefined ? Math.round(m.thinkingSec * 10) / 10 : undefined,
        fillerCount: ok ? w!.fillerCount : undefined,
        fillersPerMin: ok && m.speechSec > 3 ? Math.round(((w!.fillerCount || 0) / speakingMin) * 10) / 10 : undefined,
        topFillers: ok ? w!.topFillers : undefined,
        longPauses: m.longPauses,
        longestPauseSec: Math.round(m.longestPauseSec * 10) / 10,
        pitchVarSemitones: m.pitchVarSemitones !== undefined ? Math.round(m.pitchVarSemitones * 10) / 10 : undefined,
        trailingOff: m.trailingOff,
        transcriptSource: ok ? 'whisper' : 'browser',
        whisperText: ok ? w!.text : undefined,
        submittedText: t.text,
      };
    });
}

const avg = (xs: (number | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === 'number' && isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
};

/** Rule-based notes and score. Thresholds are rough conversational norms, not hard rules. */
export function ruleDelivery(s: Session): Delivery | undefined {
  const answers = deliveryAnswers(s);
  if (!answers.length) return undefined;
  const notes: string[] = [];
  let score = 4;
  const wpm = avg(answers.map((a) => a.wpm));
  const fpm = avg(answers.map((a) => a.fillersPerMin));
  const think = avg(answers.map((a) => a.thinkingSec));
  const pitch = avg(answers.map((a) => a.pitchVarSemitones));
  const pauses = answers.reduce((n, a) => n + a.longPauses, 0);
  const spokenMin = answers.reduce((n, a) => n + a.durationSec, 0) / 60;

  if (wpm !== undefined) {
    if (wpm < 105) { score -= 1; notes.push(`Pace averaged ~${Math.round(wpm)} words/min — slow for an interview (about 130–160 is typical). Practise saying the headline first so you are not searching for words.`); }
    else if (wpm > 180) { score -= 1; notes.push(`Pace averaged ~${Math.round(wpm)} words/min — fast. Slow down on the key point and pause after it.`); }
    else notes.push(`Pace averaged ~${Math.round(wpm)} words/min — comfortable.`);
  }
  if (fpm !== undefined) {
    const top = answers.flatMap((a) => a.topFillers || []).reduce<Record<string, number>>((m, [k, v]) => ((m[k] = (m[k] || 0) + v), m), {});
    const topStr = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `“${k}” ×${v}`).join(', ');
    if (fpm > 10) { score -= 2; notes.push(`Filler words ~${fpm.toFixed(1)}/min (${topStr}). Replace them with a silent pause — silence sounds more confident.`); }
    else if (fpm > 5) { score -= 1; notes.push(`Filler words ~${fpm.toFixed(1)}/min (${topStr}). Aim for under 5/min.`); }
    else notes.push(`Filler words were low (~${fpm.toFixed(1)}/min).`);
  }
  if (think !== undefined && think > 8) { score -= 0.5; notes.push(`You took ~${Math.round(think)}s before starting. It is fine to think — say “Let me take a few seconds to structure this” so the silence is intentional.`); }
  if (spokenMin > 0.5 && pauses / spokenMin > 1.5) { score -= 0.5; notes.push(`${pauses} long pause(s) of 2s+ mid-answer — often a sign of searching for the next point. A 3-part structure stated up front helps.`); }
  if (pitch !== undefined) {
    if (pitch < 1.8) { score -= 0.5; notes.push(`Pitch variation was low (~${pitch.toFixed(1)} semitones) — your delivery may sound flat. Emphasise the key word of each sentence.`); }
    else notes.push(`Pitch variation ~${pitch.toFixed(1)} semitones — not monotone.`);
  }
  const trailing = answers.filter((a) => a.trailingOff).length;
  if (trailing) { score -= 0.5; notes.push(`Your volume dropped near the end of ${trailing} answer(s). Finish with a clear concluding sentence.`); }
  const whisperUsed = answers.some((a) => a.transcriptSource === 'whisper');
  if (!whisperUsed) notes.push('Filler words were not measured (browser speech recognition removes them). Install Whisper for full analysis.');

  const sc = Math.max(1, Math.min(4, Math.round(score)));
  const dim: ScoreDim = { score: sc, why: 'Measured from your recordings: pace, filler words, pauses, pitch variation and volume.' };
  return { score: dim, notes, answers, whisperUsed };
}
