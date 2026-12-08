import { describe, it, expect } from 'vitest';
import { mergeContext, type ContextItem } from './search-context';
import type { SearchMatch } from '../../store/dk8s-search-store';

/* A log where line n reads "Ln". */
const L = (n: number) => `L${n}`;
function hit(line: number, ctx: number, total = 100, file?: string): SearchMatch {
  const before: string[] = [];
  for (let n = Math.max(1, line - ctx); n < line; n++) before.push(L(n));
  const after: string[] = [];
  for (let n = line + 1; n <= Math.min(total, line + ctx); n++) after.push(L(n));
  return {
    pod: 'p', namespace: 'ns', context: 'c', line, level: 'info', text: L(line), hits: [[0, 1]],
    before, after, ...(file ? { file } : {}),
  } as SearchMatch;
}
const show = (items: ContextItem[]) => items.map(i =>
  i.kind === 'gap' ? '--' : i.kind === 'match' ? `[${i.match.text}]` : i.text);

describe('hits with the lines around them, each line once', () => {
  it('two hits two lines apart are one block, nothing printed twice', () => {
    // The reported case: ±2 around hits on lines 10 and 12.
    expect(show(mergeContext([hit(10, 2), hit(12, 2)], 2)))
      .toEqual(['L8', 'L9', '[L10]', 'L11', '[L12]', 'L13', 'L14']);
  });

  it('hits on neighbouring lines', () => {
    expect(show(mergeContext([hit(10, 2), hit(11, 2)], 2)))
      .toEqual(['L8', 'L9', '[L10]', '[L11]', 'L12', 'L13']);
  });

  it('windows that only touch join without a gap; ones apart get one', () => {
    expect(show(mergeContext([hit(10, 2), hit(15, 2)], 2)))
      .toEqual(['L8', 'L9', '[L10]', 'L11', 'L12', 'L13', 'L14', '[L15]', 'L16', 'L17']);
    expect(show(mergeContext([hit(10, 1), hit(20, 1)], 1)))
      .toEqual(['L9', '[L10]', 'L11', '--', 'L19', '[L20]', 'L21']);
  });

  it('keeps archive files apart, even at the same line number', () => {
    expect(show(mergeContext([hit(1, 1, 100, 'a.log'), hit(2, 1, 100, 'b.log')], 1)))
      .toEqual(['[L1]', 'L2', '--', 'L1', '[L2]', 'L3']);
  });

  it('with no context, just the hits', () => {
    expect(show(mergeContext([hit(10, 0), hit(11, 0)], 0))).toEqual(['[L10]', '[L11]']);
  });
});
