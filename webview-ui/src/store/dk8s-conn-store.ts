/**
 * Connectivity tests from inside a pod — what was asked, what came back, and
 * the recent ones, kept so the next test is a click. The pod's Connectivity
 * tab is their home.
 *
 * The test itself runs on the host (`py:conn`): inside the pod with the first
 * runner the container has (python, a JDK, perl, bash, nc — see the host's
 * conn-runners), or from this machine through a port-forward (conn-forward). This keeps the recent URLs and proxies in the UI
 * state the rest of Daakia's preferences live in, so they survive a reload.
 */
import { useMemo } from 'react';
import { postMsg } from '../vscode';
import { useUiStateStore } from './ui-state-store';
import { logUiEvent } from './ui-audit-store';

export type ConnKind = 'http' | 'tcp' | 'dns' | 'proto';

/** The databases and brokers the test can speak to, first words only — see the host's conn-protocols. */
export type ConnProtocol = 'postgres' | 'mysql' | 'mssql' | 'mongodb' | 'redis' | 'kafka' | 'amqp';
export const CONN_PROTOCOLS: { id: ConnProtocol; label: string; port: number }[] = [
  { id: 'postgres', label: 'PostgreSQL', port: 5432 },
  { id: 'mysql', label: 'MySQL', port: 3306 },
  { id: 'mssql', label: 'SQL Server', port: 1433 },
  { id: 'mongodb', label: 'MongoDB', port: 27017 },
  { id: 'redis', label: 'Redis', port: 6379 },
  { id: 'kafka', label: 'Kafka', port: 9092 },
  { id: 'amqp', label: 'RabbitMQ', port: 5672 },
];
export const CONN_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

/** One test as asked. Only `url` is required: an old remembered test is a GET. */
export interface ConnTest {
  kind?: ConnKind;
  url: string;
  proxy?: string;
  method?: string;
  headers?: { key: string; value: string }[];
  body?: string;
  /** Skip the certificate check (https, or tcp with tls). */
  insecure?: boolean;
  /** tcp: shake hands over TLS once connected. */
  tls?: boolean;
  /** proto: which database or broker to speak to. */
  protocol?: ConnProtocol;
}

export interface ConnStep { ok: boolean; ms?: number; error?: string; note?: string }
export interface ConnResult {
  kind?: ConnKind;
  url: string;
  method?: string;
  proxy?: string;
  proxyFrom?: 'given' | 'env';
  dns: ConnStep & { host?: string; addresses?: string[]; canonical?: string };
  tcp: ConnStep & { to?: string };
  tls?: ConnStep & { version?: string; cipher?: string; subject?: string; issuer?: string; notAfter?: string; verified?: boolean };
  http: ConnStep & { status?: number; reason?: string; server?: string; contentType?: string; preview?: string; bytes?: number; headers?: { key: string; value: string }[] };
  protocol?: ConnProtocol;
  /** proto: what the server said, already read on the host. */
  proto?: ConnStep & { label?: string; summary?: string; facts?: { label: string; value: string }[]; warn?: boolean };
  ok: boolean;
  /** What ran it: python, java, "perl + openssl + curl", port-forward. */
  via?: string;
  from?: 'pod' | 'machine';
  /** For a port-forward: what was forwarded, `svc/postgres 5432`. */
  forward?: string;
}

/** Where the test runs: inside the pod (the way the app goes), or from this machine through a port-forward. */
export type ConnFrom = 'pod' | 'machine';

export interface ConnAnswer { result?: ConnResult; error?: string; canForward?: boolean }

export interface ConnTarget { context: string; namespace: string; pod: string; container?: string }

export const CONN_RECENT_PREF = 'dk8s.python.connTests';
const RECENT_MAX = 8;

/* Two tests are the same when they ask the same thing of the same place; the newer headers and body win. */
const same = (a: ConnTest, b: ConnTest) =>
  (a.kind ?? 'http') === (b.kind ?? 'http') && (a.method ?? 'GET') === (b.method ?? 'GET') && (a.protocol ?? '') === (b.protocol ?? '')
  && a.url === b.url && (a.proxy ?? '') === (b.proxy ?? '');

/** Only what was set, so a remembered GET stays as small as it always was. */
export function compactTest(t: ConnTest): ConnTest {
  const kind = t.kind ?? 'http';
  const out: ConnTest = { url: t.url };
  if (kind !== 'http') out.kind = kind;
  if (kind === 'http') {
    if (t.method && t.method !== 'GET') out.method = t.method;
    if (t.proxy) out.proxy = t.proxy;
    const headers = (t.headers ?? []).filter(h => h.key.trim());
    if (headers.length) out.headers = headers.map(h => ({ key: h.key.trim(), value: h.value }));
    if (t.body) out.body = t.body;
  }
  if (kind === 'tcp' && t.tls) out.tls = true;
  if (kind === 'proto' && t.protocol) out.protocol = t.protocol;
  if (t.insecure && (kind === 'http' || out.tls)) out.insecure = true;
  return out;
}

