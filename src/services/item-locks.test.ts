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
  initDb, closeDb, setSetting, upsertCollection, upsertCollectionRequest, getCollectionTree, upsertEnvironment,
  getAllEnvironments, upsertScratchpad, upsertScratchpadFolder, getScratchpads, DEFAULT_WORKSPACE_ID,
} from '../storage/db';
import { _resetActiveWorkspaceCache, withWorkspace } from '../storage/workspaces';
import {
  ensureGitRepo, gitSyncNow, getSyncFolder, saveGitSyncSettings, USERS_DIR, addTeamRemote, getTeamRemotes, getTeamFolder,
  setShareTargets, importSharedWorkspaceFromTeam, sharedWorkspaceLocalId, unlockLockedItem,
} from './git-sync';
import { lockItems, listPending, listLocks, removeLocks } from './item-locks';
import { setVaultPassphrase, lockVault } from './vault';

/*
  A password on one item: what the repo holds, a teammate who has the
  password and one who does not, and your own two machines.
*/

const ROOT = path.resolve(__dirname, '../..');
const ALICE = 'aaaaaaaa-3333-4333-8333-333333333333';
const BOB = 'bbbbbbbb-4444-4444-8444-444444444444';
let tmp: string;
let team: string;
let own: string;

async function machine(name: string, id: string, opts: { team?: boolean; own?: boolean } = {}): Promise<void> {
  closeDb();
  const home = path.join(tmp, name);
  const fresh = !fs.existsSync(home);
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.DAAKIA_TEST_DB_PATH = path.join(home, 'daakia.db');
  process.env.DAAKIA_TEST_SYNC_DIR = path.join(home, 'sync');
  await initDb(ROOT);
  _resetActiveWorkspaceCache();
  lockVault();
  if (!fresh) return;
  setSetting('gitSyncIdentity', { id, name });
  if (opts.own) {
    await saveGitSyncSettings({ remoteUrl: own, branch: 'main' });
    expect((await ensureGitRepo(own, 'main')).ok).toBe(true);
  }
  if (opts.team) expect(addTeamRemote({ name: 'Platform', remoteUrl: team, branch: 'main' }).ok).toBe(true);
}

const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, DB: process.env.DAAKIA_TEST_DB_PATH, SYNC: process.env.DAAKIA_TEST_SYNC_DIR };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-locks-'));
  team = path.join(tmp, 'team.git');
  own = path.join(tmp, 'own.git');
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', team]);
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', own]);
});

