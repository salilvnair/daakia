/**
 * The groups Git Sync carries beyond the original six: scratchpads, settings
 * and keymap, workspaces and tab groups, the dk8s kit, DkGH boards, audit
 * choices and AI chats.
 *
 * Each is one file under your `private/common/`, written whole and read back
 * with a merge that never takes something machine-specific from another
 * machine (a proxy password, a local project folder) and never overwrites
 * what you are in the middle of (open tabs).
 *
 * ── Held back ──
 *
 * Scratchpads, AI chats and saved connectivity tests are free text: nothing
 * redacts them field by field, and they are exactly where a pasted curl with a
 * token ends up. Before each write they are scanned (sync-preview.ts). An item
 * that looks like it holds a credential is left out and named in the preview,
 * until you say "Keep it out" or "Send it anyway" — and a decision holds only
 * for the content it was made about: change the scratchpad and it is asked
 * about again.
 */
import {
  getSetting, setSetting, findById, upsert,
  getScratchpadFolders, getScratchpads, upsertScratchpadFolder, upsertScratchpad,
  getAiConversations, getAiConversationById, upsertAiConversation,
} from '../storage/db';
import { findSecrets, contentHash, COMMON_FILE, type SecretHit } from './sync-preview';
import { seal, open as openLocked, isStub, lockOf, clearPending, pendingStubs } from './item-locks';
import { isSensitiveName, redactAuth, redactPairs, redactUrl, REDACTED } from './sync-redact';

/** Which of these groups a sync writes or reads. */
export interface ExtrasScope {
  scratchpads: boolean;
  settings: boolean;
  workspaces: boolean;
  dk8sKit: boolean;
  dkghBoards: boolean;
  auditChoices: boolean;
  aiChats: boolean;
}

export interface ExtrasCounts {
  scratchpads: number;
  settings: number;
  workspaceLayout: number;
  dk8sKit: number;
  dkghBoards: number;
  auditChoices: number;
  aiChats: number;
}

export const zeroExtras = (): ExtrasCounts => ({
  scratchpads: 0, settings: 0, workspaceLayout: 0, dk8sKit: 0, dkghBoards: 0, auditChoices: 0, aiChats: 0,
});

type Write = (file: string, doc: unknown) => void;
type Read = <T>(file: string) => T | undefined;

// ─── Held back ───────────────────────────────────────────────────────────────

export interface HeldItem {
  /** `scratchpad:<id>`, `aiChat:<id>`, `connTest:<n>`. */
  key: string;
  group: 'scratchpads' | 'aiChats' | 'dk8sKit';
  name: string;
  hit: SecretHit;
  /** pending: left out until you decide; out: you said keep it out; send: you said send it. */
  decision: 'pending' | 'out' | 'send';
}

const HOLDS_KEY = 'gitSyncHolds';
type Holds = Record<string, { decision: 'out' | 'send'; hash: string }>;

/** What the last export held back or was told about, for the preview. */
let _lastHeld: (HeldItem & { hash: string })[] = [];

export function lastHeldItems(): HeldItem[] {
  return _lastHeld.map(({ hash: _h, ...item }) => item);
}

/** Remember "keep it out" or "send it anyway" for an item, as it is now. */
export function decideHold(key: string, decision: 'out' | 'send'): boolean {
  const item = _lastHeld.find(h => h.key === key);
  if (!item) return false;
  const holds = getSetting<Holds>(HOLDS_KEY) ?? {};
  holds[key] = { decision, hash: item.hash };
  setSetting(HOLDS_KEY, holds);
  item.decision = decision;
  return true;
}

/**
 * Something that arrived from your remote was sent by one of your machines, so
 * it has been decided about already: record "send" for it here, or this machine
 * would hold it back again and take it off the remote on its next sync.
 */
function markArrived(key: string, text: string): void {
  if (!findSecrets(text).length) return;
  const holds = getSetting<Holds>(HOLDS_KEY) ?? {};
  const hash = contentHash(text);
  if (holds[key]?.hash === hash && holds[key].decision === 'send') return;
  holds[key] = { decision: 'send', hash };
  setSetting(HOLDS_KEY, holds);
}

