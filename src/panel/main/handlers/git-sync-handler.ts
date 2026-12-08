/**
 * Git Sync handler — webview-facing bridge for the settings/status/init/sync-now
 * operations implemented in services/git-sync.ts.
 */
import {
  getAutoSyncSeconds, getSyncFolder, getRemoteUrl, getBranch, getSyncScope, saveGitSyncSettings,
  getGitStatus, ensureGitRepo, gitSyncNow, exportFullBundle, importFullBundle,
  getSyncIdentity, setSyncIdentityId, listTeam, showSharedInSwitcher, listTeamDk8sPrefs,
  listRemoteTeams, addTeamRemote, updateTeamRemote, removeTeamRemote, connectTeamRemote,
  getSyncWhen, isPrivateLocked, previewSync, syncLog, restoreFromSync, remoteInventory, bringIn,
  shareCounts, takeSyncedExtras, hasUnsyncedChanges,
  setTeamShares, listTeamOffers, followTeamKit, copyTeamFolder,
  type TeamRemoteInput,
} from '../../../services/git-sync';
import { decideHold, saveMirror, type SyncMirror } from '../../../services/sync-extras';
import { SYNC_GROUPS, type SyncGroup } from '../../../services/sync-preview';
import { getVaultStatus, isVaultConfigured } from '../../../services/vault';
import { getSetting } from '../../../storage/db';
import { handleGetWorkspaces } from './workspace-handler';
import { handleGetUiState, handleGetWorkspaceSnapshot } from './ui-state-handler';
import { handleScratchpadsGet } from './scratchpad-handler';
import { topScratchFolders } from '../../../services/sync-team-share';

type PostMessage = (msg: unknown) => void;

export function handleGitSyncGetSettings(post: PostMessage): void {
  const scope = getSyncScope();
  post({
    type: 'gitSync:settingsData',
    settings: {
      autoSyncSeconds: getAutoSyncSeconds(),
      localPath: getSyncFolder(),
      remoteUrl: getRemoteUrl(),
      branch: getBranch(),
      syncHistory: scope.history,
      syncCollections: scope.collections,
      syncMockServers: scope.mockServers,
      syncEnvironments: scope.environments,
      syncAiConfig: scope.aiConfig,
      syncThemes: scope.themes,
      syncScratchpads: scope.scratchpads,
      syncSettings: scope.settings,
      syncWorkspaces: scope.workspaces,
      syncDk8sKit: scope.dk8sKit,
      syncDkghBoards: scope.dkghBoards,
      syncAuditChoices: scope.auditChoices,
      syncAiChats: scope.aiChats,
      showSharedInSwitcher: showSharedInSwitcher(),
      syncWhen: getSyncWhen(),
      lockPrivate: isPrivateLocked(),
    },
    /* For the lock: it needs a vault passphrase, and an unlocked vault to sync. */
    vault: { configured: isVaultConfigured(), unlocked: getVaultStatus().unlocked },
    shareCounts: shareCounts(),
    /* Your top-level scratchpad folders, to pick which a team gets. */
    scratchFolders: topScratchFolders(),
    unsynced: hasUnsyncedChanges(),
    identity: getSyncIdentity(),
    team: listTeam(),
    /* Your remote and every team's, with who is on each. */
    remotes: listRemoteTeams(),
  });
}

function teamInput(raw: unknown): TeamRemoteInput {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    ...(r.name !== undefined ? { name: String(r.name) } : {}),
    ...(r.remoteUrl !== undefined ? { remoteUrl: String(r.remoteUrl) } : {}),
    ...(r.branch !== undefined ? { branch: String(r.branch) } : {}),
  };
}

/**
 * Add a team remote and clone it straight away, so a URL that does not work
 * says so now rather than at the next sync.
 */
export async function handleGitSyncAddTeam(msg: { team?: unknown }, post: PostMessage): Promise<void> {
  const added = addTeamRemote(teamInput(msg.team));
  if (!added.ok || !added.team) {
    post({ type: 'gitSync:teamResult', result: { ok: false, message: added.message } });
    return;
  }
  handleGitSyncGetSettings(post);
  const connected = await connectTeamRemote(added.team.id);
  post({ type: 'gitSync:teamResult', result: { ...connected, id: added.team.id } });
  handleGitSyncGetSettings(post);
  handleGetWorkspaces(post);
}

