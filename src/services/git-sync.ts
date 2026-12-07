/**
 * Git-native sync — keeps collections, history, mock servers, and state machine
 * workflows as diffable `*.daakia.json` files inside a fixed local clone of the
 * user's own remote repo, so they can be committed, reviewed, and run in CI via
 * `cli/daakia-run.mjs`.
 *
 * The local clone always lives at `~/.salilvnair/daakia-vsce/daakia-vsce-git` —
 * a fixed, machine-global location, independent of whatever VS Code workspace
 * (if any) happens to be open. "Initialize Repo" clones the configured remote
 * URL into that folder (or reuses it if already cloned); every sync cycle then
 * checks that folder out on the configured branch, exports, commits, pulls,
 * pushes, and imports — always synchronously, one cycle at a time (see
 * `_syncInProgress`).
 */
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { getThemes, upsertTheme } from '../storage/db';
import type { ThemePayload } from '../panel/main/handlers/theme-handler';
import * as os from 'os';
import { execFile as execFileCb } from 'child_process';
import { promisify } from 'util';
import { randomUUID } from 'crypto';
import {
  getCollectionTree, upsertCollection, upsertCollectionRequest, type CollectionTreeNode,
  getHistory, insertHistoryIfNew, findAll, upsert,
  getAllEnvironments, upsertEnvironment, deleteEnvironment, getDb,
  getAllPrompts, upsertPrompt, getAiFeatures, setAiFeatures, getSetting, setSetting,
  findById, remove, onDbWrite, insertTrashEntry, upsertScratchpad, upsertAiConversation,
} from '../storage/db';
import {
  listWorkspaces, getWorkspace, ensureWorkspace, setWorkspaceShared, deleteWorkspace, withWorkspace,
  createWorkspace, setWorkspaceDocs,
  type WorkspaceRow,
} from '../storage/workspaces';
import { redactHistoryRow, REDACTED } from './sync-redact';
import { loadSavedConfigs, saveConfigs } from '../mock/mock-server-manager';
import { scriptsForSync, importSyncedScripts } from './py-scripts';
import { pickDk8sPrefs, readTeamEntry, type TeamDk8sPrefs } from './dk8s-shared-prefs';
import { exportExtras, importExtras, zeroExtras, lastHeldItems, asRestore, type ExtrasCounts, type SyncMirror, type HeldItem } from './sync-extras';
import { groupOfPath, diffDocs, SYNC_GROUPS, GROUP_LABEL, type SyncGroup, type ItemDiff } from './sync-preview';
import { syncCipher, type SyncCipher } from './vault';
import {
  seal, open as openLocked, peek as peekLocked, isStub, clearPending, clearPendingPrefix, pendingStubs, setLockOwner,
  historyLockId, listPending, unlockWithPassword, type PendingLock,
} from './item-locks';
import {
  buildTeamScratchDoc, readTeamScratchDoc, copyState, copyTeamScratchFolder, topScratchFolders,
} from './sync-team-share';

const execFile = promisify(execFileCb);

const SYNC_PROTOCOLS = ['rest', 'graphql', 'websocket', 'grpc', 'soap', 'ai', 'mcp'];

const SM_COL_MACHINE = 'sm_machine';
const SM_COL_FOLDER = 'sm_folder';
const SM_COL_TODO = 'sm_todo';

const SETTING_AI_PROVIDERS = 'aiProviders';
const SETTING_AI_DEFAULT_PROVIDER = 'aiDefaultProvider';
const SETTING_AI_DEFAULT_MODEL = 'aiDefaultModel';

let _exporting = false;
let _exportTimer: ReturnType<typeof setTimeout> | undefined;
let _importTimer: ReturnType<typeof setTimeout> | undefined;
let _autoSyncTimer: ReturnType<typeof setInterval> | undefined;

/** True while a clone/sync cycle is actively running git commands against the local repo.
 * Every entry point that touches the repo (`ensureGitRepo`, `gitSyncNow`, `getGitStatus`) checks
 * this first — only one git operation ever runs against the repo at a time, no exceptions. */
let _syncInProgress = false;

function config() {
  return vscode.workspace.getConfiguration('daakia');
}

/*
  ── Where these settings live, and why not VS Code's settings ──

  They used to be VS Code settings, written with `ConfigurationTarget.Workspace`.
  That tied them to whichever folder happened to be open: with no folder open,
  saving failed outright, and opening a different folder showed a Git Sync that
  had never been configured — for a sync whose folder, a few lines up, is
  deliberately machine-global and "never depends on which VS Code workspace is
  open". The browser build could not read them at all, because it has no VS
  Code settings.

  Everything else Daakia keeps — collections, environments, themes, history —
  lives in its own database, and now these do too, under one `app_settings`
  key. Same answer in every window, every folder and both builds.

  The first read after the move copies whatever VS Code's settings held (any
  scope) into the database once, so an existing setup survives the upgrade.
*/
const SETTINGS_KEY = 'gitSync';

interface StoredGitSync {
  autoSyncSeconds: number;
  remoteUrl: string;
  branch: string;
  syncHistory: boolean;
  syncCollections: boolean;
  syncMockServers: boolean;
  syncEnvironments: boolean;
  syncAiConfig: boolean;
  syncThemes: boolean;
  /* What Daakia kept and never carried before — see sync-extras.ts. */
  syncScratchpads: boolean;
  syncSettings: boolean;
  syncWorkspaces: boolean;
  syncDk8sKit: boolean;
  syncDkghBoards: boolean;
  syncAuditChoices: boolean;
  /** Off unless turned on, and never sent to a team remote. */
  syncAiChats: boolean;
  /** Teammates' shared workspaces and Import shared, in the workspace menu. */
  showSharedInSwitcher: boolean;
  /** More repos to share through, one per team — see "Team remotes" below. */
  teams: TeamRemote[];
  /** When a sync runs by itself — see "When to sync" below. */
  syncWhen: SyncWhen;
  /** Encrypt your private folder with the vault passphrase before it is committed. */
  lockPrivate: boolean;
}

/**
 * When a sync runs without anybody pressing Sync.
 *
 *  - `manual`: only when pressed.
 *  - `start`: when Daakia opens, and when it closes.
 *  - `every`: every 15 minutes while open, and only if something changed.
 *  - `settle`: a minute after the last change. Auto-save writes as you type,
 *    so a sync on every write would be a commit a keystroke; this waits for a
 *    quiet minute and sends the whole burst as one.
 */
export type SyncWhen = 'manual' | 'start' | 'every' | 'settle';

/**
 * A team's repo, beside your own.
 *
 * Your own remote (`remoteUrl`) carries everything of yours. A team remote
 * carries only your profile and the workspaces you chose to share with that
 * team, and brings back what its other members share — so one workspace can go
 * to the five people on one repo and the ten on another, and a private
 * workspace never lands in a repo somebody else owns.
 */
export interface TeamRemote {
  /** Folder name of its clone, and how a workspace's share targets name it. */
  id: string;
  name: string;
  remoteUrl: string;
  branch: string;
  /** Send this team your dk8s kit: loggers and their determinants, field readers, forward sets. */
  shareKit?: boolean;
  /** Top-level scratchpad folders this team gets, by id. */
  shareScratchFolders?: string[];
}

/** How a workspace's share targets name your own remote. */
export const MAIN_REMOTE = 'main';

const DEFAULT_SYNC: StoredGitSync = {
  autoSyncSeconds: 0,
  remoteUrl: '',
  branch: 'main',
  syncHistory: true,
  syncCollections: true,
  syncMockServers: true,
  syncEnvironments: true,
  syncAiConfig: true,
  syncThemes: true,
  syncScratchpads: true,
  syncSettings: true,
  syncWorkspaces: true,
  syncDk8sKit: true,
  syncDkghBoards: false,
  syncAuditChoices: false,
  syncAiChats: false,
  showSharedInSwitcher: true,
  teams: [],
  /* The Sync button works in every mode; this adds a sync on start and on close. */
  syncWhen: 'start',
  lockPrivate: false,
};

function stored(): StoredGitSync {
  const saved = getSetting<Partial<StoredGitSync>>(SETTINGS_KEY);
  if (saved) {
    /* Before "When to sync", an interval in seconds was the only schedule. A
       setup that had one keeps syncing on its own, after edits settle. */
    const syncWhen = saved.syncWhen ?? ((saved.autoSyncSeconds ?? 0) > 0 ? 'settle' : DEFAULT_SYNC.syncWhen);
    return { ...DEFAULT_SYNC, ...saved, syncWhen };
  }

  /* Nothing in the database yet: carry VS Code's values over, once. */
  const c = config();
  const legacy: StoredGitSync = {
    autoSyncSeconds: c.get<number>('gitSync.autoSyncSeconds', 0) || 0,
    remoteUrl: (c.get<string>('gitSync.remoteUrl', '') || '').trim(),
    branch: (c.get<string>('gitSync.branch', 'main') || 'main').trim() || 'main',
    syncHistory: c.get<boolean>('gitSync.syncHistory', true),
    syncCollections: c.get<boolean>('gitSync.syncCollections', true),
    syncMockServers: c.get<boolean>('gitSync.syncMockServers', true),
    syncEnvironments: c.get<boolean>('gitSync.syncEnvironments', true),
    syncAiConfig: c.get<boolean>('gitSync.syncAiConfig', true),
    syncThemes: c.get<boolean>('gitSync.syncThemes', true),
    syncScratchpads: DEFAULT_SYNC.syncScratchpads,
    syncSettings: DEFAULT_SYNC.syncSettings,
    syncWorkspaces: DEFAULT_SYNC.syncWorkspaces,
    syncDk8sKit: DEFAULT_SYNC.syncDk8sKit,
    syncDkghBoards: DEFAULT_SYNC.syncDkghBoards,
    syncAuditChoices: DEFAULT_SYNC.syncAuditChoices,
    syncAiChats: DEFAULT_SYNC.syncAiChats,
    showSharedInSwitcher: true,
    teams: [],
    syncWhen: (c.get<number>('gitSync.autoSyncSeconds', 0) || 0) > 0 ? 'settle' : DEFAULT_SYNC.syncWhen,
    lockPrivate: false,
  };
  setSetting(SETTINGS_KEY, legacy);
  return legacy;
}

/** Whether the workspace menu shows teammates' shared workspaces and Import shared. */
export function showSharedInSwitcher(): boolean {
  return stored().showSharedInSwitcher !== false;
}

/** Seconds between full auto-syncs; 0 = off. Replaces the old boolean `gitSync.enabled`. */
export function getAutoSyncSeconds(): number {
  return stored().autoSyncSeconds || 0;
}

/**
 * Whether syncing runs on its own: any schedule but "Only when I press Sync",
 * and only once there is somewhere to sync to. The default schedule is on for
 * everyone, so without a remote this must stay false, or every edit would
 * write a sync folder nobody set up.
 */
export function isGitSyncEnabled(): boolean {
  return getSyncWhen() !== 'manual' && canSyncUnattended();
}

/** Fixed, machine-global base directory — never depends on which (if any) VS Code workspace is open. */
function getSyncBaseDir(): string {
  /* The e2e harness points this at a temp folder, the way it does the
     database, so a test sync can never touch a real clone. */
  if (process.env.DAAKIA_TEST_SYNC_DIR) return process.env.DAAKIA_TEST_SYNC_DIR;
  return path.join(os.homedir(), '.salilvnair', 'daakia-vsce');
}

/** The local git working directory — a clone of the configured remote, always named `daakia-vsce-git`. */
export function getSyncFolder(): string {
  return path.join(getSyncBaseDir(), 'daakia-vsce-git');
}

export function getRemoteUrl(): string {
  return stored().remoteUrl.trim();
}

export function getBranch(): string {
  return stored().branch.trim() || 'main';
}

export interface GitSyncScope {
  history: boolean;
  collections: boolean;
  mockServers: boolean;
  environments: boolean;
  aiConfig: boolean;
  themes: boolean;
  scratchpads: boolean;
  settings: boolean;
  workspaces: boolean;
  dk8sKit: boolean;
  dkghBoards: boolean;
  auditChoices: boolean;
  aiChats: boolean;
}

/** Which data categories are included in export/import — all default on. */
export function getSyncScope(): GitSyncScope {
  const s = stored();
  return {
    history: s.syncHistory,
    collections: s.syncCollections,
    mockServers: s.syncMockServers,
    environments: s.syncEnvironments,
    aiConfig: s.syncAiConfig,
    themes: s.syncThemes,
    scratchpads: s.syncScratchpads,
    settings: s.syncSettings,
    workspaces: s.syncWorkspaces,
    dk8sKit: s.syncDk8sKit,
    dkghBoards: s.syncDkghBoards,
    auditChoices: s.syncAuditChoices,
    aiChats: s.syncAiChats,
  };
}

export function getSyncWhen(): SyncWhen {
  const w = stored().syncWhen;
  return w === 'start' || w === 'every' || w === 'settle' ? w : 'manual';
}

export function isPrivateLocked(): boolean {
  return stored().lockPrivate === true;
}

/** Merge a partial update into the stored settings. Only keys actually given change. */
export async function saveGitSyncSettings(patch: Partial<StoredGitSync>): Promise<void> {
  const next = { ...stored() };
  /* Only the keys this file owns. The screen sends back everything it was
     given, including the read-only `localPath`, and storing that would put a
     second, stale copy of a computed path in the database. */
  for (const [key, value] of Object.entries(patch) as [keyof StoredGitSync, unknown][]) {
    /* Team remotes change through their own functions, which check them. */
    if (key === 'teams') continue;
    if (value !== undefined && key in DEFAULT_SYNC) (next as Record<string, unknown>)[key] = value;
  }
  setSetting(SETTINGS_KEY, next);
}

// ─── Team remotes ────────────────────────────────────────────────────────────

export function getTeamRemotes(): TeamRemote[] {
  const teams = stored().teams;
  return Array.isArray(teams) ? teams.filter(t => t && safeSegment(t.id) && typeof t.remoteUrl === 'string') : [];
}

/** Where a team remote is cloned: beside your own clone, one folder per team. */
export function getTeamFolder(id: string): string {
  return path.join(getSyncBaseDir(), 'teams', id);
}

/**
 * A remote URL as git would take it, or a reason it will not do.
 *
 * Refused: anything starting with `-`, which git would read as an option, and
 * `ext::`, which runs a command. SSH, https, file paths and `file://` are what
 * people actually paste.
 */
function checkRemoteUrl(url: string): string | undefined {
  const u = url.trim();
  if (!u) return 'A remote URL is needed.';
  if (u.startsWith('-')) return 'A remote URL cannot start with "-".';
  if (/^ext::/i.test(u)) return 'ext:: remotes run a command and are not allowed.';
  if (/[\r\n\0]/.test(u)) return 'A remote URL is one line.';
  return undefined;
}

