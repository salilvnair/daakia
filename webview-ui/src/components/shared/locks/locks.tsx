/**
 * The lock on single items, in the panels: the menu entries, the one password
 * dialog, and the list of what arrived locked.
 *
 * A lock is about what leaves this machine (see `services/item-locks.ts` on the
 * host): the item stays open here, is encrypted wherever Git Sync writes it,
 * and opens for anybody else with the password. Your own machines open it with
 * your vault passphrase.
 */
import { useEffect, useState } from 'react';
import { ModalView, ButtonView, TextInputView, LockIcon, LockOpenIcon, type ContextMenuItem as DuiContextMenuItem } from '@salilvnair/dui';
import { useLockStore, isLocked, type LockKind, type PendingLockInfo } from '../../../store/lock-store';
import './locks.css';

const ACCENT = 'var(--color-info)';

/** The menu entries for one item, or a group locked as one (a folder, a day). */
export function lockMenuItems(kind: LockKind, items: { id: string; label: string }[], label: string, close: () => void, size = 13): DuiContextMenuItem[] {
  const { locks, askLock, removeLock } = useLockStore.getState();
  if (!items.length) return [];
  const locked = isLocked(locks, kind, items.map(i => i.id));
  return locked
    ? [{
        id: 'lock', label: 'Lock', icon: <LockIcon size={size} style={{ color: ACCENT }} />,
        children: [
          { id: 'lock-change', label: 'Change password…', icon: <LockIcon size={size} style={{ color: ACCENT }} />, onClick: () => { askLock(kind, items, label); close(); } },
          { id: 'lock-remove', label: 'Remove lock', icon: <LockOpenIcon size={size} style={{ color: 'var(--color-warning)' }} />, onClick: () => { removeLock(kind, items.map(i => i.id)); close(); } },
        ],
      }]
    : [{ id: 'lock', label: 'Lock…', icon: <LockIcon size={size} style={{ color: ACCENT }} />, onClick: () => { askLock(kind, items, label); close(); } }];
}

/** The small lock beside a locked item's name. */
export function LockMark({ kind, id, size = 11 }: { kind: LockKind; id: string; size?: number }) {
  const on = useLockStore(s => !!s.locks[`${kind}:${id}`]);
  if (!on) return null;
  return (
    <span className="dk-lock-mark" title="Locked: anyone else who syncs it needs the password" aria-label="Locked">
      <LockIcon size={size} />
    </span>
  );
}

/** Ask the host once, early, so marks and menus know what is locked. */
export function useLocks(): void {
  useEffect(() => { useLockStore.getState().load(); }, []);
}

/** The password dialog, mounted once for the whole app. */
export function LockDialogHost() {
  const dialog = useLockStore(s => s.dialog);
  const busy = useLockStore(s => s.busy);
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  useEffect(() => { setPw(''); setAgain(''); }, [dialog]);
  useLocks();
  if (!dialog) return null;

  const { close, submit } = useLockStore.getState();
  const locking = dialog.mode === 'lock';
  const mismatch = locking && again.length > 0 && pw !== again;
  const ready = locking ? pw.length >= 4 && pw === again : pw.length > 0;
  const go = () => { if (ready && !busy) submit(pw); };

  const title = locking
    ? `${dialog.relock ? 'Change the password on' : 'Lock'} ${dialog.items.length > 1 ? `"${dialog.label}" (${dialog.items.length} items)` : `"${dialog.items[0]?.label || dialog.label}"`}`
    : `Unlock "${dialog.pending.label}"`;

  return (
    <ModalView
      open
      onClose={close}
      title={title}
      headerIcon={locking ? <LockIcon size={15} style={{ color: ACCENT }} /> : <LockOpenIcon size={15} style={{ color: ACCENT }} />}
      headerColor={ACCENT}
      size="sm"
      elevated
      footerRight={
        <>
          <ButtonView size="sm" variant="ghost" onClick={close}>Cancel</ButtonView>
          <ButtonView size="sm" variant="primary" accentColor={ACCENT} disabled={!ready || busy} onClick={go}>
            {busy ? (locking ? 'Locking…' : 'Unlocking…') : locking ? (dialog.relock ? 'Change password' : 'Lock') : 'Unlock'}
          </ButtonView>
        </>
      }
    >
      <form className="dk-lock-form" onSubmit={e => { e.preventDefault(); go(); }}>
        <p className="dk-lock-note">
          {locking
            ? 'Stays open on this machine and, with your vault passphrase, on your other machines. Wherever Git Sync writes it, it is encrypted; anyone else enters this password once to open it.'
            : `${dialog.pending.ownerName} locked this. Enter the password they gave you; it stays open on this machine afterwards, and later syncs open it too.`}
        </p>
        <TextInputView type="password" autoFocus size="md" accentColor={ACCENT} placeholder="Password"
          value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
        {locking && (
          <TextInputView type="password" size="md" accentColor={ACCENT} placeholder="The same password again"
            value={again} onChange={e => setAgain(e.target.value)} autoComplete="new-password" />
        )}
        {locking && pw.length > 0 && pw.length < 4 && <span className="dk-lock-warn">At least 4 characters.</span>}
        {mismatch && <span className="dk-lock-warn">The two passwords differ.</span>}
        {locking && <span className="dk-lock-hint">Daakia cannot recover a password you forget. Your own machines still open it with the vault passphrase.</span>}
        <button type="submit" hidden />
      </form>
    </ModalView>
  );
}

/** What arrived locked, for one panel: its name, whose, and Unlock. */
export function LockedList({ kinds, workspaceId }: { kinds: LockKind[]; workspaceId?: string }) {
  useLocks();
  const pending = useLockStore(s => s.pending);
  const shown = pending.filter(p => kinds.includes(p.kind) && (workspaceId === undefined || !p.workspaceId || p.workspaceId === workspaceId));
  if (!shown.length) return null;
  return (
    <div className="dk-locked" role="list" aria-label="Locked items">
      <div className="dk-locked__head"><LockIcon size={11} /> Locked <span>{shown.length}</span></div>
      {shown.map(p => <LockedRow key={p.key} p={p} />)}
    </div>
  );
}

function LockedRow({ p }: { p: PendingLockInfo }) {
  return (
    <div className="dk-locked__row" role="listitem">
      <LockIcon size={12} className="dk-locked__icon" />
      <span className="dk-locked__name" title={p.label}>{p.label}</span>
      <span className="dk-locked__who">{p.ownerName}</span>
      <button type="button" className="dk-locked__open" onClick={() => useLockStore.getState().askUnlock(p)}>Unlock…</button>
    </div>
  );
}
