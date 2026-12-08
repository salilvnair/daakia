/**
 * Workspace handlers — list, switch, create, rename, delete, docs.
 *
 * Switching is the one that matters. Collections, environments and history are
 * all scoped to the active workspace in the storage layer, so the switch is a
 * single write followed by "everything you were showing is now wrong" — which
 * is why `workspaceChanged` carries the fresh lists rather than expecting the
 * webview to remember to ask for each of them. A view that forgot to refetch
 * would show one project's requests under another project's name, and look
 * completely normal doing it.
 */
import {
  listWorkspaces, getWorkspace, createWorkspace, renameWorkspace, deleteWorkspace,
  setWorkspaceDocs, setActiveWorkspaceId, getActiveWorkspaceId, getWorkspaceStats,
  isReadOnlyWorkspace,
} from '../../../storage/workspaces';
import {
  COLLECTION_MUTATION_TYPES, importSharedWorkspaceFromTeam, copyWorkspaceToMine, previewSharedWorkspace,
  showSharedInSwitcher, listAllTeammates, listRemoteTeams, getShareTargets, setShareTargets, getRemoteUrl,
  getTeamRemotes, MAIN_REMOTE,
} from '../../../services/git-sync';
import { getAllCollectionTrees, getAllEnvironments } from '../../../storage/db';
import * as vscode from 'vscode';
import * as path from 'path';
import {
  writeWorkspaceFile, importWorkspaceFile, openWorkspaceFolder, WORKSPACE_FILE,
} from '../../../services/workspace-transfer';

type PostMessage = (msg: unknown) => void;

/** Everything the workspace screen draws, in one message. */
function snapshot() {
  const workspaces = listWorkspaces();
  return {
    workspaces,
    activeId: getActiveWorkspaceId(),
    stats: getWorkspaceStats(),
    /* What teammates offer through Git Sync, for the switcher's Import shared
       menu. Read from the local clone, so it is as fresh as the last sync. */
    team: listAllTeammates().filter(m => m.shared.length > 0),
    /*
      Every remote — yours and each team's — with how many people are on it
      and what each of them shares there: the share dialog's choices, and the
      menu's groups. No URLs: the menu has no use for them.
    */
    remotes: listRemoteTeams().map(r => ({
      id: r.id,
      name: r.name,
      people: r.members.length,
      members: r.members.filter(m => !m.isMe && m.shared.length > 0).map(m => ({ id: m.id, name: m.name, shared: m.shared })),
    })),
    /* Which remotes each of your workspaces goes to. */
    shareTargets: Object.fromEntries(workspaces.filter(w => !w.owner_id).map(w => [w.id, getShareTargets(w)])),
    /* Settings → Git Sync can hide teammates' workspaces from the menu. */
    showShared: showSharedInSwitcher(),
  };
}

/** Add a teammate's shared workspace as a read-only copy, and go to it. */
export function handleImportSharedWorkspace(msg: Record<string, unknown>, post: PostMessage) {
  const result = importSharedWorkspaceFromTeam(String(msg.ownerId ?? ''), String(msg.workspaceId ?? ''));
  if (!result.ok || !result.id) {
    post({ type: 'workspaceError', message: result.message });
    post({ type: 'workspacesData', ...snapshot() });
    return;
  }
  setActiveWorkspaceId(result.id);
  post({ type: 'workspaceChanged', ...snapshot(), toast: result.message });
}

/** What a teammate shares, for the Import shared dialog. */
export function handleGetSharedWorkspacePreview(msg: Record<string, unknown>, post: PostMessage) {
  const preview = previewSharedWorkspace(String(msg.ownerId ?? ''), String(msg.workspaceId ?? ''));
  post(preview
    ? { type: 'sharedWorkspacePreview', preview }
    : { type: 'sharedWorkspacePreview', error: 'That workspace is no longer shared. Run Git Sync to refresh the list.' });
}

const ids = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;

/**
 * An editable copy of a workspace in your own, and go to it — from a
 * workspace here, or from a teammate's share through the Import shared
 * dialog, which also sends the name and what to bring.
 */
