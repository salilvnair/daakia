/**
 * Git Sync's view of what only the webview can read.
 *
 * DkGH board views and the audit choices live in this page's own storage, out
 * of the host's reach, so Git Sync cannot carry them on its own. This keeps a
 * copy on the host — sent when it changes, checked every 20 seconds — and
 * writes back whatever a sync brought in from your other machine.
 *
 * Only how you look at boards travels (their shape, grouping, saved views,
 * charts, field maps). Drafts of issues never do: they are what you were
 * writing, not how you work. See `isBoardKey` on the host, which agrees.
 */
import { postMsg } from '../vscode';

const AUDIT_KEY = 'daakia_audit_config';
const BOARD = /^dkgh\.(shape$|(meaning|views|charts|fieldmap)\.)/;

export interface SyncMirror { dkgh: Record<string, string>; audit: string | null }

export function isBoardKey(key: string): boolean {
  return BOARD.test(key);
}

export function collectMirror(): SyncMirror {
  const dkgh: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !isBoardKey(k)) continue;
      const v = localStorage.getItem(k);
      if (v !== null) dkgh[k] = v;
    }
    return { dkgh, audit: localStorage.getItem(AUDIT_KEY) };
  } catch {
    return { dkgh, audit: null };
  }
}

let lastSent = '';

/** Send the copy if it differs from the last one sent. */
export function pushMirror(force = false): void {
  const m = collectMirror();
  const json = JSON.stringify(m);
  if (!force && json === lastSent) return;
  lastSent = json;
  postMsg({ type: 'syncMirror:save', mirror: m });
}

/** Write what a sync brought in. Board views are read when a board opens; audit choices on every event. */
export function applyMirror(m: Partial<SyncMirror> | undefined): void {
  if (!m) return;
  try {
    for (const [k, v] of Object.entries(m.dkgh ?? {})) {
      if (isBoardKey(k) && typeof v === 'string') localStorage.setItem(k, v);
    }
    if (typeof m.audit === 'string') localStorage.setItem(AUDIT_KEY, m.audit);
  } catch { /* storage full or refused: the next sync tries again */ }
  lastSent = JSON.stringify(collectMirror());
}

/** Start keeping the copy; returns the way to stop. */
export function installSyncMirror(): () => void {
  pushMirror(true);
  const timer = setInterval(() => pushMirror(), 20_000);
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === 'syncMirror:apply') applyMirror(e.data.mirror);
  };
  window.addEventListener('message', onMessage);
  return () => { clearInterval(timer); window.removeEventListener('message', onMessage); };
}
