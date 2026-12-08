/**
 * Download lines around search hits — "200 lines around this one", for a pod
 * or for every hit ticked in Quick Search.
 *
 * The search keeps a couple of lines either side of each hit, which is enough
 * to recognise it and never enough to understand it. What people do next is
 * pull the log and scroll to the timestamp; this does that pull for them and
 * keeps only the part they would have scrolled to.
 *
 * A hit is found again by its timestamp and text, not by its line number. A
 * live hit's number counts from wherever that search's window started, so the
 * same line has a different number in every fetch — the timestamp kubectl
 * wrote is the one thing that does not move.
 *
 * Windows that overlap or touch are merged, so two hits a few lines apart
 * give one block rather than the same lines twice. Blocks that do not touch
 * are separated by `--`, as `grep -C` separates them.
 */
import { createWriteStream } from 'fs';
import { mkdir } from 'fs/promises';
import { join } from 'path';
import { run } from './kubectl';
import { buildLogArgs, type ExportTarget, type ExportResult, type ExportOptions } from './k8s-logs';
import { execArgs, shellQuote } from './pod-files';
import { cleanPath, explain, fetchFromPod } from './pv-in-pod';
import { ExportCancelled } from './pv-stream';

export type AroundSpec =
  | { kind: 'whole' }
  | { kind: 'lines'; before: number; after: number }
  | { kind: 'minutes'; before: number; after: number };

/** One hit, as the results list holds it. */
export interface HitRef {
  ts?: number;
  text: string;
  /** For an archived hit, its line in the file. A live hit's number is not used. */
  line?: number;
  /** Found in the container before the last restart. */
  previous?: boolean;
}

export interface AroundGroup {
  target: ExportTarget;
  hits: HitRef[];
  /** The file inside the pod, for an archived group. Absent for the live log. */
  file?: string;
}

/** The most lines either side a custom range may ask for. */
export const MAX_AROUND_LINES = 200_000;
/** The most minutes either side. */
export const MAX_AROUND_MINUTES = 24 * 60;

/** What arrives over the wire, made safe to use. */
export function cleanSpec(raw: unknown): AroundSpec | undefined {
  const s = raw as { kind?: string; before?: unknown; after?: unknown } | undefined;
  if (!s) return undefined;
  if (s.kind === 'whole') return { kind: 'whole' };
  if (s.kind !== 'lines' && s.kind !== 'minutes') return undefined;
  const cap = s.kind === 'lines' ? MAX_AROUND_LINES : MAX_AROUND_MINUTES;
  const n = (v: unknown) => Math.min(cap, Math.max(0, Math.floor(Number(v) || 0)));
  return { kind: s.kind, before: n(s.before), after: n(s.after) };
}

/* ── Pure: finding the hits and cutting the windows ────────────────────── */

export interface TimedLine { ts?: number; text: string; raw: string }

/** kubectl's --timestamps prefix, after the container tag --prefix adds. */
const STAMPED = /^(\[[^\]]*\] )?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) (.*)$/;

export function splitStamp(raw: string): TimedLine {
  const m = STAMPED.exec(raw);
  if (!m) return { text: raw, raw };
  const ts = Date.parse(m[2]);
  return { ts: Number.isFinite(ts) ? ts : undefined, text: `${m[1] ?? ''}${m[3]}`, raw };
}

function sameText(a: string, b: string): boolean {
  return a === b || a.endsWith(b) || b.endsWith(a);
}

/**
 * Where a hit sits in a freshly fetched log, or -1.
 *
 * Its own timestamp and text first. Then the same text nearest its time —
 * a runtime that rewrote its clock still wrote the line. Then, for a hit with
 * a time and nothing matching, the nearest line in time, so a hit whose text
 * was mangled on the way still gets the lines around when it happened.
 */
export function locateHit(lines: TimedLine[], hit: HitRef): number {
  if (hit.ts !== undefined) {
    const exact = lines.findIndex(l => l.ts === hit.ts && sameText(l.text, hit.text));
    if (exact >= 0) return exact;
  }
  let best = -1;
  let bestGap = Infinity;
  lines.forEach((l, i) => {
    if (!sameText(l.text, hit.text)) return;
    const gap = hit.ts !== undefined && l.ts !== undefined ? Math.abs(l.ts - hit.ts) : 0;
    if (gap < bestGap) { best = i; bestGap = gap; }
  });
  if (best >= 0) return best;
  if (hit.ts === undefined) return -1;
  lines.forEach((l, i) => {
    if (l.ts === undefined) return;
    const gap = Math.abs(l.ts - hit.ts!);
    if (gap < bestGap) { best = i; bestGap = gap; }
  });
  return best;
}

