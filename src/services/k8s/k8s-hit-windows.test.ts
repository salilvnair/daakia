import { describe, it, expect } from 'vitest';
import {
  splitStamp, locateHit, mergeWindows, windowsFor, renderWindows, fileWindows,
  awkWindowsScript, cleanSpec, describeSpec, aroundFileName, summariseAround,
} from './k8s-hit-windows';

const T0 = Date.parse('2026-12-05T20:55:41.835Z');
const stamped = (ms: number, text: string) => `${new Date(ms).toISOString()} ${text}`;

describe('lines around a hit', () => {
  it('reads kubectl’s timestamp off a line, after a container tag too', () => {
    expect(splitStamp(stamped(T0, 'Verbose logging enabled'))).toMatchObject({ ts: T0, text: 'Verbose logging enabled' });
    expect(splitStamp(`[pod/a/app] ${stamped(T0, 'x')}`)).toMatchObject({ ts: T0, text: '[pod/a/app] x' });
    expect(splitStamp('  at com.zp.Rules.eval(Rules.java:42)').ts).toBeUndefined();
  });

  it('finds a hit again by time and text, not by its old line number', () => {
    const lines = [
      stamped(T0 - 2000, 'boot'), stamped(T0, 'Verbose logging enabled'),
      stamped(T0, 'other line, same millisecond'), stamped(T0 + 1727, 'Verbose logging enabled'),
    ].map(splitStamp);
    expect(locateHit(lines, { ts: T0, text: 'Verbose logging enabled' })).toBe(1);
    expect(locateHit(lines, { ts: T0 + 1727, text: 'Verbose logging enabled' })).toBe(3);
    // Text changed on the way: the nearest line in time still anchors it.
    expect(locateHit(lines, { ts: T0 - 1900, text: 'not in the log' })).toBe(0);
    expect(locateHit(lines, { text: 'not in the log' })).toBe(-1);
  });

  it('merges windows that overlap or touch, like grep -C', () => {
    expect(mergeWindows([[10, 20], [0, 5], [6, 8], [18, 30], [40, 41]])).toEqual([[0, 8], [10, 30], [40, 41]]);
  });

  it('cuts N lines either side, clamped to the log', () => {
    const lines = Array.from({ length: 50 }, (_, i) => splitStamp(stamped(T0 + i * 1000, `l${i}`)));
    expect(windowsFor(lines, [2, 30, 33], { kind: 'lines', before: 5, after: 5 })).toEqual([[0, 7], [25, 38]]);
    expect(windowsFor(lines, [-1], { kind: 'lines', before: 5, after: 5 })).toEqual([]);
    const out = renderWindows(lines.map(l => l.text), [[0, 1], [5, 5]]);
    expect(out).toEqual(['l0', 'l1', '--', 'l5']);
  });

  it('cuts minutes either side, keeping a stack trace with its line', () => {
    const lines = [
      stamped(T0 - 10 * 60_000, 'old'),
      stamped(T0 - 60_000, 'a minute before'),
      stamped(T0, 'ERROR boom'),
      '  at com.zp.Rules.eval(Rules.java:42)',
      stamped(T0 + 90_000, 'ninety seconds after'),
      stamped(T0 + 10 * 60_000, 'later'),
    ].map(splitStamp);
    expect(windowsFor(lines, [2], { kind: 'minutes', before: 2, after: 2 })).toEqual([[1, 4]]);
  });

  it('asks the pod for only the wanted lines of an archived file', () => {
    expect(fileWindows([3, 5, 100], 2, 2)).toEqual([[1, 7], [98, 102]]);
    const s = awkWindowsScript('/logs/app.log.1.gz', [[1, 7], [98, 102]]);
    expect(s.startsWith(`gzip -dc '/logs/app.log.1.gz' | awk `)).toBe(true);
    expect(s).toContain('NR>102{exit}');
    expect(s).toContain('NR==7{print "--"}');
    expect(awkWindowsScript('/logs/app.log', [[1, 2]])).toContain(`cat '/logs/app.log'`);
  });

  it('takes nothing on trust from the wire', () => {
    expect(cleanSpec({ kind: 'lines', before: '300', after: -4 })).toEqual({ kind: 'lines', before: 300, after: 0 });
    expect(cleanSpec({ kind: 'lines', before: 1e12, after: 1 })?.kind).toBe('lines');
    expect((cleanSpec({ kind: 'minutes', before: 1e9, after: 1 }) as { before: number }).before).toBe(24 * 60);
    expect(cleanSpec({ kind: 'rm -rf' })).toBeUndefined();
    expect(cleanSpec({ kind: 'whole' })).toEqual({ kind: 'whole' });
  });

  it('names and sums up what it wrote', () => {
    expect(describeSpec({ kind: 'lines', before: 200, after: 200 })).toBe('±200 lines');
    expect(describeSpec({ kind: 'minutes', before: 5, after: 2 })).toBe('5 min before, 2 after');
    expect(aroundFileName('zp/backend', '2026-12-05_21-00-00')).toBe('zp_backend__around__2026-12-05_21-00-00.log');
    expect(summariseAround([
      { pod: 'a', namespace: 'n', file: '/x/a.log', lines: 401 },
      { pod: 'b', namespace: 'n', file: '/x/b.log', lines: 10, unfound: 1 },
    ], { kind: 'lines', before: 200, after: 200 })).toBe('2 files written, ±200 lines · 411 lines · 1 hit no longer in the log');
  });
});
