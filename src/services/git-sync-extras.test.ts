import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('vscode', () => ({
  workspace: { getConfiguration: () => ({ get: (_k: string, d?: unknown) => d }) },
  window: {},
  Uri: { file: (p: string) => ({ fsPath: p }) },
}));
vi.mock('../mock/mock-server-manager', () => ({ loadSavedConfigs: () => [], saveConfigs: () => undefined }));
/* The vault keeps its passphrase in the OS keychain; there is none here. */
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
  initDb, closeDb, setSetting, getSetting, upsertScratchpad, upsertScratchpadFolder, getScratchpads,
  upsertCollection, upsertCollectionRequest, getCollectionTree, getTrashEntries,
} from '../storage/db';
import { _resetActiveWorkspaceCache } from '../storage/workspaces';
import {
  ensureGitRepo, gitSyncNow, getSyncFolder, saveGitSyncSettings, USERS_DIR,
  previewSync, syncLog, restoreFromSync,
} from './git-sync';
import { decideHold, redactDeep } from './sync-extras';
import { setVaultPassphrase, lockVault } from './vault';
import { restoreEntry } from './bin';

/*
  One person, two machines, one sync id, one bare repo: what the new groups
  carry, what they never carry, and what a sync leaves alone.
*/

const ROOT = path.resolve(__dirname, '../..');
const ME = '44444444-4444-4444-8444-444444444444';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36P';
let tmp: string;
let remote: string;

async function machine(name: 'laptop' | 'desktop'): Promise<void> {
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
  if (fresh) {
    setSetting('gitSyncIdentity', { id: ME, name: 'me' });
    await saveGitSyncSettings({ remoteUrl: remote, branch: 'main' });
    expect((await ensureGitRepo(remote, 'main')).ok).toBe(true);
  }
}

const mine = (...p: string[]) => path.join(getSyncFolder(), USERS_DIR, ME, ...p);
const common = (f: string) => mine('private', 'common', f);

const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, DB: process.env.DAAKIA_TEST_DB_PATH, SYNC: process.env.DAAKIA_TEST_SYNC_DIR };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daakia-extras-'));
  remote = path.join(tmp, 'remote.git');
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', remote]);
});

