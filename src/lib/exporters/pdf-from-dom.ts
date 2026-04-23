import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

const EXPORT_TIMEOUT_MS = 30000;
const MODERN_COLOR_PATTERN = /\b(oklch|oklab|lab|lch|hwb|color-mix|color\()/i;
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

export async function exportRedactedPdfFromDom(sourceRoot: HTMLElement, _filename: string): Promise<Blob> {
  const sourceWidth = Math.max(1, Math.ceil(sourceRoot.getBoundingClientRect().width));
  const sourceHeight = Math.max(1200, sourceRoot.scrollHeight || sourceRoot.offsetHeight || 1200);

  await nextFrame();
  await waitForAssets(sourceRoot.ownerDocument, sourceRoot);

  const canvas = await withTimeout(
    html2canvas(sourceRoot, {
      scale: 3,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      foreignObjectRendering: false,
      width: sourceWidth,
      windowWidth: sourceWidth,
      windowHeight: sourceHeight,
      onclone: (clonedDocument, clonedRoot) => {
        clonedDocument.querySelectorAll('style,link[rel="stylesheet"],link[rel="preload"],link[rel="preconnect"]').forEach(node => {
          node.parentNode?.removeChild(node);
        });
        clonedDocument.documentElement.removeAttribute('class');
        clonedDocument.body.removeAttribute('class');
        clonedDocument.documentElement.style.background = '#ffffff';
        clonedDocument.documentElement.style.backgroundColor = '#ffffff';
        clonedDocument.body.style.background = '#ffffff';
        clonedDocument.body.style.backgroundColor = '#ffffff';
        clonedDocument.body.style.color = '#111827';

        if (clonedRoot instanceof HTMLElement) {
          inlineResolvedStyles(sourceRoot, clonedRoot);
          sanitizeExportClone(clonedRoot);
        }
      },
    }),
    EXPORT_TIMEOUT_MS,
    'Browser PDF export timed out before rendering completed.',
  );

  if (isCanvasLikelyBlank(canvas)) {
    throw new Error('Browser PDF export produced a blank page.');
  }

  return await rasterCanvasToPdf(trimCanvasBottom(canvas));
}

async function rasterCanvasToPdf(canvas: HTMLCanvasElement): Promise<Blob> {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
  const pageHeightPx = Math.max(1, Math.floor(canvas.width * (A4_HEIGHT_PT / A4_WIDTH_PT)));
  const slices = computeSlices(canvas, pageHeightPx);
  let pageIndex = 0;

  for (const slice of slices) {
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = slice.height;
    const ctx = sliceCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to create an export canvas context.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    ctx.drawImage(
      canvas,
      0,
      slice.startY,
      canvas.width,
      slice.height,
      0,
      0,
      canvas.width,
      slice.height,
    );

    const drawHeight = (slice.height / canvas.width) * A4_WIDTH_PT;
    if (pageIndex > 0) {
      pdf.addPage('a4', 'portrait');
    }

    pdf.addImage(sliceCanvas, 'PNG', 0, 0, A4_WIDTH_PT, drawHeight, undefined, 'FAST');
    pageIndex += 1;
  }

  return pdf.output('blob');
}

function computeSlices(canvas: HTMLCanvasElement, pageHeightPx: number): Array<{ startY: number; height: number }> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return [{ startY: 0, height: canvas.height }];
  }

  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const slices: Array<{ startY: number; height: number }> = [];
  const minSliceHeight = Math.max(1, Math.floor(pageHeightPx * 0.72));
  const searchRadius = Math.max(24, Math.floor(pageHeightPx * 0.08));

  let startY = 0;
  while (startY < canvas.height) {
    if (startY + pageHeightPx >= canvas.height) {
      slices.push({ startY, height: canvas.height - startY });
      break;
    }

    const idealBreak = startY + pageHeightPx;
    const searchStart = Math.max(startY + minSliceHeight, idealBreak - searchRadius);
    const searchEnd = Math.min(canvas.height - 1, idealBreak + searchRadius);
    const breakY = findWhitespaceBreak(data, canvas.width, searchStart, searchEnd, idealBreak);
    const nextStart = Math.max(startY + minSliceHeight, breakY);

    slices.push({ startY, height: nextStart - startY });
    startY = nextStart;
  }

  return slices;
}

function findWhitespaceBreak(
  data: Uint8ClampedArray,
  width: number,
  startY: number,
  endY: number,
  idealY: number,
): number {
  let bestY = idealY;
  let bestScore = Number.POSITIVE_INFINITY;
  const sampleStep = Math.max(1, Math.floor(width / 280));
  const distanceWeight = 0.08;

  for (let y = startY; y <= endY; y += 1) {
    let inkCount = 0;
    for (let x = 0; x < width; x += sampleStep) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r < 245 || g < 245 || b < 245) inkCount += 1;
    }

    const score = inkCount + Math.abs(y - idealY) * distanceWeight;
    if (score < bestScore) {
      bestScore = score;
      bestY = y;
    }
  }

  return bestY;
}

async function waitForAssets(doc: Document, root?: HTMLElement): Promise<void> {
  if ('fonts' in doc && doc.fonts) {
    try {
      await doc.fonts.ready;
    } catch {
      // Best-effort only.
    }
  }

  const images = root ? Array.from(root.querySelectorAll('img')) : Array.from(doc.images);
  await Promise.all(
    images.map(img => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>(resolve => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    }),
  );
}

async function nextFrame(): Promise<void> {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId = 0;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }
}