function checkBranch(branch: string): string | undefined {
  const b = branch.trim();
  if (!b) return undefined;
  if (b.startsWith('-') || /[\s~^:?*[\\]|\.\.|@\{|\/\/|^\/|\/$|\.lock$/.test(b)) return `"${b}" is not a branch name git accepts.`;
  return undefined;
}

export type TeamRemoteInput = Partial<Pick<TeamRemote, 'name' | 'remoteUrl' | 'branch'>>;

/** Add a team remote. Its clone is made by `connectTeamRemote` or the next sync. */
export function addTeamRemote(input: TeamRemoteInput): { ok: boolean; team?: TeamRemote; message: string } {
  const remoteUrl = String(input.remoteUrl ?? '').trim();
  const bad = checkRemoteUrl(remoteUrl) ?? checkBranch(String(input.branch ?? ''));
  if (bad) return { ok: false, message: bad };
  if (remoteUrl === getRemoteUrl() || getTeamRemotes().some(t => t.remoteUrl === remoteUrl)) {
    return { ok: false, message: 'That remote is already in Git Sync.' };
  }
  const team: TeamRemote = {
    id: `team-${randomUUID().slice(0, 8)}`,
    name: String(input.name ?? '').trim() || teamNameFromUrl(remoteUrl),
    remoteUrl,
    branch: String(input.branch ?? '').trim() || 'main',
  };
  setSetting(SETTINGS_KEY, { ...stored(), teams: [...getTeamRemotes(), team] });
  return { ok: true, team, message: `Added ${team.name}.` };
}

export function updateTeamRemote(id: string, input: TeamRemoteInput): { ok: boolean; message: string } {
  const teams = getTeamRemotes();
  const at = teams.findIndex(t => t.id === id);
  if (at < 0) return { ok: false, message: 'That team remote is gone.' };
  const next = { ...teams[at] };
  if (input.name !== undefined) next.name = String(input.name).trim() || next.name;
  if (input.branch !== undefined) {
    const bad = checkBranch(String(input.branch));
    if (bad) return { ok: false, message: bad };
    next.branch = String(input.branch).trim() || 'main';
  }
  if (input.remoteUrl !== undefined) {
    const url = String(input.remoteUrl).trim();
    const bad = checkRemoteUrl(url);
    if (bad) return { ok: false, message: bad };
    if (url !== next.remoteUrl && (url === getRemoteUrl() || teams.some(t => t.remoteUrl === url))) {
      return { ok: false, message: 'That remote is already in Git Sync.' };
    }
    next.remoteUrl = url;
  }
  teams[at] = next;
  setSetting(SETTINGS_KEY, { ...stored(), teams });
  return { ok: true, message: `Saved ${next.name}.` };
}

/**
 * Leave a team remote: its clone goes, workspaces stop being shared to it, and
 * the read-only copies that only it offered go too. Nothing is pushed — what
 * you shared there stays in that repo until someone deletes it.
 */
export function removeTeamRemote(id: string): { ok: boolean; message: string } {
  if (_syncInProgress) return { ok: false, message: 'A sync is running. Try again when it finishes.' };
  const teams = getTeamRemotes();
  const team = teams.find(t => t.id === id);
  if (!team) return { ok: false, message: 'That team remote is gone.' };
  setSetting(SETTINGS_KEY, { ...stored(), teams: teams.filter(t => t.id !== id) });
  const targets = allShareTargets();
  for (const [wsId, list] of Object.entries(targets)) {
    if (list.includes(id)) setShareTargets(wsId, list.filter(t => t !== id));
  }
  const states = getSetting<Record<string, TeamSyncState>>(TEAM_STATE_KEY) ?? {};
  delete states[id];
  setSetting(TEAM_STATE_KEY, states);
  fs.rmSync(getTeamFolder(id), { recursive: true, force: true });
  importSharedFromTeam();
  return { ok: true, message: `Left ${team.name}. Its clone is removed from this machine.` };
}

/** "git@github.com:org/platform-apis.git" → "platform-apis". */
export function teamNameFromUrl(url: string): string {
  const last = url.trim().replace(/\/+$/, '').split(/[/:]/).pop() ?? '';
  return last.replace(/\.git$/i, '') || 'Team';
}

// ─── Who a workspace is shared with ─────────────────────────────────────────
//
// Per workspace, the remotes it goes to: `main` for your own, a team's id for
// each team. Kept beside the other sync settings rather than in the workspaces
// table — it names remotes, which are sync settings. The table's `shared`
// column still says whether it goes anywhere, which is all the rest of the app
// asks.
//
// A workspace shared before team remotes existed has no entry and `shared = 1`:
// it went to your own remote, and still does.

const SHARE_TARGETS_KEY = 'gitSyncShareTargets';

function allShareTargets(): Record<string, string[]> {
  const saved = getSetting<Record<string, unknown>>(SHARE_TARGETS_KEY) ?? {};
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(saved)) if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === 'string');
  return out;
}

export function getShareTargets(ws: Pick<WorkspaceRow, 'id' | 'shared'>): string[] {
  /* `shared` is kept in step with the targets; a 0 there is private whatever
     an older entry says. */
  if (ws.shared !== 1) return [];
  const entry = allShareTargets()[ws.id];
  if (entry) return entry;
  return ws.shared === 1 ? [MAIN_REMOTE] : [];
}

/**
 * Share a workspace with exactly these remotes; none makes it private. Ids
 * that name no remote are dropped. Returns what was kept.
 */
export function setShareTargets(wsId: string, targets: string[]): string[] {
  const known = new Set([MAIN_REMOTE, ...getTeamRemotes().map(t => t.id)]);
  const keep = [...new Set(targets)].filter(t => known.has(t));
  const all = allShareTargets();
  if (keep.length) all[wsId] = keep; else delete all[wsId];
  setSetting(SHARE_TARGETS_KEY, all);
  setWorkspaceShared(wsId, keep.length > 0);
  return keep;
}

// ─── Layout: one folder per person ────────────────────────────────────────────
//
//   users/<id>/profile.json                       who this is
//   users/<id>/private/common/*.daakia.json       themes, mock servers, state machines, AI config
//   users/<id>/private/workspaces/<ws>/…          every workspace: collections, environments, history
//   users/<id>/shared/<ws>/workspace.daakia.json  the workspaces they chose to share
//
// ── Why a folder each ──
//
// The first layout was one set of files for everybody, and history was a
// single file every sync appended to. Two people sending requests between
// syncs both changed it, git could not merge the two appends, and the rebase
// stopped — then stopped again on every retry, forever. Real concurrent use
// broke on the first day.
//
// A sync now writes only its own folder. No two people ever edit the same
// file, so there is nothing for git to merge and nothing to conflict.
//
// ── Private, and what that means ──
//
// Daakia imports your own `private/` (your other machines, same sync id) and
// nobody else's. That is private *from the app*: anyone who can clone the repo
// can still read the files. Hence environments leave with secret values
// redacted, and history with credentials redacted (see sync-redact.ts).
//
// ── Shared ──
//
// A workspace you mark shared is also written, collections and environments
// only, to `shared/`. Teammates get it as a read-only workspace under your
// name, rebuilt from your folder on every sync; stop sharing it and it
// disappears from theirs on their next sync.

export const USERS_DIR = 'users';

/* `root` is a clone: your own by default, a team remote's when given. A team
   clone has the same layout with no `private/` in it. */
function usersRoot(root = getSyncFolder()): string { return path.join(root, USERS_DIR); }
function userDir(id: string, root?: string): string { return path.join(usersRoot(root), id); }
function privateDir(id: string, root?: string): string { return path.join(userDir(id, root), 'private'); }
function commonDir(id: string, root?: string): string { return path.join(privateDir(id, root), 'common'); }
function workspacesDir(id: string, root?: string): string { return path.join(privateDir(id, root), 'workspaces'); }
function sharedDir(id: string, root?: string): string { return path.join(userDir(id, root), 'shared'); }

/** Every clone teammates' workspaces can come from: yours first, then each team's. */
function shareRoots(): { remoteId: string; root: string }[] {
  return [
    { remoteId: MAIN_REMOTE, root: getSyncFolder() },
    ...getTeamRemotes().map(t => ({ remoteId: t.id, root: getTeamFolder(t.id) })),
  ];
}

/*
  ── The locked private folder ──

  With "Lock your private folder" on, every file under someone's `private/`
  is written as `{ kind: 'locked', data: 'enc:v1:…' }`, encrypted with a key
  from the vault passphrase and the sync id (vault.ts, `syncCipher`). Shared
  workspaces are never locked: a teammate has to be able to read them.

  Encryption takes a fresh IV every time, so the same content would be new
  ciphertext on every sync and every sync would commit. The export remembers
  what each file held before it was rewritten and keeps the old ciphertext
  when the content underneath has not changed.
*/
let _lockCipher: SyncCipher | undefined;
let _prevRaw = new Map<string, string>();

/** `users/<id>/private/…`, and whose. */
function privateOwner(file: string): string | undefined {
  const m = /[\\/]users[\\/]([^\\/]+)[\\/]private[\\/]/.exec(file);
  return m?.[1];
}

interface LockedDoc { version: string; kind: 'locked'; data: string }

function writeJson(file: string, doc: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = JSON.stringify(doc, null, 2) + '\n';
  if (_lockCipher && privateOwner(file) && path.basename(file) !== LOCK_MARKER) {
    const cipher = _lockCipher;
    const before = _prevRaw.get(file);
    if (before) {
      try {
        const old = JSON.parse(before) as LockedDoc;
        if (old.kind === 'locked' && cipher.decrypt(old.data) === text) { fs.writeFileSync(file, before, 'utf8'); return; }
      } catch { /* not ours to reuse */ }
    }
    const locked: LockedDoc = { version: '1.0', kind: 'locked', data: cipher.encrypt(text) };
    fs.writeFileSync(file, JSON.stringify(locked, null, 2) + '\n', 'utf8');
    return;
  }
  fs.writeFileSync(file, text, 'utf8');
}

/** Parse a sync file's text, opening it if it is locked. Undefined when it cannot be read. */
function parseSyncText<T>(raw: string, file: string): T | undefined {
  try {
    const doc = JSON.parse(raw) as T & Partial<LockedDoc>;
    if (doc && (doc as Partial<LockedDoc>).kind === 'locked') {
      const owner = privateOwner(file);
      const cipher = owner ? syncCipher(owner) : undefined;
      if (!cipher || typeof doc.data !== 'string') return undefined;
      return JSON.parse(cipher.decrypt(doc.data)) as T;
    }
    return doc as T;
  } catch {
    return undefined;
  }
}

function readJson<T>(file: string): T | undefined {
  try {
    return parseSyncText<T>(fs.readFileSync(file, 'utf8'), file);
  } catch {
    return undefined;
  }
}

/** Every file under a folder, relative to it, with `/` separators. */
function filesUnder(dir: string, base = dir): string[] {
  let out: string[] = [];
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(filesUnder(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out;
}

const LOCK_MARKER = 'lock.json';

/** Whether your folder is locked: switched on here, or found locked by another of your machines. */
function lockIsOn(me: SyncIdentity, root = getSyncFolder()): boolean {
  return isPrivateLocked() || fs.existsSync(path.join(userDir(me.id, root), 'private', LOCK_MARKER));
}

function subdirs(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  } catch {
    return [];
  }
}

/** Ids end up as folder names; anything that could climb out of one is refused. */
function safeSegment(id: string): boolean {
  return /^[A-Za-z0-9._-]{1,128}$/.test(id) && id !== '.' && id !== '..';
}

// ─── Identity ────────────────────────────────────────────────────────────────

export interface SyncIdentity {
  /** A UUID minted on first use. The name of your folder in the repo. */
  id: string;
  /** Git's global user.name, or this machine's user when git has none. */
  name: string;
}

const IDENTITY_KEY = 'gitSyncIdentity';

function osUserName(): string {
  try { return os.userInfo().username || 'daakia'; } catch { return 'daakia'; }
}

/**
 * Who this install is in the sync repo. Minted once and kept, so your folder
 * stays yours across restarts — the id never changes unless you link this
 * machine to another one's.
 */
export function getSyncIdentity(): SyncIdentity {
  const saved = getSetting<Partial<SyncIdentity>>(IDENTITY_KEY);
  if (saved?.id && safeSegment(saved.id)) return { id: saved.id, name: saved.name || osUserName() };
  const fresh: SyncIdentity = { id: randomUUID(), name: saved?.name || osUserName() };
  setSetting(IDENTITY_KEY, fresh);
  return fresh;
}

/**
 * Refresh the display name from `git config --global user.name`.
 *
 * Asked every sync rather than once, so setting a git name later shows up
 * without anyone touching Daakia. Falls back to the OS user, never to blank.
 */
export async function refreshSyncIdentityName(): Promise<SyncIdentity> {
  const current = getSyncIdentity();
  let name = '';
  try {
    name = (await execFile('git', ['config', '--global', 'user.name'], { cwd: os.homedir(), timeout: 5_000 })).stdout.trim();
  } catch { /* no global name — that is what the fallback is for */ }
  const next = { ...current, name: name || osUserName() };
  if (next.name !== current.name) setSetting(IDENTITY_KEY, next);
  return next;
}

/**
 * Use another machine's sync id on this one, so both read and write one
 * private folder. The id is the only thing that links them; there is no
 * account behind it.
 */
export function setSyncIdentityId(id: string): { ok: boolean; message: string } {
  const clean = id.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
    return { ok: false, message: 'That is not a sync id. Copy it from the other machine\'s Git Sync settings.' };
  }
  setSetting(IDENTITY_KEY, { ...getSyncIdentity(), id: clean.toLowerCase() });
  /* The folder that was ours on the remote is no longer the one we compare
     against, so the next sync must read it in before writing over it. */
  setSetting(STATE_KEY, {});
  return { ok: true, message: 'Linked. The next sync brings in that id\'s private data.' };
}

// ─── Private: collections, environments, history per workspace ──────────────

interface WorkspaceMeta {
  version: string;
  kind: 'workspace';
  id: string;
  name: string;
  color: string | null;
  docs: string | null;
  shared: boolean;
}

interface SyncEnvVariable { id: string; key: string; initialValue: string; currentValue: string; isSecret?: boolean }
interface SyncEnvironment { id: string; name: string; isActive: boolean; variables: SyncEnvVariable[] }

/** The active workspace's environments, secret values redacted. */
function readEnvironments(): SyncEnvironment[] {
  return getAllEnvironments().map(r => {
    let variables: SyncEnvVariable[] = [];
    try { variables = JSON.parse(r.variables || '[]'); } catch { /* ignore malformed row */ }
    return {
      id: r.id,
      name: r.name,
      isActive: r.is_active === 1,
      variables: variables.map(v => v.isSecret ? { ...v, initialValue: REDACTED, currentValue: REDACTED } : v),
    };
  });
}

/**
 * Merge environments into the active workspace by id, variables by key.
 *
 * A `REDACTED` secret never overwrites a local value: the local one is kept,
 * or left blank if there was none, so whoever is importing knows to fill it in.
 * Non-secret variables replace as-is.
 */