/**
 * Whether an item may be written. Content with no secret in it always may; one
 * that has a hit goes only with a "send it anyway" made about this content.
 */
function mayWrite(key: string, group: HeldItem['group'], name: string, text: string, holds: Holds, held: (HeldItem & { hash: string })[]): boolean {
  const hits = findSecrets(text);
  if (!hits.length) return true;
  const hash = contentHash(text);
  const said = holds[key]?.hash === hash ? holds[key].decision : undefined;
  held.push({ key, group, name, hit: hits[0], decision: said ?? 'pending', hash });
  return said === 'send';
}

// ─── Deep redaction, for open tabs ───────────────────────────────────────────

const AUTH_BLOCK = /^(auth|authData|mcpAuth|soapWsSecurity|wsSecurity|oauth2?)$/i;
/** What an open tab carries that is output, not "where things are". */
const TAB_DROP = new Set([
  'response', 'loading', 'requestProgress', 'aiConversation', 'aiStreaming', 'aiImages',
  'grpcStreamMessages', 'grpcStreamStatus', 'grpcServices', 'grpcReflectionStatus', 'grpcReflectionError',
  'mcpConversation', 'mcpConnected', 'mcpCapabilities', 'mcpConnectionError', 'mcpServerStates',
  'soapWsdlRaw', 'soapServices', 'scan',
]);

/** A copy of anything with every credential-shaped value replaced by REDACTED. */
export function redactDeep(value: unknown, key = ''): unknown {
  if (AUTH_BLOCK.test(key)) return redactAuth(value);
  if (typeof value === 'string') {
    if (value === '' || value === REDACTED) return value;
    if (isSensitiveName(key)) return REDACTED;
    if (key === 'url' || key.endsWith('Url')) return redactUrl(value);
    return findSecrets(value).length ? REDACTED : value;
  }
  if (Array.isArray(value)) {
    const pairs = value.length > 0 && value.every(v => v && typeof v === 'object' && ('key' in v || 'name' in v) && 'value' in v);
    const list = pairs ? (redactPairs(value) as unknown[]) : value;
    return list.map(v => redactDeep(v, key));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactDeep(v, k);
    return out;
  }
  return value;
}

// ─── Settings and keymap ─────────────────────────────────────────────────────

/** Never leave this machine: a proxy is this network's, and its password is a password. */
const SETTINGS_LOCAL_ONLY = ['proxy'];

function exportSettings(): Record<string, unknown> | undefined {
  const general = getSetting<Record<string, unknown>>('general');
  if (!general) return undefined;
  const out = { ...general };
  for (const k of SETTINGS_LOCAL_ONLY) delete out[k];
  return out;
}

function importSettings(doc: Record<string, unknown>): boolean {
  const local = getSetting<Record<string, unknown>>('general') ?? {};
  const merged: Record<string, unknown> = { ...local, ...doc };
  for (const k of SETTINGS_LOCAL_ONLY) {
    if (k in local) merged[k] = local[k]; else delete merged[k];
  }
  if (JSON.stringify(merged) === JSON.stringify(local)) return false;
  setSetting('general', merged);
  return true;
}

// ─── The dk8s kit ────────────────────────────────────────────────────────────

const UI_STATE = 'ui_state';
const LAYOUT_ID = 'layout';
const SNAPSHOT_ID = 'workspace_snapshot';
const RUNTIME_MARKS = 'dk8s.runtimeMarks';

/*
  Prefs that are about this machine or this moment rather than how you work:
  the last forwards open (a list of local ports), when one was taken. Search
  history and terminal state are not here at all — the webview keeps those in
  its own storage.
*/
const DK8S_LOCAL_ONLY = new Set(['dk8s.pf.lastOpen', 'dk8s.pf.bindings']);

