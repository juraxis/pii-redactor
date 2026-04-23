import { PDFDocument } from 'pdf-lib';
import type { PdfDoc } from '../parsers/pdf';
import type { Entity } from '../redact';
import { tokensForRange } from '../parsers/pdf';

const RENDER_SCALE = 2;
const REDACTION_PAD_X = 1;
const REDACTION_PAD_Y = 2;

export async function exportRedactedPdfFromPdf(doc: PdfDoc, entities: Entity[]): Promise<Blob> {
  return exportRasterizedPdf(doc, entities);
}

async function exportRasterizedPdf(doc: PdfDoc, entities: Entity[]): Promise<Blob> {
  const outPdf = await PDFDocument.create();

  for (const page of doc.pages) {
    const canvas = document.createElement('canvas');
    canvas.width = page.canvas.width;
    canvas.height = page.canvas.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(page.canvas, 0, 0);

    ctx.fillStyle = '#000';
    for (const e of entities) {
      const pageTokens = tokensForRange(page, e.start, e.end);
      for (const t of pageTokens) {
        const x = (t.x - REDACTION_PAD_X) * RENDER_SCALE;
        const y = (t.y - REDACTION_PAD_Y) * RENDER_SCALE;
        const w = (t.width + REDACTION_PAD_X * 2) * RENDER_SCALE;
        const h = (t.height + REDACTION_PAD_Y * 2) * RENDER_SCALE;
        ctx.fillRect(x, y, w, h);
      }
    }

    const pngBytes = await canvasToPngBytes(canvas);
    const image = await outPdf.embedPng(pngBytes);
    const outPage = outPdf.addPage([page.width, page.height]);
    outPage.drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
  }

  const bytes = await outPdf.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async blob => {
      if (!blob) return reject(new Error('Canvas export failed'));
      const buf = await blob.arrayBuffer();
      resolve(new Uint8Array(buf));
    }, 'image/png');
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
