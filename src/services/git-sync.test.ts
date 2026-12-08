import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

/* db.ts and git-sync.ts import `vscode`; nothing exercised here needs more than
   a settings reader that returns defaults. */
vi.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: (_k: string, d?: unknown) => d }) },
  window: {},
  Uri: { file: (p: string) => ({ fsPath: p }) },
}));
/* Mock servers bind ports; the sync only needs their saved configs. */
vi.mock('../mock/mock-server-manager', () => ({ loadSavedConfigs: () => [], saveConfigs: () => undefined }));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import {
  initDb, closeDb, upsertCollection, upsertCollectionRequest, insertHistory, getHistory,
  upsertEnvironment, getAllEnvironments, getCollectionTree, setSetting,
} from '../storage/db';
import {
  listWorkspaces, createWorkspace, setWorkspaceShared, setActiveWorkspaceId,
  _resetActiveWorkspaceCache, withWorkspace, deleteWorkspace,
} from '../storage/workspaces';
import { refuseIfReadOnly } from '../panel/main/handlers/workspace-handler';
import {
  ensureGitRepo, gitSyncNow, getSyncIdentity, getSyncFolder, saveGitSyncSettings,
  sharedWorkspaceLocalId, USERS_DIR, listTeam, importSharedWorkspaceFromTeam, copyWorkspaceToMine, previewSharedWorkspace,
  addTeamRemote, connectTeamRemote, setShareTargets, getTeamFolder, listAllTeammates, removeTeamRemote, listRemoteTeams,
  MAIN_REMOTE,
} from './git-sync';

/*
  Two people, two databases, two home folders, one bare repo — each "person"
  is a closeDb/initDb away from the other, so this is the real sync code
  running real git, not a model of it.

  What it pins is the collaboration contract: every sync writes only its own
  folder, so two people syncing in turn never conflict; your private data stays
  out of everybody else's Daakia; a shared workspace arrives read-only, under
  its owner's name only when you import it, and leaves when they stop sharing.
*/

const ROOT = path.resolve(__dirname, '../..');
let tmp: string;
let remote: string;

const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const CAROL = '33333333-3333-4333-8333-333333333333';
const IDS = { alice: ALICE, bob: BOB, carol: CAROL };

/* Carol is on the team remote only, with no remote of her own. */
async function become(who: 'alice' | 'bob' | 'carol'): Promise<void> {
  closeDb();
  const home = path.join(tmp, who);
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.DAAKIA_TEST_DB_PATH = path.join(home, 'daakia.db');
  await initDb(ROOT);
  _resetActiveWorkspaceCache();
  setSetting('gitSyncIdentity', { id: IDS[who], name: who });
  await saveGitSyncSettings({ remoteUrl: who === 'carol' ? '' : remote, branch: 'main' });
}

function repoFile(...parts: string[]): string {
  return path.join(getSyncFolder(), USERS_DIR, ...parts);
}

const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, DB: process.env.DAAKIA_TEST_DB_PATH };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-sync-'));
  remote = path.join(tmp, 'remote.git');
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', remote]);
});

afterAll(() => {
  closeDb();
  process.env.HOME = saved.HOME;
  process.env.USERPROFILE = saved.USERPROFILE;
  if (saved.DB === undefined) delete process.env.DAAKIA_TEST_DB_PATH;
  else process.env.DAAKIA_TEST_DB_PATH = saved.DB;
  fs.rmSync(tmp, { recursive: true, force: true });
});

let paymentsId = '';

