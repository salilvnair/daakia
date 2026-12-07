/**
 * What a sync is about to send, before it sends it.
 *
 * Two pure pieces, kept apart from git so they can be tested without a repo:
 *
 *  - an item-level diff of two `*.daakia.json` documents, so the preview says
 *    "Collections +3 ~5" rather than "2 files changed";
 *  - a scan for text that looks like a credential, for the groups whose
 *    contents are free text nobody redacts field by field (scratchpads above
 *    all: a scratchpad is wherever somebody pasted a curl with a token in it).
 *
 * A hit is never reported with its value. The preview names the item, the
 * line and the kind of secret, and shows only the first few characters: the
 * point is to recognise it, not to copy it out of the settings screen.
 */
import { createHash } from 'crypto';

// ─── Groups ──────────────────────────────────────────────────────────────────

/** Every group a sync can carry, in the order the screen lists them. */
export const SYNC_GROUPS = [
  'history', 'collections', 'mockServers', 'environments', 'aiConfig', 'themes',
  'scratchpads', 'settings', 'workspaces', 'dk8sKit', 'dkghBoards', 'auditChoices', 'aiChats',
] as const;
export type SyncGroup = typeof SYNC_GROUPS[number];

export const GROUP_LABEL: Record<SyncGroup | 'shared', string> = {
  history: 'History',
  collections: 'Collections',
  mockServers: 'Mock servers',
  environments: 'Environments',
  aiConfig: 'AI config',
  themes: 'Themes',
  scratchpads: 'Scratchpads',
  settings: 'Settings and keymap',
  workspaces: 'Workspaces and tab groups',
  dk8sKit: 'Dk8s kit',
  dkghBoards: 'DkGH boards',
  auditChoices: 'Audit choices',
  aiChats: 'AI chats',
  shared: 'Shared workspaces',
};

/** The file each group writes under `private/common/`. */
export const COMMON_FILE: Partial<Record<SyncGroup, string>> = {
  mockServers: 'mock-servers.daakia.json',
  aiConfig: 'ai-config.daakia.json',
  themes: 'themes.daakia.json',
  scratchpads: 'scratchpads.daakia.json',
  settings: 'settings.daakia.json',
  workspaces: 'layout.daakia.json',
  dk8sKit: 'dk8s-kit.daakia.json',
  dkghBoards: 'dkgh-boards.daakia.json',
  auditChoices: 'audit.daakia.json',
  aiChats: 'ai-chats.daakia.json',
};

/**
 * Which group a file in someone's folder belongs to, from its path relative to
 * that folder (`private/workspaces/<id>/rest.daakia.json`, `shared/<id>/…`).
 * Undefined for files that are bookkeeping rather than data (`profile.json`).
 */
export function groupOfPath(rel: string): SyncGroup | 'shared' | undefined {
  const p = rel.replace(/\\/g, '/');
  if (p.startsWith('shared/')) return 'shared';
  const file = p.split('/').pop() ?? '';
  if (p.startsWith('private/common/')) {
    if (file === 'state-machine.daakia.json') return 'mockServers';
    const hit = (Object.entries(COMMON_FILE) as [SyncGroup, string][]).find(([, f]) => f === file);
    return hit?.[0];
  }
  if (p.startsWith('private/workspaces/')) {
    if (file === 'history.daakia.json') return 'history';
    if (file === 'environments.daakia.json') return 'environments';
    /* workspace.json is bookkeeping: every workspace has one, whatever is synced. */
    if (file.endsWith('.daakia.json')) return 'collections';
  }
  return undefined;
}

// ─── Item-level diff ─────────────────────────────────────────────────────────

export interface ItemDiff { add: number; mod: number; del: number }

const hash = (v: unknown) => createHash('sha1').update(JSON.stringify(v)).digest('hex');

/** The name an item goes by, from whichever identifying field it has. */
function itemKey(o: Record<string, unknown>): string | undefined {
  for (const k of ['id', 'scenario', 'key', 'uid', 'path']) {
    const v = o[k];
    if (typeof v === 'string' && v) return v;
    if (typeof v === 'number') return String(v);
  }
  return undefined;
}

/**
 * Every identified item in a document, at any depth, keyed by where it sits
 * and what it is called, to a hash of its own fields (not its children's: a
 * folder whose one request changed has not itself changed).
 */
export function itemsOf(doc: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (node: unknown, where: string) => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        if (child && typeof child === 'object' && !Array.isArray(child)) {
          const key = itemKey(child as Record<string, unknown>);
          const at = `${where}/${key ?? `#${i}`}`;
          const own: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(child as Record<string, unknown>)) {
            if (!(Array.isArray(v) && v.some(x => x && typeof x === 'object' && itemKey(x as Record<string, unknown>)))) own[k] = v;
          }
          if (key !== undefined) out.set(at, hash(own));
          for (const [k, v] of Object.entries(child as Record<string, unknown>)) {
            if (Array.isArray(v)) walk(v, `${at}.${k}`);
          }
        }
      });
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (Array.isArray(v) || (v && typeof v === 'object')) walk(v, `${where}.${k}`);
      }
    }
  };
  walk(doc, '');
  /* A document with no identified items at all (settings, a keymap) is one item. */
  if (out.size === 0 && doc !== undefined) out.set('', hash(doc));
  return out;
}

/** What changed between two versions of one document; either may be missing. */
export function diffDocs(before: unknown, after: unknown): ItemDiff {
  const a = before === undefined ? new Map<string, string>() : itemsOf(before);
  const b = after === undefined ? new Map<string, string>() : itemsOf(after);
  const d: ItemDiff = { add: 0, mod: 0, del: 0 };
  for (const [k, h] of b) {
    const old = a.get(k);
    if (old === undefined) d.add++;
    else if (old !== h) d.mod++;
  }
  for (const k of a.keys()) if (!b.has(k)) d.del++;
  return d;
}

// ─── Secrets ─────────────────────────────────────────────────────────────────

export interface SecretHit {
  /** What it looks like: "a JWT", "an AWS access key"… */
  kind: string;
  /** 1-based line in the text it was found in. */
  line: number;
  /** The first few characters and an ellipsis — enough to recognise, not to use. */
  preview: string;
}

const SECRET_PATTERNS: { kind: string; re: RegExp }[] = [
  { kind: 'a private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: 'a JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}/ },
  { kind: 'an AWS access key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: 'a GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { kind: 'a Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{20,}/ },
  { kind: 'a Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { kind: 'a Stripe secret key', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/ },
  { kind: 'a bearer token', re: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/i },
  { kind: 'a basic-auth header', re: /\bBasic\s+[A-Za-z0-9+/]{16,}={0,2}(?![A-Za-z0-9+/=])/ },
  {
    kind: 'a password or key',
    re: /\b(?:api[_-]?key|apikey|secret|client[_-]?secret|password|passwd|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']?(?!REDACTED\b)[^\s"',;{}]{12,}/i,
  },
];

function mask(found: string): string {
  const t = found.trim();
  return t.length <= 18 ? `${t.slice(0, 6)}…` : `${t.slice(0, 18)}…`;
}

/** Everything in a text that looks like a credential, at most one hit per line. */
export function findSecrets(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const { kind, re } of SECRET_PATTERNS) {
      const m = re.exec(line);
      if (m) { hits.push({ kind, line: i + 1, preview: mask(m[0]) }); break; }
    }
  });
  return hits;
}

/** A stable fingerprint for "this exact content", so a decision about it can be remembered. */
export function contentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}
