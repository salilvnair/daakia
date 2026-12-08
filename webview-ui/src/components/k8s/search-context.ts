/**
 * A pod's hits with the lines around them, each line once — the way
 * `grep -C` prints them.
 *
 * Every hit carries its own `before` and `after`. Laid out hit by hit, two
 * hits a line or two apart printed each other: the first hit's after-lines
 * held the second hit, and the second hit's before-lines held the first
 * again, so the same line showed three times. Hits a few lines apart are one
 * block; blocks that do not touch get a gap between them.
 *
 * The merge goes by line number, which counts from the top of the stream (or,
 * in an archive, of the file), so it only joins hits from the same file. A hit
 * that is out of order starts a new block rather than being merged wrongly.
 */
import type { SearchMatch } from '../../store/dk8s-search-store';

export type ContextItem =
  | { kind: 'context'; text: string; line: number }
  | { kind: 'match'; match: SearchMatch; index: number }
  | { kind: 'gap' };

const fileOf = (m: SearchMatch) => (m as { file?: string }).file ?? '';

export function mergeContext(matches: SearchMatch[], contextLines: number): ContextItem[] {
  const out: ContextItem[] = [];
  if (contextLines <= 0) {
    matches.forEach((match, index) => out.push({ kind: 'match', match, index }));
    return out;
  }
  let file: string | undefined;
  /** The last line printed in this file; -Infinity before any. */
  let last = -Infinity;
  matches.forEach((m, index) => {
    const f = fileOf(m);
    if (f !== file || m.line <= last) {
      /* Another file, or a hit we cannot place after what is printed. */
      if (out.length) out.push({ kind: 'gap' });
      file = f;
      last = -Infinity;
    }
    const start = m.line - m.before.length;
    if (last !== -Infinity && start > last + 1) out.push({ kind: 'gap' });
    m.before.forEach((text, i) => {
      const line = start + i;
      if (line > last) out.push({ kind: 'context', text, line });
    });
    out.push({ kind: 'match', match: m, index });
    last = m.line;

    /* After-lines stop short of the next hit in this file: it prints itself,
       and its own after-lines carry on from there. */
    const next = matches[index + 1];
    const stop = next && fileOf(next) === f && next.line > m.line ? next.line : Infinity;
    m.after.forEach((text, i) => {
      const line = m.line + 1 + i;
      if (line < stop) { out.push({ kind: 'context', text, line }); last = line; }
    });
  });
  return out;
}
