/**
 * Locking one item — a collection, an environment, a scratchpad — with a
 * password of its own, for whoever else reads the repo it syncs to.
 *
 * ── What a lock is ──
 *
 * Each lock has a random key. The item is encrypted with that key wherever
 * Git Sync writes it — your own remote, a shared workspace, a team's
 * scratchpad folder — and the key is written beside it twice:
 *
 *   pw   wrapped with the password you chose, for teammates, who enter it once
 *   own  wrapped with your vault passphrase (`syncCipher`), so your own
 *        machines open it without asking. Absent when no vault is set up: then
 *        your other machine asks for the password once, like anybody else.
 *
 * On this machine the item stays as it was: a lock is about what leaves it.
 *
 * ── An item that cannot be opened here ──
 *
 * Kept as it arrived (`locked_items`), shown in its panel with Unlock…, and
 * written back out on the next export exactly as it came in. Not writing it
 * would delete it from the remote for everybody: an export rewrites your
 * folder from what this machine has.
 *
 * ── Stable output ──
 *
 * Encryption is randomised, so the same item would come out different on every
 * sync and every sync would commit it again. The last sealed copy is kept with
 * a hash of what it sealed and reused while the item has not changed.
 */
import * as crypto from 'crypto';
import { findAll, findById, upsert, remove } from '../storage/db';
import { syncCipher } from './vault';

export type LockKind = 'collection' | 'environment' | 'history' | 'scratchpad' | 'mockServer' | 'aiChat';
export const LOCK_KINDS: LockKind[] = ['collection', 'environment', 'history', 'scratchpad', 'mockServer', 'aiChat'];

/** Which item a lock covers. A group (a folder, a day of history) is one lock over several items. */
interface ItemLock { kind: LockKind; id: string; lockId: string; label: string }

/** What a lock's key is, and the two wrapped copies written beside every item under it. */
interface LockKey {
  lockId: string;
  key: string;
  pw: { salt: string; wrapped: string };
  /** The `own` copy, and the sync id it was made for. */
  own?: { by: string; wrapped: string };
  label: string;
  /** Made on this machine (yours to change or remove), or unlocked here with the password. */
  mine: boolean;
}

export interface LockedSeal {
  v: 1;
  lockId: string;
  kind: LockKind;
  label: string;
  owner: { id: string; name: string };
  data: string;
  pw: { salt: string; wrapped: string };
  own?: { by: string; wrapped: string };
}
/** What stands in for a locked item in a synced file: its id, its name, and the sealed whole. */
export interface LockedStub { id: string; name: string; __locked: LockedSeal }

/** A locked item this machine could not open. */
export interface PendingLock {
  key: string;
  kind: LockKind;
  id: string;
  label: string;
  lockId: string;
  ownerName: string;
  /** Where it came from, so the next import of that place replaces it: `own:<ws>:collection`, `shared:<ws>:environment`… */
  source: string;
  /** The workspace it belongs in, for the panels; empty for things that are not in one. */
  workspaceId: string;
  /** A folder's parent collection, so an export can put it back where it was. */
  parentId?: string;
  protocol?: string;
  stub: LockedStub;
}

const LOCKS = 'item_locks';
const KEYS = 'item_lock_keys';
const PENDING = 'locked_items';
const CACHE = 'item_lock_cache';

const itemKey = (kind: LockKind, id: string) => `${kind}:${id}`;

/** Who this machine syncs as. Git Sync sets it before it writes or reads a folder. */
let _owner: { id: string; name: string } = { id: '', name: '' };
export function setLockOwner(owner: { id: string; name: string }): void { _owner = { id: owner.id, name: owner.name }; }

/** A history entry's lock id: its local row id differs on every machine; these two do not. */
export function historyLockId(row: { created_at?: string; request_id?: string | null }): string {
  return `${row.created_at ?? ''}|${row.request_id ?? ''}`;
}

// ─── Crypto ──────────────────────────────────────────────────────────────────