function mergeEnvironments(envs: SyncEnvironment[], idOf: (id: string) => string = id => id): number {
  const existingById = new Map(getAllEnvironments().map(r => [r.id, r]));
  let count = 0;
  for (const env of envs) {
    if (!env || typeof env.id !== 'string' || !Array.isArray(env.variables)) continue;
    const id = idOf(env.id);
    const existing = existingById.get(id);
    let existingVars: SyncEnvVariable[] = [];
    if (existing) { try { existingVars = JSON.parse(existing.variables || '[]'); } catch { /* ignore */ } }
    const existingByKey = new Map(existingVars.map(v => [v.key, v]));

    const variables = env.variables.map(v => {
      if (v.isSecret && v.initialValue === REDACTED) {
        return existingByKey.get(v.key) ?? { ...v, initialValue: '', currentValue: '' };
      }
      return v;
    });

    upsertEnvironment({
      id, name: env.name, variables: JSON.stringify(variables),
      is_active: existing ? existing.is_active : (env.isActive ? 1 : 0),
    });
    count++;
  }
  return count;
}

// ─── Locked collections and folders ──────────────────────────────────────────
//
// A locked collection or folder leaves as a sealed stub in place of itself
// (item-locks.ts). One still locked on this machine is put back where it was,
// or the export would take it off the remote.

function findTreeNode(nodes: unknown[], id: string): CollectionTreeNode | undefined {
  for (const n of nodes) {
    if (isStub(n)) continue;
    const node = n as CollectionTreeNode;
    if (node.id === id) return node;
    const hit = findTreeNode(node.children ?? [], id);
    if (hit) return hit;
  }
  return undefined;
}

function sealTree(nodes: CollectionTreeNode[], keep: PendingLock[] = []): CollectionTreeNode[] {
  const walk = (n: CollectionTreeNode): unknown => {
    const sealed = seal('collection', n.id, n.name, n);
    return isStub(sealed) ? sealed : { ...n, children: (n.children ?? []).map(walk) };
  };
  const out = nodes.map(walk);
  for (const p of keep) {
    const parent = p.parentId ? findTreeNode(out, p.parentId) : undefined;
    if (parent) parent.children = [...(parent.children ?? []), p.stub as unknown as CollectionTreeNode];
    else out.push(p.stub);
  }
  return out as CollectionTreeNode[];
}

function openTree(nodes: unknown[], place: { source: string; workspaceId: string; protocol: string }, parentId?: string): CollectionTreeNode[] {
  const out: CollectionTreeNode[] = [];
  for (const raw of Array.isArray(nodes) ? nodes : []) {
    let node = raw as CollectionTreeNode;
    if (isStub(raw)) {
      const opened = openLocked<CollectionTreeNode>(raw, { ...place, ...(parentId ? { parentId } : {}) });
      if (!opened) continue;
      node = opened;
    }
    if (!node || typeof node.id !== 'string') continue;
    out.push({ ...node, children: openTree(node.children ?? [], place, node.id) });
  }
  return out;
}

/** A tree without what this machine cannot open, and without leaving anything to unlock. */
function peekTree(nodes: unknown[]): CollectionTreeNode[] {
  const out: CollectionTreeNode[] = [];
  for (const raw of Array.isArray(nodes) ? nodes : []) {
    const node = isStub(raw) ? peekLocked<CollectionTreeNode>(raw) : raw as CollectionTreeNode;
    if (node && typeof node.id === 'string') out.push({ ...node, children: peekTree(node.children ?? []) });
  }
  return out;
}

/** Items as they came in: locked ones opened where this machine can, the rest kept for Unlock. */
function openList<T>(items: unknown[], place: { source: string; workspaceId: string }): T[] {
  clearPending(place.source);
  return (Array.isArray(items) ? items : []).flatMap(raw => {
    if (!isStub(raw)) return [raw as T];
    const opened = openLocked<T>(raw, place);
    return opened ? [opened] : [];
  });
}

const stubsOf = (source: string) => pendingStubs(source).map(p => p.stub);

function upsertTree(nodes: CollectionTreeNode[], protocol: string, parentId: string | null, idOf: (id: string) => string = id => id): number {
  let count = 0;
  for (const node of nodes) {
    if (!node || typeof node.id !== 'string') continue;
    const id = idOf(node.id);
    upsertCollection(id, node.name, parentId, protocol);
    for (const req of node.requests ?? []) {
      upsertCollectionRequest({ ...req, id: idOf(req.id), collection_id: id });
      count++;
    }
    count += upsertTree(node.children ?? [], protocol, id, idOf);
  }
  return count;
}

export interface SyncBundleCounts {
  workspaces: number;
  collections: number;
  history: number;
  mockServers: number;
  stateMachines: number;
  environments: number;
  aiConfig: number;
  themes: number;
  /** Workspaces you publish (export) or teammates' you received (import). */
  shared: number;
  /** Scratchpads, settings, layout, dk8s kit, boards, audit choices, AI chats. */
  extras: ExtrasCounts;
  /** Why nothing was written, when something stopped it (a locked vault). */
  blocked?: string;
}

const zeroCounts = (): SyncBundleCounts => ({
  workspaces: 0, collections: 0, history: 0, mockServers: 0, stateMachines: 0,
  environments: 0, aiConfig: 0, themes: 0, shared: 0, extras: zeroExtras(),
});

/*
  What the last import brought in that the open panel has to be told about
  beyond the usual collections and history: settings, the dk8s kit (prefs),
  tabs, scratchpads, chats — and the DkGH boards and audit choices that live
  in the webview's own storage. Taken once by whoever refreshes the panel.
*/
let _incoming: { mirror?: SyncMirror; changed: boolean } = { changed: false };

export function takeSyncedExtras(): { mirror?: SyncMirror; changed: boolean } {
  const x = _incoming;
  _incoming = { changed: false };
  return x;
}

/** One of your workspaces, into its folder under `private/workspaces/`. */
function exportPrivateWorkspace(ws: WorkspaceRow, dir: string, scope: GitSyncScope, counts: SyncBundleCounts): void {
  const meta: WorkspaceMeta = {
    version: '1.0', kind: 'workspace', id: ws.id, name: ws.name,
    color: ws.color, docs: ws.docs, shared: ws.shared === 1,
  };
  writeJson(path.join(dir, 'workspace.json'), meta);
  counts.workspaces++;

  withWorkspace(ws.id, () => {
    if (scope.collections) {
      for (const protocol of SYNC_PROTOCOLS) {
        const tree = getCollectionTree(protocol);
        const keep = pendingStubs(`own:${ws.id}:collection:${protocol}`);
        if (tree.length === 0 && keep.length === 0) continue;
        writeJson(path.join(dir, `${protocol}.daakia.json`), { version: '1.0', protocol, collections: sealTree(tree, keep) });
        counts.collections++;
      }
    }
    /* Python scripts for pods travel with the collections they sit beside.
       A workspace's scripts are written for its services, so they go where
       its collections go — see py-scripts.ts for why they are scoped at all. */
    if (scope.collections) {
      const scripts = scriptsForSync(ws.id);
      if (scripts.length > 0) {
        writeJson(path.join(dir, 'scripts.daakia.json'), { version: '1.0', kind: 'py-scripts', scripts });
      }
    }
    if (scope.environments) {
      const environments = [
        ...readEnvironments().map(e => seal('environment', e.id, e.name, e)),
        ...stubsOf(`own:${ws.id}:environment`),
      ];
      if (environments.length > 0) {
        writeJson(path.join(dir, 'environments.daakia.json'), { version: '1.0', kind: 'environments', environments });
        counts.environments += environments.length;
      }
    }
    if (scope.history) {
      const entries = [
        ...getHistory(100_000, 0).map(row => { const r = redactHistoryRow(row); return seal('history', historyLockId(r), '', r); }),
        ...stubsOf(`own:${ws.id}:history`),
      ];
      if (entries.length > 0) {
        writeJson(path.join(dir, 'history.daakia.json'), { version: '1.0', kind: 'history', entries });
        counts.history += entries.length;
      }
    }
  });
}

function importPrivateWorkspace(dir: string, scope: GitSyncScope, counts: SyncBundleCounts): void {
  const meta = readJson<WorkspaceMeta>(path.join(dir, 'workspace.json'));
  if (!meta || meta.kind !== 'workspace' || typeof meta.id !== 'string' || !safeSegment(meta.id)) return;
  /* Somebody else's copy of a workspace can never be overwritten by your own
     private data, even if the ids somehow matched. */
  const local = getWorkspace(meta.id);
  if (local?.owner_id) return;

  ensureWorkspace({ id: meta.id, name: meta.name || 'Workspace', color: meta.color, docs: meta.docs });
  setWorkspaceShared(meta.id, !!meta.shared);
  counts.workspaces++;

  withWorkspace(meta.id, () => {
    if (scope.collections) {
      for (const protocol of SYNC_PROTOCOLS) {
        const doc = readJson<{ collections?: CollectionTreeNode[] }>(path.join(dir, `${protocol}.daakia.json`));
        if (!Array.isArray(doc?.collections)) continue;
        const source = `own:${meta.id}:collection:${protocol}`;
        clearPending(source);
        counts.collections += upsertTree(openTree(doc.collections, { source, workspaceId: meta.id, protocol }), protocol, null);
      }
    }
    if (scope.collections) {
      const doc = readJson<{ scripts?: unknown[] }>(path.join(dir, 'scripts.daakia.json'));
      if (Array.isArray(doc?.scripts)) importSyncedScripts(meta.id, doc.scripts);
    }
    if (scope.environments) {
      const doc = readJson<{ environments?: SyncEnvironment[] }>(path.join(dir, 'environments.daakia.json'));
      if (Array.isArray(doc?.environments)) {
        counts.environments += mergeEnvironments(openList<SyncEnvironment>(doc.environments, { source: `own:${meta.id}:environment`, workspaceId: meta.id }));
      }
    }
    if (scope.history) {
      const doc = readJson<{ entries?: Parameters<typeof insertHistoryIfNew>[0][] }>(path.join(dir, 'history.daakia.json'));
      const entries = Array.isArray(doc?.entries)
        ? openList<Parameters<typeof insertHistoryIfNew>[0]>(doc.entries, { source: `own:${meta.id}:history`, workspaceId: meta.id })
        : [];
      for (const entry of entries) {
        if (entry && insertHistoryIfNew(entry)) counts.history++;
      }
    }
  });
}

// ─── Private: what is not in a workspace ─────────────────────────────────────
//
// Mock servers, state machines, AI config and themes are yours rather than a
// project's (see workspaces.ts), so they sit beside the workspaces, not in one.

function exportCommon(dir: string, scope: GitSyncScope, counts: SyncBundleCounts): void {
  if (scope.mockServers) {
    const configs = [
      ...loadSavedConfigs().map(c => seal('mockServer', c.id, c.name, c)),
      ...stubsOf('own:mockServer'),
    ];
    if (configs.length > 0) {
      writeJson(path.join(dir, 'mock-servers.daakia.json'), { version: '1.0', kind: 'mock-servers', configs });
      counts.mockServers = configs.length;
    }

    const machines = findAll<Record<string, unknown>>(SM_COL_MACHINE);
    const folders = findAll<Record<string, unknown>>(SM_COL_FOLDER);
    const todosBlob = findAll<{ items?: unknown[] }>(SM_COL_TODO);
    const todos = todosBlob.find(b => Array.isArray(b.items))?.items ?? [];
    if (machines.length > 0 || folders.length > 0 || todos.length > 0) {
      writeJson(path.join(dir, 'state-machine.daakia.json'), { version: '1.0', kind: 'state-machine', machines, folders, todos });
      counts.stateMachines = machines.length;
    }
  }

  if (scope.aiConfig) {
    /* Provider *config* only — base URLs, models, defaults. API keys live in
       the OS keychain (secret-store.ts) and are never read here. */
    const prompts = getAllPrompts();
    const aiProviders = getSetting<unknown>(SETTING_AI_PROVIDERS) ?? null;
    if (prompts.length > 0 || aiProviders !== null) {
      writeJson(path.join(dir, 'ai-config.daakia.json'), {
        version: '1.0', kind: 'ai-config', prompts, aiFeatures: getAiFeatures(), aiProviders,
        aiDefaultProvider: getSetting<string>(SETTING_AI_DEFAULT_PROVIDER) ?? null,
        aiDefaultModel: getSetting<string>(SETTING_AI_DEFAULT_MODEL) ?? null,
      });
      counts.aiConfig = prompts.length;
    }
  }

  if (scope.themes) {
    /* Only the palettes somebody made or imported. Daakia's own are code,
       identical in every install. A theme is colours and a name — no secrets. */
    const read = (kind: 'app' | 'terminal'): ThemePayload[] => getThemes(kind)
      .map(row => {
        try {
          const parsed = JSON.parse(row.payload) as ThemePayload;
          return parsed && typeof parsed === 'object' ? { ...parsed, id: row.id, label: row.label } : null;
        } catch { return null; }
      })
      .filter((t): t is ThemePayload => t !== null);
    const app = read('app');
    const terminal = read('terminal');
    if (app.length + terminal.length > 0) {
      writeJson(path.join(dir, 'themes.daakia.json'), { version: '1.0', kind: 'themes', app, terminal });
      counts.themes = app.length + terminal.length;
    }
  }

  counts.extras = exportExtras(dir, scope, writeJson, path.join);
}

