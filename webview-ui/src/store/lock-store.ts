/**
 * Locks on single items, as the host knows them (`services/item-locks.ts`).
 *
 * `locks`: what you locked, by `<kind>:<id>`, for the lock mark and the menu.
 * `pending`: what arrived locked and is not open here yet, for each panel's
 * Locked list. `dialog`: the one password dialog, asked for from any panel.
 */
import { create } from 'zustand';
import { postMsg } from '../vscode';
import { useToastStore } from './toast-store';

export type LockKind = 'collection' | 'environment' | 'history' | 'scratchpad' | 'mockServer' | 'aiChat';

export interface PendingLockInfo {
  key: string;
  kind: LockKind;
  id: string;
  label: string;
  ownerName: string;
  workspaceId: string;
  lockId: string;
  /** own: from your own remote. shared: a teammate's workspace. team: a team's scratchpad folder. */
  from: 'own' | 'shared' | 'team';
}

export type LockDialog =
  | { mode: 'lock'; kind: LockKind; items: { id: string; label: string }[]; label: string; relock: boolean }
  | { mode: 'unlock'; pending: PendingLockInfo };

interface LockState {
  locks: Record<string, string>;
  pending: PendingLockInfo[];
  loaded: boolean;
  dialog: LockDialog | null;
  busy: boolean;
  load: () => void;
  askLock: (kind: LockKind, items: { id: string; label: string }[], label: string) => void;
  askUnlock: (pending: PendingLockInfo) => void;
  close: () => void;
  submit: (password: string) => void;
  removeLock: (kind: LockKind, ids: string[]) => void;
}

export const lockKey = (kind: LockKind, id: string) => `${kind}:${id}`;

export const useLockStore = create<LockState>((set, get) => ({
  locks: {},
  pending: [],
  loaded: false,
  dialog: null,
  busy: false,
  load: () => { if (!get().loaded) postMsg({ type: 'locks:get' }); },
  askLock: (kind, items, label) => {
    const relock = items.some(i => !!get().locks[lockKey(kind, i.id)]);
    set({ dialog: { mode: 'lock', kind, items, label, relock } });
  },
  askUnlock: (pending) => set({ dialog: { mode: 'unlock', pending } }),
  close: () => set({ dialog: null, busy: false }),
  submit: (password) => {
    const d = get().dialog;
    if (!d) return;
    set({ busy: true });
    if (d.mode === 'lock') postMsg({ type: 'locks:set', kind: d.kind, items: d.items, label: d.label, password });
    else postMsg({ type: 'locks:unlock', key: d.pending.key, password });
  },
  removeLock: (kind, ids) => postMsg({ type: 'locks:remove', kind, ids }),
}));

/** Whether any of these items is locked by you. */
export function isLocked(locks: Record<string, string>, kind: LockKind, ids: string[]): boolean {
  return ids.some(id => !!locks[lockKey(kind, id)]);
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data as { type?: string; locks?: { kind: LockKind; id: string; lockId: string }[]; pending?: PendingLockInfo[]; result?: { ok: boolean; message: string } };
    if (msg?.type === 'locks:data') {
      const locks: Record<string, string> = {};
      for (const l of msg.locks ?? []) locks[lockKey(l.kind, l.id)] = l.lockId;
      useLockStore.setState({ locks, pending: msg.pending ?? [], loaded: true });
    }
    if (msg?.type === 'locks:result' && msg.result) {
      const { ok, message } = msg.result;
      useToastStore.getState().addToast({ type: ok ? 'success' : 'error', message });
      /* A wrong password keeps the dialog open to try again; anything else closes it. */
      if (ok) useLockStore.getState().close();
      else useLockStore.setState({ busy: false });
    }
    /* A sync may have brought locked things in, or opened them. */
    if (msg?.type === 'gitSync:syncResult' || msg?.type === 'gitSync:autoSyncTick') postMsg({ type: 'locks:get' });
  });
}
