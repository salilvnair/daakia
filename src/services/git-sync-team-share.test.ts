import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: (_k: string, d?: unknown) => d }) },
  window: {},
  Uri: { file: (p: string) => ({ fsPath: p }) },
}));
vi.mock('../mock/mock-server-manager', () => ({ loadSavedConfigs: () => [], saveConfigs: () => undefined }));
vi.mock('./secret-store', () => ({
  storeVaultPassphrase: async () => undefined,
  retrieveVaultPassphrase: async () => undefined,
  deleteVaultPassphrase: async () => undefined,
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import {
  initDb, closeDb, setSetting, upsert, upsertScratchpad, upsertScratchpadFolder, getScratchpads,
  getScratchpadFolders, getTrashEntries,
} from '../storage/db';
import { _resetActiveWorkspaceCache } from '../storage/workspaces';
import {
  gitSyncNow, USERS_DIR, addTeamRemote, getTeamRemotes, getTeamFolder, setTeamShares, listTeamOffers,
  followTeamKit, copyTeamFolder, listTeamDk8sPrefs,
} from './git-sync';
import { restoreEntry } from './bin';
import { teamCopyId } from './sync-team-share';

/*
  Two people on one team repo, neither with a remote of their own: what goes
  to the team beyond workspaces, and what the other end can do with it.
*/

const ROOT = path.resolve(__dirname, '../..');
const ALICE = 'aaaaaaaa-1111-4111-8111-111111111111';
const BOB = 'bbbbbbbb-2222-4222-8222-222222222222';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36P';
const T = '2026-12-01T00:00:00.000Z';
let tmp: string;
let team: string;

async function person(who: 'alice' | 'bob'): Promise<void> {
  closeDb();
  const home = path.join(tmp, who);
  const fresh = !fs.existsSync(home);
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.DAAKIA_TEST_DB_PATH = path.join(home, 'daakia.db');
  process.env.DAAKIA_TEST_SYNC_DIR = path.join(home, 'sync');
  await initDb(ROOT);
  _resetActiveWorkspaceCache();
  if (fresh) {
    setSetting('gitSyncIdentity', { id: who === 'alice' ? ALICE : BOB, name: who === 'alice' ? 'Alice' : 'Bob' });
    expect(addTeamRemote({ name: 'Platform', remoteUrl: team, branch: 'main' }).ok).toBe(true);
  }
}

const teamId = () => getTeamRemotes()[0].id;
const aliceShared = (...p: string[]) => path.join(getTeamFolder(teamId()), USERS_DIR, ALICE, 'team', ...p);

const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, DB: process.env.DAAKIA_TEST_DB_PATH, SYNC: process.env.DAAKIA_TEST_SYNC_DIR };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-teamshare-'));
  team = path.join(tmp, 'team.git');
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', team]);
});

