import type { TokenClassificationPipeline } from '@huggingface/transformers';

export const CATEGORIES = [
  'private_person',
  'private_address',
  'private_email',
  'private_phone',
  'private_url',
  'private_date',
  'account_number',
  'secret',
] as const;

export type Category = (typeof CATEGORIES)[number];

export type Entity = {
  id: string;
  start: number;
  end: number;
  category: Category;
  score: number;
  text: string;
};

function normalizeCategory(raw: string): Category | null {
  // Privacy-filter emits BIOES-tagged labels: B-<cat>, I-<cat>, E-<cat>, S-<cat>, O
  if (!raw || raw === 'O') return null;
  const hasBoundaryPrefix =
    raw.length > 2 &&
    raw[1] === '-' &&
    (raw[0] === 'B' || raw[0] === 'I' || raw[0] === 'E' || raw[0] === 'S');
  const cleaned = (hasBoundaryPrefix ? raw.slice(2) : raw).toLowerCase();
  if ((CATEGORIES as readonly string[]).includes(cleaned)) return cleaned as Category;
  const map: Record<string, Category> = {
    per: 'private_person',
    person: 'private_person',
    loc: 'private_address',
    location: 'private_address',
    address: 'private_address',
    email: 'private_email',
    phone: 'private_phone',
    url: 'private_url',
    date: 'private_date',
    account: 'account_number',
  };
  return map[cleaned] ?? null;
}

type RawToken = {
  entity?: string;
  entity_group?: string;
  score: number;
  start?: number;
  end?: number;
  word?: string;
  index?: number;
};

function wordCandidates(word: string): string[] {
  const normalized = word.replaceAll('▁', ' ').replaceAll('Ġ', ' ');
  const variants = [word, normalized, normalized.trimStart(), normalized.trim()];
  const uniq: string[] = [];
  const seen = new Set<string>();
  for (const v of variants) {
    if (!v || seen.has(v)) continue;
    seen.add(v);
    uniq.push(v);
  }
  return uniq;
}

function mapSimpleEntities(tokens: RawToken[], text: string, offset = 0): Entity[] {
  let cursor = 0;
  const out: Entity[] = [];

  for (const tok of tokens) {
    const raw = tok.entity_group ?? tok.entity ?? '';
    const cat = normalizeCategory(raw);
    if (!cat) continue;
    let start = -1;
    let end = -1;
    const hasOffsets =
      typeof tok.start === 'number' &&
      typeof tok.end === 'number' &&
      tok.start >= 0 &&
      tok.end > tok.start &&
      tok.end <= text.length;

    if (hasOffsets) {
      start = tok.start!;
      end = tok.end!;
    } else {
      const word = tok.word ?? '';
      if (!word) continue;
      for (const candidate of wordCandidates(word)) {
        const idx = text.indexOf(candidate, cursor);
        if (idx >= 0) {
          start = idx;
          end = idx + candidate.length;
          break;
        }
      }
    }

    if (start < 0 || end <= start) continue;
    cursor = end;
    const globalStart = start + offset;
    const globalEnd = end + offset;
    out.push({
      id: `${cat}-${globalStart}-${globalEnd}`,
      start: globalStart,
      end: globalEnd,
      category: cat,
      score: tok.score,
      text: text.slice(start, end),
    });
  }

  return out;
}

function mergeAdjacent(entities: Entity[], text: string): Entity[] {
  const sorted = entities.slice().sort((a, b) => a.start - b.start);
  const merged: Entity[] = [];

  for (const entity of sorted) {
    const last = merged[merged.length - 1];
    if (last && last.category === entity.category && entity.start <= last.end) {
      last.end = Math.max(last.end, entity.end);
      last.score = Math.max(last.score, entity.score);
      last.text = text.slice(last.start, last.end);
      last.id = `${last.category}-${last.start}-${last.end}`;
    } else {
      merged.push({ ...entity });
    }
  }

  return merged;
}

function collapseExactDuplicates(entities: Entity[]): Entity[] {
  const bySpan = new Map<string, Entity>();
  for (const e of entities) {
    const key = `${e.category}-${e.start}-${e.end}`;
    const current = bySpan.get(key);
    if (!current || e.score > current.score) bySpan.set(key, e);
  }
  return [...bySpan.values()];
}

function dedupeOverlaps(entities: Entity[]): Entity[] {
  if (entities.length < 2) return entities;
  const sorted = entities.slice().sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Entity[] = [];
  for (const e of sorted) {
    const last = out[out.length - 1];
    if (last && e.start < last.end) {
      const currentLen = e.end - e.start;
      const lastLen = last.end - last.start;
      if (currentLen > lastLen || (currentLen === lastLen && e.score > last.score)) {
        out[out.length - 1] = e;
      }
    } else {
      out.push(e);
    }
  }
  return out;
}

export async function runInference(
  nerPipeline: TokenClassificationPipeline,
  text: string,
): Promise<Entity[]> {
  if (!text.trim()) return [];

  const output = (await nerPipeline(text, {
    ignore_labels: ['O'],
    aggregation_strategy: 'simple',
  } as never)) as unknown;

  const raw = Array.isArray(output) ? (output as RawToken[]) : [];
  if (import.meta.env.DEV) {
    debugDump(text, raw);
  }

  const deduped = collapseExactDuplicates(mapSimpleEntities(raw, text));
  const merged = mergeAdjacent(deduped, text);
  return dedupeOverlaps(merged);
}

function debugDump(text: string, raw: RawToken[]): void {
  const rows = raw.map(t => ({
    label: t.entity_group ?? t.entity ?? '',
    word: t.word ?? '',
    start: typeof t.start === 'number' ? t.start : '',
    end: typeof t.end === 'number' ? t.end : '',
    score: typeof t.score === 'number' ? Number(t.score.toFixed(3)) : '',
  }));
  console.groupCollapsed(`[privacy-filter] full document · ${rows.length} raw spans`);
  console.log(text);
  console.table(rows);
  console.groupEnd();
}

export function filterEntities(
  entities: Entity[],
  opts: { threshold: number; disabled: Set<Category>; unredacted: Set<string> },
): Entity[] {
  return entities.filter(
    e =>
      e.score >= opts.threshold &&
      !opts.disabled.has(e.category) &&
      !opts.unredacted.has(e.id),
  );
}