afterAll(() => {
  closeDb();
  for (const [k, v] of [['HOME', saved.HOME], ['USERPROFILE', saved.USERPROFILE], ['DAAKIA_TEST_DB_PATH', saved.DB], ['DAAKIA_TEST_SYNC_DIR', saved.SYNC]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  /* Windows can hold a handle on the clone a moment longer; a leftover temp folder is not a failure. */
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the OS */ }
});

describe('Git Sync: the new groups', { timeout: 60_000 }, () => {
  it('holds back a scratchpad that looks like it has a token, until told to send it', async () => {
    await machine('laptop');
    upsertScratchpadFolder({ id: 'f1', name: 'Runbooks', parentId: null, sortOrder: 0 });
    upsertScratchpad({ id: 'clean', folderId: 'f1', name: 'notes.txt', type: 'txt', content: 'restart order: db, api, ui', updatedAt: '2026-12-01T00:00:00.000Z' });
    upsertScratchpad({ id: 'tok', folderId: 'f1', name: 'prod calls.json', type: 'json', content: `curl -H "Authorization: Bearer ${JWT}"`, updatedAt: '2026-12-01T00:00:00.000Z' });
    setSetting('general', { timeout: 30, keymap: { 'app.new-tab': { key: 't', altKey: true } }, proxy: { mode: 'manual', host: 'proxy.lan', password: 'hunter2hunter2' } });

    const preview = await previewSync();
    expect(preview.ok, preview.message).toBe(true);
    expect(preview.held.map(h => [h.key, h.decision, h.hit.kind])).toEqual([['scratchpad:tok', 'pending', 'a JWT']]);
    expect(JSON.stringify(preview.held)).not.toContain(JWT);
    expect(preview.groups.map(g => g.group)).toEqual(expect.arrayContaining(['scratchpads', 'settings']));

    expect((await gitSyncNow()).ok).toBe(true);
    const pads = JSON.parse(fs.readFileSync(common('scratchpads.daakia.json'), 'utf8'));
    expect(pads.files.map((f: { id: string }) => f.id)).toEqual(['clean']);

    const settings = fs.readFileSync(common('settings.daakia.json'), 'utf8');
    expect(settings).toContain('app.new-tab');
    expect(settings).not.toContain('hunter2');
    expect(settings).not.toContain('proxy');

    await previewSync();
    expect(decideHold('scratchpad:tok', 'send')).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);
    const again = JSON.parse(fs.readFileSync(common('scratchpads.daakia.json'), 'utf8'));
    expect(again.files.map((f: { id: string }) => f.id).sort()).toEqual(['clean', 'tok']);
  });

  it('brings them to your other machine, keeping that machine\'s proxy', async () => {
    await machine('desktop');
    setSetting('general', { timeout: 5, proxy: { mode: 'system' } });
    expect((await gitSyncNow()).ok).toBe(true);
    expect(getScratchpads().map(p => p.id).sort()).toEqual(['clean', 'tok']);
    const general = getSetting<Record<string, unknown>>('general')!;
    expect(general.timeout).toBe(30);
    expect(general.keymap).toEqual({ 'app.new-tab': { key: 't', altKey: true } });
    expect(general.proxy).toEqual({ mode: 'system' });
  });

  it('a group switched off here stays on the remote as it was', async () => {
    await saveGitSyncSettings({ syncScratchpads: false });
    upsertScratchpad({ id: 'desk', folderId: 'f1', name: 'desk.txt', type: 'txt', content: 'only here', updatedAt: '2026-12-02T00:00:00.000Z' });
    expect((await gitSyncNow()).ok).toBe(true);
    const pads = JSON.parse(fs.readFileSync(common('scratchpads.daakia.json'), 'utf8'));
    expect(pads.files.map((f: { id: string }) => f.id).sort()).toEqual(['clean', 'tok']);
    await saveGitSyncSettings({ syncScratchpads: true });
  });

  it('counts changes by item, and can go back to an earlier sync with today\'s copy in the Bin', async () => {
    upsertCollection('c1', 'Payments', null, 'rest');
    upsertCollectionRequest({ id: 'r1', collection_id: 'c1', name: 'Charge', method: 'POST', url: '/charge' } as never);
    upsertCollectionRequest({ id: 'r2', collection_id: 'c1', name: 'Refund', method: 'POST', url: '/refund' } as never);
    const preview = await previewSync();
    const coll = preview.groups.find(g => g.group === 'collections');
    expect(coll).toMatchObject({ add: 3, mod: 0, del: 0 });
    expect((await gitSyncNow()).ok).toBe(true);

    upsertScratchpad({ id: 'clean', folderId: 'f1', name: 'notes.txt', type: 'txt', content: 'restart order: changed', updatedAt: '2026-12-03T00:00:00.000Z' });
    expect((await gitSyncNow()).ok).toBe(true);

    const log = await syncLog();
    expect(log[0].groups.map(g => g.group)).toContain('scratchpads');
    const before = log.find(e => e.groups.some(g => g.group === 'collections'))!;
    const r = await restoreFromSync(before.sha, ['scratchpads']);
    expect(r.ok, r.message).toBe(true);
    expect(getScratchpads().find(p => p.id === 'clean')!.content).toBe('restart order: db, api, ui');

    const kept = getTrashEntries('sync_snapshot');
    expect(kept).toHaveLength(1);
    expect(restoreEntry(kept[0].id)).toBe(true);
    expect(getScratchpads().find(p => p.id === 'clean')!.content).toBe('restart order: changed');
  });

  it('locks the private folder with the vault passphrase, readable on your other machine', async () => {
    expect((await setVaultPassphrase('correct horse battery')).ok).toBe(true);
    await saveGitSyncSettings({ lockPrivate: true });
    expect((await gitSyncNow()).ok).toBe(true);
    const raw = fs.readFileSync(common('scratchpads.daakia.json'), 'utf8');
    expect(JSON.parse(raw).kind).toBe('locked');
    expect(raw).not.toContain('restart order');
    expect(fs.existsSync(mine('private', 'lock.json'))).toBe(true);
    /* A sync with nothing changed keeps the same ciphertext: nothing to commit. */
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: getSyncFolder() }).toString().trim();
    expect((await gitSyncNow()).ok).toBe(true);
    expect(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: getSyncFolder() }).toString().trim()).toBe(head);

    await machine('laptop');
    /* Locked vault: the sync refuses rather than write your folder in the clear. */
    const refused = await gitSyncNow();
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/locked/i);
    expect(JSON.parse(fs.readFileSync(common('scratchpads.daakia.json'), 'utf8')).kind).toBe('locked');

    expect((await setVaultPassphrase('correct horse battery')).ok).toBe(true);
    expect((await gitSyncNow()).ok).toBe(true);
    expect(getCollectionTree('rest').map(c => c.id)).toContain('c1');
  });
});

describe('Git Sync: open tabs', () => {
  it('redacts credentials anywhere in a tab', () => {
    const tab = {
      url: 'https://api.test/x?api_key=abc123&page=2',
      headers: [{ key: 'Authorization', value: 'Bearer abc' }, { key: 'Accept', value: 'json' }],
      mcpAuth: { type: 'bearer', token: 'tok-123' },
      mcpEnvVars: { GITHUB_TOKEN: 'ghp_x', REGION: 'eu' },
      bodyRaw: `{"jwt":"${JWT}"}`,
      name: 'Charge',
    };
    const out = redactDeep(tab) as typeof tab;
    expect(out.url).toBe('https://api.test/x?api_key=REDACTED&page=2');
    expect(out.headers).toEqual([{ key: 'Authorization', value: 'REDACTED' }, { key: 'Accept', value: 'json' }]);
    expect(out.mcpAuth).toEqual({ type: 'bearer', token: 'REDACTED' });
    expect(out.mcpEnvVars).toEqual({ GITHUB_TOKEN: 'REDACTED', REGION: 'eu' });
    expect(out.bodyRaw).toBe('REDACTED');
    expect(out.name).toBe('Charge');
  });
});