function importCommon(dir: string, scope: GitSyncScope, counts: SyncBundleCounts): void {
  if (scope.mockServers) {
    const mocks = readJson<{ configs?: unknown[] }>(path.join(dir, 'mock-servers.daakia.json'));
    if (Array.isArray(mocks?.configs)) {
      const configs = openList<Parameters<typeof saveConfigs>[0][number]>(mocks.configs, { source: 'own:mockServer', workspaceId: '' });
      saveConfigs(configs);
      counts.mockServers = configs.length;
    }

    const sm = readJson<{
      machines?: Array<Record<string, unknown>>;
      folders?: Array<Record<string, unknown>>;
      todos?: Array<Record<string, unknown>>;
    }>(path.join(dir, 'state-machine.daakia.json'));
    for (const m of sm?.machines ?? []) {
      if (!m?.id) continue;
      upsert(SM_COL_MACHINE, m.id as string, m);
      counts.stateMachines++;
    }
    for (const f of sm?.folders ?? []) {
      if (f?.id) upsert(SM_COL_FOLDER, f.id as string, f);
    }
    if (Array.isArray(sm?.todos)) upsert(SM_COL_TODO, '__todos__', { items: sm.todos });
  }

  if (scope.aiConfig) {
    const ai = readJson<{
      prompts?: Array<{ scenario: string; system_prompt: string; user_prompt?: string; agent_name?: string }>;
      aiFeatures?: Record<string, boolean>;
      aiProviders?: unknown;
      aiDefaultProvider?: string | null;
      aiDefaultModel?: string | null;
    }>(path.join(dir, 'ai-config.daakia.json'));
    if (ai) {
      for (const p of ai.prompts ?? []) {
        if (!p?.scenario) continue;
        upsertPrompt(p.scenario, { scenario: p.scenario, system_prompt: p.system_prompt, user_prompt: p.user_prompt, agent_name: p.agent_name });
        counts.aiConfig++;
      }
      if (ai.aiFeatures) setAiFeatures(ai.aiFeatures as unknown as Parameters<typeof setAiFeatures>[0]);
      if (ai.aiProviders !== undefined && ai.aiProviders !== null) setSetting(SETTING_AI_PROVIDERS, ai.aiProviders);
      if (ai.aiDefaultProvider) setSetting(SETTING_AI_DEFAULT_PROVIDER, ai.aiDefaultProvider);
      if (ai.aiDefaultModel) setSetting(SETTING_AI_DEFAULT_MODEL, ai.aiDefaultModel);
    }
  }

  if (scope.themes) {
    /* Upsert by id: a theme is one object with one owner, so the last one
       synced wins and there is no per-field merge to get wrong. */
    const doc = readJson<{ app?: ThemePayload[]; terminal?: ThemePayload[] }>(path.join(dir, 'themes.daakia.json'));
    for (const kind of ['app', 'terminal'] as const) {
      const list = doc?.[kind];
      if (!Array.isArray(list)) continue;
      for (const theme of list) {
        if (!theme || typeof theme !== 'object') continue;
        const id = typeof theme.id === 'string' ? theme.id : '';
        const label = typeof theme.label === 'string' ? theme.label : '';
        if (!id || !label) continue;
        upsertTheme(kind, { id, label, payload: JSON.stringify(theme) });
        counts.themes++;
      }
    }
  }

  const x = importExtras(dir, scope, readJson, path.join);
  counts.extras = x;
  const changed = x.scratchpads + x.settings + x.workspaceLayout + x.dk8sKit + x.aiChats > 0;
  _incoming = {
    mirror: x.mirror ?? _incoming.mirror,
    changed: _incoming.changed || changed,
  };
}

// ─── Shared workspaces ───────────────────────────────────────────────────────

interface SharedWorkspaceDoc {
  version: string;
  kind: 'shared-workspace';
  owner: { id: string; name: string };
  workspace: { id: string; name: string; color: string | null; docs: string | null };
  collections: Record<string, CollectionTreeNode[]>;
  environments: SyncEnvironment[];
  /**
   * The owner's dk8s prefs that travel with a workspace — the logger catalogue
   * with its determinants, and the custom field readers. See
   * `dk8s-shared-prefs.ts`. Optional: a file written before this existed has
   * none, and reads as a workspace that shares no dk8s questions.
   */
  dk8s?: Record<string, string>;
}

const SHARED_FILE = 'workspace.daakia.json';

// ─── dk8s prefs that travel with a shared workspace ─────────────────────────
//
// Read from the webview's saved prefs on the way out; kept beside the
// teammate's read-only copy of the workspace on the way in, never written into
// their prefs (see `dk8s-shared-prefs.ts` for why). The panel's `ui_state`
// row is the only place these live, and it is global rather than per
// workspace, so every workspace you share carries the same ones.

const UI_STATE_COLLECTION = 'ui_state';
const UI_STATE_ID = 'layout';
const TEAM_DK8S_COLLECTION = 'dk8s_team_prefs';

function ownDk8sPrefs(): Record<string, string> {
  return pickDk8sPrefs(findById<{ prefs?: unknown }>(UI_STATE_COLLECTION, UI_STATE_ID)?.prefs);
}

function keepTeamDk8sPrefs(localId: string, doc: SharedWorkspaceDoc, ownerName: string): void {
  const prefs = pickDk8sPrefs(doc.dk8s);
  if (!Object.keys(prefs).length) { remove(TEAM_DK8S_COLLECTION, localId); return; }
  upsert<TeamDk8sPrefs>(TEAM_DK8S_COLLECTION, localId, {
    workspaceId: localId,
    workspaceName: doc.workspace.name || 'Shared workspace',
    ownerId: doc.owner.id,
    ownerName,
    prefs,
  });
}

/**
 * Every teammate's shared dk8s prefs, for the workspaces you still follow.
 *
 * Filtered by the workspace still being here: a copy removed from the
 * workspace menu goes without passing through a sync, and its questions go
 * with it rather than lingering until the next one.
 */
export function listTeamDk8sPrefs(): TeamDk8sPrefs[] {
  return findAll<unknown>(TEAM_DK8S_COLLECTION)
    .map(readTeamEntry)
    .filter((e): e is TeamDk8sPrefs => !!e && (!!getWorkspace(e.workspaceId) || e.workspaceId.startsWith(KIT_ENTRY_PREFIX)));
}

function exportSharedWorkspace(ws: WorkspaceRow, me: SyncIdentity, root?: string): void {
  const doc = withWorkspace(ws.id, (): SharedWorkspaceDoc => {
    const collections: Record<string, CollectionTreeNode[]> = {};
    for (const protocol of SYNC_PROTOCOLS) {
      const tree = getCollectionTree(protocol);
      const keep = pendingStubs(`own:${ws.id}:collection:${protocol}`);
      if (tree.length > 0 || keep.length > 0) collections[protocol] = sealTree(tree, keep);
    }
    return {
      version: '1.0',
      kind: 'shared-workspace',
      owner: { id: me.id, name: me.name },
      workspace: { id: ws.id, name: ws.name, color: ws.color, docs: ws.docs },
      collections,
      environments: [
        ...readEnvironments().map(e => seal('environment', e.id, e.name, e)),
        ...stubsOf(`own:${ws.id}:environment`),
      ] as SyncEnvironment[],
      dk8s: ownDk8sPrefs(),
    };
  });
  writeJson(path.join(sharedDir(me.id, root), ws.id, SHARED_FILE), doc);
}

/**
 * The local id of a teammate's workspace, collection, request or environment.
 *
 * Namespaced by owner because ids are only unique per install: every install's
 * first workspace is `ws-default`, and a teammate's collection id landing on
 * one of yours would update *your* row — `upsertCollection` keeps the
 * workspace a row already has. Deterministic, so a re-import lands on the same
 * rows and an open tab keeps pointing at the right request.
 */
export function sharedLocalId(ownerId: string, id: string): string {
  return `sh-${ownerId.slice(0, 8)}-${id}`;
}

export function sharedWorkspaceLocalId(ownerId: string, wsId: string): string {
  return `shared-${ownerId}-${wsId}`;
}

/**
 * Rebuild one teammate's workspace from their file.
 *
 * Rebuilt rather than merged: it is read-only here, so their file is the whole
 * truth, and a collection they deleted must go. Only environment secrets are
 * kept, because those are the one thing you are expected to fill in yourself.
 */
function importSharedWorkspace(doc: SharedWorkspaceDoc, ownerName: string): string | undefined {
  const ownerId = doc.owner?.id;
  const wsId = doc.workspace?.id;
  if (typeof ownerId !== 'string' || typeof wsId !== 'string' || !safeSegment(ownerId) || !safeSegment(wsId)) return undefined;

  const localId = sharedWorkspaceLocalId(ownerId, wsId);
  const idOf = (id: string) => sharedLocalId(ownerId, id);
  ensureWorkspace({
    id: localId, name: doc.workspace.name || 'Shared workspace',
    color: doc.workspace.color, docs: doc.workspace.docs,
    owner_id: ownerId, owner_name: ownerName,
  });

  const db = getDb();
  withWorkspace(localId, () => {
    if (db) {
      db.run(`DELETE FROM collection_requests WHERE collection_id IN
                (SELECT id FROM collections WHERE workspace_id = ?)`, [localId]);
      db.run('DELETE FROM collections WHERE workspace_id = ?', [localId]);
    }
    for (const [protocol, tree] of Object.entries(doc.collections ?? {})) {
      if (!SYNC_PROTOCOLS.includes(protocol) || !Array.isArray(tree)) continue;
      const source = `shared:${localId}:collection:${protocol}`;
      clearPending(source);
      upsertTree(openTree(tree, { source, workspaceId: localId, protocol }), protocol, null, idOf);
    }

    const envs = openList<SyncEnvironment>(Array.isArray(doc.environments) ? doc.environments : [], { source: `shared:${localId}:environment`, workspaceId: localId });
    const keep = new Set(envs.map(e => idOf(e.id)));
    for (const row of getAllEnvironments()) {
      if (!keep.has(row.id)) deleteEnvironment(row.id);
    }
    mergeEnvironments(envs, idOf);
  });
  /* Their dk8s questions, rebuilt with the rest: what they stopped sharing
     goes, what they changed arrives changed. */
  keepTeamDk8sPrefs(localId, doc, ownerName);
  return localId;
}

// ─── The team ────────────────────────────────────────────────────────────────

interface ProfileDoc { version: string; kind: 'profile'; id: string; name: string }

export interface TeamMember {
  id: string;
  name: string;
  isMe: boolean;
  /** What they share. `imported` when you have added it to your workspaces. */
  shared: { id: string; name: string; imported: boolean }[];
}

/**
 * Everybody with a folder in a repo, and what each of them shares. Your own
 * remote's clone unless `root` names a team's.
 */
export function listTeam(root?: string): TeamMember[] {
  const me = getSyncIdentity();
  const team: TeamMember[] = [];
  for (const id of subdirs(usersRoot(root))) {
    if (!safeSegment(id)) continue;
    const profile = readJson<ProfileDoc>(path.join(userDir(id, root), 'profile.json'));
    const shared = subdirs(sharedDir(id, root)).flatMap(ws => {
      const doc = readJson<SharedWorkspaceDoc>(path.join(sharedDir(id, root), ws, SHARED_FILE));
      return doc?.workspace?.name
        ? [{ id: ws, name: doc.workspace.name, imported: !!getWorkspace(sharedWorkspaceLocalId(id, ws)) }]
        : [];
    });
    team.push({ id, name: profile?.name || id.slice(0, 8), isMe: id === me.id, shared });
  }
  return team.sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.name.localeCompare(b.name));
}

/** One remote — yours or a team's — with the people on it, for the workspace menu and Settings. */
export interface RemoteTeam {
  /** `main` for your own remote, else the team remote's id. */
  id: string;
  name: string;
  remoteUrl: string;
  branch: string;
  /** Cloned on this machine yet. */
  cloned: boolean;
  members: TeamMember[];
  /** Your workspaces shared to it. */
  sharedByMe: number;
  /** Whether it gets your dk8s kit, and which scratchpad folders. Teams only. */
  shareKit: boolean;
  shareScratchFolders: { id: string; name: string }[];
  lastSync?: TeamSyncState;
}

/**
 * Every remote and who is on it. Your own is listed only once it has a URL.
 * The members are whoever has a folder there as of the last sync.
 */
export function listRemoteTeams(): RemoteTeam[] {
  const mine = listWorkspaces().filter(ws => !ws.owner_id);
  const sharedTo = (remoteId: string) => mine.filter(ws => getShareTargets(ws).includes(remoteId)).length;
  const states = getSetting<Record<string, TeamSyncState>>(TEAM_STATE_KEY) ?? {};
  const folders = topScratchFolders();
  const out: RemoteTeam[] = [];
  if (getRemoteUrl()) {
    out.push({
      id: MAIN_REMOTE, name: 'Your remote', remoteUrl: getRemoteUrl(), branch: getBranch(),
      cloned: isRepoSync(getSyncFolder()), members: listTeam(), sharedByMe: sharedTo(MAIN_REMOTE),
      shareKit: false, shareScratchFolders: [],
      lastSync: states[MAIN_REMOTE],
    });
  }
  for (const t of getTeamRemotes()) {
    const root = getTeamFolder(t.id);
    out.push({
      id: t.id, name: t.name, remoteUrl: t.remoteUrl, branch: t.branch,
      cloned: isRepoSync(root), members: listTeam(root), sharedByMe: sharedTo(t.id),
      shareKit: t.shareKit === true,
      shareScratchFolders: (t.shareScratchFolders ?? []).flatMap(id => {
        const f = folders.find(x => x.id === id);
        return f ? [{ id: f.id, name: f.name }] : [];
      }),
      lastSync: states[t.id],
    });
  }
  return out;
}

// ─── The whole of it ─────────────────────────────────────────────────────────

/**
 * Rewrite your folder from the database.
 *
 * The folder is deleted and written fresh rather than patched, which is what
 * makes deletions travel: a workspace you removed, or stopped sharing, is
 * simply not written again.
 */
export function exportFullBundle(root = getSyncFolder(), scopeOverride?: GitSyncScope): SyncBundleCounts {
  const me = getSyncIdentity();
  setLockOwner(me);
  const scope = scopeOverride ?? getSyncScope();
  const counts = zeroCounts();
  const mine = userDir(me.id, root);
  const ownClone = root === getSyncFolder();

  const locked = lockIsOn(me, root);
  const cipher = locked ? syncCipher(me.id) : undefined;
  if (locked && !cipher) {
    /* Writing it in the clear would undo the lock; writing nothing is the only safe answer. */
    counts.blocked = 'Your private folder is locked. Unlock the vault (Settings, Vault) to sync it.';
    return counts;
  }

  _exporting = true;
  try {
    /*
      What was there before the rewrite: the old ciphertext, to keep when the
      content is the same, and the files of groups switched off here. Off
      means "this machine stops sending it", not "delete it from the remote":
      what was sent before stays for your other machines, and for a new one
      to bring in.
    */
    const prev = new Map<string, string>();
    const keep = new Map<string, string>();
    for (const rel of filesUnder(mine)) {
      const full = path.join(mine, rel);
      let raw: string;
      try { raw = fs.readFileSync(full, 'utf8'); } catch { continue; }
      prev.set(full, raw);
      const g = groupOfPath(rel);
      if (ownClone && g && g !== 'shared' && !scope[g]) keep.set(rel, raw);
    }
    _prevRaw = prev;
    _lockCipher = cipher;

    fs.rmSync(mine, { recursive: true, force: true });
    writeJson(path.join(mine, 'profile.json'), { version: '1.0', kind: 'profile', id: me.id, name: me.name } satisfies ProfileDoc);

    const myWorkspaces = listWorkspaces().filter(ws => !ws.owner_id);
    for (const ws of myWorkspaces) {
      if (!safeSegment(ws.id)) continue;
      exportPrivateWorkspace(ws, path.join(workspacesDir(me.id, root), ws.id), scope, counts);
      if (ownClone && getShareTargets(ws).includes(MAIN_REMOTE)) {
        exportSharedWorkspace(ws, me);
        counts.shared++;
      }
    }
    exportCommon(commonDir(me.id, root), scope, counts);

    for (const [rel, raw] of keep) {
      const full = path.join(mine, rel);
      /* Only into a workspace that still exists here, or beside the common files. */
      if (!rel.startsWith('private/common/') && !fs.existsSync(path.dirname(full))) continue;
      if (fs.existsSync(full)) continue;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, raw, 'utf8');
    }
    if (locked) writeJson(path.join(privateDir(me.id, root), LOCK_MARKER), { version: '1.0', kind: 'lock', locked: true });
  } finally {
    _lockCipher = undefined;
    _prevRaw = new Map();
    // let watcher events from our own writes settle before re-enabling import
    setTimeout(() => { _exporting = false; }, 500);
  }
  return counts;
}