type LayoutRow = { panelHeights?: Record<string, number>; scrollPositions?: Record<string, number>; prefs?: Record<string, string> };

function exportDk8sKit(holds: Holds, held: (HeldItem & { hash: string })[]): Record<string, unknown> | undefined {
  const prefs = findById<LayoutRow>(UI_STATE, LAYOUT_ID)?.prefs ?? {};
  const kit: Record<string, string> = {};
  for (const [k, v] of Object.entries(prefs)) {
    if (!k.startsWith('dk8s.') || DK8S_LOCAL_ONLY.has(k) || typeof v !== 'string') continue;
    if (k === 'dk8s.loggers') {
      /* A project link is a folder on this disk. */
      try {
        const { projects: _local, ...rest } = JSON.parse(v) as Record<string, unknown>;
        kit[k] = JSON.stringify(rest);
      } catch { /* not JSON: leave it out rather than guess */ }
      continue;
    }
    if (k === 'dk8s.python.connTests') {
      try {
        const tests = JSON.parse(v) as Record<string, unknown>[];
        const kept = (Array.isArray(tests) ? tests : []).filter((t, i) => {
          const text = JSON.stringify(t);
          return mayWrite(`connTest:${i}:${contentHash(text)}`, 'dk8sKit', `Connectivity test ${String(t.url ?? '').slice(0, 60)}`, text, holds, held);
        }).map(t => ({ ...t, headers: redactPairs(t.headers) }));
        kit[k] = JSON.stringify(kept);
      } catch { /* leave it out */ }
      continue;
    }
    kit[k] = v;
  }
  const marks = getSetting<Record<string, unknown>>(RUNTIME_MARKS);
  if (!Object.keys(kit).length && !marks) return undefined;
  return { prefs: kit, runtimeMarks: marks ?? {} };
}

function importDk8sKit(doc: { prefs?: Record<string, string>; runtimeMarks?: Record<string, unknown> }): number {
  let n = 0;
  if (doc.prefs && typeof doc.prefs === 'object') {
    const row = findById<LayoutRow>(UI_STATE, LAYOUT_ID) ?? {};
    const prefs = { ...(row.prefs ?? {}) };
    for (const [k, v] of Object.entries(doc.prefs)) {
      if (!k.startsWith('dk8s.') || DK8S_LOCAL_ONLY.has(k) || typeof v !== 'string') continue;
      let next = v;
      if (k === 'dk8s.loggers' && prefs[k]) {
        /* Keep this machine's project links. */
        try {
          const local = JSON.parse(prefs[k]) as Record<string, unknown>;
          next = JSON.stringify({ ...(JSON.parse(v) as Record<string, unknown>), ...(local.projects ? { projects: local.projects } : {}) });
        } catch { /* take theirs */ }
      }
      if (prefs[k] !== next) { prefs[k] = next; n++; }
    }
    if (n) upsert(UI_STATE, LAYOUT_ID, { ...row, prefs });
  }
  if (doc.runtimeMarks && typeof doc.runtimeMarks === 'object') {
    const local = getSetting<Record<string, unknown>>(RUNTIME_MARKS) ?? {};
    const merged = { ...local, ...doc.runtimeMarks };
    if (JSON.stringify(merged) !== JSON.stringify(local)) { setSetting(RUNTIME_MARKS, merged); n++; }
  }
  return n;
}

// ─── Workspaces and tab groups ───────────────────────────────────────────────

type Snapshot = { tabs?: Record<string, unknown>[]; [k: string]: unknown };

function exportLayout(): Snapshot | undefined {
  const snap = findById<Snapshot>(UI_STATE, SNAPSHOT_ID);
  if (!snap || !Array.isArray(snap.tabs)) return undefined;
  const tabs = snap.tabs.map(t => {
    const kept: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(t)) if (!TAB_DROP.has(k)) kept[k] = v;
    return redactDeep(kept) as Record<string, unknown>;
  });
  return { ...snap, tabs };
}

