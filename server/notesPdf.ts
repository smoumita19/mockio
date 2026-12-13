// PDF versions of a folder's notes and of its chat, laid out with the canvas
// library that already reads scans. Text stays selectable and searchable.
import { createRequire } from 'node:module';
import path from 'node:path';
import { GlobalFonts, PDFDocument } from '@napi-rs/canvas';
import type { NoteChatMessage, NoteDoc } from '../shared/types.js';
import { parseMarkdown, type Inline } from '../shared/markdown.js';
import { mergeAcross } from './excel.js';

// Fonts that ship with pdf.js, so the PDF looks the same on every computer.
const FONTS = path.join(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts');
// One family name per file: files registered under the same name replace each other.
for (const f of ['Regular', 'Bold']) GlobalFonts.registerFromPath(path.join(FONTS, `LiberationSans-${f}.ttf`), `Mockio ${f}`);
const SANS = (bold?: boolean) => `"Mockio ${bold ? 'Bold' : 'Regular'}", Arial, sans-serif`;
const MONO = 'Menlo, Consolas, "DejaVu Sans Mono", "Courier New", monospace';

const W = 595;
const H = 842; // A4
const M = 54;
const INK = '#1b1a2e';
const MUTED = '#6a6882';
const ACCENT = '#5443d6';

interface Style {
  size?: number;
  color?: string;
  bold?: boolean;
  mono?: boolean;
  indent?: number;
  after?: number;
  /** Space that must be left on the page, so a heading is not stranded at the bottom. */
  keep?: number;
}

class Flow {
  private doc: PDFDocument;
  private ctx!: ReturnType<PDFDocument['beginPage']>;
  private page = 0;
  private y = 0;
  constructor(private title: string) {
    this.doc = new PDFDocument({ title, creator: 'Mockio' });
    this.open();
  }
  private open() {
    this.ctx = this.doc.beginPage(W, H);
    this.page++;
    this.y = M;
    this.draw(`${this.title}  ·  ${this.page}`, M, H - 28, this.font({ size: 8.5 }), MUTED);
  }
  private font(s: Style) {
    return `${s.size || 10.5}px ${s.mono ? MONO : SANS(s.bold)}`;
  }
  private draw(t: string, x: number, y: number, font: string, color: string) {
    this.ctx.font = font;
    this.ctx.fillStyle = color;
    this.ctx.fillText(t, x, y);
  }
  private need(h: number) {
    if (this.y + h <= H - M) return;
    this.doc.endPage();
    this.open();
  }
  gap(h: number) {
    if (this.y > M) this.y += h;
  }
  rule() {
    this.need(14);
    this.ctx.fillStyle = '#e4e1f0';
    this.ctx.fillRect(M, this.y, W - 2 * M, 0.8);
    this.y += 12;
  }
  /** Wrapped text with bold and code runs. Words longer than the line are split. */
  text(runs: Inline[] | string, s: Style = {}, bullet?: string) {
    const size = s.size || 10.5;
    const lead = size * 1.42;
    const left = M + (s.indent || 0);
    const width = W - M - left;
    type Piece = { t: string; font: string; w: number };
    const lines: Piece[][] = [[]];
    let x = 0;
    for (const r of typeof runs === 'string' ? [{ text: runs } as Inline] : runs) {
      const font = this.font({ ...s, bold: s.bold || r.bold, mono: s.mono || r.code, size: r.code ? size * 0.92 : size });
      this.ctx.font = font;
      const w = (t: string) => this.ctx.measureText(t).width;
      for (const tok of r.text.replace(/\t/g, '    ').split(/(\n| +)/)) {
        if (!tok) continue;
        if (tok === '\n') {
          lines.push([]);
          x = 0;
          continue;
        }
        let rest = tok;
        if (x + w(rest) > width && !/^ +$/.test(rest) && x > 0 && !s.mono) {
          lines.push([]);
          x = 0;
        }
        while (rest) {
          let n = rest.length;
          if (x + w(rest) > width) {
            if (/^ +$/.test(rest)) break;
            const chars = [...rest];
            let k = chars.length;
            while (k > 1 && x + w(chars.slice(0, k).join('')) > width) k--;
            n = chars.slice(0, k).join('').length;
          }
          const part = rest.slice(0, n);
          lines[lines.length - 1].push({ t: part, font, w: w(part) });
          x += w(part);
          rest = rest.slice(n);
          if (rest) {
            lines.push([]);
            x = 0;
          }
        }
      }
    }
    this.need(lead + (s.keep || 0));
    lines.forEach((l, i) => {
      this.need(lead);
      if (!i && bullet) this.draw(bullet, left - 14, this.y + size, this.font(s), s.color || INK);
      let at = left;
      for (const p of l) {
        this.draw(p.t, at, this.y + size, p.font, s.color || INK);
        at += p.w;
      }
      this.y += lead;
    });
    this.y += s.after ?? 5;
  }
  finish(): Buffer {
    this.doc.endPage();
    return this.doc.close();
  }
}

const label = (name: string, text: string): Inline[] => [{ text: `${name}  `, bold: true }, { text }];
const day = () => new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

export function folderPdf(name: string, docs: NoteDoc[]): Buffer {
  const lines = mergeAcross(docs);
  if (!lines.length) throw new Error('This folder has no finished notes yet.');
  const f = new Flow(name);
  f.text(name, { size: 24, bold: true, after: 2 });
  f.text(`Interview notes · ${lines.length} ${lines.length === 1 ? 'term' : 'terms'} · ${day()}`, { color: MUTED, after: 14 });
  let topic = '';
  for (const { t, where } of lines) {
    if (t.topic !== topic) {
      topic = t.topic;
      f.gap(8);
      f.text(topic, { size: 15, bold: true, color: ACCENT, after: 8, keep: 110 });
    }
    f.text(t.term, { size: 12.5, bold: true, after: 3, keep: 70 });
    if (t.needsReview) f.text('Check this note: it may be incomplete.', { size: 9, color: '#8f5d00', after: 3 });
    if (t.definition) f.text(t.definition);
    if (t.example) f.text(label(t.exampleSource === 'ai' ? 'Example (AI-added)' : 'Example', t.example));
    if (t.question) f.text(t.question, { bold: true, indent: 14, after: 3, keep: 30 });
    if (t.answer) f.text(t.answer, { indent: 14 });
    f.text(where.replace(/\n/g, '; '), { size: 8.5, color: MUTED, after: 14 });
  }
  return f.finish();
}

export function chatPdf(name: string, messages: NoteChatMessage[]): Buffer {
  if (!messages.length) throw new Error('There is no chat to download yet.');
  const f = new Flow(`${name} chat`);
  f.text(name, { size: 24, bold: true, after: 2 });
  f.text(`Questions and answers · ${day()}`, { color: MUTED, after: 14 });
  messages.forEach((m, i) => {
    if (m.who === 'user') {
      if (i) f.rule();
      f.text(m.text, { size: 12, bold: true, color: ACCENT, after: 7, keep: 40 });
      return;
    }
    for (const b of parseMarkdown(m.text)) {
      if (b.type === 'code') f.text(b.text, { mono: true, size: 9, indent: 12, after: 8 });
      else if ('items' in b) {
        b.items.forEach((it, n) => f.text(it, { indent: 18, after: 3 }, b.type === 'ol' ? `${(b.start || 1) + n}.` : '•'));
        f.gap(4);
      } else f.text(b.text, b.type === 'h' ? { bold: true, size: 11.5, keep: 30 } : { after: 7 });
    }
    const from = m.sources?.map((s) => `${s.term ? `${s.term}, ` : ''}${s.fileName}${s.page ? `, p. ${s.page}` : ''}`).join('; ');
    const note = m.basis === 'general' ? 'Not covered in your PDFs; from general knowledge.' : m.basis === 'mixed' ? 'Includes general knowledge beyond your PDFs.' : '';
    if (from || note) f.text([from && `Sources: ${from}.`, note].filter(Boolean).join(' '), { size: 8.5, color: MUTED, after: 12 });
  });
  return f.finish();
}