export async function handleGitSyncUpdateTeam(msg: { id?: string; team?: unknown }, post: PostMessage): Promise<void> {
  const id = String(msg.id ?? '');
  const input = teamInput(msg.team);
  const result = updateTeamRemote(id, input);
  /* A new URL or branch is a new clone to check. */
  const recheck = result.ok && (input.remoteUrl !== undefined || input.branch !== undefined);
  post({ type: 'gitSync:teamResult', result: recheck ? { ...(await connectTeamRemote(id)), id } : { ...result, id } });
  handleGitSyncGetSettings(post);
  handleGetWorkspaces(post);
}

export function handleGitSyncRemoveTeam(msg: { id?: string }, post: PostMessage): void {
  const result = removeTeamRemote(String(msg.id ?? ''));
  post({ type: 'gitSync:teamResult', result });
  handleGitSyncGetSettings(post);
  handleGetWorkspaces(post);
}

export async function handleGitSyncConnectTeam(msg: { id?: string }, post: PostMessage): Promise<void> {
  const id = String(msg.id ?? '');
  post({ type: 'gitSync:teamResult', result: { ...(await connectTeamRemote(id)), id } });
  handleGitSyncGetSettings(post);
  handleGetWorkspaces(post);
}

export async function handleGitSyncSaveSettings(msg: {
  settings: {
    autoSyncSeconds?: number; remoteUrl?: string; branch?: string;
    syncHistory?: boolean; syncCollections?: boolean; syncMockServers?: boolean;
    syncEnvironments?: boolean; syncAiConfig?: boolean; syncThemes?: boolean;
    showSharedInSwitcher?: boolean;
  };
}, post: PostMessage): Promise<void> {
  await saveGitSyncSettings(msg.settings);
  handleGitSyncGetSettings(post);
  /* The workspace menu reads the show-shared switch from its own snapshot. */
  handleGetWorkspaces(post);
}

export async function handleGitSyncGetStatus(post: PostMessage): Promise<void> {
  const status = await getGitStatus();
  post({ type: 'gitSync:statusData', status });
}

export async function handleGitSyncInit(post: PostMessage): Promise<void> {
  const result = await ensureGitRepo(getRemoteUrl(), getBranch());
  post({ type: 'gitSync:initResult', result });
  await handleGitSyncGetStatus(post);
}

export async function handleGitSyncNow(post: PostMessage): Promise<void> {
  const result = await gitSyncNow();
  post({ type: 'gitSync:syncResult', result });
  await handleGitSyncGetStatus(post);
  /* Each remote's card shows how its sync went, and who is on it now. */
  handleGitSyncGetSettings(post);
}

/** Write everything (collections/history/mock servers/state machine) to disk — no git operations. */
export function handleGitSyncExportOnly(post: PostMessage): void {
  const counts = exportFullBundle();
  post({ type: 'gitSync:exportResult', counts });
}

/** Read everything currently on disk back into SQLite — no git operations. */
export function handleGitSyncImportOnly(post: PostMessage): void {
  const counts = importFullBundle();
  post({ type: 'gitSync:importResult', counts });
}

/**
 * Use another machine's sync id here, so both share one private folder.
 * The next sync reads that folder in before writing to it.
 */
export function handleGitSyncSetIdentity(msg: { id?: string }, post: PostMessage): void {
  const result = setSyncIdentityId(String(msg.id ?? ''));
  post({ type: 'gitSync:identityResult', result });
  handleGitSyncGetSettings(post);
}

/**
 * The dk8s prefs teammates share with their workspaces — their determinants
 * and custom field readers — for the pages that show them beside yours.
 *
 * Asked for by those pages when they open, and sent again after every sync
 * (see the callers of `broadcastSyncedData`), so a teammate's new question
 * appears without anybody reopening Settings.
 */
export function handleDk8sTeamPrefs(post: PostMessage): void {
  post({ type: 'dk8s:teamPrefs', sources: listTeamDk8sPrefs() });
}

// ─── Before it leaves, going back, a new machine ─────────────────────────────

