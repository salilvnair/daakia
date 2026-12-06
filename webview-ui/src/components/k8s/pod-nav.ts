/**
 * Where Back can take you from a pod: the places in `navBack`, newest first —
 * tabs of this pod, other pods, the search results, the grid.
 *
 * Left out: an entry that is exactly where you are (this pod, this tab), and
 * a place listed again right after itself, which a Follow there and back
 * again would otherwise make.
 */
import type { NavEntry, PodSummary } from '../../store/k8s-store';

export interface Place { index: number; entry: NavEntry }

const samePod = (a: { name: string; namespace: string; context?: string }, b: { name: string; namespace: string; context?: string }) =>
  a.name === b.name && a.namespace === b.namespace && (a.context ?? '') === (b.context ?? '');

export function placesBack(navBack: NavEntry[], here: PodSummary | undefined, hereTab?: string): Place[] {
  const out: Place[] = [];
  for (let i = navBack.length - 1; i >= 0; i--) {
    const entry = navBack[i];
    if (entry.kind === 'pod') {
      if (here && samePod(entry.pod, here) && entry.tab === hereTab && out.length === 0) continue;
      const last = out[out.length - 1]?.entry;
      if (last?.kind === 'pod' && samePod(last.pod, entry.pod) && last.tab === entry.tab) continue;
    } else if (out[out.length - 1]?.entry.kind === entry.kind && entry.kind !== 'app') {
      continue;
    }
    out.push({ index: i, entry });
  }
  return out;
}
