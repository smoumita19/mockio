// The small part of Markdown that chat answers use, parsed once for both the
// web page and the PDF. Anything else is shown as plain text.
export interface Inline {
  text: string;
  bold?: boolean;
  code?: boolean;
}
export type Block =
  | { type: 'p' | 'h'; text: Inline[] }
  | { type: 'ul' | 'ol'; start?: number; items: Inline[][] }
  | { type: 'code'; text: string };

export function inline(s: string): Inline[] {
  return s
    .split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)
    .filter(Boolean)
    .flatMap((t): Inline[] => {
      if (/^`[^`]+`$/.test(t)) return [{ text: t.slice(1, -1), code: true }];
      if (/^\*\*[^*]+\*\*$/.test(t)) return inline(t.slice(2, -2)).map((r) => ({ ...r, bold: true })); // bold text can contain code
      return [{ text: t }];
    });
}

export function parseMarkdown(src: string): Block[] {
  const out: Block[] = [];
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: 'p', text: inline(para.join('\n')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const body: string[] = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]);
      out.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+)/);
    const item = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.+)/);
    if (heading) {
      flush();
      out.push({ type: 'h', text: inline(heading[1]) });
    } else if (item) {
      flush();
      const type = item[1] ? 'ol' : 'ul';
      const last = out[out.length - 1];
      if (last && last.type === type) last.items.push(inline(item[2]));
      else out.push({ type, items: [inline(item[2])], ...(item[1] ? { start: Number(item[1]) } : {}) });
    } else if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  return out;
}