afterAll(() => {
  closeDb();
  for (const [k, v] of [['HOME', saved.HOME], ['USERPROFILE', saved.USERPROFILE], ['DAAKIA_TEST_DB_PATH', saved.DB], ['DAAKIA_TEST_SYNC_DIR', saved.SYNC]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the OS */ }
});

describe('Git Sync: a dk8s kit and scratchpad folders, shared with a team', { timeout: 60_000 }, () => {
  it('sends only what was picked, and never a file that looks like it holds a token', async () => {
    await person('alice');
    upsertScratchpadFolder({ id: 'runbooks', name: 'Runbooks', parentId: null, sortOrder: 0 });
    upsertScratchpadFolder({ id: 'deploys', name: 'Deploys', parentId: 'runbooks', sortOrder: 0 });
    upsertScratchpadFolder({ id: 'diary', name: 'Diary', parentId: null, sortOrder: 1 });
    upsertScratchpad({ id: 'order', folderId: 'runbooks', name: 'restart order.md', type: 'md', content: 'db, api, ui', updatedAt: T });
    upsertScratchpad({ id: 'helm', folderId: 'deploys', name: 'helm.md', type: 'md', content: 'helm upgrade api', updatedAt: T });
    upsertScratchpad({ id: 'tok', folderId: 'runbooks', name: 'prod calls.sh', type: 'sh', content: `curl -H "Authorization: Bearer ${JWT}"`, updatedAt: T });
    upsertScratchpad({ id: 'mine', folderId: 'diary', name: 'today.md', type: 'md', content: 'private thoughts', updatedAt: T });
    upsert('ui_state', 'layout', { prefs: {
      'dk8s.loggers': JSON.stringify({ patterns: [{ id: 'p1', name: 'api calls' }], projects: { api: 'C:/work/api' } }),
      'dk8s.pf.sets': JSON.stringify([{ name: 'backend local dev' }]),
      'dk8s.search.history': JSON.stringify(['secret search']),
    } });

    expect(setTeamShares(teamId(), { kit: true, folders: ['runbooks', 'deploys', 'nope'] }).ok).toBe(true);
    /* Only top-level folders that exist can be picked. */
    expect(getTeamRemotes()[0].shareScratchFolders).toEqual(['runbooks']);
    const r = await gitSyncNow();
    expect(r.ok, r.message).toBe(true);

    const kit = fs.readFileSync(aliceShared('dk8s-kit.daakia.json'), 'utf8');
    expect(kit).toContain('api calls');
    expect(kit).toContain('backend local dev');
    expect(kit).not.toContain('C:/work/api');
    expect(kit).not.toContain('secret search');

    const pads = JSON.parse(fs.readFileSync(aliceShared('scratchpads', 'runbooks.daakia.json'), 'utf8'));
    expect(pads.files.map((f: { id: string }) => f.id).sort()).toEqual(['helm', 'order']);
    expect(pads.held).toBe(1);
    expect(JSON.stringify(pads)).not.toContain(JWT);
    expect(fs.existsSync(aliceShared('scratchpads', 'diary.daakia.json'))).toBe(false);
  });

  it('lets a teammate use the kit beside their own, and add a copy of the folder', async () => {
    await person('bob');
    expect((await gitSyncNow()).ok).toBe(true);

    const offers = listTeamOffers();
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      ownerId: ALICE, teams: ['Platform'],
      kit: { loggers: true, forwardSets: true, following: false },
      folders: [{ id: 'runbooks', name: 'Runbooks', files: 2, held: 1, copied: false }],
    });

    expect(listTeamDk8sPrefs()).toEqual([]);
    expect(followTeamKit(ALICE, true).ok).toBe(true);
    const kits = listTeamDk8sPrefs();
    expect(kits).toHaveLength(1);
    expect(kits[0]).toMatchObject({ ownerId: ALICE, workspaceName: 'Dk8s kit' });
    expect(kits[0].prefs['dk8s.loggers']).toContain('api calls');

    const added = copyTeamFolder(ALICE, 'runbooks');
    expect(added.ok, added.message).toBe(true);
    const top = getScratchpadFolders().find(f => f.id === teamCopyId(ALICE, 'runbooks'));
    expect(top?.name).toBe(`Runbooks (${offers[0].ownerName})`);
    expect(top?.parent_id).toBeNull();
    const pads = getScratchpads();
    expect(pads.map(p => p.content).sort()).toEqual(['db, api, ui', 'helm upgrade api']);
    /* Their subfolder sits under the copy, not at the top. */
    const helm = pads.find(p => p.content === 'helm upgrade api')!;
    expect(getScratchpadFolders().find(f => f.id === helm.folder_id)?.parent_id).toBe(top!.id);
    expect(listTeamOffers()[0].folders[0]).toMatchObject({ copied: true, changed: false });
  });

  it('says when they change it, and replacing the copy can be undone from the Bin', async () => {
    await person('alice');
    upsertScratchpad({ id: 'order', folderId: 'runbooks', name: 'restart order.md', type: 'md', content: 'db, cache, api, ui', updatedAt: '2026-12-02T00:00:00.000Z' });
    expect((await gitSyncNow()).ok).toBe(true);

    await person('bob');
    const order = getScratchpads().find(p => p.content === 'db, api, ui')!;
    upsertScratchpad({ id: order.id, folderId: order.folder_id, name: order.name, type: order.type, content: 'db, api, ui (checked by Bob)', updatedAt: '2026-12-02T00:00:00.000Z' });
    const top = getScratchpadFolders().find(f => f.id === teamCopyId(ALICE, 'runbooks'))!;
    upsertScratchpad({ id: 'bobs-own', folderId: top.id, name: 'my notes.md', type: 'md', content: 'mine', updatedAt: T });
    expect((await gitSyncNow()).ok).toBe(true);
    expect(listTeamOffers()[0].folders[0]).toMatchObject({ copied: true, changed: true });

    const updated = copyTeamFolder(ALICE, 'runbooks');
    expect(updated.ok, updated.message).toBe(true);
    expect(updated.message).toContain('Bin');
    const contents = getScratchpads().map(p => p.content);
    expect(contents).toContain('db, cache, api, ui');
    expect(contents).not.toContain('db, api, ui (checked by Bob)');
    /* What Bob added to the copy himself is left alone. */
    expect(contents).toContain('mine');
    expect(listTeamOffers()[0].folders[0].changed).toBe(false);

    const entry = getTrashEntries().find(e => e.category === 'sync_snapshot')!;
    expect(entry.label).toContain('Runbooks');
    expect(restoreEntry(entry.id)).toBe(true);
    expect(getScratchpads().map(p => p.content)).toContain('db, api, ui (checked by Bob)');
  });

  it('takes the kit away once its owner stops sharing it', async () => {
    await person('alice');
    expect(setTeamShares(teamId(), { kit: false }).ok).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);
    expect(fs.existsSync(aliceShared('dk8s-kit.daakia.json'))).toBe(false);

    await person('bob');
    expect(listTeamDk8sPrefs()).toHaveLength(1);
    expect((await gitSyncNow()).ok).toBe(true);
    expect(listTeamDk8sPrefs()).toEqual([]);
    expect(listTeamOffers()[0].kit).toBeUndefined();
  });
});
