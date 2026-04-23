import { Shield, Download, FileUp, Copy } from 'lucide-react';
import ModelStatus from './ModelStatus';
import StatRow from './StatRow';
import { CATEGORIES, type Category, type Entity } from '../lib/redact';
import { CATEGORY_META } from '../lib/categoryMeta';
import type { FileLine, LoaderPhase } from './Redactor';
import { PRIVACY_FILTER_MODEL } from '../lib/model';
import { Button } from './ui/button';

type Props = {
  phase: LoaderPhase;
  device: 'webgpu' | 'wasm' | null;
  files: FileLine[];
  loaderError: string | null;
  modelReady: boolean;

  docName: string;
  hasDoc: boolean;

  isScanning: boolean;
  isRedacted: boolean;
  isExporting: boolean;
  canRedact: boolean;
  canExport: boolean;
  canCopy: boolean;
  copyState: 'idle' | 'copying' | 'copied';

  disabledCategories: Set<Category>;
  onToggleCategory: (c: Category) => void;

  entities: Entity[];
  filtered: Entity[];

  onLoadModel: () => void;
  onRedact: () => void;
  onReset: () => void;
  onExport: () => void;
  onCopyRedactedText: () => void;
  onChangeDocument: () => void;
  className?: string;
};

export default function Sidebar(p: Props) {
  const counts = countByCategory(p.entities);
  const filteredCounts = countByCategory(p.filtered);
  const matchedCategories = CATEGORIES.filter(c => (counts[c] ?? 0) > 0);

  if (p.hasDoc) {
    return (
      <ReviewSidebar
        {...p}
        matchedCategories={matchedCategories}
        filteredCounts={filteredCounts}
      />
    );
  }

  return <IntakeSidebar {...p} />;
}

function IntakeSidebar(p: Props) {
  return (
    <div className={`bg-white flex flex-col h-full ${p.className ?? ''}`}>
      <SidebarBrand modelReady={p.modelReady} />

      <div className="px-6 py-5 flex-1 space-y-4">
        <ModelStatus
          phase={p.phase}
          device={p.device}
          files={p.files}
          error={p.loaderError}
          onLoad={p.onLoadModel}
        />

        <div className="rounded-[var(--legal-radius)] border border-neutral-200 bg-neutral-50 px-3 py-2.5">
          <p className="text-[10px] font-semibold tracking-[0.16em] uppercase text-neutral-500">Workflow</p>
          <ol className="mt-1.5 text-xs text-neutral-700 space-y-1">
            <li>1. Load model.</li>
            <li>2. Add document or open Draft Editor.</li>
            <li>3. Run redaction and review marks.</li>
            <li>4. Export the redacted result.</li>
          </ol>
        </div>
      </div>

      <SidebarFooter />
    </div>
  );
}

