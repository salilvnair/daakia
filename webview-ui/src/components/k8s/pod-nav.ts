/**
 * Where Back can take you from a pod: the places in `navBack`, newest first.
 *
 * An entry for the pod you are on is not a place to go back to — Back leaves
 * the pod — so it is left out, and so is a pod listed again right after
 * itself, which a Follow there and back again would otherwise make.
 */
import type { NavEntry, PodSummary } from '../../store/k8s-store';

export interface Place { index: number; entry: NavEntry }

const samePod = (a: { name: string; namespace: string; context?: string }, b: { name: string; namespace: string; context?: string }) =>
  a.name === b.name && a.namespace === b.namespace && (a.context ?? '') === (b.context ?? '');

export function placesBack(navBack: NavEntry[], here: PodSummary | undefined): Place[] {
  const out: Place[] = [];
  for (let i = navBack.length - 1; i >= 0; i--) {
    const entry = navBack[i];
    if (entry.kind === 'pod') {
      if (here && samePod(entry.pod, here)) continue;
      const last = out[out.length - 1]?.entry;
      if (last?.kind === 'pod' && samePod(last.pod, entry.pod)) continue;
    }
    out.push({ index: i, entry });
  }
  return out;
}