describe('Git Sync between two people', () => {
  it('writes only your own folder, with credentials redacted', async () => {
    await become('alice');
    expect((await ensureGitRepo(remote, 'main')).ok).toBe(true);

    upsertCollection('col-private', 'Alice private', null, 'rest');
    upsertCollectionRequest({ id: 'req-private', collection_id: 'col-private', name: 'Me', method: 'GET', url: 'https://x/me' } as never);
    insertHistory({
      method: 'GET', url: 'https://api.test/me?api_key=abc123&page=2', status: 200, protocol: 'rest',
      request_data: JSON.stringify({ headers: [{ key: 'Authorization', value: 'Bearer s3cret' }, { key: 'Accept', value: 'json' }] }),
    });

    const payments = createWorkspace('Payments')!;
    paymentsId = payments.id;
    withWorkspace(payments.id, () => {
      upsertCollection('col-pay', 'Payments API', null, 'rest');
      upsertCollectionRequest({ id: 'req-charge', collection_id: 'col-pay', name: 'Charge', method: 'POST', url: '{{base}}/charge' } as never);
      upsertEnvironment({
        id: 'env-pay', name: 'Staging', is_active: 1,
        variables: JSON.stringify([
          { id: 'v1', key: 'base', initialValue: 'https://pay.test', currentValue: 'https://pay.test' },
          { id: 'v2', key: 'apiKey', initialValue: 'sk_live', currentValue: 'sk_live', isSecret: true },
        ]),
      });
    });
    expect(setWorkspaceShared(payments.id, true)).toBe(true);

    const result = await gitSyncNow();
    expect(result.ok, result.message).toBe(true);
    expect(result.pushed).toBe(true);

    const history = fs.readFileSync(repoFile(ALICE, 'private', 'workspaces', 'ws-default', 'history.daakia.json'), 'utf8');
    expect(history).not.toContain('s3cret');
    expect(history).not.toContain('abc123');
    expect(history).toContain('page=2');

    const shared = fs.readFileSync(repoFile(ALICE, 'shared', payments.id, 'workspace.daakia.json'), 'utf8');
    expect(shared).toContain('Payments API');
    expect(shared).not.toContain('sk_live');
  }, 60_000);

  it('offers a teammate the shared workspace, and imports it only when they pick it', async () => {
    await become('bob');
    expect((await ensureGitRepo(remote, 'main')).ok).toBe(true);
    insertHistory({ method: 'GET', url: 'https://bob.test/', status: 200, protocol: 'rest' });

    const result = await gitSyncNow();
    expect(result.ok, result.message).toBe(true);
    expect(result.message).toContain('1 shared workspace from teammates');

    // Offered, not added.
    expect(listWorkspaces().some(w => w.owner_id)).toBe(false);
    const alice = listTeam().find(m => m.id === ALICE);
    expect(alice?.shared).toEqual([{ id: paymentsId, name: 'Payments', imported: false }]);
    // Alice's private workspaces are never offered.
    expect(alice?.shared.map(s => s.name)).not.toContain('My Workspace');

    const imported = importSharedWorkspaceFromTeam(ALICE, paymentsId);
    expect(imported.ok, imported.message).toBe(true);
    expect(listTeam().find(m => m.id === ALICE)?.shared[0].imported).toBe(true);

    const copy = listWorkspaces().find(w => w.id === sharedWorkspaceLocalId(ALICE, paymentsId));
    expect(copy?.owner_id).toBe(ALICE);
    // No global git name in a fresh home, so the OS user names the owner.
    expect(copy?.owner_name).toBe(os.userInfo().username);

    // Alice's private collection and history never arrive.
    expect(getCollectionTree('rest').map(c => c.name)).not.toContain('Alice private');
    expect(getHistory(100, 0).map(h => h.url)).toEqual(['https://bob.test/']);

    withWorkspace(copy!.id, () => {
      expect(getCollectionTree('rest').map(c => c.name)).toEqual(['Payments API']);
      const vars = JSON.parse(getAllEnvironments()[0].variables) as { key: string; initialValue: string }[];
      expect(vars.find(v => v.key === 'base')?.initialValue).toBe('https://pay.test');
      expect(vars.find(v => v.key === 'apiKey')?.initialValue).toBe('');
    });

    setActiveWorkspaceId(copy!.id);
    const posted: unknown[] = [];
    expect(refuseIfReadOnly({ type: 'createCollection' }, m => posted.push(m), () => undefined)).toBe(true);
    expect(refuseIfReadOnly({ type: 'getCollections' }, m => posted.push(m), () => undefined)).toBe(false);
    // Sending from it is fine, and lands in Bob's own history for that copy.
    expect(refuseIfReadOnly({ type: 'executeRequest' }, m => posted.push(m), () => undefined)).toBe(false);
    insertHistory({ method: 'POST', url: 'https://pay.test/charge', status: 201, protocol: 'rest' });
    expect(getHistory(100, 0).map(h => h.url)).toEqual(['https://pay.test/charge']);
    setActiveWorkspaceId('ws-default');

    // The next sync refreshes the copy rather than dropping it.
    const again = await gitSyncNow();
    expect(again.ok, again.message).toBe(true);
    expect(again.shared).toBe(1);
  }, 60_000);

  it('copies a shared workspace into your own, editable and independent', async () => {
    await become('bob');
    // Straight from the share, and from the read-only copy: both editable.
    for (const source of [{ ownerId: ALICE, workspaceId: paymentsId }, { id: sharedWorkspaceLocalId(ALICE, paymentsId) }]) {
      const copied = copyWorkspaceToMine(source);
      expect(copied.ok, copied.message).toBe(true);
      const ws = listWorkspaces().find(w => w.id === copied.id)!;
      expect(ws.name).toBe('Payments');
      expect(ws.owner_id).toBeNull();

      setActiveWorkspaceId(ws.id);
      expect(refuseIfReadOnly({ type: 'createCollection' }, () => undefined, () => undefined)).toBe(false);
      const tree = getCollectionTree('rest');
      expect(tree.map(c => c.name)).toEqual(['Payments API']);
      // New ids: nothing shared with Alice's rows or the read-only copy's.
      expect(tree[0].id).not.toBe('col-pay');
      expect(tree[0].id).not.toBe(`sh-${ALICE.slice(0, 8)}-col-pay`);
      expect(tree[0].requests[0].name).toBe('Charge');
    }
    setActiveWorkspaceId('ws-default');

    // A sync neither removes nor refreshes the copies — they are Bob's.
    expect((await gitSyncNow()).ok).toBe(true);
    expect(listWorkspaces().filter(w => w.name === 'Payments' && !w.owner_id)).toHaveLength(2);
  }, 60_000);

  it('imports only what the dialog left ticked, under the name it was given', async () => {
    await become('bob');
    const preview = previewSharedWorkspace(ALICE, paymentsId)!;
    expect(preview.name).toBe('Payments');
    expect(preview.collections).toEqual([{ id: 'col-pay', name: 'Payments API', protocol: 'rest', requests: 1 }]);
    expect(preview.environments).toEqual([{ id: 'env-pay', name: 'Staging', variables: 2, secrets: 1 }]);

    // Environments only, renamed.
    const imported = copyWorkspaceToMine(
      { ownerId: ALICE, workspaceId: paymentsId },
      { name: 'Payments (by alice)', collectionIds: [], environmentIds: ['env-pay'] },
    );
    expect(imported.ok, imported.message).toBe(true);
    const ws = listWorkspaces().find(w => w.id === imported.id)!;
    expect(ws.name).toBe('Payments (by alice)');
    withWorkspace(ws.id, () => {
      expect(getCollectionTree('rest')).toEqual([]);
      expect(getAllEnvironments().map(e => e.name)).toEqual(['Staging']);
    });
  }, 60_000);

  it('does not bring back a copy you removed', async () => {
    await become('bob');
    const id = sharedWorkspaceLocalId(ALICE, paymentsId);
    expect(deleteWorkspace(id).ok).toBe(true);
    const result = await gitSyncNow();
    expect(result.ok, result.message).toBe(true);
    expect(listWorkspaces().some(w => w.id === id)).toBe(false);
    // Still on offer, so it can be imported again.
    expect(importSharedWorkspaceFromTeam(ALICE, paymentsId).ok).toBe(true);
  }, 60_000);

  it('never conflicts when both people changed things between syncs', async () => {
    await become('alice');
    insertHistory({ method: 'POST', url: 'https://api.test/second', status: 201, protocol: 'rest' });
    await become('bob');
    insertHistory({ method: 'POST', url: 'https://bob.test/second', status: 201, protocol: 'rest' });

    // Bob's clone is behind Alice's first push; both append to "their" history.
    await become('alice');
    const a = await gitSyncNow();
    expect(a.ok, a.message).toBe(true);
    await become('bob');
    const b = await gitSyncNow();
    expect(b.ok, b.message).toBe(true);

    // And the retry that used to fail forever is a clean no-op.
    const again = await gitSyncNow();
    expect(again.ok, again.message).toBe(true);
  }, 90_000);

  it('removes the copy once its owner stops sharing', async () => {
    await become('alice');
    setWorkspaceShared(paymentsId, false);
    expect((await gitSyncNow()).ok).toBe(true);

    await become('bob');
    const result = await gitSyncNow();
    expect(result.ok, result.message).toBe(true);
    expect(result.shared).toBe(0);
    expect(listWorkspaces().some(w => w.owner_id)).toBe(false);
  }, 60_000);

  it('keeps a local delete deleted', async () => {
    await become('alice');
    expect(getSyncIdentity().id).toBe(ALICE);
    const before = listWorkspaces().length;
    expect(deleteWorkspace(paymentsId).ok).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);
    expect(listWorkspaces().length).toBe(before - 1);
    expect(fs.existsSync(repoFile(ALICE, 'private', 'workspaces', paymentsId))).toBe(false);
  }, 60_000);
});