/**
 * Tabs come in only where none are open — a new machine, a fresh install. On a
 * machine you are working on, the open tabs are yours and the snapshot is the
 * one this machine keeps writing; taking another machine's over them would
 * close what you have open.
 */
function importLayout(doc: Snapshot): boolean {
  const local = findById<Snapshot>(UI_STATE, SNAPSHOT_ID);
  if (local && Array.isArray(local.tabs) && local.tabs.length > 0) return false;
  if (!Array.isArray(doc.tabs) || !doc.tabs.length) return false;
  upsert(UI_STATE, SNAPSHOT_ID, doc);
  return true;
}

// ─── DkGH boards and audit choices: mirrored from the webview ───────────────
//
// Both live in the webview's own storage, which the host cannot read. The
// webview mirrors them here (`syncMirror:save`) and takes back what a sync
// brought in (`syncMirror:apply`).

export const MIRROR_KEY = 'syncMirror';
export interface SyncMirror { dkgh?: Record<string, string>; audit?: string | null }

export function saveMirror(m: SyncMirror): void {
  const clean: SyncMirror = {};
  if (m.dkgh && typeof m.dkgh === 'object') {
    clean.dkgh = {};
    for (const [k, v] of Object.entries(m.dkgh)) if (isBoardKey(k) && typeof v === 'string') clean.dkgh[k] = v;
  }
  if (typeof m.audit === 'string' || m.audit === null) clean.audit = m.audit;
  setSetting(MIRROR_KEY, { ...(getSetting<SyncMirror>(MIRROR_KEY) ?? {}), ...clean });
}

/** Board shape, per-repo meaning, saved views, charts, field maps — never drafts of issues. */
export function isBoardKey(k: string): boolean {
  return k === 'dkgh.shape' || /^dkgh\.(meaning|views|charts|fieldmap)\./.test(k);
}

// ─── Restoring ───────────────────────────────────────────────────────────────
//
// A sync keeps the newer of two copies. A restore is asked for an older one on
// purpose, so while one runs, what comes in replaces what is here.

let _restoring = false;
export function asRestore<T>(fn: () => T): T {
  _restoring = true;
  try { return fn(); } finally { _restoring = false; }
}

// ─── Scratchpads ─────────────────────────────────────────────────────────────

/** Items as they came in: locked ones opened where this machine can, the rest kept for Unlock. */
function openAll<T>(items: unknown[] | undefined, source: string): T[] {
  clearPending(source);
  return (Array.isArray(items) ? items : []).flatMap(raw => {
    if (!isStub(raw)) return [raw as T];
    const opened = openLocked<T>(raw, { source, workspaceId: '' });
    return opened ? [opened] : [];
  });
}

function exportScratchpads(holds: Holds, held: (HeldItem & { hash: string })[]) {
  const folders = getScratchpadFolders();
  const files = [
    ...getScratchpads()
      /* A locked scratchpad leaves encrypted, so there is nothing to hold back. */
      .filter(f => lockOf('scratchpad', f.id) || mayWrite(`scratchpad:${f.id}`, 'scratchpads', f.name, f.content ?? '', holds, held))
      .map(f => seal('scratchpad', f.id, f.name, { id: f.id, folderId: f.folder_id, name: f.name, type: f.type, content: f.content, createdAt: f.created_at, updatedAt: f.updated_at })),
    ...pendingStubs('own:scratchpad').map(p => p.stub),
  ];
  if (!folders.length && !files.length) return undefined;
  return { folders: folders.map(f => ({ id: f.id, name: f.name, parentId: f.parent_id, sortOrder: f.sort_order })), files };
}

