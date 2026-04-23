import { AlertCircle, CheckCircle2, Download } from 'lucide-react';
import type { FileLine, LoaderPhase } from './Redactor';
import { Button } from './ui/button';

type Props = {
  phase: LoaderPhase;
  device: 'webgpu' | 'wasm' | null;
  files: FileLine[];
  error: string | null;
  onLoad: () => void;
};

export default function ModelStatus({ phase, device, files, error, onLoad }: Props) {
  if (phase === 'idle') return <IdleCard onLoad={onLoad} />;
  if (phase === 'error') return <ErrorCard message={error ?? 'Unknown error.'} onRetry={onLoad} />;
  if (phase === 'ready') return <ReadyCard device={device} />;

  const totalLoaded = files.reduce((acc, f) => acc + f.loaded, 0);
  const totalBytes = files.reduce((acc, f) => acc + f.total, 0);
  const aggregatePct = totalBytes > 0 ? (totalLoaded / totalBytes) * 100 : 0;

  const status =
    phase === 'detecting'
      ? 'Initializing redaction runtime'
      : phase === 'downloading'
        ? 'Loading privacy model'
        : 'Preparing redaction runtime';

  return (
    <div className="rounded-[var(--legal-radius)] border border-neutral-200 bg-white overflow-hidden">
      <div className="px-4 pt-3 pb-2 border-b border-neutral-100">
        <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-neutral-500">{status}</p>
      </div>
      <div className="px-4 py-3 space-y-3">
        <div className="h-[4px] bg-neutral-200 overflow-hidden rounded-full">
          <div
            className={`h-full transition-[width] duration-200 ${totalBytes > 0 ? 'bg-neutral-900' : 'bg-neutral-500/70 animate-pulse'}`}
            style={{ width: totalBytes > 0 ? `${aggregatePct}%` : '48%' }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-neutral-600">
          <span>{totalBytes > 0 ? `${Math.round(aggregatePct)}% complete` : 'Preparing…'}</span>
          <span className="tabular-nums">
            {formatMB(totalLoaded)}{totalBytes > 0 ? ` / ${formatMB(totalBytes)}` : ''}
          </span>
        </div>
        <p className="text-[11px] text-neutral-500">First load may take longer. Reloads are faster.</p>
      </div>
    </div>
  );
}

function IdleCard({ onLoad }: { onLoad: () => void }) {
  return (
    <Button
      onClick={onLoad}
      className="w-full h-10 rounded-[var(--legal-radius)] text-sm font-medium"
    >
      <Download className="w-4 h-4" />
      Load model
    </Button>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-[var(--legal-radius)] border border-red-200 bg-red-50 p-4 space-y-2">
      <div className="flex items-start gap-2">
        <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
        <p className="text-sm text-red-700">{message}</p>
      </div>
      <Button
        onClick={onRetry}
        variant="outline"
        className="w-full h-9 rounded-[var(--legal-radius)] border-red-200 text-red-700 hover:bg-red-100"
      >
        Retry
      </Button>
    </div>
  );
}

function ReadyCard({ device }: { device: 'webgpu' | 'wasm' | null }) {
  return (
    <div className="rounded-[var(--legal-radius)] border border-emerald-200 bg-emerald-50/60 p-3.5 flex items-start gap-3">
      <div className="relative mt-0.5">
        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
      </div>
      <div className="flex-1 min-w-0">
        <span className="text-sm font-semibold text-emerald-800">Model ready.</span>
        <p className="text-[11px] text-emerald-700/80 mt-0.5">
          Ready for local redaction.
          {device === 'wasm' ? ' Processing may take longer on large files.' : ''}
        </p>
      </div>
    </div>
  );
}

function formatMB(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