describe('Team remotes beside your own', () => {
  let teamRemote = '';
  let aliceTeam = '';
  let opsId = '';

  it('sends a workspace only to the team it is shared with, and nothing private', async () => {
    teamRemote = path.join(tmp, 'team.git');
    execFileSync('git', ['init', '--bare', '-q', '-b', 'main', teamRemote]);

    await become('alice');
    const ops = createWorkspace('Ops')!;
    opsId = ops.id;
    withWorkspace(ops.id, () => { upsertCollection('col-ops', 'Ops API', null, 'rest'); });

    const added = addTeamRemote({ name: 'Platform team', remoteUrl: teamRemote });
    expect(added.ok, added.message).toBe(true);
    aliceTeam = added.team!.id;
    expect(addTeamRemote({ remoteUrl: teamRemote }).ok).toBe(false);
    expect(addTeamRemote({ remoteUrl: '--upload-pack=evil' }).ok).toBe(false);
    expect((await connectTeamRemote(aliceTeam)).ok).toBe(true);

    expect(setShareTargets(ops.id, [aliceTeam, 'no-such-team'])).toEqual([aliceTeam]);
    const result = await gitSyncNow();
    expect(result.ok, result.message).toBe(true);
    expect(result.remotes.map(r => [r.id, r.ok])).toEqual([[MAIN_REMOTE, true], [aliceTeam, true]]);

    const mineThere = path.join(getTeamFolder(aliceTeam), USERS_DIR, ALICE);
    expect(fs.existsSync(path.join(mineThere, 'shared', ops.id, 'workspace.daakia.json'))).toBe(true);
    expect(fs.existsSync(path.join(mineThere, 'private'))).toBe(false);
    // Not on Alice's own remote: she shared it with the team only.
    expect(fs.existsSync(repoFile(ALICE, 'shared', ops.id))).toBe(false);
    expect(listRemoteTeams().find(r => r.id === aliceTeam)?.sharedByMe).toBe(1);
  }, 90_000);

  it('reaches someone on the team remote alone, and not people on your own', async () => {
    await become('carol');
    const added = addTeamRemote({ name: 'Platform', remoteUrl: teamRemote });
    expect(added.ok, added.message).toBe(true);
    const result = await gitSyncNow();
    expect(result.ok, result.message).toBe(true);
    expect(result.message).toContain('1 shared workspace');
    expect(listAllTeammates().find(m => m.id === ALICE)?.shared.map(s => s.name)).toEqual(['Ops']);
    expect(importSharedWorkspaceFromTeam(ALICE, opsId).ok).toBe(true);
    withWorkspace(sharedWorkspaceLocalId(ALICE, opsId), () => {
      expect(getCollectionTree('rest').map(c => c.name)).toEqual(['Ops API']);
    });

    await become('bob');
    expect((await gitSyncNow()).ok).toBe(true);
    expect(listAllTeammates().find(m => m.id === ALICE)?.shared.map(s => s.name) ?? []).not.toContain('Ops');
  }, 90_000);

  it('sends one workspace to both remotes when both are ticked', async () => {
    await become('alice');
    setShareTargets(opsId, [MAIN_REMOTE, aliceTeam]);
    expect((await gitSyncNow()).ok).toBe(true);

    await become('bob');
    expect((await gitSyncNow()).ok).toBe(true);
    expect(listAllTeammates().find(m => m.id === ALICE)?.shared.map(s => s.name)).toContain('Ops');
  }, 90_000);

  it('drops a copy only that team offered when you leave it', async () => {
    await become('carol');
    const team = listRemoteTeams()[0];
    expect(fs.existsSync(getTeamFolder(team.id))).toBe(true);
    expect(removeTeamRemote(team.id).ok).toBe(true);
    expect(fs.existsSync(getTeamFolder(team.id))).toBe(false);
    expect(listWorkspaces().some(w => w.owner_id)).toBe(false);
  }, 60_000);
});