function derive(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, Buffer.from(salt, 'base64'), 32, { N: 16384, r: 8, p: 1 });
}
function encrypt(plain: Buffer, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
/** Throws on a wrong key: GCM checks it. */
function decrypt(encoded: string, key: Buffer): Buffer {
  const raw = Buffer.from(encoded, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
}
const hash = (s: string) => crypto.createHash('sha256').update(s).digest('base64');

// ─── Your locks ──────────────────────────────────────────────────────────────

export function listLocks(): ItemLock[] {
  return findAll<ItemLock>(LOCKS).filter(l => l && LOCK_KINDS.includes(l.kind) && typeof l.id === 'string');
}

export function lockOf(kind: LockKind, id: string): ItemLock | undefined {
  return findById<ItemLock>(LOCKS, itemKey(kind, id)) ?? undefined;
}

/**
 * Lock items with a password. Several at once share one lock: a folder, or a
 * day of history, opens with one password. Locking again replaces the password.
 */
export function lockItems(kind: LockKind, items: { id: string; label: string }[], label: string, password: string): { ok: boolean; message: string } {
  if (!LOCK_KINDS.includes(kind)) return { ok: false, message: 'That cannot be locked.' };
  if (password.length < 4) return { ok: false, message: 'Use a password of at least 4 characters.' };
  const list = items.filter(i => i && typeof i.id === 'string' && i.id);
  if (!list.length) return { ok: false, message: 'Nothing to lock.' };

  const key = crypto.randomBytes(32);
  const salt = crypto.randomBytes(16).toString('base64');
  const lockId = `lk-${crypto.randomUUID()}`;
  upsert<LockKey>(KEYS, lockId, {
    lockId, key: key.toString('base64'),
    pw: { salt, wrapped: encrypt(key, derive(password, salt)) },
    label, mine: true,
  });
  for (const i of list) {
    const old = lockOf(kind, i.id);
    upsert<ItemLock>(LOCKS, itemKey(kind, i.id), { kind, id: i.id, lockId, label: i.label || label });
    remove(CACHE, itemKey(kind, i.id));
    if (old && old.lockId !== lockId && !listLocks().some(l => l.lockId === old.lockId)) remove(KEYS, old.lockId);
  }
  const what = list.length === 1 ? `"${list[0].label || label}"` : `${list.length} items in "${label}"`;
  return { ok: true, message: `Locked ${what}. Anyone else who syncs it enters the password once; your own machines open it with your vault passphrase.` };
}

export function removeLocks(kind: LockKind, ids: string[]): number {
  let n = 0;
  for (const id of ids) {
    const old = lockOf(kind, id);
    if (!old) continue;
    remove(LOCKS, itemKey(kind, id));
    remove(CACHE, itemKey(kind, id));
    if (!listLocks().some(l => l.lockId === old.lockId)) remove(KEYS, old.lockId);
    n++;
  }
  return n;
}

// ─── Going out ───────────────────────────────────────────────────────────────

/** The `own` copy of a key, made fresh only when the vault or sync id changed. */
function ownWrap(k: LockKey, me: string): LockKey['own'] {
  if (k.own?.by === me) return k.own;
  const cipher = syncCipher(me);
  if (!cipher) return k.own;
  const own = { by: me, wrapped: cipher.encrypt(k.key) };
  upsert<LockKey>(KEYS, k.lockId, { ...k, own });
  return own;
}

/**
 * The item as it may leave this machine: itself, or sealed if it is locked.
 * `name` is what a reader without the password still sees.
 */
export function seal<T>(kind: LockKind, id: string, name: string, payload: T, owner = _owner): T | LockedStub {
  const lock = lockOf(kind, id);
  if (!lock) return payload;
  const k = findById<LockKey>(KEYS, lock.lockId);
  if (!k) return payload;
  const text = JSON.stringify(payload);
  const h = hash(`${k.lockId}\n${text}`);
  const own = ownWrap(k, owner.id);
  const cached = findById<{ hash: string; stub: LockedStub }>(CACHE, itemKey(kind, id));
  if (cached && cached.hash === h && JSON.stringify(cached.stub.__locked.own) === JSON.stringify(own)) return cached.stub;
  /* What a reader without the password sees: the item's name, or the lock's for things with none worth showing. */
  const shown = name || lock.label;
  const stub: LockedStub = {
    id, name: shown,
    __locked: {
      v: 1, lockId: k.lockId, kind, label: shown, owner,
      data: encrypt(Buffer.from(text, 'utf8'), Buffer.from(k.key, 'base64')),
      pw: k.pw, ...(own ? { own } : {}),
    },
  };
  upsert(CACHE, itemKey(kind, id), { hash: h, stub });
  return stub;
}

export function isStub(x: unknown): x is LockedStub {
  const s = (x as LockedStub | undefined)?.__locked;
  return !!s && s.v === 1 && typeof s.lockId === 'string' && typeof s.data === 'string' && !!s.pw && LOCK_KINDS.includes(s.kind);
}

// ─── Coming in ───────────────────────────────────────────────────────────────

/** The key for a seal, if this machine has it or your vault opens it. */
function keyFor(s: LockedSeal, me: string): Buffer | undefined {
  const known = findById<LockKey>(KEYS, s.lockId);
  if (known) return Buffer.from(known.key, 'base64');
  if (s.own && s.own.by === me) {
    const cipher = syncCipher(me);
    if (cipher) {
      try {
        const key = cipher.decrypt(s.own.wrapped);
        upsert<LockKey>(KEYS, s.lockId, { lockId: s.lockId, key, pw: s.pw, own: s.own, label: s.label, mine: true });
        return Buffer.from(key, 'base64');
      } catch { /* another passphrase: ask like anybody else */ }
    }
  }
  return undefined;
}

/**
 * What a stub holds, if it can be opened here; otherwise undefined, and the
 * stub is kept under `place` for its panel and the next export.
 */
export function open<T>(stub: LockedStub, place: Omit<PendingLock, 'key' | 'kind' | 'id' | 'label' | 'lockId' | 'ownerName' | 'stub'>, me = _owner.id): T | undefined {
  const s = stub.__locked;
  const key = keyFor(s, me);
  if (key) {
    try {
      const value = JSON.parse(decrypt(s.data, key).toString('utf8')) as T;
      /* Yours: remember the lock, so the item stays locked when it goes out again. */
      if (s.owner?.id === me && !lockOf(s.kind, stub.id)) {
        upsert<ItemLock>(LOCKS, itemKey(s.kind, stub.id), { kind: s.kind, id: stub.id, lockId: s.lockId, label: s.label });
      }
      remove(PENDING, `${place.source}|${stub.id}`);
      return value;
    } catch { /* a key that does not open it: treat as locked */ }
  }
  upsert<PendingLock>(PENDING, `${place.source}|${stub.id}`, {
    key: `${place.source}|${stub.id}`, kind: s.kind, id: stub.id, label: s.label || stub.name || 'Locked item',
    lockId: s.lockId, ownerName: s.owner?.name || 'someone', stub, ...place,
  });
  return undefined;
}

/** What a stub holds if this machine can open it, with nothing recorded either way. */
export function peek<T>(stub: LockedStub, me = _owner.id): T | undefined {
  const key = keyFor(stub.__locked, me);
  if (!key) return undefined;
  try { return JSON.parse(decrypt(stub.__locked.data, key).toString('utf8')) as T; } catch { return undefined; }
}

/** Forget everything left locked under a prefix: a teammate's workspace you stopped following. */
export function clearPendingPrefix(prefix: string): void {
  for (const p of findAll<PendingLock>(PENDING)) if (p?.source?.startsWith(prefix)) remove(PENDING, p.key);
}

/** Forget what an import of `source` left locked, before it runs again. */
export function clearPending(source: string): void {
  for (const p of findAll<PendingLock>(PENDING)) if (p?.source === source) remove(PENDING, p.key);
}

export function listPending(filter?: (p: PendingLock) => boolean): PendingLock[] {
  return findAll<PendingLock>(PENDING).filter(p => p && isStub(p.stub) && (!filter || filter(p)));
}

/** Stubs from `source` still locked here, to write back out unchanged. */
export function pendingStubs(source: string): PendingLock[] {
  return listPending(p => p.source === source);
}

/**
 * Open a locked item with its password. On success every item under the same
 * lock opens too, here and on every later sync; the caller re-imports.
 */
export function unlockWithPassword(pendingKey: string, password: string): { ok: boolean; message: string; lockId?: string } {
  const p = findById<PendingLock>(PENDING, pendingKey);
  if (!p || !isStub(p.stub)) return { ok: false, message: 'That item is no longer locked here. Sync to refresh the list.' };
  const s = p.stub.__locked;
  let key: Buffer;
  try {
    key = decrypt(s.pw.wrapped, derive(password, s.pw.salt));
  } catch {
    return { ok: false, message: 'That password does not open it.' };
  }
  upsert<LockKey>(KEYS, s.lockId, { lockId: s.lockId, key: key.toString('base64'), pw: s.pw, label: s.label, mine: false });
  return { ok: true, message: `Unlocked "${p.label}" from ${p.ownerName}.`, lockId: s.lockId };
}

/** Whether this machine holds the key for a lock. */
export function hasKey(lockId: string): boolean {
  return !!findById<LockKey>(KEYS, lockId);
}
