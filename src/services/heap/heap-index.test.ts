/**
 * IdMap is the one structure in the parse sized from a guess — the file size —
 * and the one that has to fit inside VS Code's runtime, which will not allocate
 * a single ArrayBuffer of 2 GiB. A 3 GB dump asked for exactly that and failed
 * before reading a record. These pin the two things the fix relies on: keys
 * survive being split into 32-bit halves, and a low guess grows instead of
 * filling up.
 */
import { describe, it, expect } from 'vitest';
import { IdMap } from './heap-index';

describe('IdMap', () => {
  it('keeps 48-bit addresses exact, including ones that differ only above 32 bits', () => {
    const m = new IdMap(16);
    const low = 0x7_0000_1000;
    const high = 0x8_0000_1000;           // same low 32 bits as `low`
    const top = 0xffff_ffff_fff8;         // the highest 8-aligned 48-bit address
    m.set(low, 1);
    m.set(high, 2);
    m.set(top, 3);
    expect(m.get(low)).toBe(1);
    expect(m.get(high)).toBe(2);
    expect(m.get(top)).toBe(3);
    expect(m.get(0x9_0000_1000)).toBe(-1);
  });

  it('grows when the estimate was low, and keeps every entry', () => {
    const m = new IdMap(8);
    const n = 50_000;
    for (let i = 0; i < n; i++) m.set(0x7_0000_0000 + i * 16, i);
    expect(m.size).toBe(n);
    for (let i = 0; i < n; i += 997) expect(m.get(0x7_0000_0000 + i * 16)).toBe(i);
    expect(m.get(0x7_0000_0000 + n * 16)).toBe(-1);
  });

  it('overwrites without counting twice, and never stores the null id', () => {
    const m = new IdMap(4);
    m.set(0x7_0000_0010, 1);
    m.set(0x7_0000_0010, 2);
    m.set(0, 9);
    expect(m.size).toBe(1);
    expect(m.get(0x7_0000_0010)).toBe(2);
    expect(m.get(0)).toBe(-1);
  });
});
