import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { LoadedDoc } from '../lib/doc';
import type { Entity } from '../lib/redact';
import type { TextEditorSnapshot } from '../lib/text-doc';
import { tokensForRange, type PdfPage } from '../lib/parsers/pdf';
import { wrapRedactions } from '../lib/parsers/docx';
import LegalDraftEditor, { type LegalDraftEditorHandle } from './LegalDraftEditor';

export type DocumentViewHandle = {
  getExportElement: () => HTMLElement | null;
  getTextSnapshot: () => TextEditorSnapshot;
};

type Props = {
  doc: LoadedDoc;
  scannedText: string | null;
  entities: Entity[];
  scanning: boolean;
  onUnredact: (entityId: string) => void;
  onTextEdit: (snapshot: TextEditorSnapshot) => void;
};

const DocumentView = forwardRef<DocumentViewHandle, Props>(function DocumentView(
  { doc, scannedText, entities, scanning, onUnredact, onTextEdit },
  ref,
) {
  const docxRef = useRef<HTMLDivElement>(null);
  const docxPageRef = useRef<HTMLDivElement>(null);
  const draftEditorRef = useRef<LegalDraftEditorHandle>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    getExportElement: () => {
      if (doc.kind === 'text') return draftEditorRef.current?.getExportElement() ?? null;
      if (doc.kind === 'docx') return docxPageRef.current;
      return frameRef.current;
    },
    getTextSnapshot: () =>
      draftEditorRef.current?.getSnapshot() ?? {
        text: doc.kind === 'text' ? doc.fullText : '',
        html: doc.kind === 'text' ? doc.html : '',
        editorState: doc.kind === 'text' ? doc.editorState : null,
      },
  }));

  useEffect(() => {
    if (doc.kind !== 'docx' || !docxRef.current) return;
    docxRef.current.innerHTML = doc.html;
    if (entities.length > 0) {
      wrapRedactions(
        docxRef.current,
        entities.map(e => ({ start: e.start, end: e.end, id: e.id, category: e.category })),
      );
    }
  }, [doc, entities]);

  useEffect(() => {
    const root = docxRef.current;
    if (!root) return;
    function handler(e: MouseEvent) {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('.redacted');
      if (target?.dataset.entityId) onUnredact(target.dataset.entityId);
    }
    root.addEventListener('click', handler);
    return () => root.removeEventListener('click', handler);
  }, [onUnredact]);

  const frameClass =
    doc.kind === 'text'
      ? `w-full doc-scanner-container legal-text-container ${scanning ? 'scanning' : ''}`
      : `mx-auto max-w-4xl my-8 doc-scanner-container ${scanning ? 'scanning' : ''}`;

  return (
    <div ref={frameRef} className={frameClass}>
      <div className="scanner-grid" />
      <div className="scanner-line" />
      <div className="scanner-corners"><span /></div>
      {doc.kind === 'pdf' && (
        <div className="space-y-4">
          {doc.pages.map(page => (
            <PdfPageView
              key={page.pageNumber}
              page={page}
              entities={entities}
              onUnredact={onUnredact}
            />
          ))}
        </div>
      )}
      {doc.kind === 'docx' && (
        <div
          ref={docxPageRef}
          className="legal-print-sheet bg-white border border-neutral-200 shadow-[0_8px_30px_rgb(0,0,0,0.04)] px-14 py-16 min-h-[1000px]"
        >
          <div ref={docxRef} className="docx-body text-[15px] leading-relaxed text-neutral-800" />
        </div>
      )}
      {doc.kind === 'text' && (
        <div className="legal-draft-shell">
          <LegalDraftEditor
            ref={draftEditorRef}
            initialText={scannedText ?? doc.fullText}
            initialHtml={doc.html}
            initialEditorState={doc.editorState}
            entities={entities}
            disabled={scanning}
            onChange={onTextEdit}
            onUnredact={onUnredact}
          />
        </div>
      )}
    </div>
  );
});

export default DocumentView;

function PdfPageView({
  page,
  entities,
  onUnredact,
}: {
  page: PdfPage;
  entities: Entity[];
  onUnredact: (id: string) => void;
}) {
  const holderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = holderRef.current;
    if (!host) return;
    host.innerHTML = '';
    const c = page.canvas;
    c.style.width = '100%';
    c.style.height = 'auto';
    c.style.display = 'block';
    host.appendChild(c);
  }, [page]);

  return (
    <div className="bg-white border border-neutral-200 shadow-[0_4px_20px_rgb(0,0,0,0.05)] relative overflow-hidden">
      <div ref={holderRef} className="relative" style={{ aspectRatio: `${page.width} / ${page.height}` }} />
      <div className="absolute inset-0 pointer-events-none">
        {entities.flatMap(e =>
          tokensForRange(page, e.start, e.end).map((t, idx) => {
            const leftPct = (t.x / page.width) * 100;
            const topPct = (t.y / page.height) * 100;
            const widthPct = (t.width / page.width) * 100;
            const heightPct = (t.height / page.height) * 100;
            return (
              <button
                key={`${e.id}-${page.pageNumber}-${idx}`}
                type="button"
                onClick={() => onUnredact(e.id)}
                title={`${e.category} — click to un-redact`}
                className="redacted-overlay pointer-events-auto"
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
              />
            );
          }),
        )}
      </div>
    </div>
  );
}