/** Your own private data — written by this machine, or another one using your sync id. */
export function importPrivateBundle(root = getSyncFolder(), scopeOverride?: GitSyncScope): SyncBundleCounts {
  const me = getSyncIdentity();
  setLockOwner(me);
  const scope = scopeOverride ?? getSyncScope();
  const counts = zeroCounts();
  if (!fs.existsSync(privateDir(me.id, root))) return counts;

  for (const ws of subdirs(workspacesDir(me.id, root))) {
    importPrivateWorkspace(path.join(workspacesDir(me.id, root), ws), scope, counts);
  }
  importCommon(commonDir(me.id, root), scope, counts);
  return counts;
}

/**
 * A teammate's shared workspace file, from whichever clone has it — yours
 * first, then each team's. One person sharing one workspace to two teams you
 * are on is the same workspace twice; either copy is the whole of it.
 */
function readSharedDoc(ownerId: string, wsId: string): { doc: SharedWorkspaceDoc; ownerName: string } | undefined {
  if (!safeSegment(ownerId) || !safeSegment(wsId)) return undefined;
  for (const { root } of shareRoots()) {
    const doc = readJson<SharedWorkspaceDoc>(path.join(sharedDir(ownerId, root), wsId, SHARED_FILE));
    if (!doc || doc.kind !== 'shared-workspace' || doc.owner?.id !== ownerId) continue;
    const profile = readJson<ProfileDoc>(path.join(userDir(ownerId, root), 'profile.json'));
    return { doc, ownerName: profile?.name || doc.owner.name || ownerId.slice(0, 8) };
  }
  return undefined;
}

/**
 * Refresh the teammates' workspaces you have imported — and only those.
 *
 * Sharing offers a workspace; it does not push it into anybody's switcher.
 * You pick it from Import shared, and from then on every sync rebuilds your
 * copy from its owner's folder. If they stop sharing it, your copy goes.
 * Removing your copy is how you stop following it: nothing re-adds it.
 */
export function importSharedFromTeam(): number {
  setLockOwner(getSyncIdentity());
  let refreshed = 0;
  for (const ws of listWorkspaces()) {
    if (!ws.owner_id) continue;
    const prefix = `shared-${ws.owner_id}-`;
    const found = ws.id.startsWith(prefix) ? readSharedDoc(ws.owner_id, ws.id.slice(prefix.length)) : undefined;
    if (found && importSharedWorkspace(found.doc, found.ownerName)) refreshed++;
    else { deleteWorkspace(ws.id); remove(TEAM_DK8S_COLLECTION, ws.id); clearPendingPrefix(`shared:${ws.id}:`); }
  }
  refreshTeamKits();
  return refreshed;
}

// ─── A dk8s kit and scratchpad folders, shared with a team ──────────────────
//
// Beside the workspaces you share with a team, its repo can carry your dk8s
// kit and scratchpad folders you pick, under `users/<id>/team/`. Only to team
// remotes: your own remote already has all of it, privately.
//
// A teammate's kit is followed, not merged: their loggers, determinants,
// field readers and forward sets are shown beside yours as theirs, exactly as
// those that come with a shared workspace are (`dk8s-shared-prefs.ts`), and
// they change when the owner changes them. A scratchpad folder is copied
// instead: see `sync-team-share.ts` for why.

const TEAM_SHARE_DIR = 'team';
const KIT_FILE = 'dk8s-kit.daakia.json';
const SCRATCH_DIR = 'scratchpads';
const KIT_ENTRY_PREFIX = 'kit-';
const FOLLOW_KITS_KEY = 'gitSyncFollowKits';

interface TeamKitDoc { version: string; kind: 'team-kit'; owner: { id: string; name: string }; prefs: Record<string, string> }

function teamShareDir(id: string, root?: string): string { return path.join(userDir(id, root), TEAM_SHARE_DIR); }

/** Choose what a team gets beyond the workspaces you share with it. */
export function setTeamShares(id: string, input: { kit?: boolean; folders?: string[] }): { ok: boolean; message: string } {
  const teams = getTeamRemotes();
  const at = teams.findIndex(t => t.id === id);
  if (at < 0) return { ok: false, message: 'That team remote is gone.' };
  const next = { ...teams[at] };
  if (input.kit !== undefined) next.shareKit = input.kit === true;
  if (input.folders !== undefined) {
    const known = new Set(topScratchFolders().map(f => f.id));
    next.shareScratchFolders = [...new Set(input.folders.map(String))].filter(f => known.has(f) && safeSegment(f));
  }
  teams[at] = next;
  setSetting(SETTINGS_KEY, { ...stored(), teams });
  return { ok: true, message: `${next.name} gets it from the next sync.` };
}

function teamRoots(): { name: string; root: string }[] {
  return getTeamRemotes().map(t => ({ name: t.name, root: getTeamFolder(t.id) }));
}

function readKit(ownerId: string): { doc: TeamKitDoc; ownerName: string } | undefined {
  if (!safeSegment(ownerId)) return undefined;
  for (const { root } of teamRoots()) {
    const doc = readJson<TeamKitDoc>(path.join(teamShareDir(ownerId, root), KIT_FILE));
    if (!doc || doc.kind !== 'team-kit' || doc.owner?.id !== ownerId) continue;
    const profile = readJson<ProfileDoc>(path.join(userDir(ownerId, root), 'profile.json'));
    return { doc, ownerName: profile?.name || doc.owner.name || ownerId.slice(0, 8) };
  }
  return undefined;
}

function followedKits(): string[] {
  const v = getSetting<string[]>(FOLLOW_KITS_KEY);
  return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
}

/**
 * Rebuild the kits you follow from the team clones. A kit its owner stopped
 * sharing goes; one you stopped following goes.
 */
export function refreshTeamKits(): void {
  const follow = new Set(followedKits());
  for (const owner of follow) {
    const found = readKit(owner);
    const prefs = found ? pickDk8sPrefs(found.doc.prefs) : {};
    if (!found || !Object.keys(prefs).length) { remove(TEAM_DK8S_COLLECTION, KIT_ENTRY_PREFIX + owner); continue; }
    upsert<TeamDk8sPrefs>(TEAM_DK8S_COLLECTION, KIT_ENTRY_PREFIX + owner, {
      workspaceId: KIT_ENTRY_PREFIX + owner, workspaceName: 'Dk8s kit',
      ownerId: owner, ownerName: found.ownerName, prefs,
    });
  }
  for (const row of findAll<{ workspaceId?: string; ownerId?: string }>(TEAM_DK8S_COLLECTION)) {
    const wsId = row?.workspaceId;
    if (typeof wsId === 'string' && wsId.startsWith(KIT_ENTRY_PREFIX) && !follow.has(wsId.slice(KIT_ENTRY_PREFIX.length))) {
      remove(TEAM_DK8S_COLLECTION, wsId);
    }
  }
}

export function followTeamKit(ownerId: string, on: boolean): { ok: boolean; message: string } {
  const found = readKit(ownerId);
  if (on && !found) return { ok: false, message: 'That kit is no longer shared. Sync to refresh the list.' };
  const next = new Set(followedKits());
  if (on) next.add(ownerId); else next.delete(ownerId);
  setSetting(FOLLOW_KITS_KEY, [...next]);
  refreshTeamKits();
  const who = found?.ownerName ?? 'their';
  return { ok: true, message: on ? `Using ${who}'s dk8s kit beside your own.` : `Stopped using ${who}'s dk8s kit.` };
}

export interface TeamOffer {
  ownerId: string;
  ownerName: string;
  /** The team remotes it came through. */
  teams: string[];
  kit?: { loggers: boolean; fields: boolean; forwardSets: boolean; following: boolean };
  folders: { id: string; name: string; files: number; held: number; copied: boolean; changed: boolean }[];
}

/** What teammates share with you beyond workspaces, from the team clones as of the last sync. */
export function listTeamOffers(): TeamOffer[] {
  const me = getSyncIdentity().id;
  const follow = new Set(followedKits());
  const byOwner = new Map<string, TeamOffer>();
  for (const { name, root } of teamRoots()) {
    for (const id of subdirs(usersRoot(root))) {
      if (id === me || !safeSegment(id)) continue;
      const dir = teamShareDir(id, root);
      if (!fs.existsSync(dir)) continue;
      const profile = readJson<ProfileDoc>(path.join(userDir(id, root), 'profile.json'));
      const offer = byOwner.get(id) ?? { ownerId: id, ownerName: profile?.name || id.slice(0, 8), teams: [], folders: [] };
      if (!offer.teams.includes(name)) offer.teams.push(name);
      const kit = readJson<TeamKitDoc>(path.join(dir, KIT_FILE));
      if (!offer.kit && kit?.kind === 'team-kit' && kit.owner?.id === id) {
        const prefs = pickDk8sPrefs(kit.prefs);
        if (Object.keys(prefs).length) {
          offer.kit = {
            loggers: !!prefs['dk8s.loggers'], fields: !!prefs['dk8s.fields.custom'], forwardSets: !!prefs['dk8s.pf.sets'],
            following: follow.has(id),
          };
        }
      }
      for (const file of fs.existsSync(path.join(dir, SCRATCH_DIR)) ? fs.readdirSync(path.join(dir, SCRATCH_DIR)) : []) {
        const doc = readTeamScratchDoc(readJson(path.join(dir, SCRATCH_DIR, file)));
        if (!doc || doc.owner.id !== id || offer.folders.some(f => f.id === doc.folder.id)) continue;
        offer.folders.push({ id: doc.folder.id, name: doc.folder.name, files: doc.files.length, held: doc.held, ...copyState(doc) });
      }
      if (offer.kit || offer.folders.length) byOwner.set(id, offer);
    }
  }
  return [...byOwner.values()].sort((a, b) => a.ownerName.localeCompare(b.ownerName));
}

/**
 * Open a locked item with its password, then bring in everything under that
 * lock: your own folder, teammates' workspaces, and a team folder you copied.
 */
export function unlockLockedItem(pendingKey: string, password: string): { ok: boolean; message: string } {
  setLockOwner(getSyncIdentity());
  const pending = listPending(p => p.key === pendingKey)[0];
  const result = unlockWithPassword(pendingKey, password);
  if (!result.ok || !result.lockId) return result;
  const under = listPending(p => p.lockId === result.lockId);
  if (pending && !under.some(p => p.key === pending.key)) under.push(pending);
  /*
    Your own items: only these, put in place. Re-importing the whole folder
    would also bring back the last sync's copy of everything else, over what
    you changed since.
  */
  for (const p of under.filter(x => x.source.startsWith('own:'))) {
    const item = openLocked<unknown>(p.stub, { source: p.source, workspaceId: p.workspaceId, ...(p.parentId ? { parentId: p.parentId } : {}), ...(p.protocol ? { protocol: p.protocol } : {}) });
    if (item) putBack(p, item);
  }
  /* A teammate's workspace is rebuilt from their file anyway; a team folder you copied is brought up to date. */
  if (under.some(p => p.source.startsWith('shared:'))) importSharedFromTeam();
  for (const s of new Set(under.map(p => p.source))) {
    const m = /^team:([^:]+):(.+)$/.exec(s);
    if (m) copyTeamFolder(m[1], m[2]);
  }
  return result;
}

/** One of your own items, just opened, into where it belongs. */
function putBack(p: PendingLock, item: unknown): void {
  const inWs = (fn: () => void) => (p.workspaceId && getWorkspace(p.workspaceId) ? withWorkspace(p.workspaceId, fn) : fn());
  switch (p.kind) {
    case 'collection':
      inWs(() => { upsertTree(openTree([item], { source: p.source, workspaceId: p.workspaceId, protocol: p.protocol ?? 'rest' }, p.parentId), p.protocol ?? 'rest', p.parentId ?? null); });
      break;
    case 'environment':
      inWs(() => { mergeEnvironments([item as SyncEnvironment]); });
      break;
    case 'history':
      inWs(() => { insertHistoryIfNew(item as Parameters<typeof insertHistoryIfNew>[0]); });
      break;
    case 'mockServer': {
      const cfg = item as ReturnType<typeof loadSavedConfigs>[number];
      saveConfigs([...loadSavedConfigs().filter(c => c.id !== cfg.id), cfg]);
      break;
    }
    case 'scratchpad': {
      const f = item as { id: string; folderId: string; name: string; type: string; content: string; updatedAt?: string };
      upsertScratchpad({ id: f.id, folderId: f.folderId, name: f.name, type: f.type, content: f.content, updatedAt: f.updatedAt || new Date().toISOString() });
      break;
    }
    case 'aiChat': {
      const c = item as { id: string; title: string; provider: string; model: string; messages: string; messageCount: number; tokenTotal: number };
      upsertAiConversation({ id: c.id, title: c.title, provider: c.provider, model: c.model, messages: c.messages, message_count: c.messageCount, token_total: c.tokenTotal });
      break;
    }
  }
}

/** Add, or bring up to date, your copy of a teammate's scratchpad folder. */
export function copyTeamFolder(ownerId: string, folderId: string): { ok: boolean; message: string } {
  setLockOwner(getSyncIdentity());
  if (!safeSegment(ownerId) || !safeSegment(folderId)) return { ok: false, message: 'That folder is not shared.' };
  for (const { root } of teamRoots()) {
    const doc = readTeamScratchDoc(readJson(path.join(teamShareDir(ownerId, root), SCRATCH_DIR, `${folderId}.daakia.json`)));
    if (!doc || doc.owner.id !== ownerId) continue;
    const profile = readJson<ProfileDoc>(path.join(userDir(ownerId, root), 'profile.json'));
    return copyTeamScratchFolder(doc, profile?.name || doc.owner.name || ownerId.slice(0, 8));
  }
  return { ok: false, message: 'That folder is no longer shared. Sync to refresh the list.' };
}

/** Shared workspaces teammates offer that you have not imported. */
export function countSharedAvailable(): number {
  return listAllTeammates().reduce((n, m) => n + m.shared.filter(s => !s.imported).length, 0);
}

/**
 * Teammates across every remote, each once, with everything they share on any
 * of them. Someone on two of your teams is one person here.
 */
