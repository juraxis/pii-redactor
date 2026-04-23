import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { TokenClassificationPipeline } from '@huggingface/transformers';
import { ArrowLeft } from 'lucide-react';
import Sidebar from './Sidebar';
import Uploader from './Uploader';
import DocumentView, { type DocumentViewHandle } from './DocumentView';
import { loadPrivacyFilter, type LoadEvent } from '../lib/model';
import { filterEntities, runInference, type Category, type Entity } from '../lib/redact';
import { parsePdf } from '../lib/parsers/pdf';
import { parseDocx } from '../lib/parsers/docx';
import { exportRedactedPdfFromPdf, downloadBlob } from '../lib/exporters/pdf-from-pdf';
import { exportRedactedPdfFromDom } from '../lib/exporters/pdf-from-dom';
import type { LoadedDoc } from '../lib/doc';
import { docDisplayName } from '../lib/doc';
import { applyTextRedactions, plainTextToHtml, type TextEditorSnapshot } from '../lib/text-doc';

const CONFIDENCE_THRESHOLD = 0.2;

export type FileLine = {
  name: string;
  loaded: number;
  total: number;
  progress: number;
  status: 'pending' | 'downloading' | 'done';
};

export type LoaderPhase = 'idle' | 'detecting' | 'downloading' | 'compiling' | 'ready' | 'error';

type State = {
  phase: LoaderPhase;
  device: 'webgpu' | 'wasm' | null;
  files: FileLine[];
  loaderError: string | null;

  doc: LoadedDoc | null;
  docError: string | null;

  entities: Entity[];
  scannedText: string | null;
  disabledCategories: Set<Category>;
  unredactedIds: Set<string>;

  isScanning: boolean;
  isRedacted: boolean;
  isExporting: boolean;
};

type Action =
  | { type: 'loader-event'; event: LoadEvent }
  | { type: 'loader-start' }
  | { type: 'doc-loaded'; doc: LoadedDoc }
  | { type: 'doc-error'; message: string }
  | { type: 'doc-clear' }
  | { type: 'scan-start' }
  | { type: 'scan-done'; entities: Entity[]; text: string }
  | { type: 'scan-fail'; message: string }
  | { type: 'toggle-category'; category: Category }
  | { type: 'unredact'; id: string }
  | { type: 'reset' }
  | { type: 'export-start' }
  | { type: 'export-done' }
  | { type: 'text-edit'; snapshot: TextEditorSnapshot };

const initial: State = {
  phase: 'idle',
  device: null,
  files: [],
  loaderError: null,
  doc: null,
  docError: null,
  entities: [],
  scannedText: null,
  disabledCategories: new Set(),
  unredactedIds: new Set(),
  isScanning: false,
  isRedacted: false,
  isExporting: false,
};

function upsertFile(files: FileLine[], patch: Partial<FileLine> & { name: string }): FileLine[] {
  const idx = files.findIndex(f => f.name === patch.name);
  if (idx === -1) {
    const next: FileLine = {
      name: patch.name,
      loaded: patch.loaded ?? 0,
      total: patch.total ?? 0,
      progress: patch.progress ?? 0,
      status: patch.status ?? 'pending',
    };
    return [...files, next];
  }
  const copy = files.slice();
  copy[idx] = { ...copy[idx], ...patch };
  return copy;
}

function reducer(state: State, a: Action): State {
  switch (a.type) {
    case 'loader-start':
      return { ...state, phase: 'detecting', files: [], loaderError: null };
    case 'loader-event': {
      const e = a.event;
      switch (e.kind) {
        case 'detecting':
          return { ...state, phase: 'detecting' };
        case 'device':
          return { ...state, device: e.device };
        case 'file-initiate':
          return {
            ...state,
            phase: 'downloading',
            files: upsertFile(state.files, { name: e.file, status: 'pending' }),
          };
        case 'file-progress':
          return {
            ...state,
            phase: 'downloading',
            files: upsertFile(state.files, {
              name: e.file,
              loaded: e.loaded,
              total: e.total,
              progress: e.progress,
              status: e.progress >= 100 ? 'done' : 'downloading',
            }),
          };
        case 'file-done':
          return {
            ...state,
            files: upsertFile(state.files, { name: e.file, status: 'done', progress: 100 }),
          };
        case 'compiling':
          return { ...state, phase: 'compiling' };
        case 'ready':
          return { ...state, phase: 'ready', device: e.device };
        case 'error':
          return { ...state, phase: 'error', loaderError: e.message };
      }
      return state;
    }
    case 'doc-loaded':
      return {
        ...state,
        doc: a.doc,
        docError: null,
        entities: [],
        scannedText: null,
        isRedacted: false,
        unredactedIds: new Set(),
      };
    case 'doc-error':
      return { ...state, docError: a.message };
    case 'doc-clear':
      return { ...state, doc: null, entities: [], scannedText: null, isRedacted: false, unredactedIds: new Set() };
    case 'scan-start':
      return { ...state, isScanning: true, isRedacted: false, entities: [], scannedText: null, unredactedIds: new Set() };
    case 'scan-done':
      return { ...state, isScanning: false, isRedacted: true, entities: a.entities, scannedText: a.text };
    case 'scan-fail':
      return { ...state, isScanning: false, docError: a.message };
    case 'toggle-category': {
      const next = new Set(state.disabledCategories);
      if (next.has(a.category)) next.delete(a.category);
      else next.add(a.category);
      return { ...state, disabledCategories: next };
    }
    case 'unredact': {
      const next = new Set(state.unredactedIds);
      next.add(a.id);
      return { ...state, unredactedIds: next };
    }
    case 'reset':
      return {
        ...state,
        entities: [],
        scannedText: null,
        isRedacted: false,
        disabledCategories: new Set(),
        unredactedIds: new Set(),
        docError: null,
      };
    case 'export-start':
      return { ...state, isExporting: true };
    case 'export-done':
      return { ...state, isExporting: false };
    case 'text-edit':
      if (!state.doc || state.doc.kind !== 'text') return state;
      return {
        ...state,
        doc: {
          ...state.doc,
          fullText: a.snapshot.text,
          html: a.snapshot.html,
          editorState: a.snapshot.editorState,
        },
      };
  }
}

