/**
 * Columnar heap index — the store every later stage queries.
 *
 * Objects become rows in parallel typed arrays and references become a
 * compressed-sparse-row adjacency list, because that is the only shape that
 * holds a real dump. A 4 GB hprof is ~45M objects and ~130M references; one JS
 * object per heap object would need tens of gigabytes and collapse the GC, while
 * CSR stores the whole edge set in a single flat Int32Array with no per-edge
 * overhead — roughly 620 MB resident for that dump.
 *
 * Everything is index-based, never id-based, after parsing: an object is its row
 * number. Ids only exist to resolve references during the parse, which is what
 * IdMap is for.
 */

/**
 * Open-addressing hash from 64-bit object id to dense row index.
 *
 * A Map<bigint, number> would allocate two boxed values per entry and is the
 * single fastest way to make a large parse run out of memory. This keeps keys in
 * typed arrays instead, split into their high and low 32 bits: heap addresses on
 * 64-bit VMs fit in 48 bits, so a Number key splits losslessly.
 *
 * Split rather than one Float64Array because VS Code's runtime (Electron) will
 * not allocate any single ArrayBuffer of 2 GiB or more. A Float64Array of 2^28
 * slots is exactly 2 GiB, which is what a 3 GB dump asked for, and the parse
 * died before reading a record with "Array buffer allocation failed". Two
 * Uint32Arrays hold the same keys at 1 GiB each.
 *
 * Id 0 is the null reference and never names an object, which makes 0 a safe
 * empty sentinel and avoids a separate occupancy bitmap.
 */
/** 2^28 slots: each column stays at or under 1 GiB. */
const MAX_SLOTS = 1 << 28;
const MAX_LOAD = 0.75;

export class IdMap {
  private hi!: Uint32Array;
  private lo!: Uint32Array;
  private vals!: Int32Array;
  private mask = 0;
  private limit = 0;
  private _size = 0;

  constructor(expected: number) {
    // Room for the estimate at about two-thirds full, rounded up to a power of
    // two so the probe can mask. The estimate is a guess from the file size, so
    // the table grows if it turns out low rather than silently filling up.
    let cap = 16;
    while (cap < expected * 1.5 && cap < MAX_SLOTS) cap *= 2;
    this.allocate(cap);
  }

  private allocate(cap: number): void {
    this.hi = new Uint32Array(cap);
    this.lo = new Uint32Array(cap);
    this.vals = new Int32Array(cap);
    this.mask = cap - 1;
    this.limit = Math.floor(cap * MAX_LOAD);
  }

  get size(): number { return this._size; }

  /** Fibonacci-ish scramble — object ids are addresses and cluster hard on their low bits. */
  private slot(lo: number, hi: number): number {
    return ((Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b)) >>> 0) & this.mask;
  }

  private grow(): void {
    const cap = this.mask + 1;
    if (cap >= MAX_SLOTS) {
      throw new Error(
        `this dump has more than ${this.limit.toLocaleString('en-US')} objects, more than Daakia can index in VS Code's memory`,
      );
    }
    const { hi, lo, vals } = this;
    this.allocate(cap * 2);
    for (let i = 0; i < cap; i++) {
      if (lo[i] !== 0 || hi[i] !== 0) this.place(lo[i], hi[i], vals[i]);
    }
  }

  /** Insert or overwrite; returns true when the key was new. */
  private place(l: number, h: number, value: number): boolean {
    let i = this.slot(l, h);
    for (;;) {
      const kl = this.lo[i], kh = this.hi[i];
      if (kl === 0 && kh === 0) { this.lo[i] = l; this.hi[i] = h; this.vals[i] = value; return true; }
      if (kl === l && kh === h) { this.vals[i] = value; return false; }
      i = (i + 1) & this.mask;
    }
  }

  set(key: number, value: number): void {
    if (key === 0) return;
    if (this._size >= this.limit) this.grow();
    if (this.place(key >>> 0, (key / 0x100000000) >>> 0, value)) this._size++;
  }

  /** Row index for this id, or -1. Callers must treat -1 as "outside the dump". */
  get(key: number): number {
    if (key === 0) return -1;
    const l = key >>> 0, h = (key / 0x100000000) >>> 0;
    let i = this.slot(l, h);
    for (;;) {
      const kl = this.lo[i], kh = this.hi[i];
      if (kl === l && kh === h) return this.vals[i];
      if (kl === 0 && kh === 0) return -1;
      i = (i + 1) & this.mask;
    }
  }
}

/** Object kinds, kept in a byte alongside the flags. */
export const KIND_INSTANCE = 0;
export const KIND_OBJECT_ARRAY = 1;
export const KIND_PRIMITIVE_ARRAY = 2;
export const KIND_CLASS = 3;

/** Bit flags per object. */
export const FLAG_GC_ROOT = 1 << 0;
export const FLAG_REACHABLE = 1 << 1;

export interface HeapClass {
  /** Object id of the java.lang.Class instance for this type. */
  classId: number;
  /** JVM-internal name as it appears in the dump, e.g. "java/lang/String". */
  name: string;
  superId: number;
  instanceSize: number;
  /** Own instance fields only — the superclass chain is walked separately. */
  fields: { nameId: number; type: number }[];
  /** Filled after parsing: how many instances and how many bytes they occupy. */
  instanceCount: number;
  shallowBytes: number;
}

/** A GC root, kept separately because roots are few and carry a reason. */
export interface GcRoot {
  objectIndex: number;
  /** Heap sub-record tag that produced it — 0x05 sticky class, 0x03 java frame, etc. */
  tag: number;
}

/**
 * The parsed dump. Field arrays are all length `count` and share row indices;
 * `refOffset` has length `count + 1` in the usual CSR fashion, so an object's
 * outbound edges are refTarget[refOffset[i] .. refOffset[i+1]).
 */
export interface HeapIndex {
  /** Number of objects (rows). */
  count: number;
  /** Row → index into `classes`. */
  classOf: Int32Array;
  /** Row → shallow size in bytes. */
  shallow: Int32Array;
  /** Row → KIND_* */
  kind: Uint8Array;
  /** Row → FLAG_* bitfield. */
  flags: Uint8Array;
  /** CSR offsets, length count + 1. */
  refOffset: Uint32Array;
  /** CSR targets — row indices. -1 for references that leave the dump. */
  refTarget: Int32Array;
  /**
   * Parallel to refTarget: 1 where the edge is the referent of a weak, soft or
   * phantom Reference. Those edges do not keep their target alive, so they are
   * excluded from reachability and from the dominator tree. Counting them would
   * overstate retained size and can blame a cache for holding what it does not.
   */
  refWeak: Uint8Array;

  classes: HeapClass[];
  roots: GcRoot[];

  /** Sum of `shallow`, i.e. total bytes of all objects in the dump. */
  totalBytes: number;
  /** Identifier width the dump declared: 4 or 8. */
  idSize: number;
  /** Milliseconds since epoch, from the dump header. */
  timestamp: number;
  /**
   * A bounded sample of textual byte[]/char[] contents, for the local secret
   * scan only. This never crosses the redaction gate — the gate exists
   * precisely because this is the most sensitive data in the dump.
   */
  textSamples: string[];
  /** How many textual arrays existed, so the sample can report its own coverage. */
  textCandidates: number;
}

/** `java/lang/String` → `java.lang.String`. Display only; keys stay internal. */
export function displayClassName(internal: string): string {
  return internal.replace(/\//g, '.');
}
