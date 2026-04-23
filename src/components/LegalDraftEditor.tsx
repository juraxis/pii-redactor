import { $generateHtmlFromNodes } from '@lexical/html';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $patchStyleText, $setBlocksType } from '@lexical/selection';
import { ListItemNode, ListNode, INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND, REMOVE_LIST_COMMAND } from '@lexical/list';
import { $createHeadingNode, HeadingNode, QuoteNode } from '@lexical/rich-text';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalEditor,
  type SerializedEditorState,
} from 'lexical';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDownIcon,
  Italic,
  List,
  ListOrdered,
  Minus,
  Plus,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';
import { buildRedactedHtml, extractTextFromHtml } from '../lib/parsers/docx';
import type { Entity } from '../lib/redact';
import { plainTextToHtml, REDACTION_PLACEHOLDER, type TextEditorSnapshot } from '../lib/text-doc';

type Props = {
  initialText: string;
  initialHtml?: string;
  initialEditorState?: SerializedEditorState | null;
  disabled?: boolean;
  entities: Entity[];
  onChange: (snapshot: TextEditorSnapshot) => void;
  onUnredact: (id: string) => void;
};

export type LegalDraftEditorHandle = {
  getSnapshot: () => TextEditorSnapshot;
  getExportElement: () => HTMLElement | null;
};

const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 48;
const DEFAULT_FONT_SIZE = 16;
const DEFAULT_FONT_FAMILY = 'Arial';

export default forwardRef<LegalDraftEditorHandle, Props>(function LegalDraftEditor(
  { initialText, initialHtml, initialEditorState, disabled, entities, onChange, onUnredact },
  ref,
) {
  const initialTextRef = useRef(initialText);
  const initialEditorStateRef = useRef(initialEditorState);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<TextEditorSnapshot>(() => ({
    text: initialText,
    html: initialHtml || plainTextToHtml(initialText),
    editorState: initialEditorState ?? null,
  }));
  const latestRef = useRef(snapshot);

  const isReviewing = entities.length > 0;
  const editorDisabled = !!disabled || isReviewing;

  const initialConfig = useMemo(
    () => ({
      namespace: 'legal-draft-editor',
      editable: true,
      onError: (error: Error) => {
        throw error;
      },
      nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode],
      editorState: initialEditorStateRef.current
        ? JSON.stringify(initialEditorStateRef.current)
        : (editor: LexicalEditor) => {
            const root = $getRoot();
            root.clear();
            if (initialTextRef.current.trim().length > 0) {
              const paragraph = $createParagraphNode();
              paragraph.append($createTextNode(initialTextRef.current));
              root.append(paragraph);
            }
          },
    }),
    [],
  );

  const handleSnapshot = useCallback(
    (next: TextEditorSnapshot) => {
      latestRef.current = next;
      setSnapshot(next);
      onChange(next);
    },
    [onChange],
  );

  useImperativeHandle(
    ref,
    () => ({
      getSnapshot: () => latestRef.current,
      getExportElement: () => bodyRef.current,
    }),
    [],
  );

  const redactedHtml = useMemo(() => {
    if (!isReviewing) return null;
    return buildRedactedHtml(
      snapshot.html || plainTextToHtml(snapshot.text),
      entities.map(entity => ({
        start: entity.start,
        end: entity.end,
        id: entity.id,
        category: entity.category,
      })),
      { replacementText: REDACTION_PLACEHOLDER },
    );
  }, [entities, isReviewing, snapshot.html, snapshot.text]);

  const handleRedactedClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('.redacted');
      if (target?.dataset.entityId) onUnredact(target.dataset.entityId);
    },
    [onUnredact],
  );

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div ref={boardRef} className={`legal-draft-board ${isReviewing ? 'is-reviewing' : ''}`}>
        <EditorToolbar disabled={editorDisabled} />
        <EditableSyncPlugin disabled={editorDisabled} />
        <SnapshotPlugin onSnapshot={handleSnapshot} />
        <div ref={bodyRef} className="legal-draft-body">
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                className={`legal-draft-content${isReviewing ? ' legal-draft-content-hidden' : ''}`}
              />
            }
            placeholder={<div className="legal-draft-placeholder">Start drafting or paste legal text...</div>}
            ErrorBoundary={LexicalErrorBoundary}
          />
          {redactedHtml && (
            <div
              className="legal-draft-redacted-preview"
              onClick={handleRedactedClick}
              dangerouslySetInnerHTML={{ __html: redactedHtml }}
            />
          )}
        </div>
        <HistoryPlugin />
      </div>
    </LexicalComposer>
  );
});