function sanitizeExportClone(root: HTMLElement): void {
  const allElements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];

  root.querySelectorAll(
    '.scanner-grid,.scanner-line,.scanner-corners,.legal-print-hide,.legal-draft-placeholder,.legal-draft-content-hidden,.redacted-overlay',
  ).forEach(node => {
    node.remove();
  });

  for (const node of allElements) {
    if (node.matches('.legal-print-sheet')) {
      node.style.border = 'none';
      node.style.borderWidth = '0';
      node.style.outline = 'none';
      node.style.boxShadow = 'none';
      node.style.margin = '0';
      node.style.minHeight = 'auto';
      node.style.height = 'auto';
      node.style.paddingBottom = '0';
      node.style.background = '#ffffff';
    }

    if (node.matches('.legal-draft-body,.legal-draft-redacted-preview,.docx-body')) {
      node.style.overflow = 'visible';
      node.style.height = 'auto';
      node.style.minHeight = 'auto';
      node.style.paddingBottom = '0';
    }

    if (node.matches('h1,h2,h3,h4,h5,h6,table,tr,img')) {
      node.style.breakInside = 'avoid';
      node.style.pageBreakInside = 'avoid';
    }

    if (node.matches('.redacted')) {
      node.removeAttribute('title');
      node.style.pointerEvents = 'none';
      node.style.cursor = 'default';
      node.style.userSelect = 'none';
      node.style.backgroundColor = '#000000';
      node.style.color = 'transparent';
      node.style.boxShadow = 'none';
      node.style.transform = 'none';
    }
  }

  sanitizeInlineColorFunctions(root);
}

function inlineResolvedStyles(sourceRoot: HTMLElement, targetRoot: HTMLElement): void {
  const sourceElements = [sourceRoot, ...Array.from(sourceRoot.querySelectorAll<HTMLElement>('*'))];
  const targetElements = [targetRoot, ...Array.from(targetRoot.querySelectorAll<HTMLElement>('*'))];
  const count = Math.min(sourceElements.length, targetElements.length);

  for (let i = 0; i < count; i += 1) {
    copyComputedStyle(sourceElements[i], targetElements[i]);
  }
}

function copyComputedStyle(source: HTMLElement, target: HTMLElement): void {
  const computed = getComputedStyle(source);
  target.style.cssText = '';

  for (const prop of Array.from(computed)) {
    if (prop.startsWith('--')) continue;
    if (prop === 'content') continue;
    target.style.setProperty(prop, computed.getPropertyValue(prop), computed.getPropertyPriority(prop));
  }
}

function sanitizeInlineColorFunctions(root: HTMLElement): void {
  const scratchHost = document.createElement('div');
  scratchHost.style.cssText = 'position: fixed; left: -99999px; top: 0; visibility: hidden;';
  document.body.appendChild(scratchHost);

  try {
    const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
    for (const el of elements) {
      const props = Array.from(el.style);
      for (const prop of props) {
        const value = el.style.getPropertyValue(prop);
        if (!value || !MODERN_COLOR_PATTERN.test(value)) continue;

        const resolved = resolveCssPropertyValue(prop, value, scratchHost);
        if (resolved) {
          el.style.setProperty(prop, resolved, el.style.getPropertyPriority(prop));
        } else {
          el.style.removeProperty(prop);
        }
      }
    }
  } finally {
    document.body.removeChild(scratchHost);
  }
}

function resolveCssPropertyValue(prop: string, value: string, scratchHost: HTMLElement): string | null {
  const probe = document.createElement('div');
  scratchHost.appendChild(probe);
  try {
    probe.style.setProperty(prop, value);
    const resolved = getComputedStyle(probe).getPropertyValue(prop).trim();
    if (!resolved || MODERN_COLOR_PATTERN.test(resolved)) return null;
    return resolved;
  } catch {
    return null;
  } finally {
    scratchHost.removeChild(probe);
  }
}

function isCanvasLikelyBlank(canvas: HTMLCanvasElement): boolean {
  if (canvas.width === 0 || canvas.height === 0) return true;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return true;

  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixelCount = canvas.width * canvas.height;
  const step = Math.max(1, Math.floor(pixelCount / 50000));

  let nonWhite = 0;
  for (let pixel = 0; pixel < pixelCount; pixel += step) {
    const i = pixel * 4;
    const a = data[i + 3];
    if (a === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (r < 245 || g < 245 || b < 245) {
      nonWhite += 1;
      if (nonWhite > 8) return false;
    }
  }

  return true;
}

function trimCanvasBottom(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const sampleStep = Math.max(1, Math.floor(canvas.width / 280));
  let lastInkRow = -1;

  for (let y = canvas.height - 1; y >= 0; y -= 1) {
    let rowHasInk = false;
    for (let x = 0; x < canvas.width; x += sampleStep) {
      const i = (y * canvas.width + x) * 4;
      const a = data[i + 3];
      if (a === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r < 245 || g < 245 || b < 245) {
        rowHasInk = true;
        break;
      }
    }

    if (rowHasInk) {
      lastInkRow = y;
      break;
    }
  }

  if (lastInkRow < 0 || lastInkRow >= canvas.height - 1) {
    return canvas;
  }

  const trimmedHeight = Math.max(1, Math.min(canvas.height, lastInkRow + 6));
  const trimmed = document.createElement('canvas');
  trimmed.width = canvas.width;
  trimmed.height = trimmedHeight;
  const trimmedCtx = trimmed.getContext('2d');
  if (!trimmedCtx) return canvas;

  trimmedCtx.fillStyle = '#ffffff';
  trimmedCtx.fillRect(0, 0, trimmed.width, trimmed.height);
  trimmedCtx.drawImage(canvas, 0, 0, canvas.width, trimmedHeight, 0, 0, canvas.width, trimmedHeight);
  return trimmed;
}