export function listAllTeammates(): TeamMember[] {
  const byId = new Map<string, TeamMember>();
  for (const { root } of shareRoots()) {
    for (const m of listTeam(root)) {
      if (m.isMe) continue;
      const seen = byId.get(m.id);
      if (!seen) { byId.set(m.id, { ...m, shared: [...m.shared] }); continue; }
      for (const s of m.shared) if (!seen.shared.some(x => x.id === s.id)) seen.shared.push(s);
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Import one teammate's shared workspace into a read-only copy of your own.
 *
 * Read from the local clone, so it is whatever the last sync brought in. The
 * copy is yours to use — requests sent from it land in your history — but its
 * collections change only when the owner's do.
 */
/**
 * An editable copy in your own workspaces — the other way to take something
 * a teammate shares.
 *
 * From a read-only copy you already have (so the secret values you filled in
 * come along), or straight from their shared file. Every id is new: the copy
 * is yours, it does not follow their changes, and nothing you do to it can
 * land on their rows or on the read-only copy's.
 */
export interface CopyOptions {
  /** The new workspace's name. Defaults to the source's. */
  name?: string;
  /** Top-level collection ids to bring. Omitted: all of them. */
  collectionIds?: string[];
  /** Environment ids to bring. Omitted: all of them. */
  environmentIds?: string[];
}

export function copyWorkspaceToMine(
  source: { id?: string; ownerId?: string; workspaceId?: string },
  options: CopyOptions = {},
): { ok: boolean; id?: string; message: string } {
  let name = '';
  let docs: string | null = null;
  let collections: Record<string, CollectionTreeNode[]> = {};
  let environments: { id: string; name: string; isActive: boolean; variables: SyncEnvVariable[] }[] = [];

  if (source.id) {
    const ws = getWorkspace(source.id);
    if (!ws) return { ok: false, message: 'That workspace no longer exists.' };
    name = ws.name;
    docs = ws.docs;
    withWorkspace(ws.id, () => {
      for (const protocol of SYNC_PROTOCOLS) {
        const tree = getCollectionTree(protocol);
        if (tree.length > 0) collections[protocol] = tree;
      }
      environments = getAllEnvironments().map(r => {
        let variables: SyncEnvVariable[] = [];
        try { variables = JSON.parse(r.variables || '[]'); } catch { /* malformed row: no variables */ }
        return { id: r.id, name: r.name, isActive: r.is_active === 1, variables };
      });
    });
  } else {
    const found = readSharedDoc(String(source.ownerId ?? ''), String(source.workspaceId ?? ''));
    if (!found) return { ok: false, message: 'That workspace is no longer shared. Run Git Sync to refresh the list.' };
    name = found.doc.workspace.name;
    docs = found.doc.workspace.docs;
    /* What is locked and not opened here does not come along. */
    collections = Object.fromEntries(Object.entries(found.doc.collections ?? {}).map(([p, tree]) => [p, peekTree(tree)]));
    /* Their secrets arrive redacted; a copy starts them blank for you to fill. */
    environments = (found.doc.environments ?? []).flatMap(e => isStub(e) ? (peekLocked<SyncEnvironment>(e) ?? []) : [e]).map(e => ({
      id: e.id,
      name: e.name,
      isActive: e.isActive,
      variables: e.variables.map(v => v.isSecret && v.initialValue === REDACTED ? { ...v, initialValue: '', currentValue: '' } : v),
    }));
  }

  /* What the import dialog left ticked. */
  if (options.collectionIds) {
    const keep = new Set(options.collectionIds);
    collections = Object.fromEntries(Object.entries(collections).map(([p, tree]) => [p, tree.filter(c => keep.has(c.id))]));
  }
  if (options.environmentIds) {
    const keep = new Set(options.environmentIds);
    environments = environments.filter(e => keep.has(e.id));
  }

  const created = createWorkspace(options.name?.trim() || name || 'Copied workspace');
  if (!created) return { ok: false, message: 'Could not create the workspace.' };
  const fresh = new Map<string, string>();
  const idOf = (id: string) => {
    let next = fresh.get(id);
    if (!next) { next = randomUUID(); fresh.set(id, next); }
    return next;
  };

  withWorkspace(created.id, () => {
    for (const [protocol, tree] of Object.entries(collections)) {
      if (SYNC_PROTOCOLS.includes(protocol) && Array.isArray(tree)) upsertTree(tree, protocol, null, idOf);
    }
    for (const env of environments) {
      upsertEnvironment({ id: randomUUID(), name: env.name, variables: JSON.stringify(env.variables), is_active: env.isActive ? 1 : 0 });
    }
  });
  if (docs) setWorkspaceDocs(created.id, docs);

  return { ok: true, id: created.id, message: `Imported "${created.name}" into your workspaces. It is yours to change.` };
}

export interface SharedWorkspacePreview {
  ownerId: string;
  ownerName: string;
  workspaceId: string;
  name: string;
  collections: { id: string; name: string; protocol: string; requests: number }[];
  environments: { id: string; name: string; variables: number; secrets: number }[];
}

/** What a teammate's shared workspace holds, for the import dialog to choose from. */
export function previewSharedWorkspace(ownerId: string, wsId: string): SharedWorkspacePreview | undefined {
  const found = readSharedDoc(ownerId, wsId);
  if (!found) return undefined;
  const count = (node: CollectionTreeNode): number =>
    (node.requests?.length ?? 0) + (node.children ?? []).reduce((n, c) => n + count(c), 0);
  return {
    ownerId,
    ownerName: found.ownerName,
    workspaceId: wsId,
    name: found.doc.workspace.name,
    collections: Object.entries(found.doc.collections ?? {}).flatMap(([protocol, tree]) =>
      peekTree(Array.isArray(tree) ? tree : []).map(c => ({ id: c.id, name: c.name, protocol, requests: count(c) }))),
    environments: (found.doc.environments ?? []).flatMap(e => isStub(e) ? (peekLocked<SyncEnvironment>(e) ?? []) : [e]).map(e => ({
      id: e.id,
      name: e.name,
      variables: e.variables.length,
      secrets: e.variables.filter(v => v.isSecret).length,
    })),
  };
}

export function importSharedWorkspaceFromTeam(ownerId: string, wsId: string): { ok: boolean; id?: string; message: string } {
  if (ownerId === getSyncIdentity().id) return { ok: false, message: 'That is one of your own workspaces.' };
  const found = readSharedDoc(ownerId, wsId);
  if (!found) return { ok: false, message: 'That workspace is no longer shared. Run Git Sync to refresh the list.' };
  const id = importSharedWorkspace(found.doc, found.ownerName);
  return id
    ? { ok: true, id, message: `Opened ${found.doc.workspace.name} from ${found.ownerName}, read-only.` }
    : { ok: false, message: 'Could not import that workspace.' };
}

/** Both halves of an import. The watcher and "Import only" use this. */
export function importFullBundle(): SyncBundleCounts {
  const counts = importPrivateBundle();
  counts.shared = importSharedFromTeam();
  return counts;
}

/** Debounced write-through used after collection mutations when auto-sync is on. */
export function scheduleAutoExport(): void {
  if (!isGitSyncEnabled()) return;
  if (_exportTimer) clearTimeout(_exportTimer);
  _exportTimer = setTimeout(() => {
    if (!_syncInProgress) exportFullBundle();
  }, 1500);
}

/** The `daakia.exportCollectionsToWorkspace` command. Returns files written. */
export function exportCollectionsToWorkspace(): number {
  return exportFullBundle().collections;
}

/** The `daakia.importCollectionsFromWorkspace` command. Returns requests imported. */
export function importCollectionsFromWorkspace(): number {
  return importFullBundle().collections;
}

// ─── Watcher (auto mode) ──────────────────────────────────────────────────────

/** Watch the local clone and import external edits (e.g. after a manual `git pull`). */
export function initGitSyncWatcher(context: vscode.ExtensionContext, onImported?: () => void): void {
  const pattern = new vscode.RelativePattern(vscode.Uri.file(getSyncFolder()), `${USERS_DIR}/**/*.daakia.json`);
  const watcher = vscode.workspace.createFileSystemWatcher(pattern);

  const onFsEvent = () => {
    /* A sync rewrites these files itself and imports as part of the cycle. */
    if (!isGitSyncEnabled() || _exporting || _syncInProgress) return;
    if (_importTimer) clearTimeout(_importTimer);
    _importTimer = setTimeout(() => {
      if (_syncInProgress) return;
      const n = importFullBundle();
      if (n.collections > 0 || n.shared > 0) onImported?.();
    }, 1000);
  };

  watcher.onDidChange(onFsEvent);
  watcher.onDidCreate(onFsEvent);
  context.subscriptions.push(watcher);
}

/** Message types that mutate collections — used to trigger write-through. */
export const COLLECTION_MUTATION_TYPES = new Set([
  'createCollection', 'createFolder', 'renameCollection', 'renameRequest',
  'deleteCollection', 'moveCollection', 'saveCollection', 'saveRequestToCollection',
  'deleteRequestFromCollection', 'updateCollectionProperties', 'duplicateCollection',
  'duplicateRequest', 'reorderCollections', 'moveRequest', 'reorderRequests',
]);

/**
 * Message types that change the Python scripts library.
 *
 * Their own set rather than folded into the one above: that one is also the
 * list a teammate's read-only workspace refuses (workspace-handler.ts), and
 * its refusal answers with a collections tree — a reply about the wrong thing.
 * These only need the write-through.
 */
export const SCRIPT_MUTATION_TYPES = new Set(['py:scripts:save', 'py:scripts:delete']);

// ─── Real git operations (SSH sync) ────────────────────────────────────────────
//
// Everything below shells out to the user's own `git` binary via execFile (no
// shell, argv arrays only — never string-interpolated into a shell command).
// SSH auth is entirely the system git/ssh-agent's problem, same as VS Code's
// own Git extension or any other git GUI — Daakia never reads, stores, or
// touches an SSH private key.

export interface GitStatus {
  gitAvailable: boolean;
  isRepo: boolean;
  branch: string | null;
  hasRemote: boolean;
  ahead: number;
  behind: number;
  dirty: boolean;
  lastCommit: string | null;
  /** True while a sync cycle is actively running — status is not re-checked (git commands never
   * run concurrently against the same repo), so this is the only fresh field in that case. */
  syncing: boolean;
}

async function runGit(args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  return execFile('git', args, { cwd, timeout: 30_000, maxBuffer: 10 * 1024 * 1024 });
}

/**
 * The author for a sync commit, when git has none of its own.
 *
 * ── Why this is needed ──
 *
 * Plenty of machines have no global `user.name` / `user.email` — people set
 * them per repository, which is exactly what this machine does. The sync clone
 * is a repository Daakia creates, so it inherits nothing, and `git commit`
 * refuses with "unable to auto-detect email address". That surfaced as a raw
 * git error on the very first sync, with every file exported and staged and
 * nothing committed.
 *
 * Whatever identity git *does* have is always used — this only fills the gap,
 * per commit, via `-c`, so nothing is written to anybody's git config. The
 * fallback names the OS user so a teammate reading the log can still tell
 * whose machine a sync came from.
 */
async function commitIdentityArgs(cwd: string): Promise<string[]> {
  const has = async (key: string) => {
    try { return (await runGit(['config', key], cwd)).stdout.trim() !== ''; } catch { return false; }
  };
  const [name, email] = await Promise.all([has('user.name'), has('user.email')]);
  if (name && email) return [];
  const user = (() => { try { return os.userInfo().username; } catch { return 'daakia'; } })() || 'daakia';
  return [
    ...(name ? [] : ['-c', `user.name=${user} (Daakia sync)`]),
    ...(email ? [] : ['-c', `user.email=${user}@daakia-sync.local`]),
  ];
}

/**
 * Does the branch exist on the remote yet?
 *
 * A brand-new remote — which is what every first-time setup points at — has
 * no branches at all, so there is nothing to pull, and `pull --rebase origin
 * main` fails with "couldn't find remote ref". The sync treated that as a
 * conflict and stopped before pushing, so an empty remote could never receive
 * its first commit.
 */
async function remoteHasBranch(cwd: string, branch: string): Promise<boolean> {
  const { stdout } = await runGit(['ls-remote', '--heads', 'origin', branch], cwd);
  return stdout.trim() !== '';
}

export async function isGitAvailable(): Promise<boolean> {
  try {
    await execFile('git', ['--version'], { timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

function isRepoSync(folder: string): boolean {
  return fs.existsSync(path.join(folder, '.git'));
}

/** Full status snapshot for the local clone — used to drive the Settings UI. Never runs git
 * commands while a sync cycle is in progress (see `_syncInProgress`). */
export async function getGitStatus(): Promise<GitStatus> {
  const syncing = _syncInProgress;
  const empty: GitStatus = { gitAvailable: false, isRepo: false, branch: null, hasRemote: false, ahead: 0, behind: 0, dirty: false, lastCommit: null, syncing };
  if (syncing) return empty;

  const folder = getSyncFolder();
  const gitAvailable = await isGitAvailable();
  empty.gitAvailable = gitAvailable;
  if (!gitAvailable || !isRepoSync(folder)) return empty;

  try {
    const { stdout: branchOut } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], folder);
    const branch = branchOut.trim();

    let hasRemote = false;
    try {
      const { stdout: remoteOut } = await runGit(['remote'], folder);
      hasRemote = remoteOut.split('\n').map(s => s.trim()).filter(Boolean).includes('origin');
    } catch { /* no remotes at all */ }

    let ahead = 0, behind = 0;
    if (hasRemote) {
      try {
        // Fetch is best-effort — offline or bad SSH auth shouldn't block showing local status.
        await runGit(['fetch', 'origin', branch], folder);
        const { stdout: countOut } = await runGit(['rev-list', '--left-right', '--count', `origin/${branch}...HEAD`], folder);
        const [behindStr, aheadStr] = countOut.trim().split(/\s+/);
        behind = parseInt(behindStr, 10) || 0;
        ahead = parseInt(aheadStr, 10) || 0;
      } catch { /* no upstream yet, or fetch failed — leave at 0 */ }
    }

    const { stdout: statusOut } = await runGit(['status', '--porcelain'], folder);
    const dirty = statusOut.trim().length > 0;

    let lastCommit: string | null = null;
    try {
      const { stdout: logOut } = await runGit(['log', '-1', '--format=%h %s (%cr)'], folder);
      lastCommit = logOut.trim() || null;
    } catch { /* no commits yet */ }

    return { gitAvailable, isRepo: true, branch, hasRemote, ahead, behind, dirty, lastCommit, syncing: false };
  } catch {
    return { ...empty, isRepo: true };
  }
}

/** Clone the configured remote into the fixed local folder (or reuse it if already cloned), then
 * check out the target branch. `_syncInProgress`-guarded — never overlaps a running sync cycle. */
export async function ensureGitRepo(remoteUrl: string, branch: string): Promise<{ ok: boolean; message: string }> {
  if (_syncInProgress) return { ok: false, message: 'A sync is already in progress — try again shortly.' };
  if (!(await isGitAvailable())) return { ok: false, message: 'git was not found on PATH.' };
  if (!remoteUrl.trim()) return { ok: false, message: 'Remote SSH URL is required.' };

  const base = getSyncBaseDir();
  const repoDir = getSyncFolder();
  fs.mkdirSync(base, { recursive: true });

  _syncInProgress = true;
  try {
    if (!isRepoSync(repoDir)) {
      // Fresh clone — git creates the `daakia-vsce-git` folder itself.
      await runGit(['clone', remoteUrl, repoDir], base);
    } else {
      // Already cloned from a previous run — just make sure origin points at the configured URL.
      try {
        await runGit(['remote', 'set-url', 'origin', remoteUrl], repoDir);
      } catch {
        await runGit(['remote', 'add', 'origin', remoteUrl], repoDir);
      }
    }

    try {
      await runGit(['checkout', branch], repoDir);
    } catch {
      await runGit(['checkout', '-b', branch], repoDir);
    }

    return { ok: true, message: `Cloned and ready on branch "${branch}".` };
  } catch (err) {
    return { ok: false, message: describeGitError(err) };
  } finally {
    _syncInProgress = false;
  }
}

export interface SyncResult {
  ok: boolean;
  message: string;
  committed: boolean;
  pulled: boolean;
  pushed: boolean;
  /** Teammates' workspaces you imported, refreshed by this sync. */
  shared: number;
  /** How each remote went: your own (`main`) and every team's. */
  remotes: { id: string; name: string; ok: boolean; message: string }[];
}

/** Where the last successful sync left the remote, so the next can tell if your folder moved. */
const STATE_KEY = 'gitSyncState';
interface SyncState { lastSyncedCommit?: string; identityId?: string }

/**
 * Did your folder change on the remote since this machine last synced?
 *
 * Only true when another machine using your sync id pushed — nobody else
 * writes there. That is the one case where your private data has to be read
 * in before this machine's copy is written over it. Otherwise it is skipped,
 * which is what keeps a local delete deleted: importing first would bring
 * back everything you had removed since the last sync.
 */
async function myFolderMoved(folder: string, me: SyncIdentity, remoteRef: string): Promise<boolean> {
  const state = getSetting<SyncState>(STATE_KEY) ?? {};
  const rel = `${USERS_DIR}/${me.id}`;
  if (!state.lastSyncedCommit || state.identityId !== me.id) {
    /* Never synced as this id here: whatever is there came from elsewhere. */
    return fs.existsSync(userDir(me.id));
  }
  try {
    await runGit(['diff', '--quiet', state.lastSyncedCommit, remoteRef, '--', rel], folder);
    return false;
  } catch (err) {
    /* Exit 1 means "differs". Anything else — the commit is gone after a
       force-push, say — is treated the same way: read it in, to be safe. */
    return (err as { code?: number }).code !== 0;
  }
}

function isRejectedPush(err: unknown): boolean {
  const text = `${(err as { stderr?: string }).stderr ?? ''} ${(err as Error).message ?? ''}`;
  return /rejected|non-fast-forward|fetch first|failed to push some refs/i.test(text);
}

/**
 * One sync: take the remote as it is, fold in what changed, write your
 * folder, push.
 *
 *   1. fetch, and reset the clone to the remote branch
 *   2. import your own folder — only if another machine of yours changed it
 *   3. export your folder fresh from the database
 *   4. import every teammate's shared workspaces
 *   5. commit and push; if someone pushed meanwhile, go round again
 *
 * ── Why a reset, not a pull ──
 *
 * The database is the source of truth and the clone is Daakia's own scratch
 * copy of the remote, so there is never local work in it to preserve — step 3
 * regenerates it. Resetting to the remote and re-writing your folder on top
 * cannot conflict, because nothing else in the repo is yours to write. The old
 * pull --rebase could, and a failed rebase then failed identically on every
 * retry, with no way out from inside the app.
 */
export async function gitSyncNow(): Promise<SyncResult> {
  const result: SyncResult = { ok: false, message: '', committed: false, pulled: false, pushed: false, shared: 0, remotes: [] };
  if (_syncInProgress) return { ...result, message: 'A sync is already in progress — try again shortly.' };

  const folder = getSyncFolder();
  const remoteUrl = getRemoteUrl();
  const branch = getBranch();
  const teams = getTeamRemotes();
  if (!(await isGitAvailable())) return { ...result, message: 'git was not found on PATH.' };
  if (!remoteUrl && !teams.length) return { ...result, message: 'No remote SSH URL configured.' };
  /* Your own remote set but never cloned stops it as before — unless there are
     team remotes, which sync regardless and say what your own one needs. */
  if (remoteUrl && !isRepoSync(folder) && !teams.length) return { ...result, message: 'Not cloned yet — run "Initialize Repo" first.' };

  _syncInProgress = true;
  _exporting = true;
  try {
    const me = await refreshSyncIdentityName();
    const notes: string[] = [];
    let allOk = true;

    if (remoteUrl) {
      if (!isRepoSync(folder)) {
        allOk = false;
        notes.push('Your remote: not cloned yet — run "Initialize Repo".');
      } else {
        try {
          const r = await syncClone(folder, branch, me, {
            afterReset: async remoteRef => { if (await myFolderMoved(folder, me, remoteRef)) importPrivateBundle(); },
            write: () => {
              const c = exportFullBundle();
              if (c.blocked) throw new Error(c.blocked);
            },
          });
          if (!r) throw new Error('The remote kept changing while syncing. Try again in a moment.');
          Object.assign(result, r);
          const { stdout: head } = await runGit(['rev-parse', 'HEAD'], folder);
          setSetting(STATE_KEY, { lastSyncedCommit: head.trim(), identityId: me.id } satisfies SyncState);
          recordRemoteSync(MAIN_REMOTE, true, 'In sync');
          result.remotes.push({ id: MAIN_REMOTE, name: 'Your remote', ok: true, message: 'In sync' });
        } catch (err) {
          allOk = false;
          const message = describeGitError(err);
          recordRemoteSync(MAIN_REMOTE, false, message);
          result.remotes.push({ id: MAIN_REMOTE, name: 'Your remote', ok: false, message });
          notes.push(`Your remote: ${message}`);
        }
      }
    }

    for (const team of teams) {
      try {
        const r = await syncTeamRemote(team, me);
        if (r.pulled) result.pulled = true;
        if (r.committed) result.committed = true;
        if (r.pushed) result.pushed = true;
        recordRemoteSync(team.id, true, 'In sync');
        result.remotes.push({ id: team.id, name: team.name, ok: true, message: 'In sync' });
      } catch (err) {
        allOk = false;
        const message = describeGitError(err);
        recordRemoteSync(team.id, false, message);
        result.remotes.push({ id: team.id, name: team.name, ok: false, message });
        notes.push(`${team.name}: ${message}`);
      }
    }

    /* Once every clone is fresh: a workspace a teammate shares on any of them. */
    result.shared = importSharedFromTeam();

    const available = countSharedAvailable();
    const offered = available === 0 ? ''
      : ` ${available} shared workspace${available === 1 ? '' : 's'} from teammates to import from the workspace menu.`;
    const where = result.remotes.length > 1 ? ` to ${result.remotes.filter(r => r.ok).length} of ${result.remotes.length} remotes` : '';
    return {
      ...result,
      ok: allOk,
      message: allOk
        ? `Synced as ${me.name}${where}.${offered}`
        : (result.remotes.length === 1 && result.remotes[0].id === MAIN_REMOTE ? result.remotes[0].message : notes.join(' ')),
    };
  } catch (err) {
    return { ...result, message: describeGitError(err) };
  } finally {
    _syncInProgress = false;
    setTimeout(() => { _exporting = false; }, 500);
  }
}

/**
 * The cycle every clone goes through: take the remote as it is, write your
 * folder, commit, push; go round again if someone pushed meanwhile. Undefined
 * when the remote kept moving for three rounds.
 */
async function syncClone(
  folder: string, branch: string, me: SyncIdentity,
  steps: { afterReset?: (remoteRef: string) => Promise<void>; write: () => void },
): Promise<{ committed: boolean; pulled: boolean; pushed: boolean } | undefined> {
  const identity = await commitIdentityArgs(folder);
  const remoteRef = `origin/${branch}`;
  const r = { committed: false, pulled: false, pushed: false };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const remoteExists = await remoteHasBranch(folder, branch);
    if (remoteExists) {
      await runGit(['fetch', 'origin', branch], folder);
      await runGit(['checkout', '-B', branch, remoteRef], folder);
      await runGit(['reset', '--hard', remoteRef], folder);
      await runGit(['clean', '-fdq'], folder);
      r.pulled = true;
      await steps.afterReset?.(remoteRef);
    }

    steps.write();

    await runGit(['add', '-A'], folder);
    const { stdout: statusOut } = await runGit(['status', '--porcelain'], folder);
    if (statusOut.trim().length > 0) {
      await runGit([...identity, 'commit', '-m', `Daakia: sync from ${me.name} (${new Date().toISOString()})`], folder);
      r.committed = true;
    }

    if (!r.committed && remoteExists) {
      /* Nothing of ours changed — there is nothing to push. */
      r.pushed = false;
    } else {
      try {
        await runGit(['push', '-u', 'origin', branch], folder);
        r.pushed = true;
      } catch (err) {
        /* Someone pushed between our fetch and our push. Their change is in
           their folder, ours in ours; fetching again and re-writing is all
           it takes. */
        if (isRejectedPush(err) && attempt < 3) { r.committed = false; continue; }
        throw err;
      }
    }
    return r;
  }
  return undefined;
}

/**
 * What goes to a team remote: your profile, and the workspaces you share with
 * that team. Your folder there is rewritten whole each time, so a workspace
 * you stop sharing with the team, or delete, leaves it on the next sync.
 * Nothing private is ever written to a team's clone.
 */
function exportTeamBundle(team: TeamRemote, me: SyncIdentity): number {
  setLockOwner(me);
  const root = getTeamFolder(team.id);
  fs.rmSync(userDir(me.id, root), { recursive: true, force: true });
  writeJson(path.join(userDir(me.id, root), 'profile.json'), { version: '1.0', kind: 'profile', id: me.id, name: me.name } satisfies ProfileDoc);
  let n = 0;
  for (const ws of listWorkspaces().filter(w => !w.owner_id && safeSegment(w.id))) {
    if (!getShareTargets(ws).includes(team.id)) continue;
    exportSharedWorkspace(ws, me, root);
    n++;
  }
  const owner = { id: me.id, name: me.name };
  if (team.shareKit) {
    const prefs = ownDk8sPrefs();
    if (Object.keys(prefs).length) writeJson(path.join(teamShareDir(me.id, root), KIT_FILE), { version: '1.0', kind: 'team-kit', owner, prefs } satisfies TeamKitDoc);
  }
  for (const id of team.shareScratchFolders ?? []) {
    if (!safeSegment(id)) continue;
    const doc = buildTeamScratchDoc(id, owner);
    if (doc) writeJson(path.join(teamShareDir(me.id, root), SCRATCH_DIR, `${id}.daakia.json`), doc);
  }
  return n;
}

/** Clone a team remote if it is not cloned yet, and stand on its branch. */
async function ensureTeamClone(team: TeamRemote): Promise<string> {
  const root = getTeamFolder(team.id);
  const bad = checkRemoteUrl(team.remoteUrl);
  if (bad) throw new Error(bad);
  if (!isRepoSync(root)) {
    fs.mkdirSync(path.dirname(root), { recursive: true });
    fs.rmSync(root, { recursive: true, force: true });
    await runGit(['clone', '--', team.remoteUrl, root], path.dirname(root));
  } else {
    try {
      await runGit(['remote', 'set-url', 'origin', team.remoteUrl], root);
    } catch {
      await runGit(['remote', 'add', 'origin', team.remoteUrl], root);
    }
  }
  try {
    await runGit(['checkout', team.branch], root);
  } catch {
    try { await runGit(['checkout', '-b', team.branch], root); } catch { /* an empty clone: the first push makes it */ }
  }
  return root;
}

async function syncTeamRemote(team: TeamRemote, me: SyncIdentity): Promise<{ committed: boolean; pulled: boolean; pushed: boolean }> {
  const root = await ensureTeamClone(team);
  const r = await syncClone(root, team.branch, me, { write: () => { exportTeamBundle(team, me); } });
  if (!r) throw new Error('The remote kept changing while syncing. Try again in a moment.');
  return r;
}

/** Clone a team remote now, so Settings can say whether the URL works before the next sync. */
export async function connectTeamRemote(id: string): Promise<{ ok: boolean; message: string }> {
  if (_syncInProgress) return { ok: false, message: 'A sync is already in progress — try again shortly.' };
  const team = getTeamRemotes().find(t => t.id === id);
  if (!team) return { ok: false, message: 'That team remote is gone.' };
  if (!(await isGitAvailable())) return { ok: false, message: 'git was not found on PATH.' };
  _syncInProgress = true;
  try {
    await ensureTeamClone(team);
    const people = listTeam(getTeamFolder(id)).length;
    const message = people ? `Connected. ${people} ${people === 1 ? 'person is' : 'people are'} on ${team.name}.` : `Connected to ${team.name}. Nobody has synced to it yet.`;
    recordRemoteSync(id, true, 'Connected');
    return { ok: true, message };
  } catch (err) {
    const message = describeGitError(err);
    recordRemoteSync(id, false, message);
    return { ok: false, message };
  } finally {
    _syncInProgress = false;
  }
}

/** How each remote's last sync went, for its card in Settings. */
const TEAM_STATE_KEY = 'gitSyncRemoteState';
export interface TeamSyncState { at: string; ok: boolean; message: string }

function recordRemoteSync(id: string, ok: boolean, message: string): void {
  const states = getSetting<Record<string, TeamSyncState>>(TEAM_STATE_KEY) ?? {};
  states[id] = { at: new Date().toISOString(), ok, message };
  setSetting(TEAM_STATE_KEY, states);
}

/** Strip execFile's verbose Error wrapper down to the actual git stderr, which is what's useful to show. */
function describeGitError(err: unknown): string {
  const anyErr = err as { stderr?: string; message?: string };
  const stderr = (anyErr.stderr || '').trim();
  if (stderr) return stderr.split('\n').slice(-3).join(' ');
  return anyErr.message || 'Unknown git error';
}

// ─── Before it leaves, going back, and a new machine ─────────────────────────

/** git with room for a large history file on stdout. */
async function runGitBig(args: string[], cwd: string): Promise<string> {
  return (await execFile('git', args, { cwd, timeout: 60_000, maxBuffer: 512 * 1024 * 1024 })).stdout;
}

/** The setting that switches a group on or off, by group. */
function scopeKey(g: SyncGroup): keyof StoredGitSync {
  return `sync${g[0].toUpperCase()}${g.slice(1)}` as keyof StoredGitSync;
}

function scopeOnly(groups: SyncGroup[]): GitSyncScope {
  const out = {} as GitSyncScope;
  for (const g of SYNC_GROUPS) out[g] = groups.includes(g);
  return out;
}

export interface SyncPreviewGroup { group: string; label: string; add: number; mod: number; del: number }
export interface SyncPreview {
  ok: boolean;
  message?: string;
  groups: SyncPreviewGroup[];
  /** Changes in all, items not files. */
  total: number;
  /** What was left out because it looks like a credential, or that you decided about. */
  held: HeldItem[];
}

/**
 * What the next sync will send: every changed item, by group, against the last
 * sync, and anything held back as a possible secret.
 *
 * Writes your folder in the clone (as Export Only does) and compares it with
 * the last commit there. The next sync starts from the remote and writes the
 * folder again anyway, so nothing here can be left half-done.
 */
export async function previewSync(): Promise<SyncPreview> {
  const empty: SyncPreview = { ok: false, groups: [], total: 0, held: [] };
  if (_syncInProgress) return { ...empty, message: 'A sync is running.' };
  const folder = getSyncFolder();
  if (!getRemoteUrl() || !isRepoSync(folder)) return { ...empty, message: 'Set up your remote first.' };

  _syncInProgress = true;
  try {
    const me = getSyncIdentity();
    const written = exportFullBundle();
    if (written.blocked) return { ...empty, message: written.blocked };

    const rel = `${USERS_DIR}/${me.id}`;
    const mine = userDir(me.id);
    const now = new Set(filesUnder(mine));
    let before: string[] = [];
    try {
      before = (await runGit(['ls-tree', '-r', '--name-only', 'HEAD', '--', rel], folder)).stdout
        .split('\n').map(f => f.trim()).filter(Boolean).map(f => f.slice(rel.length + 1));
    } catch { /* no commits yet: everything is new */ }

    const tally = new Map<string, ItemDiff>();
    for (const f of new Set([...now, ...before])) {
      const g = groupOfPath(f);
      if (!g) continue;
      let old: unknown;
      if (before.includes(f)) {
        try { old = parseSyncText(await runGitBig(['show', `HEAD:${rel}/${f}`], folder), path.join(mine, f)); } catch { /* unreadable: counts as new */ }
      }
      const cur = now.has(f) ? readJson<unknown>(path.join(mine, f)) : undefined;
      const d = diffDocs(old, cur);
      const t = tally.get(g) ?? { add: 0, mod: 0, del: 0 };
      tally.set(g, { add: t.add + d.add, mod: t.mod + d.mod, del: t.del + d.del });
    }
    const order = [...SYNC_GROUPS, 'shared'] as string[];
    const groups = [...tally.entries()]
      .filter(([, d]) => d.add + d.mod + d.del > 0)
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([group, d]) => ({ group, label: GROUP_LABEL[group as SyncGroup], ...d }));
    return { ok: true, groups, total: groups.reduce((n, g) => n + g.add + g.mod + g.del, 0), held: lastHeldItems() };
  } catch (err) {
    return { ...empty, message: describeGitError(err) };
  } finally {
    _syncInProgress = false;
  }
}

export interface SyncLogEntry { sha: string; at: string; files: number; groups: { group: string; label: string }[] }

/** Your syncs, newest first: when, and which groups each one changed. */
export async function syncLog(limit = 20): Promise<SyncLogEntry[]> {
  const folder = getSyncFolder();
  if (_syncInProgress || !isRepoSync(folder)) return [];
  const me = getSyncIdentity();
  const rel = `${USERS_DIR}/${me.id}/private`;
  try {
    const out = await runGitBig(['log', `-n${limit}`, '--format=%x1e%H%x1f%cI', '--name-only', '--', rel], folder);
    return out.split('\x1e').map(r => r.trim()).filter(Boolean).map(r => {
      const [head, ...names] = r.split('\n');
      const [sha, at] = head.split('\x1f');
      const files = names.map(n => n.trim()).filter(Boolean);
      const seen = new Set<string>();
      for (const f of files) {
        const g = groupOfPath(f.slice(`${USERS_DIR}/${me.id}/`.length));
        if (g && g !== 'shared') seen.add(g);
      }
      const groups = SYNC_GROUPS.filter(g => seen.has(g)).map(g => ({ group: g, label: GROUP_LABEL[g] }));
      return { sha, at, files: files.length, groups };
    });
  } catch {
    return [];
  }
}

/** Your private files as one commit had them, written under `into` in the same layout. */
async function checkoutPrivateAt(sha: string, groups: SyncGroup[], into: string): Promise<number> {
  const folder = getSyncFolder();
  const me = getSyncIdentity();
  const rel = `${USERS_DIR}/${me.id}`;
  const names = (await runGit(['ls-tree', '-r', '--name-only', sha, '--', `${rel}/private`], folder)).stdout
    .split('\n').map(f => f.trim()).filter(Boolean);
  let n = 0;
  for (const name of names) {
    const sub = name.slice(rel.length + 1);
    const base = path.basename(sub);
    const g = groupOfPath(sub);
    /* workspace.json too: without it a workspace's files cannot be read back. */
    if (!(g && g !== 'shared' && groups.includes(g)) && base !== 'workspace.json' && base !== LOCK_MARKER) continue;
    const target = path.join(userDir(me.id, into), sub);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, await runGitBig(['show', `${sha}:${name}`], folder), 'utf8');
    if (g) n++;
  }
  return n;
}

/** Every file of yours under a root, as text, keyed by its path inside your folder. */
function readFolderFiles(rootDir: string): Record<string, string> {
  const me = getSyncIdentity();
  const mine = userDir(me.id, rootDir);
  const out: Record<string, string> = {};
  for (const rel of filesUnder(mine)) {
    try { out[rel] = fs.readFileSync(path.join(mine, rel), 'utf8'); } catch { /* skip */ }
  }
  return out;
}

/** Put files read by `readFolderFiles` back under a root and import the given groups from there. */
export function importSnapshotFiles(files: Record<string, string>, groups: SyncGroup[]): SyncBundleCounts {
  const me = getSyncIdentity();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-sync-'));
  try {
    for (const [rel, raw] of Object.entries(files)) {
      if (rel.split('/').some(seg => seg === '..' || seg === '')) continue;
      const target = path.join(userDir(me.id, tmp), rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, raw, 'utf8');
    }
    return asRestore(() => importPrivateBundle(tmp, scopeOnly(groups)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Bring back the given groups as one of your syncs had them.
 *
 * Today's copy of those groups goes into the Bin first, as one entry, so the
 * restore can itself be undone. What comes back is merged in the way any sync
 * brings data in: items from then replace today's versions of the same items,
 * and anything made since stays.
 */
export async function restoreFromSync(sha: string, groups: SyncGroup[]): Promise<{ ok: boolean; message: string }> {
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) return { ok: false, message: 'That is not a sync from this repo.' };
  const chosen = groups.filter(g => (SYNC_GROUPS as readonly string[]).includes(g));
  if (!chosen.length) return { ok: false, message: 'Choose at least one group to restore.' };
  if (_syncInProgress) return { ok: false, message: 'A sync is running. Try again when it finishes.' };
  if (!isRepoSync(getSyncFolder())) return { ok: false, message: 'Set up your remote first.' };

  _syncInProgress = true;
  const then = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-restore-'));
  const today = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-today-'));
  try {
    const at = (await runGit(['show', '-s', '--format=%cI', sha], getSyncFolder())).stdout.trim();
    const n = await checkoutPrivateAt(sha, chosen, then);
    if (!n) return { ok: false, message: 'That sync has none of those groups in it.' };

    const kept = exportFullBundle(today, scopeOnly(chosen));
    if (kept.blocked) return { ok: false, message: kept.blocked };
    const when = new Date(at).toLocaleString();
    insertTrashEntry('sync_snapshot', randomUUID(), `${chosen.map(g => GROUP_LABEL[g]).join(', ')}, before restoring the ${when} sync`,
      { groups: chosen, files: readFolderFiles(today) });

    asRestore(() => importPrivateBundle(then, scopeOnly(chosen)));
    return { ok: true, message: `Restored ${chosen.map(g => GROUP_LABEL[g]).join(', ')} from the ${when} sync. Today's copy is in the Bin.` };
  } catch (err) {
    return { ok: false, message: describeGitError(err) };
  } finally {
    fs.rmSync(then, { recursive: true, force: true });
    fs.rmSync(today, { recursive: true, force: true });
    _syncInProgress = false;
  }
}

export interface InventoryGroup { group: SyncGroup; label: string; bytes: number; files: number; lastSyncedAt: string | null; on: boolean }
export interface RemoteInventory {
  ok: boolean;
  message?: string;
  /** This machine has never synced as this id: what is there came from another machine. */
  fresh: boolean;
  groups: InventoryGroup[];
}

/**
 * What your folder on the remote holds, by group, with sizes and when each was
 * last synced — for a new machine to choose what to bring in. Takes the clone
 * to the remote first; nothing is imported.
 */
export async function remoteInventory(): Promise<RemoteInventory> {
  const folder = getSyncFolder();
  const empty: RemoteInventory = { ok: false, fresh: false, groups: [] };
  if (_syncInProgress) return { ...empty, message: 'A sync is running.' };
  if (!getRemoteUrl() || !isRepoSync(folder)) return { ...empty, message: 'Set up your remote first.' };

  _syncInProgress = true;
  try {
    const me = getSyncIdentity();
    const branch = getBranch();
    if (await remoteHasBranch(folder, branch)) {
      await runGit(['fetch', 'origin', branch], folder);
      await runGit(['checkout', '-B', branch, `origin/${branch}`], folder);
      await runGit(['reset', '--hard', `origin/${branch}`], folder);
      await runGit(['clean', '-fdq'], folder);
    }
    const state = getSetting<SyncState>(STATE_KEY) ?? {};
    const fresh = !state.lastSyncedCommit || state.identityId !== me.id;
    const scope = getSyncScope();
    const byGroup = new Map<SyncGroup, { bytes: number; files: string[] }>();
    const mine = userDir(me.id);
    for (const rel of filesUnder(path.join(mine, 'private')).map(f => `private/${f}`)) {
      const g = groupOfPath(rel);
      if (!g || g === 'shared') continue;
      let bytes = 0;
      try { bytes = fs.statSync(path.join(mine, rel)).size; } catch { /* gone */ }
      const e = byGroup.get(g) ?? { bytes: 0, files: [] };
      e.bytes += bytes; e.files.push(`${USERS_DIR}/${me.id}/${rel}`);
      byGroup.set(g, e);
    }
    const groups: InventoryGroup[] = [];
    for (const g of SYNC_GROUPS) {
      const e = byGroup.get(g);
      if (!e) continue;
      let lastSyncedAt: string | null = null;
      try { lastSyncedAt = (await runGit(['log', '-1', '--format=%cI', '--', ...e.files], folder)).stdout.trim() || null; } catch { /* never committed */ }
      groups.push({ group: g, label: GROUP_LABEL[g], bytes: e.bytes, files: e.files.length, lastSyncedAt, on: scope[g] });
    }
    return { ok: true, fresh, groups };
  } catch (err) {
    return { ...empty, message: describeGitError(err) };
  } finally {
    _syncInProgress = false;
  }
}

/**
 * Bring in the ticked groups and leave the rest on the remote: the ticked ones
 * are switched on here, the others off — and a group that is off is neither
 * read nor written over, so it stays as your other machine left it until you
 * turn it on.
 */
export async function bringIn(groups: SyncGroup[]): Promise<SyncResult> {
  const patch: Partial<StoredGitSync> = {};
  for (const g of SYNC_GROUPS) (patch as Record<string, boolean>)[scopeKey(g)] = groups.includes(g);
  await saveGitSyncSettings(patch);
  return gitSyncNow();
}

/** How many of your workspaces each remote is sent, for "What each remote gets". */
export function shareCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ws of listWorkspaces().filter(w => !w.owner_id)) {
    for (const target of getShareTargets(ws)) counts[target] = (counts[target] ?? 0) + 1;
  }
  return counts;
}

// ─── When to sync ───────────────────────────────────────────────────────────
//
// What "something changed" means: any write to the database that is not the
// sync's own. Every mutation in db.ts passes one place (`onDbWrite`), so the
// schedule hears about a saved request, an auto-saved tab, an environment, a
// scratchpad and a sent request (history) alike, without a list of message
// types to keep up to date. A sync's own imports write too; those happen while
// `_syncInProgress` is set and are not counted, or every sync would schedule
// the next one.
//
// Owned by whoever has Daakia open — the VS Code panel, or the browser
// build's server — and restarted whenever the settings change.

const EVERY_MS = 15 * 60_000;
const SETTLE_MS = 60_000;
let _changedSinceSync = false;
let _settleTimer: ReturnType<typeof setTimeout> | undefined;
let _offWrite: (() => void) | undefined;
let _onTick: ((result: SyncResult) => void) | undefined;
let _startSyncDone = false;

/** Whether a remote is set up well enough for a scheduled sync to try. */
function canSyncUnattended(): boolean {
  return (!!getRemoteUrl() && isRepoSync(getSyncFolder())) || getTeamRemotes().length > 0;
}

function runScheduled(): void {
  if (!canSyncUnattended()) return;
  if (_syncInProgress) {
    /* One is running already; try again once it has had time to finish. */
    if (_settleTimer) clearTimeout(_settleTimer);
    _settleTimer = setTimeout(runScheduled, 10_000);
    return;
  }
  _changedSinceSync = false;
  gitSyncNow()
    .then(result => {
      if (!result.ok) _changedSinceSync = true;
      _onTick?.(result);
    })
    .catch(() => { _changedSinceSync = true; });
}

/** True when something was written since the last sync — what the Sync button can count on. */
export function hasUnsyncedChanges(): boolean {
  return _changedSinceSync;
}

/**
 * Starts (or restarts) the schedule chosen in Settings. Calls `onTick` after
 * every sync it ran, whether it worked or not, so the caller can refresh what
 * is on screen. Never overlaps two syncs.
 */
export function startAutoSyncTimer(onTick: (result: SyncResult) => void): void {
  stopAutoSyncTimer();
  _onTick = onTick;
  const when = getSyncWhen();

  _offWrite = onDbWrite(() => {
    if (_syncInProgress) return;
    _changedSinceSync = true;
    if (getSyncWhen() === 'settle') {
      if (_settleTimer) clearTimeout(_settleTimer);
      _settleTimer = setTimeout(runScheduled, SETTLE_MS);
    }
  });

  if (when === 'every') {
    _autoSyncTimer = setInterval(() => { if (_changedSinceSync) runScheduled(); }, EVERY_MS);
  }
  /* "On start": once per session, not on every settings change. A few seconds
     in, so opening Daakia is not held up by a fetch. */
  if (when === 'start' && !_startSyncDone) {
    _startSyncDone = true;
    _settleTimer = setTimeout(runScheduled, 3_000);
  }
}

export function stopAutoSyncTimer(): void {
  if (_autoSyncTimer) { clearInterval(_autoSyncTimer); _autoSyncTimer = undefined; }
  if (_settleTimer) { clearTimeout(_settleTimer); _settleTimer = undefined; }
  _offWrite?.();
  _offWrite = undefined;
}

/**
 * The "on close" half of "On start and on close": send what changed since the
 * last sync. Best effort — if Daakia is killed instead of closed, the changes
 * are still in the database and go out with the next start.
 */
export async function syncOnClose(): Promise<void> {
  if (getSyncWhen() !== 'start' || !_changedSinceSync || _syncInProgress || !canSyncUnattended()) return;
  try { await gitSyncNow(); } catch { /* nothing to tell anyone at this point */ }
}
