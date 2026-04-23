import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

export type PdfToken = {
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PdfPage = {
  pageNumber: number;
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  tokens: PdfToken[];
};

export type PdfDoc = {
  kind: 'pdf';
  file: File;
  fullText: string;
  pages: PdfPage[];
};

const RENDER_SCALE = 2;
const PUNCT_NO_LEADING_SPACE = new Set([',', '.', ';', ':', ')', ']', '}', '!', '?', '%']);
const PUNCT_NO_TRAILING_SPACE = new Set(['(', '[', '{', '/', '-', '#', '$', '@']);

function shouldStartNewLine(
  prevY: number | null,
  currY: number,
  prevHeight: number,
  currHeight: number,
  prevHadEol: boolean,
): boolean {
  if (prevHadEol) return true;
  if (prevY === null) return false;
  const lineHeight = Math.max(8, Math.min(prevHeight || currHeight, currHeight));
  return Math.abs(currY - prevY) > lineHeight * 0.75;
}

function shouldInsertSpace(
  gap: number,
  currHeight: number,
  prevChar: string | null,
  nextText: string,
): boolean {
  if (gap <= Math.max(1.5, currHeight * 0.14)) return false;
  const first = nextText[0] ?? '';
  if (PUNCT_NO_LEADING_SPACE.has(first)) return false;
  if (prevChar && PUNCT_NO_TRAILING_SPACE.has(prevChar)) return false;
  return true;
}

export async function parsePdf(file: File): Promise<PdfDoc> {
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
  const pdf = await loadingTask.promise;

  const pages: PdfPage[] = [];
  let fullText = '';

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: RENDER_SCALE });

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    try {
      await page.render({ canvasContext: ctx, viewport } as never).promise;
    } catch (err) {
      // Keep ingestion alive for detection/export even if page preview render fails.
      console.warn(`PDF page ${i} preview render failed; continuing with text extraction.`, err);
    }

    const unitViewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const tokens: PdfToken[] = [];
    const parts: string[] = [];
    let pageTextLength = 0;
    let prevY: number | null = null;
    let prevXEnd: number | null = null;
    let prevHeight = 12;
    let prevHadEol = false;
    let prevChar: string | null = null;

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = (item as { str: string }).str;
      if (!str) continue;

      const transform = (item as { transform: number[] }).transform;
      const itemWidth = (item as { width: number }).width;
      const itemHeight = (item as { height: number }).height;

      const pdfX = transform[4];
      const pdfY = transform[5];
      const x = pdfX;
      const h = Math.max(1, Math.abs(itemHeight || 12));
      const w = Math.max(1, Math.abs(itemWidth || 1));
      const y = unitViewport.height - pdfY - h;

      const nextLine = shouldStartNewLine(prevY, pdfY, prevHeight, h, prevHadEol);
      if (parts.length > 0) {
        let separator = '';
        if (nextLine) {
          separator = '\n';
        } else {
          const gap = prevXEnd === null ? 0 : pdfX - prevXEnd;
          if (shouldInsertSpace(gap, h, prevChar, str)) separator = ' ';
        }

        if (separator) {
          parts.push(separator);
          pageTextLength += separator.length;
          prevChar = separator[separator.length - 1] ?? prevChar;
        }
      }

      const start = fullText.length + pageTextLength;
      tokens.push({
        start,
        end: start + str.length,
        x,
        y,
        width: w,
        height: h,
      });
      parts.push(str);
      pageTextLength += str.length;
      prevChar = str[str.length - 1] ?? prevChar;
      prevY = pdfY;
      prevXEnd = pdfX + w;
      prevHeight = h;
      prevHadEol = Boolean((item as { hasEOL?: boolean }).hasEOL);
    }

    const pageText = parts.join('');
    fullText += pageText;
    if (i < pdf.numPages) fullText += '\n';

    pages.push({
      pageNumber: i,
      width: unitViewport.width,
      height: unitViewport.height,
      canvas,
      tokens,
    });
  }

  return { kind: 'pdf', file, fullText, pages };
}

export function tokensForRange(page: PdfPage, start: number, end: number): PdfToken[] {
  return page.tokens.filter(t => t.end > start && t.start < end);
}
