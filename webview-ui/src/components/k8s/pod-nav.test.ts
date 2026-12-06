import { describe, it, expect } from 'vitest';
import { placesBack } from './pod-nav';
import type { NavEntry, PodSummary } from '../../store/k8s-store';

const pod = (name: string) => ({ name, namespace: 'ns', context: 'ctx' }) as PodSummary;
const at = (name: string, tab = 'logs') => ({ kind: 'pod', pod: pod(name), tab }) as NavEntry;

describe('where Back can take you from a pod', () => {
  it('newest first, tabs of this pod included, a place once where it repeats', () => {
    const nav: NavEntry[] = [{ kind: 'pods' }, { kind: 'search' }, at('a'), at('b', 'doctor'), at('b', 'doctor'), at('c', 'overview'), at('c', 'ask')];
    const places = placesBack(nav, pod('c'), 'logs');
    expect(places.map(p => p.entry.kind === 'pod' ? `${p.entry.pod.name}/${p.entry.tab}` : p.entry.kind))
      .toEqual(['c/ask', 'c/overview', 'b/doctor', 'a/logs', 'search', 'pods']);
  });

  it('never offers where you already are as the first step back', () => {
    expect(placesBack([at('c', 'ask'), at('c', 'logs')], pod('c'), 'logs').map(p => p.index)).toEqual([0]);
  });

  it('nothing behind you: no places', () => {
    expect(placesBack([], pod('a'))).toEqual([]);
  });
});
