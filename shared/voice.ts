// The natural (Gemini Live) voice: choices and text rules shared by server and UI.
export interface LiveVoiceStatus {
  available: boolean;
  detail: string;
}

export const LIVE_VOICES = [
  { id: 'en-us-tova', label: 'Tova: calm and resonant' },
  { id: 'Callirrhoe', label: 'Callirrhoe: relaxed and friendly' },
  { id: 'Despina', label: 'Despina: smooth and polished' },
  { id: 'Achird', label: 'Achird: warm and friendly' },
  { id: 'Charon', label: 'Charon: calm and steady' },
  { id: 'Algieba', label: 'Algieba: smooth and deep' },
];

/** What is read aloud: without screen pointers such as "[… see the Brief tab]" or "(Answer, or end the round)". */
export function spokenText(text: string): string {
  return text.replace(/\[[^\]]*\]/g, '').replace(/\((Answer|answer)[^)]*\)/g, '').trim();
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) || [];

/** True when the voice is clearly saying something other than the line it was given, such as answering the question. */
export function offScript(said: string, line: string): boolean {
  const heard = words(said);
  if (heard.length < 8) return false;
  const expected = new Set(words(line));
  return heard.filter((w) => expected.has(w)).length < heard.length * 0.6;
}