afterAll(() => {
  closeDb();
  for (const [k, v] of [['HOME', saved.HOME], ['USERPROFILE', saved.USERPROFILE], ['DAAKIA_TEST_DB_PATH', saved.DB], ['DAAKIA_TEST_SYNC_DIR', saved.SYNC]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the OS */ }
});

describe('Locking one item with a password', { timeout: 60_000 }, () => {
  it('sends a locked collection and environment to a team as ciphertext', async () => {
    await machine('alice', ALICE, { team: true });
    upsertCollection('pay', 'Payments', null, 'rest');
    upsertCollectionRequest({ id: 'charge', collection_id: 'pay', name: 'Charge', method: 'POST', url: '/charge-secret-path' } as never);
    upsertCollection('open', 'Public', null, 'rest');
    upsertEnvironment({ id: 'prod', name: 'Prod', variables: JSON.stringify([{ id: 'v', key: 'host', initialValue: 'prod.internal', currentValue: 'prod.internal' }]), is_active: 1 });
    setShareTargets(DEFAULT_WORKSPACE_ID, [getTeamRemotes()[0].id]);

    expect(lockItems('collection', [{ id: 'pay', label: 'Payments' }], 'Payments', 'abc').ok).toBe(false);
    expect(lockItems('collection', [{ id: 'pay', label: 'Payments' }], 'Payments', 'open sesame').ok).toBe(true);
    expect(lockItems('environment', [{ id: 'prod', label: 'Prod' }], 'Prod', 'open sesame').ok).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);

    const shared = fs.readFileSync(path.join(getTeamFolder(getTeamRemotes()[0].id), USERS_DIR, ALICE, 'shared', DEFAULT_WORKSPACE_ID, 'workspace.daakia.json'), 'utf8');
    expect(shared).toContain('Payments');
    expect(shared).toContain('Public');
    expect(shared).not.toContain('charge-secret-path');
    expect(shared).not.toContain('prod.internal');
    expect(shared).not.toContain('open sesame');
    /* Unchanged, it seals to the same bytes: no commit for nothing. */
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: getTeamFolder(getTeamRemotes()[0].id) }).toString().trim();
    expect((await gitSyncNow()).ok).toBe(true);
    expect(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: getTeamFolder(getTeamRemotes()[0].id) }).toString().trim()).toBe(head);
  });

  it('shows a teammate what is locked, and opens it with the password', async () => {
    await machine('bob', BOB, { team: true });
    expect((await gitSyncNow()).ok).toBe(true);
    const imported = importSharedWorkspaceFromTeam(ALICE, DEFAULT_WORKSPACE_ID);
    expect(imported.ok, imported.message).toBe(true);
    const local = sharedWorkspaceLocalId(ALICE, DEFAULT_WORKSPACE_ID);

    const names = () => withWorkspace(local, () => getCollectionTree('rest').map(c => c.name).sort());
    expect(names()).toEqual(['Public']);
    const pending = listPending();
    expect(pending.map(p => [p.kind, p.label]).sort()).toEqual([['collection', 'Payments'], ['environment', 'Prod']]);

    const col = pending.find(p => p.kind === 'collection')!;
    expect(unlockLockedItem(col.key, 'wrong').ok).toBe(false);
    expect(unlockLockedItem(col.key, 'open sesame').ok).toBe(true);
    expect(names()).toEqual(['Payments', 'Public']);
    /* The same password opened the environment too: one lock, one password here. */
    expect(listPending().map(p => p.kind)).toEqual(['environment']);

    /* And it stays open on later syncs. */
    expect((await gitSyncNow()).ok).toBe(true);
    expect(names()).toEqual(['Payments', 'Public']);
  });

  it('opens on your own other machine with the vault passphrase, and keeps what it cannot open', async () => {
    await machine('laptop', ALICE, { own: true });
    expect((await setVaultPassphrase('correct horse battery')).ok).toBe(true);
    upsertScratchpadFolder({ id: 'f', name: 'Notes', parentId: null, sortOrder: 0 });
    upsertScratchpad({ id: 'diary', folderId: 'f', name: 'diary.md', type: 'md', content: 'dear diary', updatedAt: '2026-12-01T00:00:00.000Z' });
    expect(lockItems('scratchpad', [{ id: 'diary', label: 'diary.md' }], 'diary.md', 'pw-for-others').ok).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);
    const file = path.join(getSyncFolder(), USERS_DIR, ALICE, 'private', 'common', 'scratchpads.daakia.json');
    expect(fs.readFileSync(file, 'utf8')).not.toContain('dear diary');

    /* Same sync id, same vault passphrase: opens without asking, and stays locked going out. */
    await machine('desktop', ALICE, { own: true });
    expect((await setVaultPassphrase('correct horse battery')).ok).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);
    expect(getScratchpads().find(p => p.id === 'diary')?.content).toBe('dear diary');
    expect(listLocks().map(l => l.id)).toContain('diary');
    expect(fs.readFileSync(file, 'utf8')).not.toContain('dear diary');

    /* No vault: it waits for the password, and the sync does not take it off the remote. */
    await machine('tablet', ALICE, { own: true });
    expect((await gitSyncNow()).ok).toBe(true);
    expect(getScratchpads().some(p => p.id === 'diary')).toBe(false);
    expect(listPending().map(p => p.label)).toEqual(['diary.md']);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).files.some((f: { id: string }) => f.id === 'diary')).toBe(true);
    const r = unlockLockedItem(listPending()[0].key, 'pw-for-others');
    expect(r.ok, r.message).toBe(true);
    expect(getScratchpads().find(p => p.id === 'diary')?.content).toBe('dear diary');
  });

  it('syncs readable again once the lock is removed', async () => {
    await machine('laptop', ALICE, { own: true });
    expect(removeLocks('scratchpad', ['diary'])).toBe(1);
    expect((await gitSyncNow()).ok).toBe(true);
    expect(fs.readFileSync(path.join(getSyncFolder(), USERS_DIR, ALICE, 'private', 'common', 'scratchpads.daakia.json'), 'utf8')).toContain('dear diary');
    expect(getAllEnvironments()).toBeDefined();
  });
});