function EditorToolbar({ disabled }: { disabled: boolean }) {
  const [editor] = useLexicalComposerContext();
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [fontFamily, setFontFamily] = useState(DEFAULT_FONT_FAMILY);
  const [blockType, setBlockType] = useState('paragraph');

  function applyFontSize(next: number) {
    const clamped = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, next));
    setFontSize(clamped);
    applyTextStyle(editor, { 'font-size': `${clamped}px` });
  }

  function applyFontFamily(next: string) {
    setFontFamily(next);
    applyTextStyle(editor, { 'font-family': next });
  }

  function applyBlockType(next: string) {
    setBlockType(next);
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      if (next === 'paragraph') {
        $setBlocksType(selection, () => $createParagraphNode());
        return;
      }
      if (next === 'h1' || next === 'h2') {
        $setBlocksType(selection, () => $createHeadingNode(next as 'h1' | 'h2'));
      }
    });
  }

  return (
    <div className="legal-draft-toolbar">
      <div className="legal-draft-toolbar-group">
        <ToolbarIconButton
          disabled={disabled}
          label="Undo"
          onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
          icon={<Undo2 className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Redo"
          onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
          icon={<Redo2 className="size-4" />}
        />
      </div>

      <div className="legal-draft-toolbar-group">
        <ToolbarSelect
          value={blockType}
          disabled={disabled}
          onChange={applyBlockType}
          options={[
            { value: 'paragraph', label: 'Paragraph' },
            { value: 'h1', label: 'Heading 1' },
            { value: 'h2', label: 'Heading 2' },
          ]}
          className="min-w-[136px]"
        />
      </div>

      <div className="legal-draft-toolbar-group">
        <ToolbarSelect
          value={fontFamily}
          disabled={disabled}
          onChange={applyFontFamily}
          options={[
            { value: 'Arial', label: 'Arial' },
            { value: 'Times New Roman', label: 'Times New Roman' },
            { value: 'Georgia', label: 'Georgia' },
            { value: 'Calibri', label: 'Calibri' },
          ]}
          className="min-w-[132px]"
        />
      </div>

      <div className="legal-draft-toolbar-group">
        <ToolbarIconButton
          disabled={disabled || fontSize <= MIN_FONT_SIZE}
          label="Decrease font size"
          onClick={() => applyFontSize(fontSize - 1)}
          icon={<Minus className="size-4" />}
        />
        <span className="legal-draft-font-size">{fontSize}</span>
        <ToolbarIconButton
          disabled={disabled || fontSize >= MAX_FONT_SIZE}
          label="Increase font size"
          onClick={() => applyFontSize(fontSize + 1)}
          icon={<Plus className="size-4" />}
        />
      </div>

      <div className="legal-draft-toolbar-group">
        <ToolbarIconButton
          disabled={disabled}
          label="Bold"
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold')}
          icon={<Bold className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Italic"
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic')}
          icon={<Italic className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Underline"
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'underline')}
          icon={<Underline className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Strikethrough"
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'strikethrough')}
          icon={<Strikethrough className="size-4" />}
        />
      </div>

      <div className="legal-draft-toolbar-group">
        <ToolbarIconButton
          disabled={disabled}
          label="Bulleted list"
          onClick={() => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined)}
          icon={<List className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Numbered list"
          onClick={() => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined)}
          icon={<ListOrdered className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Paragraph"
          onClick={() => editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)}
          icon={<Minus className="size-4" />}
        />
      </div>

      <div className="legal-draft-toolbar-group">
        <ToolbarIconButton
          disabled={disabled}
          label="Align left"
          onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'left')}
          icon={<AlignLeft className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Align center"
          onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'center')}
          icon={<AlignCenter className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Align right"
          onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'right')}
          icon={<AlignRight className="size-4" />}
        />
        <ToolbarIconButton
          disabled={disabled}
          label="Justify"
          onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'justify')}
          icon={<AlignJustify className="size-4" />}
        />
      </div>
    </div>
  );
}

function EditableSyncPlugin({ disabled }: { disabled: boolean }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  return null;
}

function SnapshotPlugin({ onSnapshot }: { onSnapshot: (snapshot: TextEditorSnapshot) => void }) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    onSnapshot(readEditorSnapshot(editor, editor.getEditorState()));
  }, [editor, onSnapshot]);

  return (
    <OnChangePlugin
      onChange={(editorState, activeEditor) => {
        onSnapshot(readEditorSnapshot(activeEditor, editorState));
      }}
    />
  );
}

function ToolbarIconButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--legal-radius)] border border-neutral-200 bg-white text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
      onMouseDown={event => event.preventDefault()}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

function ToolbarSelect({
  value,
  disabled,
  onChange,
  options,
  className,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  className?: string;
}) {
  return (
    <label className={`relative inline-flex ${className ?? ''}`}>
      <select
        value={value}
        disabled={disabled}
        className="h-8 w-full appearance-none rounded-[var(--legal-radius)] border border-neutral-200 bg-white py-1 pl-3 pr-8 text-sm text-neutral-700 outline-none transition-colors hover:border-neutral-300 focus:border-neutral-400 disabled:cursor-not-allowed disabled:opacity-50"
        onMouseDown={event => event.preventDefault()}
        onChange={event => onChange(event.target.value)}
      >
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
    </label>
  );
}

function applyTextStyle(editor: LexicalEditor, patch: Record<string, string>) {
  editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    $patchStyleText(selection, patch);
  });
}

function readEditorSnapshot(
  editor: LexicalEditor,
  editorState: ReturnType<LexicalEditor['getEditorState']>,
): TextEditorSnapshot {
  const serialized = editorState.toJSON();
  let plainText = '';
  let html = '';

  editorState.read(() => {
    plainText = $getRoot().getTextContent();
    html = $generateHtmlFromNodes(editor);
  });

  const normalizedHtml = html || plainTextToHtml(plainText);
  const text = extractTextFromHtml(normalizedHtml) || plainText;

  return {
    text,
    html: normalizedHtml,
    editorState: serialized,
  };
}