/** Sorted, with overlapping or touching ranges made one. Inclusive both ends. */
export function mergeWindows(ws: [number, number][]): [number, number][] {
  const sorted = ws.filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * The windows, as indices into `lines`, for hits found at `at`.
 *
 * Minutes are measured on each line's time; a line without one — a stack
 * frame — takes the time of the line above it, so an exception is never cut
 * away from the line that announced it.
 */
export function windowsFor(
  lines: TimedLine[], at: number[], spec: Exclude<AroundSpec, { kind: 'whole' }>,
): [number, number][] {
  const last = lines.length - 1;
  if (last < 0) return [];
  const found = at.filter(i => i >= 0 && i <= last);
  if (spec.kind === 'lines') {
    return mergeWindows(found.map(i => [Math.max(0, i - spec.before), Math.min(last, i + spec.after)]));
  }
  const times: (number | undefined)[] = [];
  let seen: number | undefined;
  for (const l of lines) { if (l.ts !== undefined) seen = l.ts; times.push(seen); }
  const ws: [number, number][] = found.map(i => {
    const t = times[i];
    if (t === undefined) return [i, i];
    const from = t - spec.before * 60_000;
    const to = t + spec.after * 60_000;
    let a = i;
    while (a > 0 && (times[a - 1] === undefined || times[a - 1]! >= from)) a--;
    let b = i;
    while (b < last && (times[b + 1] === undefined || times[b + 1]! <= to)) b++;
    return [a, b];
  });
  return mergeWindows(ws);
}

/** The lines of each window, `--` between blocks that do not touch. */
export function renderWindows(lines: string[], ws: [number, number][]): string[] {
  const out: string[] = [];
  ws.forEach(([a, b], k) => {
    if (k > 0) out.push('--');
    for (let i = a; i <= b; i++) out.push(lines[i]);
  });
  return out;
}

/** Line ranges in a file (1-based), for an archived hit: no times to go by. */
export function fileWindows(hitLines: number[], before: number, after: number): [number, number][] {
  return mergeWindows(hitLines.filter(n => n > 0).map(n => [Math.max(1, n - before), n + after]));
}

/**
 * One exec that prints only the wanted lines of a file in the pod.
 *
 * awk rather than `sed -n` so a `--` can go between blocks, and so it stops
 * reading at the last line anyone wants — the rest of a big file is never
 * decompressed, let alone sent.
 */
export function awkWindowsScript(file: string, ws: [number, number][]): string {
  const inAny = ws.map(([a, b]) => `(NR>=${a}&&NR<=${b})`).join('||');
  const ends = ws.slice(0, -1).map(([, b]) => `NR==${b}{print "--"}`).join(' ');
  const stop = ws.length ? ws[ws.length - 1][1] : 0;
  const prog = `NR>${stop}{exit} ${inAny}{print} ${ends}`.trim();
  const read = /\.gz$/i.test(file) ? `gzip -dc ${shellQuote(file)}` : `cat ${shellQuote(file)}`;
  return `${read} | awk ${shellQuote(prog)}`;
}

export function aroundFileName(pod: string, stamp: string, archive = false): string {
  const safe = pod.replace(/[^A-Za-z0-9._-]/g, '_');
  return `${safe}__around${archive ? '-archive' : ''}__${stamp}.log`;
}

/** "±200 lines", "5 min before, 2 after", for the summary. */
export function describeSpec(spec: AroundSpec): string {
  if (spec.kind === 'whole') return 'the whole log';
  const unit = spec.kind === 'lines' ? 'lines' : 'min';
  return spec.before === spec.after
    ? `±${spec.before.toLocaleString()} ${unit}`
    : `${spec.before.toLocaleString()} ${unit} before, ${spec.after.toLocaleString()} after`;
}

/* ── Fetching and writing ─────────────────────────────────────────────── */

const LIVE_ALL: ExportOptions = {
  range: { kind: 'all' }, slice: { kind: 'all' }, includePrevious: false, keepTimestamps: true,
};

async function fetchLive(t: ExportTarget, previous: boolean): Promise<{ lines: string[]; error?: string }> {
  const res = await run(buildLogArgs(t, LIVE_ALL, previous, true), {
    timeoutMs: 120_000, maxBuffer: 256 * 1024 * 1024,
  });
  if (!res.ok) {
    const err = (res.stderr || res.failure || '').split('\n')[0] ?? '';
    if (previous && /previous terminated container|not found/i.test(err)) return { lines: [] };
    return { lines: [], error: err || `kubectl exited ${res.code}` };
  }
  const lines = res.stdout.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { lines };
}

function writeLines(path: string, lines: string[]): Promise<number> {
  const body = lines.join('\n');
  return new Promise((resolve, reject) => {
    const ws = createWriteStream(path, { encoding: 'utf8' });
    ws.on('error', reject);
    ws.on('finish', () => resolve(Buffer.byteLength(body, 'utf8')));
    ws.end(body ? body + '\n' : '');
  });
}

export interface AroundResult extends ExportResult {
  /** Hits that could not be found again in what was fetched. */
  unfound?: number;
}

async function liveGroup(
  g: AroundGroup, spec: Exclude<AroundSpec, { kind: 'whole' }>, keepTimestamps: boolean,
): Promise<{ lines: string[]; unfound: number; error?: string }> {
  const halves: { previous: boolean; hits: HitRef[] }[] = [
    { previous: true, hits: g.hits.filter(h => h.previous) },
    { previous: false, hits: g.hits.filter(h => !h.previous) },
  ].filter(h => h.hits.length);
  const out: string[] = [];
  let unfound = 0;
  for (const half of halves) {
    const got = await fetchLive(g.target, half.previous);
    if (got.error) return { lines: [], unfound, error: got.error };
    const timed = got.lines.map(splitStamp);
    const at = half.hits.map(h => locateHit(timed, h));
    unfound += at.filter(i => i < 0).length;
    const ws = windowsFor(timed, at, spec);
    if (!ws.length) continue;
    if (halves.length > 1) {
      out.push(half.previous
        ? '===== previous container (before the last restart) ====='
        : '===== current container =====');
    }
    out.push(...renderWindows(keepTimestamps ? got.lines : timed.map(l => l.text), ws));
  }
  return { lines: out, unfound };
}

async function archiveGroup(
  g: AroundGroup, spec: AroundSpec,
): Promise<{ lines: string[]; error?: string; note?: string }> {
  const file = cleanPath(g.file ?? '');
  if (!file) return { lines: [], error: `Not a path inside the pod: ${g.file}` };
  const pod = { context: g.target.context, namespace: g.target.namespace, pod: g.target.pod };
  if (spec.kind === 'whole') {
    const got = await fetchFromPod(pod, file);
    if (got.error) return { lines: [], error: got.error };
    const lines = got.text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    /* Said in the file as well as the summary: a cut log that opens like a
       whole one is the thing this exporter promises never to write. */
    if (got.truncated) {
      lines.unshift(`===== only the end of ${file}: about ${(got.droppedLines ?? 0).toLocaleString()} earlier lines are not here =====`);
      return { lines, note: 'the end of a large file only' };
    }
    return { lines };
  }
  if (spec.kind === 'minutes') return { lines: [], error: 'An archived file is cut by lines, not minutes.' };
  const ws = fileWindows(g.hits.map(h => h.line ?? 0), spec.before, spec.after);
  if (!ws.length) return { lines: [], error: 'These hits carry no line numbers.' };
  const r = await run(execArgs(pod, ['sh', '-c', awkWindowsScript(file, ws)]), {
    timeoutMs: 180_000, maxBuffer: 256 * 1024 * 1024,
  });
  if (!r.ok && !(r.stdout ?? '').length) return { lines: [], error: explain(r.stderr ?? '', file) };
  const lines = (r.stdout ?? '').split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { lines };
}

/**
 * Write one file per group: the live log's windows, or an archived file's.
 *
 * Every group gets a result, so one pod that has gone does not lose the files
 * already written for the others.
 */
export async function exportAroundHits(
  groups: AroundGroup[],
  spec: AroundSpec,
  destDir: string,
  opts: {
    stamp: string;
    keepTimestamps: boolean;
    cancelled?: () => boolean;
    onProgress?: (done: number, total: number, pod: string) => void;
  },
): Promise<AroundResult[]> {
  await mkdir(destDir, { recursive: true });
  const results: AroundResult[] = [];
  let done = 0;
  for (const g of groups) {
    if (opts.cancelled?.()) throw new ExportCancelled();
    opts.onProgress?.(done, groups.length, g.target.pod);
    const archive = !!g.file;
    const result: AroundResult = { pod: g.target.pod, namespace: g.target.namespace, archive: archive || undefined };
    try {
      let lines: string[];
      if (archive) {
        const got = await archiveGroup(g, spec);
        if (got.error) throw new Error(got.error);
        lines = got.lines;
      } else if (spec.kind === 'whole') {
        const got = await fetchLive(g.target, false);
        if (got.error) throw new Error(got.error);
        lines = opts.keepTimestamps ? got.lines : got.lines.map(l => splitStamp(l).text);
      } else {
        const got = await liveGroup(g, spec, opts.keepTimestamps);
        if (got.error) throw new Error(got.error);
        lines = got.lines;
        if (got.unfound) result.unfound = got.unfound;
      }
      const file = join(destDir, aroundFileName(g.target.pod, opts.stamp, archive));
      result.bytes = await writeLines(file, lines);
      result.file = file;
      result.lines = lines.length;
      if (!lines.length) result.empty = true;
    } catch (err) {
      if (err instanceof ExportCancelled) throw err;
      result.error = (err as Error).message;
    }
    results.push(result);
    done++;
    opts.onProgress?.(done, groups.length, g.target.pod);
  }
  return results;
}

/** For the toast: what was written, and what could not be found again. */
export function summariseAround(results: AroundResult[], spec: AroundSpec): string {
  const ok = results.filter(r => r.file && !r.error);
  const failed = results.filter(r => r.error);
  const lines = ok.reduce((n, r) => n + (r.lines ?? 0), 0);
  const unfound = results.reduce((n, r) => n + (r.unfound ?? 0), 0);
  const parts = [`${ok.length} file${ok.length === 1 ? '' : 's'} written, ${describeSpec(spec)}`];
  if (lines) parts.push(`${lines.toLocaleString()} lines`);
  if (unfound) parts.push(`${unfound} hit${unfound === 1 ? '' : 's'} no longer in the log`);
  if (failed.length) parts.push(`${failed.length} failed: ${failed[0].error}`);
  return parts.join(' · ');
}
