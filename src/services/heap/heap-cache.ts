/**
 * `.dkheap` sidecar — the parsed index, serialized next to the dump.
 *
 * Parsing is three full reads of the file. Doing that again every time someone
 * reopens a dump they looked at yesterday is the difference between a tool you
 * reach for and one you avoid, so the index is written once and memory-mapped
 * back on the next open.
 *
 * The format is deliberately dumb: a JSON header describing the arrays, then the
 * arrays themselves back to back. Typed arrays are already the on-disk shape —
 * there is nothing to encode, only to concatenate — so writing is a few memcpys
 * and reading is a slice per column.
 *
 * Both directions go column by column through a file descriptor, never through
 * one Buffer of the whole file: for a 3 GB dump that Buffer passes the 2 GiB an
 * ArrayBuffer may be in VS Code's runtime, the write failed silently, and every
 * reopen parsed the dump again.
 *
 * A sidecar is only reused when it matches the dump it came from. It carries the
 * dump's size and mtime and a format version, and any mismatch means a re-parse
 * rather than a wrong answer: a stale index would be indistinguishable from a
 * correct one right up until the numbers were wrong.
 */
import { openSync, readSync, writeSync, closeSync, fstatSync, statSync, existsSync, unlinkSync } from 'fs';
import type { HeapIndex, HeapClass, GcRoot } from './heap-index';

/** Bump on any change to the arrays or their meaning. Old sidecars are then ignored. */
const FORMAT_VERSION = 1;
const MAGIC = 'DKHEAP\0';

interface SidecarHeader {
  magic: string;
  version: number;
  /** Identity of the dump this was built from. */
  source: { size: number; mtimeMs: number };
  count: number;
  totalBytes: number;
  idSize: number;
  timestamp: number;
  textCandidates: number;
  textSamples: string[];
  classes: HeapClass[];
  roots: GcRoot[];
  /** Byte length of each column, in the order they are written. */
  columns: { name: string; kind: string; bytes: number }[];
}

const COLUMNS = [
  { name: 'classOf', ctor: Int32Array },
  { name: 'shallow', ctor: Int32Array },
  { name: 'kind', ctor: Uint8Array },
  { name: 'flags', ctor: Uint8Array },
  { name: 'refOffset', ctor: Uint32Array },
  { name: 'refTarget', ctor: Int32Array },
  { name: 'refWeak', ctor: Uint8Array },
] as const;

export function sidecarPath(dumpPath: string): string {
  return `${dumpPath}.dkheap`;
}

/** Larger single writes and reads gain nothing and only grow the kernel's copy. */
const IO_CHUNK = 64 * 1024 * 1024;

function writeAll(fd: number, view: ArrayBufferView): void {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let at = 0;
  while (at < bytes.length) {
    at += writeSync(fd, bytes, at, Math.min(IO_CHUNK, bytes.length - at));
  }
}

/** Fill `view` from `pos`; false when the file ends first. */
function readAll(fd: number, view: ArrayBufferView, pos: number): boolean {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let at = 0;
  while (at < bytes.length) {
    const n = readSync(fd, bytes, at, Math.min(IO_CHUNK, bytes.length - at), pos + at);
    if (n <= 0) return false;
    at += n;
  }
  return true;
}

/**
 * Write the index beside the dump.
 *
 * Failure is never fatal — a cache that cannot be written just means the next
 * open re-parses, which is exactly what happened before this existed.
 */
export function writeSidecar(dumpPath: string, index: HeapIndex): boolean {
  try {
    const src = statSync(dumpPath);
    const arrays = COLUMNS.map(c => index[c.name as keyof HeapIndex] as unknown as ArrayBufferView);

    const header: SidecarHeader = {
      magic: MAGIC,
      version: FORMAT_VERSION,
      source: { size: src.size, mtimeMs: Math.floor(src.mtimeMs) },
      count: index.count,
      totalBytes: index.totalBytes,
      idSize: index.idSize,
      timestamp: index.timestamp,
      textCandidates: index.textCandidates,
      // Kept so the redaction scan does not need the dump re-read. These are
      // sampled contents, so the sidecar is as sensitive as the dump itself and
      // lives beside it rather than anywhere shared.
      textSamples: index.textSamples,
      classes: index.classes,
      roots: index.roots,
      columns: COLUMNS.map((c, i) => ({ name: c.name, kind: c.ctor.name, bytes: arrays[i].byteLength })),
    };

    const headerJson = Buffer.from(JSON.stringify(header), 'utf8');
    const lengthPrefix = Buffer.alloc(8);
    lengthPrefix.writeUInt32BE(headerJson.length, 0);

    const path = sidecarPath(dumpPath);
    const fd = openSync(path, 'w');
    let ok = false;
    try {
      writeAll(fd, lengthPrefix);
      writeAll(fd, headerJson);
      for (const a of arrays) writeAll(fd, a);
      ok = true;
    } finally {
      closeSync(fd);
      // A half-written sidecar would be rejected on read anyway; do not leave it.
      if (!ok) { try { unlinkSync(path); } catch { /* nothing to remove */ } }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Read a sidecar, or return null when there isn't a usable one.
 *
 * Every rejection path is silent and falls back to parsing. The only thing that
 * must never happen is returning an index that does not match the dump.
 */
export function readSidecar(dumpPath: string): HeapIndex | null {
  const path = sidecarPath(dumpPath);
  try {
    if (!existsSync(path)) return null;
    const src = statSync(dumpPath);
    const fd = openSync(path, 'r');
    try {
      const fileSize = fstatSync(fd).size;
      if (fileSize < 8) return null;

      const prefix = Buffer.alloc(8);
      if (!readAll(fd, prefix, 0)) return null;
      const headerLen = prefix.readUInt32BE(0);
      if (headerLen <= 0 || headerLen + 8 > fileSize) return null;
      const headerBuf = Buffer.alloc(headerLen);
      if (!readAll(fd, headerBuf, 8)) return null;
      const header = JSON.parse(headerBuf.toString('utf8')) as SidecarHeader;

      if (header.magic !== MAGIC || header.version !== FORMAT_VERSION) return null;
      // A dump edited or replaced under the same name must not reuse the index.
      if (header.source.size !== src.size || header.source.mtimeMs !== Math.floor(src.mtimeMs)) return null;

      const index: Record<string, unknown> = {
        count: header.count,
        totalBytes: header.totalBytes,
        idSize: header.idSize,
        timestamp: header.timestamp,
        textCandidates: header.textCandidates,
        textSamples: header.textSamples ?? [],
        classes: header.classes,
        roots: header.roots,
      };

      let at = 8 + headerLen;
      for (const col of COLUMNS) {
        const meta = header.columns.find(c => c.name === col.name);
        if (!meta || meta.kind !== col.ctor.name) return null;
        if (at + meta.bytes > fileSize) return null;
        // Read straight into the column: no intermediate copy of the file.
        const arr = new col.ctor(meta.bytes / col.ctor.BYTES_PER_ELEMENT);
        if (!readAll(fd, arr, at)) return null;
        index[col.name] = arr;
        at += meta.bytes;
      }
      if (at !== fileSize) return null;   // trailing bytes mean a different format

      return index as unknown as HeapIndex;
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** Remove a sidecar — used when it is found to be unusable. */
export function clearSidecar(dumpPath: string): void {
  try { unlinkSync(sidecarPath(dumpPath)); } catch { /* nothing to remove */ }
}
