import type { ReactNode } from 'react';

type Props = {
  icon: ReactNode;
  label: string;
  count: number;
  color: string;
  enabled: boolean;
  onToggle: () => void;
};

export default function StatRow({ icon, label, count, color, enabled, onToggle }: Props) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`w-full flex items-center justify-between p-2.5 rounded-lg border transition-colors text-left
        ${enabled ? 'bg-neutral-50 border-neutral-100 hover:bg-neutral-100' : 'bg-white border-dashed border-neutral-200 opacity-60 hover:opacity-100'}`}
      aria-pressed={enabled}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className={`w-2 h-2 rounded-full shrink-0 ${enabled ? color : 'bg-neutral-300'}`} />
        <div className="text-neutral-500 shrink-0">{icon}</div>
        <span className="text-sm font-medium text-neutral-700 truncate">{label}</span>
      </div>
      <span className="text-sm font-semibold text-neutral-900 bg-white border border-neutral-200 px-2 py-0.5 rounded-md shrink-0">
        {count}
      </span>
    </button>
  );
}