export default function Redactor() {
  const [state, dispatch] = useReducer(reducer, initial);
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied'>('idle');
  const pipelineRef = useRef<TokenClassificationPipeline | null>(null);
  const loadingRef = useRef(false);
  const docViewRef = useRef<DocumentViewHandle | null>(null);
  const copyResetRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const handleTextEdit = useCallback((snapshot: TextEditorSnapshot) => {
    dispatch({ type: 'text-edit', snapshot });
  }, []);

  const handleUnredact = useCallback((id: string) => {
    dispatch({ type: 'unredact', id });
  }, []);

  const handleLoadModel = useCallback(async () => {
    if (loadingRef.current || pipelineRef.current) return;
    loadingRef.current = true;
    dispatch({ type: 'loader-start' });
    try {
      const { pipeline } = await loadPrivacyFilter(e => dispatch({ type: 'loader-event', event: e }));
      pipelineRef.current = pipeline;
    } catch (err) {
      console.error(err);
      dispatch({
        type: 'loader-event',
        event: { kind: 'error', message: err instanceof Error ? err.message : 'Failed to load the on-device model.' },
      });
      loadingRef.current = false;
    }
  }, []);

  const modelReady = state.phase === 'ready';

  const filtered = useMemo(
    () =>
      filterEntities(state.entities, {
        threshold: CONFIDENCE_THRESHOLD,
        disabled: state.disabledCategories,
        unredacted: state.unredactedIds,
      }),
    [state.entities, state.disabledCategories, state.unredactedIds],
  );

  const handleFile = useCallback(async (file: File) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    try {
      const doc = isPdf ? await parsePdf(file) : await parseDocx(file);
      dispatch({ type: 'doc-loaded', doc });
    } catch (err) {
      console.error(err);
      dispatch({
        type: 'doc-error',
        message: err instanceof Error ? err.message : 'Failed to parse document.',
      });
    }
  }, []);

  const handlePasteText = useCallback((text: string) => {
    dispatch({
      type: 'doc-loaded',
      doc: { kind: 'text', file: null, fullText: text, html: plainTextToHtml(text), editorState: null },
    });
  }, []);

  const handleRedact = useCallback(async () => {
    if (!pipelineRef.current || !state.doc) return;
    const textSnapshot = state.doc.kind === 'text' ? docViewRef.current?.getTextSnapshot() : null;
    const text = textSnapshot?.text ?? state.doc.fullText;

    if (state.doc.kind === 'text' && textSnapshot) {
      dispatch({ type: 'text-edit', snapshot: textSnapshot });
    }

    dispatch({ type: 'scan-start' });
    try {
      const entities = await runInference(pipelineRef.current, text);
      dispatch({ type: 'scan-done', entities, text });
    } catch (err) {
      console.error(err);
      dispatch({
        type: 'scan-fail',
        message: err instanceof Error ? err.message : 'Redaction failed.',
      });
    }
  }, [state.doc]);

  const handleExport = useCallback(async () => {
    if (!state.doc) return;
    dispatch({ type: 'export-start' });
    try {
      const baseName = state.doc.kind === 'text' ? 'legal-draft' : state.doc.file.name.replace(/\.(pdf|docx)$/i, '');
      const outName = `${baseName}.redacted.pdf`;
      if (state.doc.kind === 'pdf') {
        const blob = await exportRedactedPdfFromPdf(state.doc, filtered);
        downloadBlob(blob, outName);
      } else {
        const exportRoot = docViewRef.current?.getExportElement();
        if (!exportRoot) {
          throw new Error('Unable to prepare the current document for PDF export.');
        }
        const blob = await exportRedactedPdfFromDom(exportRoot, outName);
        downloadBlob(blob, outName);
      }
    } catch (err) {
      console.error(err);
      dispatch({ type: 'scan-fail', message: err instanceof Error ? err.message : 'Export failed.' });
    } finally {
      dispatch({ type: 'export-done' });
    }
  }, [state.doc, state.scannedText, filtered]);

  const handleCopyRedactedText = useCallback(async () => {
    if (!state.doc || !navigator.clipboard) {
      dispatch({ type: 'scan-fail', message: 'Clipboard is not available in this browser.' });
      return;
    }

    setCopyState('copying');
    try {
      const textSnapshot = state.doc.kind === 'text' ? docViewRef.current?.getTextSnapshot() : null;
      const sourceText = textSnapshot?.text ?? state.doc.fullText;
      const redactedText = applyTextRedactions(sourceText, filtered);
      await navigator.clipboard.writeText(redactedText);
      setCopyState('copied');
      if (copyResetRef.current) window.clearTimeout(copyResetRef.current);
      copyResetRef.current = window.setTimeout(() => setCopyState('idle'), 1800);
    } catch (err) {
      console.error(err);
      setCopyState('idle');
      dispatch({
        type: 'scan-fail',
        message: err instanceof Error ? err.message : 'Copy failed.',
      });
    }
  }, [state.doc, filtered]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        if (modelReady && state.doc && !state.isScanning) handleRedact();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modelReady, state.doc, state.isScanning, handleRedact]);

  useEffect(() => {
    return () => {
      if (copyResetRef.current) window.clearTimeout(copyResetRef.current);
    };
  }, []);

  useEffect(() => {
    if (!state.doc || typeof window === 'undefined') return;
    if (window.innerWidth > 1080) return;

    const timeoutId = window.setTimeout(() => {
      canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);

    return () => window.clearTimeout(timeoutId);
  }, [state.doc]);

  const canRedact = modelReady && !!state.doc && !state.isScanning;
  const canExport = state.isRedacted && !state.isScanning && !state.isExporting;
  const canCopy = state.isRedacted && !!state.doc && copyState !== 'copying';

  return (
    <div className={`legal-app ${state.doc ? 'has-doc' : 'is-intake'}`}>
      <Sidebar
        phase={state.phase}
        device={state.device}
        files={state.files}
        loaderError={state.loaderError}
        modelReady={modelReady}
        docName={docDisplayName(state.doc)}
        hasDoc={!!state.doc}
        isScanning={state.isScanning}
        isRedacted={state.isRedacted}
        isExporting={state.isExporting}
        canRedact={canRedact}
        canExport={canExport}
        canCopy={canCopy}
        copyState={copyState}
        disabledCategories={state.disabledCategories}
        onToggleCategory={c => dispatch({ type: 'toggle-category', category: c })}
        entities={state.entities}
        filtered={filtered}
        onLoadModel={handleLoadModel}
        onRedact={handleRedact}
        onReset={() => dispatch({ type: 'reset' })}
        onExport={handleExport}
        onCopyRedactedText={handleCopyRedactedText}
        onChangeDocument={() => dispatch({ type: 'doc-clear' })}
        className="legal-sidebar"
      />

      <section className="legal-main">
        <header className="legal-main-toolbar">
          {state.doc ? (
            <>
              <button
                type="button"
                onClick={() => dispatch({ type: 'doc-clear' })}
                className="inline-flex items-center gap-1.5 text-sm text-neutral-700 hover:text-neutral-900"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Intake
              </button>
              <span className="text-neutral-300">|</span>
              <span className="text-sm text-neutral-700 truncate" title={docDisplayName(state.doc)}>
                {docDisplayName(state.doc)}
              </span>
            </>
          ) : (
            <span className="text-sm text-neutral-600">Add a PDF or DOCX, or open Draft Editor to begin.</span>
          )}
        </header>

        <div ref={canvasRef} className="legal-canvas">
          {state.doc ? (
            <DocumentView
              ref={docViewRef}
              doc={state.doc}
              scannedText={state.scannedText}
              entities={filtered}
              scanning={state.isScanning}
              onUnredact={handleUnredact}
              onTextEdit={handleTextEdit}
            />
          ) : (
            <Uploader onFile={handleFile} onPasteText={handlePasteText} />
          )}
          {state.docError && (
            <div className="legal-print-hide absolute bottom-6 left-1/2 -translate-x-1/2 bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg shadow-sm text-sm max-w-md">
              {state.docError}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
