import { useRef, useState, type DragEvent } from 'react';
import { FileUp, FileText, Lock } from 'lucide-react';

type Props = {
  onFile: (file: File) => void;
  onPasteText: (text: string) => void;
  disabled?: boolean;
};

const ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export default function Uploader({ onFile, onPasteText, disabled }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [hovering, setHovering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const f = files[0];
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
    const isDocx =
      f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      f.name.toLowerCase().endsWith('.docx');
    if (!isPdf && !isDocx) {
      setError(`Unsupported file: ${f.name}. Use PDF or DOCX.`);
      return;
    }
    setError(null);
    onFile(f);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setHovering(false);
    if (disabled) return;
    handleFiles(e.dataTransfer.files);
  }

  return (
    <div
      onDragOver={e => {
        e.preventDefault();
        if (!disabled) setHovering(true);
      }}
      onDragLeave={() => setHovering(false)}
      onDrop={onDrop}
      className={`relative h-full w-full flex items-center justify-center transition-colors
        ${hovering ? 'bg-blue-50/60' : 'bg-transparent'}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={e => handleFiles(e.target.files)}
      />
      <div
        className={`max-w-md w-full text-center p-10 rounded-2xl border-2 border-dashed transition-all flex flex-col items-center
          ${hovering ? 'border-blue-400 bg-white shadow-lg' : 'border-neutral-300 bg-white/70'}`}
      >
        <div className="w-12 h-12 rounded-full bg-neutral-900 text-white flex items-center justify-center mb-4">
          <FileUp className="w-5 h-5" />
        </div>
        <h3 className="font-semibold text-neutral-900 text-lg">Drop a PDF or DOCX</h3>
        <p className="text-sm text-neutral-500 mt-1">
          Files are processed entirely in your browser.
        </p>
        <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-emerald-700">
          <Lock className="w-3 h-3" />
          Nothing is uploaded.
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          className="mt-6 px-4 py-2 rounded-lg bg-neutral-900 text-white text-sm font-medium hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Choose file
        </button>

        <div className="w-full mt-5 flex items-center gap-2 text-xs text-neutral-400">
          <span className="h-px bg-neutral-200 flex-1" />
          or
          <span className="h-px bg-neutral-200 flex-1" />
        </div>

        <button
          type="button"
          onClick={() => onPasteText('')}
          disabled={disabled}
          className="mt-4 inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-neutral-900 disabled:opacity-50"
        >
          <FileText className="w-3.5 h-3.5" />
          Open Draft Editor
        </button>

        {error && <p className="mt-4 text-xs text-red-600">{error}</p>}
      </div>
    </div>
  );
}
