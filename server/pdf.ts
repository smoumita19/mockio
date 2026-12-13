// Reads text from a PDF, page by page. Pages without usable text (scans,
// slides saved as pictures) are rendered and read with OCR, all on this machine.
import { createRequire } from 'node:module';
import path from 'node:path';
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { getDocument, OPS, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker, type Worker } from 'tesseract.js';

const require = createRequire(import.meta.url);
const PDFJS = path.dirname(require.resolve('pdfjs-dist/package.json'));
const OCR_DATA = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');

/** A page with less text than this, and a picture on it, is probably a scan or an image slide. */
const SPARSE_CHARS = 200;
/** Below this Tesseract confidence (0-100) the text is likely to contain mistakes. */
const MIN_CONFIDENCE = 65;
const OCR_LONG_SIDE = 2400;

export interface PageText {
  page: number;
  text: string;
  ocr?: boolean;
  unclear?: boolean;
}

const visible = (s: string) => s.replace(/\s/g, '').length;

/** Text layers with a broken font mapping come out as symbols, so OCR reads them better. */
function looksGarbled(s: string): boolean {
  const n = visible(s);
  if (n < 20) return false;
  const bad = (s.match(/[�-\u0000-\u0008\u000E-\u001F]/g) || []).length;
  return bad / n > 0.1;
}

function joinItems(items: any[]): string {
  let out = '';
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    out += it.str;
    if (it.hasEOL) out += '\n';
  }
  return out.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function hasImage(page: any): Promise<boolean> {
  const { fnArray } = await page.getOperatorList();
  const image = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat]);
  return fnArray.some((f: number) => image.has(f));
}

async function render(page: any): Promise<Canvas> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: OCR_LONG_SIDE / Math.max(base.width, base.height) });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as any, viewport, background: '#ffffff' }).promise;
  return canvas;
}

/** Share of clearly dark pixels, to tell an empty page from one OCR could not read. */
function inkShare(canvas: Canvas): number {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let dark = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4 * 16) {
    n++;
    if (data[i] + data[i + 1] + data[i + 2] < 420) dark++;
  }
  return n ? dark / n : 0;
}

export interface ReadOptions {
  onStart?: (pageCount: number) => void;
  onPage?: (p: PageText) => void;
  /** Checked between pages; return true to stop early. */
  stopped?: () => boolean;
}

export async function readPdf(data: Buffer, o: ReadOptions = {}): Promise<PageText[]> {
  const task = getDocument({
    data: new Uint8Array(data),
    cMapUrl: path.join(PDFJS, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(PDFJS, 'standard_fonts') + path.sep,
    wasmUrl: path.join(PDFJS, 'wasm') + path.sep,
    verbosity: VerbosityLevel.ERRORS,
  });
  let ocr: Worker | undefined;
  const pages: PageText[] = [];
  try {
    let pdf;
    try {
      pdf = await task.promise;
    } catch (e: any) {
      if (e?.name === 'PasswordException') throw new Error('This PDF is password-protected. Save a copy without a password and upload that.');
      throw new Error('This file could not be opened as a PDF. It may be damaged.');
    }
    o.onStart?.(pdf.numPages);
    for (let n = 1; n <= pdf.numPages; n++) {
      if (o.stopped?.()) break;
      const out: PageText = { page: n, text: '' };
      try {
        const page = await pdf.getPage(n);
        out.text = joinItems((await page.getTextContent()).items);
        const garbled = looksGarbled(out.text);
        if (garbled || (visible(out.text) < SPARSE_CHARS && (visible(out.text) === 0 || (await hasImage(page))))) {
          const canvas = await render(page);
          ocr ||= await createWorker('eng', 1, { langPath: OCR_DATA, cacheMethod: 'none', gzip: true, errorHandler: (e) => console.warn('[ocr]', e) });
          const { data: r } = await ocr.recognize(canvas.toBuffer('image/png'));
          const text = r.text.trim();
          if (garbled || visible(text) > visible(out.text)) {
            out.text = text;
            if (text) out.ocr = true;
            if (visible(text) >= 10 ? r.confidence < MIN_CONFIDENCE : inkShare(canvas) > 0.005) out.unclear = true;
          } else if (!visible(out.text) && inkShare(canvas) > 0.005) out.unclear = true;
        }
        page.cleanup();
      } catch (e: any) {
        console.warn(`[pdf] page ${n}:`, e?.message || e);
        if (!out.text) out.unclear = true;
      }
      pages.push(out);
      o.onPage?.(out);
    }
    return pages;
  } finally {
    await ocr?.terminate();
    await task.destroy();
  }
}
