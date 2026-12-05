import { describe, it, expect } from 'vitest';
import { placesBack } from './pod-nav';
import type { NavEntry, PodSummary } from '../../store/k8s-store';

const pod = (name: string) => ({ name, namespace: 'ns', context: 'ctx' }) as PodSummary;
const at = (name: string, tab = 'logs') => ({ kind: 'pod', pod: pod(name), tab }) as NavEntry;

describe('where Back can take you from a pod', () => {
  it('newest first, never the pod you are on, and a pod once where it repeats', () => {
    const nav: NavEntry[] = [{ kind: 'pods' }, { kind: 'search' }, at('a'), at('b', 'doctor'), at('b', 'ports'), at('c'), at('c', 'ask')];
    const places = placesBack(nav, pod('c'));
    expect(places.map(p => p.entry.kind === 'pod' ? `${p.entry.pod.name}/${p.entry.tab}` : p.entry.kind))
      .toEqual(['b/ports', 'a/logs', 'search', 'pods']);
    expect(places[0].index).toBe(4);
  });

  it('nothing behind you: no places', () => {
    expect(placesBack([], pod('a'))).toEqual([]);
  });
});