function ReviewSidebar(
  p: Props & {
    matchedCategories: Category[];
    filteredCounts: Record<Category, number>;
  },
) {
  return (
    <div className={`bg-white flex flex-col h-full ${p.className ?? ''}`}>
      <SidebarBrand modelReady={p.modelReady} compact />

      <div className="px-5 py-4 flex-1 space-y-5">
        {p.phase === 'ready' ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Local model ready
          </div>
        ) : (
          <ModelStatus
            phase={p.phase}
            device={p.device}
            files={p.files}
            error={p.loaderError}
            onLoad={p.onLoadModel}
          />
        )}

        <div>
          <SectionLabel>Document</SectionLabel>
          <div className="rounded-[var(--legal-radius)] border border-neutral-200 bg-neutral-50 px-3 py-3 space-y-2">
            <p className="text-sm font-medium text-neutral-900 truncate" title={p.docName}>
              {p.docName}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={p.onChangeDocument}
              title="Back to intake"
              className="h-8 w-full justify-start px-2 text-xs text-neutral-600"
            >
              <FileUp className="w-3 h-3" />
              Change document
            </Button>
          </div>
        </div>

        <div>
          <SectionLabel>Actions</SectionLabel>
          <div className="space-y-2.5">
            <Button
              onClick={p.onRedact}
              disabled={!p.canRedact}
              className="w-full h-11 rounded-[var(--legal-radius)] text-sm font-semibold"
            >
              {p.isScanning ? (
                <><span className="w-4 h-4 rounded-full border-2 border-red-200 border-t-white animate-spin" /> Scanning…</>
              ) : (
                <><Shield className="w-4 h-4" /> Run Redaction</>
              )}
            </Button>

            {p.isRedacted && (
              <>
                <Button
                  onClick={p.onExport}
                  disabled={!p.canExport}
                  className="h-11 w-full rounded-[var(--legal-radius)] font-medium text-sm inline-flex items-center justify-center gap-2"
                >
                  {p.isExporting ? (
                    <>
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-neutral-400 border-t-white animate-spin" />
                      Exporting…
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      Export PDF
                    </>
                  )}
                </Button>
                <Button
                  onClick={p.onCopyRedactedText}
                  disabled={!p.canCopy}
                  variant="outline"
                  className="h-11 w-full rounded-[var(--legal-radius)] font-medium text-sm inline-flex items-center justify-center gap-2"
                >
                  {p.copyState === 'copying' ? (
                    <>
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-neutral-400 border-t-white animate-spin" />
                      Copying…
                    </>
                  ) : p.copyState === 'copied' ? (
                    <>
                      <Copy className="w-4 h-4" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Copy Redacted Text
                    </>
                  )}
                </Button>
                <Button
                  onClick={p.onReset}
                  disabled={p.isScanning || p.isExporting || p.copyState === 'copying'}
                  variant="outline"
                  className="h-11 w-full rounded-[var(--legal-radius)] text-sm font-medium"
                >
                  Clear Redactions
                </Button>
              </>
            )}
          </div>
        </div>

        {p.isRedacted && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <SectionLabel>Detected</SectionLabel>
              <span className="text-[10px] font-mono text-neutral-400">
                {p.matchedCategories.length} / 8
              </span>
            </div>

            {p.matchedCategories.length > 0 ? (
              <>
                <div className="space-y-1.5">
                  {p.matchedCategories.map(cat => {
                    const meta = CATEGORY_META[cat];
                    return (
                      <StatRow
                        key={cat}
                        icon={meta.icon}
                        label={meta.label}
                        color={meta.color}
                        count={p.filteredCounts[cat] ?? 0}
                        enabled={!p.disabledCategories.has(cat)}
                        onToggle={() => p.onToggleCategory(cat)}
                      />
                    );
                  })}
                </div>
                <p className="mt-2.5 text-[10px] font-mono text-neutral-400 leading-relaxed">
                  click row to mute category · click black marks to un-redact
                </p>
              </>
            ) : (
              <div className="rounded-[var(--legal-radius)] border border-dashed border-neutral-200 p-3 text-center">
                <p className="text-[11px] text-neutral-500">No PII detected in this document.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SidebarBrand({ modelReady, compact = false }: { modelReady: boolean; compact?: boolean }) {
  return (
    <div className={`border-b border-neutral-200 flex items-center gap-3 ${compact ? 'px-5 pt-4 pb-4' : 'px-6 pt-6 pb-5'}`}>
      <div className="relative">
        <div className="p-2 bg-neutral-900 text-white rounded-[var(--legal-radius)]">
          <Shield className="w-5 h-5" />
        </div>
        {modelReady && (
          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-white" />
        )}
      </div>
      <div className="min-w-0">
        <h1 className={`text-neutral-900 leading-tight tracking-tight ${compact ? 'font-medium text-[15px]' : 'font-semibold'}`}>
          Legal PII Redactor
        </h1>
        <p className="text-[10px] text-neutral-400 font-mono uppercase tracking-[0.18em] mt-0.5">
          private workspace · local only
        </p>
      </div>
    </div>
  );
}

function SidebarFooter() {
  return (
    <div className="mt-auto px-6 py-4 border-t border-neutral-200 text-[10px] font-mono text-neutral-400 leading-relaxed tracking-wide">
      <a
        href={`https://huggingface.co/${PRIVACY_FILTER_MODEL}`}
        target="_blank"
        rel="noreferrer"
        className="text-neutral-600 hover:text-neutral-900 underline decoration-dotted underline-offset-2"
      >
        Privacy model card
      </a>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[10px] font-bold text-neutral-400 uppercase tracking-[0.18em] mb-2.5">
      {children}
    </h2>
  );
}

function countByCategory(entities: Entity[]): Record<Category, number> {
  const out = { private_person: 0, private_address: 0, private_email: 0, private_phone: 0, private_url: 0, private_date: 0, account_number: 0, secret: 0 } as Record<Category, number>;
  for (const e of entities) out[e.category] = (out[e.category] ?? 0) + 1;
  return out;
}
