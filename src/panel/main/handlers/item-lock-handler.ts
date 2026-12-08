/**
 * Locks on single items — the webview side of `services/item-locks.ts`.
 *
 *   locks:get     what is locked here (yours), and what arrived locked
 *   locks:set     lock items with a password (a folder or a day is one lock)
 *   locks:remove  take your lock off
 *   locks:unlock  open something that arrived locked, with its password
 *
 * Never logs or echoes a password.
 */
import { listLocks, listPending, lockItems, removeLocks, LOCK_KINDS, type LockKind } from '../../../services/item-locks';
import { unlockLockedItem } from '../../../services/git-sync';
import { handleScratchpadsGet } from './scratchpad-handler';
import { handleAiLoadConversations } from './ai-handler';

type PostMessage = (msg: unknown) => void;

export function handleLocksGet(post: PostMessage): void {
  post({
    type: 'locks:data',
    locks: listLocks().map(l => ({ kind: l.kind, id: l.id, lockId: l.lockId, label: l.label })),
    pending: listPending().map(p => ({
      key: p.key, kind: p.kind, id: p.id, label: p.label, ownerName: p.ownerName,
      workspaceId: p.workspaceId, lockId: p.lockId,
      from: p.source.startsWith('shared:') ? 'shared' : p.source.startsWith('team:') ? 'team' : 'own',
    })),
  });
}

const asKind = (k: unknown): LockKind | undefined => (LOCK_KINDS as string[]).includes(String(k)) ? k as LockKind : undefined;

export function handleLocksSet(msg: { kind?: unknown; items?: unknown; label?: unknown; password?: unknown }, post: PostMessage): void {
  const kind = asKind(msg.kind);
  const items = Array.isArray(msg.items)
    ? msg.items.map(i => ({ id: String((i as { id?: unknown })?.id ?? ''), label: String((i as { label?: unknown })?.label ?? '') })).filter(i => i.id)
    : [];
  const result = kind
    ? lockItems(kind, items, String(msg.label ?? ''), String(msg.password ?? ''))
    : { ok: false, message: 'That cannot be locked.' };
  post({ type: 'locks:result', result });
  handleLocksGet(post);
}

export function handleLocksRemove(msg: { kind?: unknown; ids?: unknown }, post: PostMessage): void {
  const kind = asKind(msg.kind);
  const n = kind && Array.isArray(msg.ids) ? removeLocks(kind, msg.ids.map(String)) : 0;
  post({ type: 'locks:result', result: { ok: n > 0, message: n ? 'Lock removed. It syncs readable from the next sync.' : 'That was not locked.' } });
  handleLocksGet(post);
}

/** After an unlock, everything that may have come in: the lists, scratchpads and chats. */
export function handleLocksUnlock(msg: { key?: unknown; password?: unknown }, post: PostMessage, refresh: () => void): void {
  const result = unlockLockedItem(String(msg.key ?? ''), String(msg.password ?? ''));
  post({ type: 'locks:result', result });
  handleLocksGet(post);
  if (!result.ok) return;
  refresh();
  handleScratchpadsGet(post);
  handleAiLoadConversations({}, post);
}
