/**
 * Quick Search's downloads: which hits are ticked, and what to ask the host
 * for when somebody wants the lines around them.
 *
 * A tick belongs to one hit, keyed by its pod group and its place in that
 * group's list, so ticking a whole pod works the same whether the pod is
 * folded or not. The host gets the hits by time and text — see
 * `k8s-hit-windows` there — grouped one file per pod, and per archived file.
 */
import { groupKey, type PodGroup, type SearchMatch } from '../../store/dk8s-search-store';

/** The ranges the menu offers, in lines either side. */
export const AROUND_CHOICES = [200, 500, 1000, 2000];
/** A custom range's ceilings — the host holds the same ones. */
export const MAX_LINES_EITHER_SIDE = 200_000;
export const MAX_MINUTES_EITHER_SIDE = 24 * 60;

export type AroundSpec =
  | { kind: 'whole' }
  | { kind: 'lines'; before: number; after: number }
  | { kind: 'minutes'; before: number; after: number };

export interface PodInfo { containers: string[]; workload?: string }

export interface AroundGroupMsg {
  target: { context: string; namespace: string; pod: string; containers: string[]; workload?: string };
  hits: { ts?: number; text: string; line?: number; previous?: boolean }[];
  /** The archived file these hits came from, inside the pod. */
  file?: string;
}

export function hitKey(group: PodGroup, index: number): string {
  return `${groupKey(group)}|${index}`;
}

export function hitKeysOf(group: PodGroup): string[] {
  return group.matches.map((_, i) => hitKey(group, i));
}

export interface Picked { group: PodGroup; match: SearchMatch }

/** The ticked hits, in the order they are listed. */
export function pickedHits(groups: PodGroup[], ticked: ReadonlySet<string>): Picked[] {
  const out: Picked[] = [];
  for (const group of groups) {
    group.matches.forEach((match, i) => { if (ticked.has(hitKey(group, i))) out.push({ group, match }); });
  }
  return out;
}

const PREVIOUS = '[previous] ';

const isArchive = (p: Picked) => p.group.source === 'archive';
const fileOf = (m: SearchMatch) => (m as { file?: string }).file;

/**
 * One request group per pod — per file, for an archive.
 *
 * A previous-container hit is marked rather than left with the `[previous] `
 * the search wrote in front of it, so the host looks for it in the previous
 * container's log, where it is.
 */
export function aroundGroups(picks: Picked[], podInfo: (pod: string, namespace: string) => PodInfo | undefined): AroundGroupMsg[] {
  const byKey = new Map<string, AroundGroupMsg>();
  for (const p of picks) {
    const m = p.match;
    const archive = isArchive(p) ? fileOf(m) : undefined;
    if (isArchive(p) && !archive) continue;
    const key = `${m.context}|${m.namespace}|${m.pod}|${archive ?? ''}`;
    let g = byKey.get(key);
    if (!g) {
      const info = podInfo(m.pod, m.namespace);
      g = {
        target: { context: m.context, namespace: m.namespace, pod: m.pod, containers: info?.containers ?? [], workload: info?.workload },
        hits: [],
        ...(archive ? { file: archive } : {}),
      };
      byKey.set(key, g);
    }
    const previous = !archive && m.text.startsWith(PREVIOUS);
    g.hits.push({
      ts: m.ts,
      text: previous ? m.text.slice(PREVIOUS.length) : m.text,
      ...(archive ? { line: m.line } : {}),
      ...(previous ? { previous: true } : {}),
    });
  }
  return [...byKey.values()];
}

/** Minutes need a time on every line; an archived file is cut by line only. */
export function minutesPossible(picks: Picked[]): boolean {
  return picks.length > 0 && picks.every(p => !isArchive(p) && p.match.ts !== undefined);
}

/** The live pods among the picks, once each — for "Whole log of each pod". */
export function livePods(picks: Picked[]): { pod: string; namespace: string; context: string }[] {
  const seen = new Set<string>();
  const out: { pod: string; namespace: string; context: string }[] = [];
  for (const p of picks) {
    if (isArchive(p)) continue;
    const k = `${p.match.context}|${p.match.namespace}|${p.match.pod}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ pod: p.match.pod, namespace: p.match.namespace, context: p.match.context });
  }
  return out;
}

/** "3 hits ticked in 2 pods". */
export function tickedLabel(picks: Picked[]): string {
  const pods = new Set(picks.map(p => `${p.match.namespace}/${p.match.pod}`)).size;
  return `${picks.length} hit${picks.length === 1 ? '' : 's'} ticked in ${pods} pod${pods === 1 ? '' : 's'}`;
}

/** Whole numbers, at least 0 and at most the cap; '' reads as 0. */
export function customAmount(v: string, cap: number): number {
  const n = Math.floor(Number(v.trim() || '0'));
  return Number.isFinite(n) ? Math.min(cap, Math.max(0, n)) : 0;
}
