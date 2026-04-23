import type { SerializedEditorState } from 'lexical';
import type { PdfDoc } from './parsers/pdf';
import type { DocxDoc } from './parsers/docx';

export type TextDoc = {
  kind: 'text';
  file: null;
  fullText: string;
  html: string;
  editorState: SerializedEditorState | null;
};

export type LoadedDoc = PdfDoc | DocxDoc | TextDoc;

export function docDisplayName(doc: LoadedDoc | null): string {
  if (!doc) return '';
  if (doc.kind === 'text') return 'Draft Editor';
  return doc.file.name;
}
