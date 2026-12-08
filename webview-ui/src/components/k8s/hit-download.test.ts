import { describe, it, expect } from 'vitest';
import {
  hitKey, hitKeysOf, pickedHits, aroundGroups, minutesPossible, livePods, tickedLabel, customAmount,
} from './hit-download';
import type { PodGroup, SearchMatch } from '../../store/dk8s-search-store';

const match = (pod: string, line: number, text: string, extra: Partial<SearchMatch> & { file?: string } = {}): SearchMatch =>
  ({ pod, namespace: 'com-zp-prod', context: 'zp', line, ts: 1_000 + line, level: 'info', text, hits: [], before: [], after: [], ...extra }) as SearchMatch;

const group = (pod: string, matches: SearchMatch[], source: 'live' | 'archive' = 'live'): PodGroup => ({
  result: { pod, namespace: 'com-zp-prod', context: 'zp', scanned: 10, matched: matches.length, capped: false, elapsedMs: 1 },
  matches, source,
});

const wiremock = group('wiremock', [match('wiremock', 1, 'Verbose logging enabled'), match('wiremock', 4, '[previous] Verbose crash')]);
const backend = group('backend', [match('backend', 9, 'Verbose dump')]);
const archived = group('backend', [
  match('backend', 120, 'Verbose old', { file: '/logs/app.log.1.gz', ts: undefined }),
  match('backend', 7, 'Verbose older', { file: '/logs/app.log.2.gz', ts: undefined }),
], 'archive');

describe('Quick Search downloads', () => {
  it('ticks hits by group and place, live and archive kept apart', () => {
    expect(hitKey(wiremock, 1)).toBe('live:wiremock|1');
    expect(hitKeysOf(archived)).toEqual(['archive:backend|0', 'archive:backend|1']);
    const picks = pickedHits([wiremock, backend, archived], new Set(['live:wiremock|1', 'live:backend|0', 'archive:backend|1']));
    expect(picks.map(p => p.match.text)).toEqual(['[previous] Verbose crash', 'Verbose dump', 'Verbose older']);
    expect(tickedLabel(picks)).toBe('3 hits ticked in 2 pods');
  });

  it('asks for one file per pod, and one per archived file', () => {
    const picks = pickedHits([wiremock, backend, archived], new Set([...hitKeysOf(wiremock), ...hitKeysOf(archived)]));
    const groups = aroundGroups(picks, pod => (pod === 'wiremock' ? { containers: ['wiremock'] } : undefined));
    expect(groups).toHaveLength(3);
    expect(groups[0]).toEqual({
      target: { context: 'zp', namespace: 'com-zp-prod', pod: 'wiremock', containers: ['wiremock'], workload: undefined },
      hits: [{ ts: 1001, text: 'Verbose logging enabled' }, { ts: 1004, text: 'Verbose crash', previous: true }],
    });
    expect(groups[1]).toMatchObject({ file: '/logs/app.log.1.gz', hits: [{ text: 'Verbose old', line: 120 }] });
    expect(groups[2]).toMatchObject({ file: '/logs/app.log.2.gz', hits: [{ line: 7 }] });
  });

  it('offers minutes only where every line has a time', () => {
    expect(minutesPossible(pickedHits([wiremock], new Set(hitKeysOf(wiremock))))).toBe(true);
    expect(minutesPossible(pickedHits([archived], new Set(hitKeysOf(archived))))).toBe(false);
    expect(minutesPossible([])).toBe(false);
  });

  it('lists each live pod once for whole logs, and none of the archived', () => {
    const picks = pickedHits([wiremock, archived], new Set([...hitKeysOf(wiremock), ...hitKeysOf(archived)]));
    expect(livePods(picks)).toEqual([{ pod: 'wiremock', namespace: 'com-zp-prod', context: 'zp' }]);
  });

  it('reads a custom amount safely', () => {
    expect(customAmount('300', 1000)).toBe(300);
    expect(customAmount('', 1000)).toBe(0);
    expect(customAmount('-5', 1000)).toBe(0);
    expect(customAmount('99999', 1000)).toBe(1000);
    expect(customAmount('abc', 1000)).toBe(0);
  });
});
