/**
 * Git Sync handler — webview-facing bridge for the settings/status/init/sync-now
 * operations implemented in services/git-sync.ts.
 */
import {
  getAutoSyncSeconds, getSyncFolder, getRemoteUrl, getBranch, getSyncScope, saveGitSyncSettings,
  getGitStatus, ensureGitRepo, gitSyncNow, exportFullBundle, importFullBundle,
  getSyncIdentity, setSyncIdentityId, listTeam, showSharedInSwitcher, listTeamDk8sPrefs,
  listRemoteTeams, addTeamRemote, updateTeamRemote, removeTeamRemote, connectTeamRemote,
  type TeamRemoteInput,
} from '../../../services/git-sync';
import { handleGetWorkspaces } from './workspace-handler';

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
      showSharedInSwitcher: showSharedInSwitcher(),
    },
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