function importScratchpads(doc: { folders?: { id: string; name: string; parentId: string | null; sortOrder: number }[]; files?: { id: string; folderId: string; name: string; type: string; content: string; updatedAt: string }[] }): number {
  let n = 0;
  const localFolders = new Map(getScratchpadFolders().map(f => [f.id, f]));
  for (const f of doc.folders ?? []) {
    if (!f?.id || typeof f.name !== 'string') continue;
    const l = localFolders.get(f.id);
    if (l && l.name === f.name && l.parent_id === (f.parentId ?? null) && l.sort_order === f.sortOrder) continue;
    upsertScratchpadFolder({ id: f.id, name: f.name, parentId: f.parentId ?? null, sortOrder: Number(f.sortOrder) || 0 });
  }
  const local = new Map(getScratchpads().map(f => [f.id, f]));
  for (const f of openAll<NonNullable<typeof doc.files>[number]>(doc.files, 'own:scratchpad')) {
    if (!f?.id || typeof f.content !== 'string') continue;
    const l = local.get(f.id);
    if (!l || l.content === f.content || l.updated_at < f.updatedAt) markArrived(`scratchpad:${f.id}`, f.content);
    /* The newer of the two wins; the same one is left alone. */
    if (l && (l.content === f.content || (!_restoring && l.updated_at >= f.updatedAt))) continue;
    /* A restored copy is stamped now, or your other machine's newer copy would win the next sync back. */
    upsertScratchpad({ id: f.id, folderId: f.folderId, name: f.name, type: f.type, content: f.content, updatedAt: _restoring || !f.updatedAt ? new Date().toISOString() : f.updatedAt });
    n++;
  }
  return n;
}

// ─── AI chats ────────────────────────────────────────────────────────────────

function exportAiChats(holds: Holds, held: (HeldItem & { hash: string })[]) {
  const chats = [
    ...getAiConversations(100_000)
      .map(c => getAiConversationById(c.id))
      .filter((c): c is NonNullable<typeof c> => !!c)
      .filter(c => lockOf('aiChat', c.id) || mayWrite(`aiChat:${c.id}`, 'aiChats', c.title || 'Untitled chat', c.messages ?? '', holds, held))
      /* No updated_at: writing a chat stamps it, so it would differ on every
         machine and every sync would commit it again. */
      .map(c => seal('aiChat', c.id, c.title || 'Untitled chat', { id: c.id, title: c.title, provider: c.provider, model: c.model, messages: c.messages, messageCount: c.message_count, tokenTotal: c.token_total, createdAt: c.created_at })),
    ...pendingStubs('own:aiChat').map(p => p.stub),
  ];
  return chats.length ? { chats } : undefined;
}

function importAiChats(doc: { chats?: { id: string; title: string; provider: string; model: string; messages: string; messageCount: number; tokenTotal: number }[] }): number {
  let n = 0;
  for (const c of openAll<NonNullable<typeof doc.chats>[number]>(doc.chats, 'own:aiChat')) {
    if (!c?.id || typeof c.messages !== 'string') continue;
    const l = getAiConversationById(c.id);
    if (!l || l.messages === c.messages || l.message_count <= c.messageCount) markArrived(`aiChat:${c.id}`, c.messages);
    /* By content: the longer conversation is the later one. */
    if (l && (l.messages === c.messages || (!_restoring && l.message_count > c.messageCount))) continue;
    upsertAiConversation({ id: c.id, title: c.title, provider: c.provider, model: c.model, messages: c.messages, message_count: c.messageCount, token_total: c.tokenTotal });
    n++;
  }
  return n;
}

// ─── Both directions ─────────────────────────────────────────────────────────