export function handleCopyWorkspaceToMine(msg: Record<string, unknown>, post: PostMessage) {
  const result = copyWorkspaceToMine({
    id: typeof msg.id === 'string' ? msg.id : undefined,
    ownerId: typeof msg.ownerId === 'string' ? msg.ownerId : undefined,
    workspaceId: typeof msg.workspaceId === 'string' ? msg.workspaceId : undefined,
  }, {
    name: typeof msg.name === 'string' ? msg.name : undefined,
    collectionIds: ids(msg.collectionIds),
    environmentIds: ids(msg.environmentIds),
  });
  if (!result.ok || !result.id) {
    post({ type: 'workspaceError', message: result.message });
    return;
  }
  setActiveWorkspaceId(result.id);
  post({ type: 'workspaceChanged', ...snapshot(), toast: result.message });
}

export function handleGetWorkspaces(post: PostMessage) {
  post({ type: 'workspacesData', ...snapshot() });
}

/**
 * Switch, and say so loudly.
 *
 * The reply is a signal to every view holding scoped data that it is stale.
 * The webview reloads collections, environments and history off the back of it
 * rather than each view deciding for itself, because "the sidebar refetched but
 * history did not" is a bug nobody would spot until it mattered.
 */
export function handleSwitchWorkspace(msg: Record<string, unknown>, post: PostMessage) {
  const id = String(msg.id ?? '');
  if (!setActiveWorkspaceId(id)) {
    post({ type: 'workspaceError', message: 'That workspace no longer exists.' });
    post({ type: 'workspacesData', ...snapshot() });
    return;
  }
  post({ type: 'workspaceChanged', ...snapshot() });
}

export function handleCreateWorkspace(msg: Record<string, unknown>, post: PostMessage) {
  const created = createWorkspace(String(msg.name ?? ''));
  if (!created) {
    post({ type: 'workspaceError', message: 'Could not create the workspace.' });
    return;
  }
  /* A workspace you have to go and switch to after creating is a workspace you
     created by accident half the time. Creating one moves you into it. */
  setActiveWorkspaceId(created.id);
  post({ type: 'workspaceChanged', ...snapshot(), created: created.id });
}

export function handleRenameWorkspace(msg: Record<string, unknown>, post: PostMessage) {
  const ok = renameWorkspace(String(msg.id ?? ''), String(msg.name ?? ''));
  if (!ok) post({ type: 'workspaceError', message: 'Could not rename that workspace.' });
  post({ type: 'workspacesData', ...snapshot() });
}

export function handleDeleteWorkspace(msg: Record<string, unknown>, post: PostMessage) {
  const result = deleteWorkspace(String(msg.id ?? ''));
  if (!result.ok) {
    post({ type: 'workspaceError', message: result.reason ?? 'Could not delete that workspace.' });
    post({ type: 'workspacesData', ...snapshot() });
    return;
  }
  /* Deleting the active one moves you elsewhere, so this is a switch as much as
     a delete — the scoped views have to reload either way. */
  post({ type: 'workspaceChanged', ...snapshot() });
}

/** Publish one of your workspaces to teammates through Git Sync, or stop. */
export function handleSetWorkspaceShared(msg: Record<string, unknown>, post: PostMessage) {
  const id = String(msg.id ?? getActiveWorkspaceId());
  /*
    `targets` names the remotes; the older `shared: true` means "the usual
    place" — your own remote, or every team when you have no remote of your own.
  */
  const targets = Array.isArray(msg.targets)
    ? msg.targets.map(String)
    : msg.shared === true
      ? (getRemoteUrl() ? [MAIN_REMOTE] : getTeamRemotes().map(t => t.id))
      : [];
  const ws = getWorkspace(id);
  if (!ws || ws.owner_id) {
    post({ type: 'workspaceError', message: 'Only your own workspaces can be shared.' });
  } else {
    const before = getShareTargets(ws);
    const kept = setShareTargets(id, targets);
    const names = new Map(listRemoteTeams().map(r => [r.id, r.name]));
    const list = (ids: string[]) => ids.map(t => names.get(t) ?? t).join(' and ');
    const removed = before.filter(t => !kept.includes(t));
    post({
      type: 'toast',
      toastType: 'success',
      message: kept.length
        ? `${ws.name} is shared with ${list(kept)}. After your next Git Sync, they can open it read-only from their workspace menu.`
          + (removed.length ? ` ${list(removed)} lose${removed.length === 1 ? 's' : ''} it on their next sync.` : '')
        : `${ws.name} is private again. Copies teammates imported go away on their next Git Sync.`,
    });
  }
  post({ type: 'workspacesData', ...snapshot() });
}