export function parseRecent(raw: string | undefined): ConnTest[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v)
      ? v.filter((x): x is ConnTest => !!x && typeof x.url === 'string' && (x.proxy === undefined || typeof x.proxy === 'string'))
        .map(compactTest)
        .slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

/** To the front of the recent list, once. */
export function rememberConn(t: ConnTest): void {
  const { prefs, setPref } = useUiStateStore.getState();
  const entry = compactTest(t);
  const list = [entry, ...parseRecent(prefs[CONN_RECENT_PREF]).filter(x => !same(x, entry))].slice(0, RECENT_MAX);
  setPref(CONN_RECENT_PREF, JSON.stringify(list));
}

export function forgetConn(t: ConnTest): void {
  const { prefs, setPref } = useUiStateStore.getState();
  setPref(CONN_RECENT_PREF, JSON.stringify(parseRecent(prefs[CONN_RECENT_PREF]).filter(x => !same(x, t))));
}

export function useRecentConn(): ConnTest[] {
  const raw = useUiStateStore(s => s.prefs[CONN_RECENT_PREF]);
  return useMemo(() => parseRecent(raw), [raw]);
}

let seq = 0;

/**
 * Run one test and hear back on its own id. The host always answers; the
 * timer is for a host that has gone away.
 */
export function testConn(target: ConnTarget, t: ConnTest, timeoutSeconds = 10, from: ConnFrom = 'pod', runner?: string): Promise<ConnAnswer> {
  const reqId = `conn-${Date.now()}-${++seq}`;
  const test = compactTest(t);
  /* The kind and method, whether a proxy was used — never the URL, the proxy, a header or the body: any can carry a token. */
  logUiEvent('dk8s.python_conn_test', { kind: test.kind ?? 'http', method: test.method ?? 'GET', proxy: !!test.proxy, ...(test.protocol ? { protocol: test.protocol } : {}), runner: from === 'machine' ? 'port-forward' : (runner ?? 'unknown') });
  return new Promise(resolve => {
    const done = (r: ConnAnswer) => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; reqId?: string } & ConnAnswer;
      if (m?.type === 'py:conn' && m.reqId === reqId) done({ result: m.result, error: m.error, canForward: m.canForward });
    };
    const timer = setTimeout(() => done({ error: 'No answer from the pod.' }), (timeoutSeconds * 3 + 30) * 1000);
    window.addEventListener('message', onMsg);
    postMsg({ type: 'py:conn', reqId, ...target, ...test, timeoutSeconds, from });
  });
}

/** A target found in the pod's spec: the variable or Service it came from, never the value. */
export interface ConnTargetHint {
  address: string;
  kind: 'http' | 'tcp' | ConnProtocol;
  from: string;
  source: 'env' | 'service';
}

export interface ConnTargets { env: ConnTargetHint[]; services: ConnTargetHint[]; envError?: string; servicesError?: string }

/** What the pod probably talks to, from its env and its namespace's Services. */
export function fetchConnTargets(target: ConnTarget): Promise<ConnTargets> {
  const reqId = `conn-targets-${Date.now()}-${++seq}`;
  return new Promise(resolve => {
    const done = (r: ConnTargets) => { window.removeEventListener('message', onMsg); clearTimeout(timer); resolve(r); };
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; reqId?: string } & Partial<ConnTargets> & { error?: string };
      if (m?.type === 'py:conn:targets' && m.reqId === reqId) {
        done({ env: m.env ?? [], services: m.services ?? [], envError: m.envError ?? m.error, servicesError: m.servicesError });
      }
    };
    const timer = setTimeout(() => done({ env: [], services: [], envError: 'No answer from the cluster.' }), 45_000);
    window.addEventListener('message', onMsg);
    postMsg({ type: 'py:conn:targets', reqId, ...target });
  });
}

/** Which runner this container will use, said before anything runs. */
export interface ConnRunner { runner: 'python' | 'java' | 'shell' | 'none' | 'unknown'; label: string; missing?: string }

export function fetchConnRunner(target: ConnTarget): Promise<ConnRunner> {
  const reqId = `conn-runner-${Date.now()}-${++seq}`;
  return new Promise(resolve => {
    const done = (r: ConnRunner) => { window.removeEventListener('message', onMsg); clearTimeout(timer); resolve(r); };
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; reqId?: string; runner?: ConnRunner['runner']; label?: string; missing?: string; error?: string };
      if (m?.type === 'py:conn:runner' && m.reqId === reqId) done({ runner: m.runner ?? 'unknown', label: m.label ?? '', missing: m.missing ?? m.error });
    };
    const timer = setTimeout(() => done({ runner: 'unknown', label: '' }), 45_000);
    window.addEventListener('message', onMsg);
    postMsg({ type: 'py:conn:runner', reqId, ...target });
  });
}