export function exportExtras(dir: string, scope: ExtrasScope, write: Write, join: (dir: string, f: string) => string): ExtrasCounts {
  const counts = zeroExtras();
  const holds = getSetting<Holds>(HOLDS_KEY) ?? {};
  const held: (HeldItem & { hash: string })[] = [];
  const file = (g: keyof typeof COMMON_FILE) => join(dir, COMMON_FILE[g] as string);

  if (scope.scratchpads) {
    const doc = exportScratchpads(holds, held);
    if (doc) { write(file('scratchpads'), { version: '1.0', kind: 'scratchpads', ...doc }); counts.scratchpads = doc.files.length; }
  }
  if (scope.settings) {
    const general = exportSettings();
    if (general) { write(file('settings'), { version: '1.0', kind: 'settings', general }); counts.settings = 1; }
  }
  if (scope.workspaces) {
    const layout = exportLayout();
    if (layout) { write(file('workspaces'), { version: '1.0', kind: 'layout', snapshot: layout }); counts.workspaceLayout = layout.tabs?.length ?? 0; }
  }
  if (scope.dk8sKit) {
    const kit = exportDk8sKit(holds, held);
    if (kit) { write(file('dk8sKit'), { version: '1.0', kind: 'dk8s-kit', ...kit }); counts.dk8sKit = Object.keys(kit.prefs as object).length; }
  }
  const mirror = getSetting<SyncMirror>(MIRROR_KEY) ?? {};
  if (scope.dkghBoards && mirror.dkgh && Object.keys(mirror.dkgh).length) {
    write(file('dkghBoards'), { version: '1.0', kind: 'dkgh-boards', boards: mirror.dkgh });
    counts.dkghBoards = Object.keys(mirror.dkgh).length;
  }
  if (scope.auditChoices && typeof mirror.audit === 'string') {
    write(file('auditChoices'), { version: '1.0', kind: 'audit-choices', config: mirror.audit });
    counts.auditChoices = 1;
  }
  if (scope.aiChats) {
    const chats = exportAiChats(holds, held);
    if (chats) { write(file('aiChats'), { version: '1.0', kind: 'ai-chats', ...chats }); counts.aiChats = chats.chats.length; }
  }
  _lastHeld = held;
  return counts;
}

/** What an import changed that the webview has to be told about. */
export interface ExtrasApplied extends ExtrasCounts {
  /** DkGH boards and audit choices to write back into the webview's storage. */
  mirror?: SyncMirror;
}

export function importExtras(dir: string, scope: ExtrasScope, read: Read, join: (dir: string, f: string) => string): ExtrasApplied {
  const counts: ExtrasApplied = zeroExtras();
  const file = (g: keyof typeof COMMON_FILE) => join(dir, COMMON_FILE[g] as string);

  if (scope.scratchpads) {
    const doc = read<Parameters<typeof importScratchpads>[0]>(file('scratchpads'));
    if (doc) counts.scratchpads = importScratchpads(doc);
  }
  if (scope.settings) {
    const doc = read<{ general?: Record<string, unknown> }>(file('settings'));
    if (doc?.general && typeof doc.general === 'object' && importSettings(doc.general)) counts.settings = 1;
  }
  if (scope.workspaces) {
    const doc = read<{ snapshot?: Snapshot }>(file('workspaces'));
    if (doc?.snapshot && importLayout(doc.snapshot)) counts.workspaceLayout = doc.snapshot.tabs?.length ?? 0;
  }
  if (scope.dk8sKit) {
    const doc = read<Parameters<typeof importDk8sKit>[0]>(file('dk8sKit'));
    if (doc) counts.dk8sKit = importDk8sKit(doc);
  }
  const mirror: SyncMirror = {};
  if (scope.dkghBoards) {
    const doc = read<{ boards?: Record<string, string> }>(file('dkghBoards'));
    if (doc?.boards && typeof doc.boards === 'object') {
      mirror.dkgh = Object.fromEntries(Object.entries(doc.boards).filter(([k, v]) => isBoardKey(k) && typeof v === 'string'));
      counts.dkghBoards = Object.keys(mirror.dkgh).length;
    }
  }
  if (scope.auditChoices) {
    const doc = read<{ config?: string }>(file('auditChoices'));
    if (typeof doc?.config === 'string') { mirror.audit = doc.config; counts.auditChoices = 1; }
  }
  if (mirror.dkgh || mirror.audit !== undefined) {
    saveMirror(mirror);
    counts.mirror = mirror;
  }
  if (scope.aiChats) {
    const doc = read<Parameters<typeof importAiChats>[0]>(file('aiChats'));
    if (doc) counts.aiChats = importAiChats(doc);
  }
  return counts;
}