/**
 * Everything that writes to collections, which a teammate's workspace refuses.
 *
 * The collection mutations plus every way of importing into one. Environments
 * are not here on purpose: a shared workspace's secrets arrive blank, and
 * filling them in is the one edit you are expected to make.
 */
const READ_ONLY_REFUSED = new Set([
  ...COLLECTION_MUTATION_TYPES,
  'clearCollections', 'importCollectionRequest', 'importBrunoRequest', 'importCollectionDaakia',
  'importCollectionUrl', 'soap:importWsdlToCollection', 'soap:importSoapUi',
]);

/**
 * Refuse a collection write in a teammate's shared workspace.
 *
 * Checked once, at the router, rather than in each of the fifteen handlers —
 * one forgotten check there would be an edit that looks saved and is then
 * silently undone by the next sync. Returns true when the message was refused;
 * `refresh` re-sends the real tree so an optimistic edit in the view snaps back.
 */
export function refuseIfReadOnly(msg: { type: string }, post: PostMessage, refresh: () => void): boolean {
  if (!READ_ONLY_REFUSED.has(msg.type) || !isReadOnlyWorkspace()) return false;
  const ws = getWorkspace(getActiveWorkspaceId());
  post({
    type: 'toast',
    toastType: 'error',
    message: `${ws?.name ?? 'This workspace'} is shared by ${ws?.owner_name ?? 'a teammate'} and is read-only here. Changes to it come from their syncs.`,
  });
  refresh();
  return true;
}

export function handleSaveWorkspaceDocs(msg: Record<string, unknown>, post: PostMessage) {
  const id = String(msg.id ?? getActiveWorkspaceId());
  const ok = setWorkspaceDocs(id, String(msg.docs ?? ''));
  post(ok
    ? { type: 'workspaceDocsSaved', id, workspace: getWorkspace(id) }
    : { type: 'workspaceError', message: 'Could not save the documentation.' });
}

// ── The context an AI draft is written from ──────────────────────────────────

interface TreeNode {
  name: string;
  children?: TreeNode[];
  requests?: { url?: string }[];
}

/**
 * What this workspace is, in names only.
 *
 * Built on the host because the host is the side that has the whole tree — the
 * webview only knows what some panel happened to load, so a draft written from
 * it would describe a fraction of the project and say nothing about the rest.
 *
 * **No values, ever.** Collection and folder names, the hosts the requests
 * call, and environment variable *names*. Not a variable's value, not a request
 * body, not a header. `apiToken` is a fact about the project; what it is set to
 * is a secret, and the standing rule is that nothing which could be one reaches
 * a prompt or the audit metadata. Enforced here rather than in the view so
 * there is one place to check it.
 */
export function handleWorkspaceDocsContext(post: PostMessage) {
  const names: string[] = [];
  const hosts = new Set<string>();

  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      names.push(node.name);
      for (const req of node.requests ?? []) {
        if (!req.url) continue;
        try {
          // A URL that is all template still names its host once resolved; the
          // placeholder keeps it parseable without inventing a value.
          hosts.add(new URL(req.url.replace(/\{\{[^}]*\}\}/g, 'placeholder')).host);
        } catch {
          /* not a URL yet — a half-typed request is not worth mentioning */
        }
      }
      walk(node.children ?? []);
    }
  };

  try {
    walk(getAllCollectionTrees() as unknown as TreeNode[]);
  } catch {
    /* an empty workspace still deserves a draft */
  }

  const variableNames = new Set<string>();
  for (const env of getAllEnvironments()) {
    try {
      for (const v of JSON.parse(env.variables || '[]') as { key?: string }[]) {
        if (v.key) variableNames.add(v.key);
      }
    } catch {
      /* a malformed row is not worth failing the whole draft over */
    }
  }

  post({
    type: 'workspaceDocsContext',
    workspace: getWorkspace(getActiveWorkspaceId())?.name ?? 'this workspace',
    collections: names,
    hosts: [...hosts],
    variableNames: [...variableNames],
  });
}

