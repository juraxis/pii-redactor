import type { SerializedEditorState } from 'lexical';

export const REDACTION_PLACEHOLDER = '[REDACTED]';

export type TextEditorSnapshot = {
  text: string;
  html: string;
  editorState: SerializedEditorState | null;
};

export function applyTextRedactions(
  text: string,
  entities: Array<{ start: number; end: number }>,
): string {
  if (entities.length === 0) return text;

  const sorted = entities.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  const parts: string[] = [];
  let cursor = 0;

  for (const entity of sorted) {
    if (entity.start < cursor) continue;
    const start = Math.max(0, Math.min(entity.start, text.length));
    const end = Math.max(start, Math.min(entity.end, text.length));
    parts.push(text.slice(cursor, start));
    parts.push(REDACTION_PLACEHOLDER);
    cursor = end;
  }

  parts.push(text.slice(cursor));
  return parts.join('');
}

export function plainTextToHtml(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const paragraphs = normalized.split('\n\n');

  return paragraphs
    .map(paragraph => {
      const html = escapeHtml(paragraph).replace(/\n/g, '<br/>');
      return `<p>${html || '<br/>'}</p>`;
    })
    .join('');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
