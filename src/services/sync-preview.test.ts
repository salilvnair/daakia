import { describe, it, expect } from 'vitest';
import { diffDocs, findSecrets, groupOfPath, itemsOf } from './sync-preview';

describe('sync preview: item-level diff', () => {
  it('counts added, changed and removed items at any depth, not files', () => {
    const before = { collections: [
      { id: 'c1', name: 'Payments', requests: [{ id: 'r1', url: '/a' }, { id: 'r2', url: '/b' }], children: [] },
    ] };
    const after = { collections: [
      { id: 'c1', name: 'Payments', requests: [{ id: 'r1', url: '/a2' }, { id: 'r3', url: '/c' }], children: [] },
      { id: 'c2', name: 'Orders', requests: [], children: [] },
    ] };
    expect(diffDocs(before, after)).toEqual({ add: 2, mod: 1, del: 1 });
  });

  it('a folder whose request changed has not itself changed', () => {
    const a = { collections: [{ id: 'c1', name: 'X', requests: [{ id: 'r1', url: '/a' }] }] };
    const b = { collections: [{ id: 'c1', name: 'X', requests: [{ id: 'r1', url: '/b' }] }] };
    expect(diffDocs(a, b)).toEqual({ add: 0, mod: 1, del: 0 });
  });

  it('a document with no ids is one item, and a missing side is all adds or all removes', () => {
    expect(itemsOf({ timeout: 0, keymap: {} }).size).toBe(1);
    expect(diffDocs(undefined, { prompts: [{ scenario: 'a' }, { scenario: 'b' }] })).toEqual({ add: 2, mod: 0, del: 0 });
    expect(diffDocs({ entries: [{ id: 1 }] }, undefined)).toEqual({ add: 0, mod: 0, del: 1 });
  });
});

describe('sync preview: groups', () => {
  it('names the group a file in your folder belongs to', () => {
    expect(groupOfPath('private/workspaces/w1/rest.daakia.json')).toBe('collections');
    expect(groupOfPath('private/workspaces/w1/history.daakia.json')).toBe('history');
    expect(groupOfPath('private/common/layout.daakia.json')).toBe('workspaces');
    expect(groupOfPath('private/workspaces/w1/workspace.json')).toBeUndefined();
    expect(groupOfPath('private/common/state-machine.daakia.json')).toBe('mockServers');
    expect(groupOfPath('private/common/scratchpads.daakia.json')).toBe('scratchpads');
    expect(groupOfPath('shared/w1/workspace.daakia.json')).toBe('shared');
    expect(groupOfPath('profile.json')).toBeUndefined();
  });
});

describe('sync preview: secrets', () => {
  it('finds credentials by kind and line, and never returns the whole value', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36P';
    const text = [
      'curl https://api.example.com \\',
      `  -H "Authorization: Bearer ${jwt}"`,
      'aws_access_key_id = AKIAIOSFODNN7EXAMPLE',
      'nothing here',
      'password: REDACTED',
    ].join('\n');
    const hits = findSecrets(text);
    expect(hits.map(h => [h.line, h.kind])).toEqual([[2, 'a JWT'], [3, 'an AWS access key']]);
    for (const h of hits) {
      expect(h.preview.endsWith('…')).toBe(true);
      expect(text.includes(h.preview.slice(0, -1))).toBe(true);
      expect(h.preview.length).toBeLessThan(20);
    }
  });

  it('leaves ordinary text and short values alone', () => {
    expect(findSecrets('token: abc\nThe secret is to keep going.\nBearer of bad news')).toEqual([]);
  });
});