const asGroups = (raw: unknown): SyncGroup[] =>
  Array.isArray(raw) ? raw.filter((g): g is SyncGroup => (SYNC_GROUPS as readonly string[]).includes(String(g))) : [];

export async function handleGitSyncPreview(post: PostMessage): Promise<void> {
  post({ type: 'gitSync:previewData', preview: await previewSync() });
}

/** "Keep it out" or "Send it anyway", then the preview again with the decision in it. */
export async function handleGitSyncDecideHold(msg: { key?: string; decision?: string }, post: PostMessage): Promise<void> {
  const decision = msg.decision === 'send' ? 'send' : 'out';
  decideHold(String(msg.key ?? ''), decision);
  await handleGitSyncPreview(post);
}

export async function handleGitSyncLog(post: PostMessage): Promise<void> {
  post({ type: 'gitSync:logData', entries: await syncLog() });
}

export async function handleGitSyncRestore(msg: { sha?: string; groups?: unknown }, post: PostMessage): Promise<void> {
  const result = await restoreFromSync(String(msg.sha ?? ''), asGroups(msg.groups));
  post({ type: 'gitSync:restoreResult', result });
}

export async function handleGitSyncInventory(post: PostMessage): Promise<void> {
  post({ type: 'gitSync:inventoryData', inventory: await remoteInventory() });
}

export async function handleGitSyncBringIn(msg: { groups?: unknown }, post: PostMessage): Promise<void> {
  const result = await bringIn(asGroups(msg.groups));
  post({ type: 'gitSync:syncResult', result });
  await handleGitSyncGetStatus(post);
  handleGitSyncGetSettings(post);
}

/** Choose whether a team gets your dk8s kit, and which scratchpad folders. */
export function handleGitSyncTeamShares(msg: { id?: string; kit?: unknown; folders?: unknown }, post: PostMessage): void {
  const result = setTeamShares(String(msg.id ?? ''), {
    ...(msg.kit !== undefined ? { kit: msg.kit === true } : {}),
    ...(Array.isArray(msg.folders) ? { folders: msg.folders.map(String) } : {}),
  });
  if (!result.ok) post({ type: 'gitSync:teamResult', result });
  handleGitSyncGetSettings(post);
}

/** What teammates share beyond workspaces: dk8s kits and scratchpad folders. */
export function handleGitSyncTeamOffers(post: PostMessage): void {
  post({ type: 'gitSync:teamOffersData', offers: listTeamOffers() });
}

export function handleGitSyncFollowKit(msg: { ownerId?: string; on?: unknown }, post: PostMessage): void {
  const result = followTeamKit(String(msg.ownerId ?? ''), msg.on === true);
  post({ type: 'gitSync:teamOfferResult', result });
  handleGitSyncTeamOffers(post);
  handleDk8sTeamPrefs(post);
}

export function handleGitSyncCopyTeamFolder(msg: { ownerId?: string; folderId?: string }, post: PostMessage): void {
  const result = copyTeamFolder(String(msg.ownerId ?? ''), String(msg.folderId ?? ''));
  post({ type: 'gitSync:teamOfferResult', result });
  handleGitSyncTeamOffers(post);
  if (result.ok) handleScratchpadsGet(post);
}

/** The webview's copy of what only it can read: DkGH board views and audit choices. */
export function handleSyncMirrorSave(msg: { mirror?: unknown }): void {
  if (msg.mirror && typeof msg.mirror === 'object') saveMirror(msg.mirror as SyncMirror);
}

/**
 * After a sync: the groups that live outside collections and history. Sent
 * only when the import changed something, so a sync that brought nothing in
 * does not redraw the settings or reset a scroll position.
 */
export function handleSyncedExtras(post: PostMessage): void {
  const x = takeSyncedExtras();
  if (x.changed) {
    const defaults = { followRedirects: true, sslVerification: true, timeout: 0, encoding: 'enable', saveResponseInHistory: true, proxy: { mode: 'none' } };
    post({ type: 'settingsData', settings: { ...defaults, ...(getSetting<Record<string, unknown>>('general') ?? {}) } });
    handleGetUiState(post);
    handleGetWorkspaceSnapshot(post);
    handleScratchpadsGet(post);
  }
  if (x.mirror) post({ type: 'syncMirror:apply', mirror: x.mirror });
}
