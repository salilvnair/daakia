/**
 * Scratchpad folders shared with a team remote, both ways.
 *
 * ── Going out ──
 *
 * You pick top-level scratchpad folders per team. Each goes as one file under
 * your folder in that team's repo, with every subfolder and file in it,
 * except files that look like they hold a token. Those never go to a team,
 * whatever you decided for your own remote: "send it anyway" is a decision
 * about a repo only you read.
 *
 * ── Coming in ──
 *
 * A teammate's folder arrives as an offer, not as scratchpads. You add a copy,
 * and the copy is yours: edit it, add to it. The scratchpad list has no
 * read-only mode, so following their changes live would quietly overwrite
 * yours on every sync. When they change it, the offer says so, and you can
 * replace your copy with theirs; the copy as it was goes to the Bin first.
 * Files you added to the copy yourself are left alone.
 *
 * Ids are namespaced by owner, as a shared workspace's are: ids are only unique
 * per install, and a teammate's file landing on one of your ids would
 * overwrite your file.
 */
import { randomUUID } from 'crypto';
import {
  getScratchpadFolders, getScratchpads, upsertScratchpadFolder, upsertScratchpad,
  deleteScratchpad, deleteScratchpadFolders, getSetting, setSetting, insertTrashEntry,
  type ScratchpadFolderRow,
} from '../storage/db';
import { findSecrets, contentHash, COMMON_FILE } from './sync-preview';
import { seal, open as openLocked, isStub, lockOf, clearPending, type LockedStub } from './item-locks';

export interface TeamScratchFolder { id: string; name: string; parentId: string | null; sortOrder: number }
export interface TeamScratchFile { id: string; folderId: string; name: string; type: string; content: string; updatedAt: string }

export interface TeamScratchDoc {
  version: '1.0';
  kind: 'team-scratchpads';
  owner: { id: string; name: string };
  folder: { id: string; name: string };
  /** The subfolders, at any depth. The shared folder itself is `folder`. */
  folders: TeamScratchFolder[];
  /** A locked file is a sealed stub: it goes whatever it holds, since only the password opens it. */
  files: (TeamScratchFile | LockedStub)[];
  /** Files left out because they look like they hold a token. Counted, never named. */
  held: number;
}

/** Your top-level scratchpad folders, with how many files each holds, for the picker. */
export function topScratchFolders(): { id: string; name: string; files: number }[] {
  const folders = getScratchpadFolders();
  const files = getScratchpads();
  return folders.filter(f => !f.parent_id).map(f => {
    const ids = subtree(f.id, folders);
    return { id: f.id, name: f.name, files: files.filter(p => ids.has(p.folder_id)).length };
  });
}

function subtree(rootId: string, folders: Pick<ScratchpadFolderRow, 'id' | 'parent_id'>[]): Set<string> {
  const ids = new Set([rootId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of folders) {
      if (f.parent_id && ids.has(f.parent_id) && !ids.has(f.id)) { ids.add(f.id); grew = true; }
    }
  }
  return ids;
}

/** One of your top-level folders as a team gets it, or undefined if it is gone. */
export function buildTeamScratchDoc(folderId: string, owner: { id: string; name: string }): TeamScratchDoc | undefined {
  const all = getScratchpadFolders();
  const top = all.find(f => f.id === folderId && !f.parent_id);
  if (!top) return undefined;
  const ids = subtree(top.id, all);
  let held = 0;
  const files = getScratchpads().filter(p => ids.has(p.folder_id)).flatMap(p => {
    const file = { id: p.id, folderId: p.folder_id, name: p.name, type: p.type, content: p.content ?? '', updatedAt: p.updated_at };
    if (lockOf('scratchpad', p.id)) return [seal('scratchpad', p.id, p.name, file)];
    if (findSecrets(p.content ?? '').length) { held++; return []; }
    return [file];
  });
  return {
    version: '1.0', kind: 'team-scratchpads', owner,
    folder: { id: top.id, name: top.name },
    folders: all.filter(f => f.id !== top.id && ids.has(f.id))
      .map(f => ({ id: f.id, name: f.name, parentId: f.parent_id, sortOrder: f.sort_order })),
    files, held,
  };
}

/** A teammate's file, read as untrusted: anything malformed is dropped. */
export function readTeamScratchDoc(raw: unknown): TeamScratchDoc | undefined {
  const d = raw as Partial<TeamScratchDoc> | undefined;
  if (!d || d.kind !== 'team-scratchpads' || !d.folder || typeof d.folder.id !== 'string' || typeof d.folder.name !== 'string') return undefined;
  if (!d.owner || typeof d.owner.id !== 'string') return undefined;
  const folders = (Array.isArray(d.folders) ? d.folders : [])
    .filter(f => f && typeof f.id === 'string' && typeof f.name === 'string');
  const files = (Array.isArray(d.files) ? d.files : [])
    .filter(f => isStub(f) || (f && typeof f.id === 'string' && typeof (f as TeamScratchFile).folderId === 'string'
      && typeof (f as TeamScratchFile).name === 'string' && typeof (f as TeamScratchFile).content === 'string'));
  return {
    version: '1.0', kind: 'team-scratchpads',
    owner: { id: d.owner.id, name: typeof d.owner.name === 'string' ? d.owner.name : '' },
    folder: { id: d.folder.id, name: d.folder.name },
    folders, files, held: Number(d.held) || 0,
  };
}

export function teamCopyId(ownerId: string, id: string): string {
  return `tm-${ownerId.slice(0, 8)}-${id}`;
}

/** What a copy was made from, to tell whether they have changed it since. */
const COPIES_KEY = 'gitSyncTeamCopies';
type Copies = Record<string, { hash: string; at: string }>;