// ── On and off disk ──────────────────────────────────────────────────────────

/**
 * A cancelled dialog is silence; an impossible one is worth saying out loud.
 *
 * The browser dev harness has no UI process to show a native picker in, so the
 * shim returns cancelled either way. Without this the button looks broken
 * rather than unavailable, which is a much worse thing for it to look like.
 */
function noDialog(post: PostMessage): void {
  const w = vscode.window as unknown as { filePickerAvailable?: boolean };
  if (w.filePickerAvailable === false) {
    post({
      type: 'workspaceError',
      message: 'File pickers are not available in the browser preview. Run this in the VS Code extension.',
    });
  }
}

/**
 * Import a workspace file into a workspace of its own.
 *
 * Never into the one you are in. Merging somebody else's project into yours is
 * not a thing you can undo, so the import always creates and switches; if it
 * fails, the workspace it created is deleted again rather than left in the
 * switcher looking like it worked.
 */
export async function handleImportWorkspace(post: PostMessage) {
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { 'Daakia workspace': ['json'] },
    title: 'Import a Daakia workspace',
  });
  if (!picked?.[0]) return noDialog(post);

  const result = importWorkspaceFile(picked[0].fsPath);
  if (!result.ok) {
    post({ type: 'workspaceError', message: result.error ?? 'The import failed.' });
    return;
  }
  post({
    type: 'workspaceChanged',
    ...snapshot(),
    toast: `Imported ${result.requests} request${result.requests === 1 ? '' : 's'} into "${result.workspace?.name}".`,
  });
}

/**
 * Open a folder that holds a workspace file.
 *
 * A folder rather than the file itself, because the folder is what gets shared,
 * checked in and cloned — and remembering it on the workspace is what lets a
 * later export write back to the same place instead of asking again.
 */
export async function handleOpenWorkspace(post: PostMessage) {
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    title: `Open a folder containing ${WORKSPACE_FILE}`,
  });
  if (!picked?.[0]) return noDialog(post);

  const result = openWorkspaceFolder(picked[0].fsPath);
  if (!result.ok) {
    post({ type: 'workspaceError', message: result.error ?? 'Could not open that folder.' });
    return;
  }
  post({
    type: 'workspaceChanged',
    ...snapshot(),
    toast: `Opened "${result.workspace?.name}" — ${result.requests} request${result.requests === 1 ? '' : 's'}.`,
  });
}

/**
 * Write the active workspace out.
 *
 * Secrets leave as REDACTED — the key survives so whoever opens the file knows
 * the variable has to be filled in, and the value does not go anywhere. The
 * dialog defaults into the workspace's own folder when it has one, so an export
 * of an opened workspace lands back where it came from.
 */
export async function handleExportWorkspace(post: PostMessage) {
  const active = getWorkspace(getActiveWorkspaceId());
  const folder = active?.path;
  const suggested = folder
    ? path.join(folder, WORKSPACE_FILE)
    : `${(active?.name ?? 'workspace').replace(/[^a-z0-9-_ ]/gi, '')}.${WORKSPACE_FILE}`;

  const uri = await vscode.window.showSaveDialog({
    saveLabel: 'Export workspace',
    defaultUri: vscode.Uri.file(suggested),
    filters: { 'Daakia workspace': ['json'] },
  });
  if (!uri) return;

  try {
    const { name } = writeWorkspaceFile(uri.fsPath);
    post({
      type: 'toast',
      toastType: 'success',
      message: `Exported "${name}" to ${path.basename(uri.fsPath)}. Secret values were redacted.`,
    });
  } catch (err) {
    post({
      type: 'workspaceError',
      message: err instanceof Error ? err.message : 'Could not write that file.',
    });
  }
}
