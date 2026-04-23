import mammoth from 'mammoth';

export type DocxDoc = {
  kind: 'docx';
  file: File;
  html: string;
  fullText: string;
};

export async function parseDocx(file: File): Promise<DocxDoc> {
  const arrayBuffer = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer });
  const fullText = extractTextFromHtml(html);
  return { kind: 'docx', file, html, fullText };
}

export function extractTextFromHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstChild as HTMLElement | null;
  if (!root) return '';
  return linearizeDom(root).text;
}

export type TextSnippet = { node: Text; localStart: number; localEnd: number };
type RedactionRange = { start: number; end: number; id: string; category: string };
type WrapRedactionOptions = {
  replacementText?: string | ((originalText: string) => string);
};

type LinearSegment =
  | { kind: 'text'; node: Text; start: number; end: number }
  | { kind: 'separator'; start: number; end: number };

const BLOCK_BREAK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'CAPTION',
  'DIV',
  'DL',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'UL',
]);

const ROW_BREAK_TAGS = new Set(['TR']);
const CELL_BREAK_TAGS = new Set(['TD', 'TH']);

export function mapCharRangeToDom(
  root: HTMLElement,
  start: number,
  end: number,
): TextSnippet[] {
  const { segments } = linearizeDom(root);
  const out: TextSnippet[] = [];
  for (const segment of segments) {
    if (segment.end <= start) continue;
    if (segment.start >= end) break;
    if (segment.kind !== 'text') continue;
    out.push({
      node: segment.node,
      localStart: Math.max(0, start - segment.start),
      localEnd: Math.min(segment.end - segment.start, end - segment.start),
    });
  }
  return out;
}

export function wrapRedactions(
  root: HTMLElement,
  ranges: RedactionRange[],
  options?: WrapRedactionOptions,
): void {
  const sorted = ranges.slice().sort((a, b) => b.start - a.start);
  for (const r of sorted) {
    const snippets = mapCharRangeToDom(root, r.start, r.end);
    for (const s of snippets) {
      const value = s.node.nodeValue ?? '';
      const before = value.slice(0, s.localStart);
      const target = value.slice(s.localStart, s.localEnd);
      const after = value.slice(s.localEnd);
      const parent = s.node.parentNode;
      if (!parent) continue;
      const span = document.createElement('span');
      span.className = 'redacted';
      span.dataset.entityId = r.id;
      span.dataset.category = r.category;
      span.title = r.category;
      span.textContent =
        typeof options?.replacementText === 'function'
          ? options.replacementText(target)
          : options?.replacementText ?? target;
      const frag = document.createDocumentFragment();
      if (before) frag.appendChild(document.createTextNode(before));
      frag.appendChild(span);
      if (after) frag.appendChild(document.createTextNode(after));
      parent.replaceChild(frag, s.node);
    }
  }
}

export function buildRedactedHtml(
  html: string,
  ranges: RedactionRange[],
  options?: WrapRedactionOptions,
): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement | null;
  if (!root) return '';
  wrapRedactions(root, ranges, options);
  return root.innerHTML;
}

function linearizeDom(root: HTMLElement): { text: string; segments: LinearSegment[] } {
  const parts: string[] = [];
  const segments: LinearSegment[] = [];
  let offset = 0;

  const append = (text: string, node?: Text): void => {
    if (!text) return;
    const start = offset;
    offset += text.length;
    parts.push(text);
    if (node) segments.push({ kind: 'text', node, start, end: offset });
    else segments.push({ kind: 'separator', start, end: offset });
  };

  const appendSeparator = (separator: '\n' | '\t'): void => {
    if (offset === 0) return;
    const lastPart = parts[parts.length - 1] ?? '';
    const lastChar = lastPart[lastPart.length - 1] ?? '';
    if (!lastChar) return;
    if (separator === '\n' && lastChar === '\n') return;
    if (separator === '\t' && (lastChar === '\n' || lastChar === '\t')) return;
    append(separator);
  };

  const hasMeaningfulNextSibling = (node: Node | null): boolean => {
    let current = node;
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) {
        if ((current.nodeValue ?? '').trim().length > 0) return true;
      } else if (current.nodeType === Node.ELEMENT_NODE) {
        return true;
      }
      current = current.nextSibling;
    }
    return false;
  };

  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      append(node.nodeValue ?? '', node as Text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName;

    if (tag === 'BR') {
      appendSeparator('\n');
      return;
    }

    for (const child of Array.from(el.childNodes)) {
      visit(child);
    }

    if (CELL_BREAK_TAGS.has(tag) && hasMeaningfulNextSibling(el.nextSibling)) {
      appendSeparator('\t');
      return;
    }

    if ((ROW_BREAK_TAGS.has(tag) || BLOCK_BREAK_TAGS.has(tag)) && hasMeaningfulNextSibling(el.nextSibling)) {
      appendSeparator('\n');
    }
  };

  visit(root);
  return { text: parts.join(''), segments };
}