function docHash(doc: TeamScratchDoc): string {
  return contentHash(JSON.stringify({
    name: doc.folder.name,
    folders: doc.folders.map(f => [f.id, f.name, f.parentId]),
    files: doc.files.map(f => isStub(f) ? [f.id, f.__locked.data] : [f.id, f.folderId, f.name, f.type, f.content]),
  }));
}

/** Whether you have a copy of their folder, and whether theirs has moved on since. */
export function copyState(doc: TeamScratchDoc): { copied: boolean; changed: boolean; at?: string } {
  const topId = teamCopyId(doc.owner.id, doc.folder.id);
  if (!getScratchpadFolders().some(f => f.id === topId)) return { copied: false, changed: false };
  const seen = (getSetting<Copies>(COPIES_KEY) ?? {})[`${doc.owner.id}:${doc.folder.id}`];
  return { copied: true, changed: !seen || seen.hash !== docHash(doc), at: seen?.at };
}

/**
 * Add a copy of a teammate's folder to your scratchpads, or bring your copy up
 * to date with theirs. Returns what happened, for the toast.
 */
export function copyTeamScratchFolder(doc: TeamScratchDoc, ownerName: string): { ok: boolean; message: string } {
  const owner = doc.owner.id;
  /* Locked files open if you have unlocked them; the rest wait in the Locked list under Scratchpads. */
  const source = `team:${owner}:${doc.folder.id}`;
  clearPending(source);
  let locked = 0;
  const opened: TeamScratchFile[] = doc.files.flatMap(f => {
    if (!isStub(f)) return [f];
    const file = openLocked<TeamScratchFile>(f, { source, workspaceId: '' });
    if (!file) locked++;
    return file ? [file] : [];
  });
  const idOf = (id: string) => teamCopyId(owner, id);
  const topId = idOf(doc.folder.id);
  const allFolders = getScratchpadFolders();
  const existed = allFolders.some(f => f.id === topId);
  const localIds = existed ? subtree(topId, allFolders) : new Set<string>();
  const localFiles = getScratchpads().filter(p => localIds.has(p.folder_id));

  if (existed) {
    /* The copy as it is now, edits and all, so replacing it can be undone. */
    const snapshot = {
      version: '1.0', kind: 'scratchpads',
      folders: allFolders.filter(f => localIds.has(f.id)).map(f => ({ id: f.id, name: f.name, parentId: f.parent_id, sortOrder: f.sort_order })),
      files: localFiles.map(f => ({ id: f.id, folderId: f.folder_id, name: f.name, type: f.type, content: f.content, createdAt: f.created_at, updatedAt: f.updated_at })),
    };
    insertTrashEntry('sync_snapshot', randomUUID(), `Scratchpads folder "${doc.folder.name}", before updating it from ${ownerName}`,
      { groups: ['scratchpads'], files: { [`private/common/${COMMON_FILE.scratchpads}`]: JSON.stringify(snapshot) } });
  }

  const name = `${doc.folder.name} (${ownerName})`;
  const top = allFolders.find(f => f.id === topId);
  const sortOrder = top ? top.sort_order : allFolders.filter(f => !f.parent_id).reduce((m, f) => Math.max(m, f.sort_order), 0) + 1;
  upsertScratchpadFolder({ id: topId, name, parentId: null, sortOrder });

  const theirFolders = new Set([doc.folder.id, ...doc.folders.map(f => f.id)]);
  for (const f of doc.folders) {
    const parent = f.parentId && theirFolders.has(f.parentId) ? idOf(f.parentId) : topId;
    upsertScratchpadFolder({ id: idOf(f.id), name: f.name, parentId: parent, sortOrder: Number(f.sortOrder) || 0 });
  }
  const now = new Date().toISOString();
  const theirFiles = new Set<string>();
  for (const f of opened) {
    const folderId = theirFolders.has(f.folderId) ? idOf(f.folderId) : topId;
    theirFiles.add(idOf(f.id));
    upsertScratchpad({ id: idOf(f.id), folderId, name: f.name, type: f.type || 'text', content: f.content, updatedAt: now });
  }

  /* A file still locked here is theirs too: an earlier copy of it stays. */
  for (const f of doc.files) if (isStub(f)) theirFiles.add(idOf(f.id));
  /* What they deleted goes from the copy; what you added to it stays. */
  const prefix = teamCopyId(owner, '');
  let removed = 0;
  for (const f of localFiles) {
    if (f.id.startsWith(prefix) && !theirFiles.has(f.id)) { deleteScratchpad(f.id); removed++; }
  }
  const keepFolders = new Set([topId, ...doc.folders.map(f => idOf(f.id))]);
  const stillUsed = new Set(getScratchpads().map(p => p.folder_id));
  const gone = getScratchpadFolders()
    .filter(f => localIds.has(f.id) && f.id.startsWith(prefix) && !keepFolders.has(f.id) && !stillUsed.has(f.id))
    .map(f => f.id);
  deleteScratchpadFolders(gone);

  const copies = getSetting<Copies>(COPIES_KEY) ?? {};
  copies[`${owner}:${doc.folder.id}`] = { hash: docHash(doc), at: now };
  setSetting(COPIES_KEY, copies);

  const n = opened.length;
  const files = `${n} file${n === 1 ? '' : 's'}${locked ? `, ${locked} locked (unlock ${locked === 1 ? 'it' : 'them'} under Scratchpads)` : ''}`;
  return existed
    ? { ok: true, message: `Updated "${name}" from ${ownerName}: ${files}${removed ? `, ${removed} they removed` : ''}. Your copy as it was is in the Bin.` }
    : { ok: true, message: `Added "${name}" to your scratchpads: ${files}.` };
}
