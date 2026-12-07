/**
 * Connectivity — can this pod reach it, and how far does it get?
 *
 * A tab of its own beside Doctor. Three columns:
 *
 *  - Targets: what this pod probably talks to, read from its own spec — the
 *    addresses in its environment (by variable NAME; a value can hold a
 *    password) and the Services in its namespace — and the tests run before;
 *  - What to test: an HTTP request, a TCP port, a DNS lookup, or the first
 *    words of a database's or broker's own protocol, never logging in;
 *  - Result: each step on its own, so a failure says where it failed.
 *
 * It runs inside the container with the first runner the container has —
 * python, a JDK, perl, bash or nc, with curl, wget, openssl and getent beside
 * them (the host's conn-runners) — so the test goes the way the app goes: the
 * pod's DNS, its network policies, its proxy. When the container has nothing
 * that can open a socket, or on request, it runs from this machine through a
 * port-forward instead, and says what that skips.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  IconButtonView, IconSize, CheckboxView, KeyValueTableView, EditorView, CopyButtonView, ResizablePanelView, type KeyValueTableRow, type EditorLanguage,
} from '@salilvnair/dui';
import {
  ChevronRightIcon, CloseIcon, PlayIcon, RefreshIcon, GlobeIcon, PlugIcon, SignpostIcon, DatabaseIcon, LeafIcon, CacheBoltIcon,
  StreamIcon, BrokerIcon, CheckIcon, CloseCircleIcon, WarningTriangleIcon, ExternalLinkIcon, ServerIcon, PortForwardIcon,
} from '../../icons';
import { useK8sStore } from '../../store/k8s-store';
import { useTabsStore } from '../../store/tabs-store';
import {
  testConn, rememberConn, forgetConn, useRecentConn, fetchConnTargets, fetchConnRunner, CONN_METHODS, CONN_PROTOCOLS,
  type ConnResult, type ConnTarget, type ConnTest as Test, type ConnStep, type ConnKind, type ConnProtocol,
  type ConnTargetHint, type ConnTargets, type ConnFrom, type ConnRunner,
} from '../../store/dk8s-conn-store';
import { BulkEditAssist } from '../shared/controls/BulkEditAssist';
import { ACCENT, BAD, MUTED, OK, WARN } from './tone';
import './connectivity.css';

const MONO = 'ui-monospace, SFMono-Regular, Consolas, monospace';
const BORDER = 'var(--color-surface-border)';
const INFO = 'var(--color-info, #3b82f6)';

type Pick = { kind: Exclude<ConnKind, 'proto'> } | { kind: 'proto'; protocol: ConnProtocol };
type Look = { label: string; note: string; color: string; Icon: typeof GlobeIcon };

/** One colour and one picture per protocol: the picker, the target badges and the result share them. */
const LOOK: Record<string, Look> = {
  http: { label: 'HTTP(S)', note: 'any method', color: 'var(--color-method-head)', Icon: GlobeIcon },
  tcp: { label: 'TCP port', note: 'any port', color: 'var(--color-protocol-grpc)', Icon: PlugIcon },
  dns: { label: 'DNS', note: 'name only', color: 'var(--color-primary)', Icon: SignpostIcon },
  postgres: { label: 'PostgreSQL', note: '5432', color: 'var(--color-method-put)', Icon: DatabaseIcon },
  mysql: { label: 'MySQL', note: '3306', color: 'var(--color-method-post)', Icon: DatabaseIcon },
  mssql: { label: 'SQL Server', note: '1433', color: 'var(--color-method-options)', Icon: DatabaseIcon },
  mongodb: { label: 'MongoDB', note: '27017', color: 'var(--color-method-get)', Icon: LeafIcon },
  redis: { label: 'Redis', note: '6379', color: 'var(--color-method-delete)', Icon: CacheBoltIcon },
  kafka: { label: 'Kafka', note: '9092', color: 'var(--color-method-patch)', Icon: StreamIcon },
  amqp: { label: 'RabbitMQ', note: '5672', color: 'var(--color-dkgh)', Icon: BrokerIcon },
};

const GROUPS: { title: string; picks: Pick[] }[] = [
  { title: 'Web', picks: [{ kind: 'http' }, { kind: 'tcp' }, { kind: 'dns' }] },
  { title: 'Databases', picks: (['postgres', 'mysql', 'mssql', 'mongodb', 'redis'] as ConnProtocol[]).map(p => ({ kind: 'proto' as const, protocol: p })) },
  { title: 'Messaging', picks: (['kafka', 'amqp'] as ConnProtocol[]).map(p => ({ kind: 'proto' as const, protocol: p })) },
];
const lookOf = (p: Pick) => LOOK[p.kind === 'proto' ? p.protocol : p.kind];

const HINTS: Record<string, { title: string; text: string }> = {
  http: { title: 'An HTTP request, start to finish', text: 'Any method, headers and a body: the call the service really makes, not only its health page. An internal certificate can be skipped.' },
  tcp: { title: 'Is anything listening?', text: 'Opens a connection to host:port and closes it. Optionally shakes hands over TLS and shows the certificate.' },
  dns: { title: 'What does this pod resolve it to?', text: 'Every address the pod’s own resolver gives: its search domains and CoreDNS, not yours.' },
  postgres: { title: 'Talks to the server, does not log in', text: 'Asks about TLS, sends the startup message and reads what the server asks for. Reaching the password question proves the network, the port and the server.' },
  mysql: { title: 'Reads the server greeting', text: 'MySQL and MariaDB speak first: the greeting names the version and the login method. Nothing is sent back.' },
  mssql: { title: 'Pre-login only', text: 'The TDS pre-login exchange: the server’s version, and whether it insists on encryption.' },
  mongodb: { title: 'hello, then buildInfo', text: 'Neither needs a login: the version, and whether this member is the primary.' },
  redis: { title: 'PING', text: 'PONG, or NOAUTH when a password is set: either way the server is there.' },
  kafka: { title: 'ApiVersions', text: 'The first request every client sends. A broker that answers is up; one that closes on it may want TLS or SASL on this port.' },
  amqp: { title: 'The protocol header', text: 'The broker answers with Connection.Start: its product, version and login methods, before any login.' },
};

const keyOf = (t: Test) => `${t.kind ?? 'http'}|${t.protocol ?? ''}|${t.method ?? 'GET'}|${t.url}`;
const methodColor = (m: string) => `var(--color-method-${m.toLowerCase()}, ${ACCENT})`;
const testLook = (t: Test) => LOOK[t.kind === 'proto' ? t.protocol ?? 'tcp' : t.kind ?? 'http'] ?? LOOK.http;

/** A target from the spec, as the test it asks for. */
function testFor(h: ConnTargetHint): Test {
  if (h.kind === 'http') return { kind: 'http', url: h.address.endsWith('/') ? h.address : `${h.address}/` };
  if (h.kind === 'tcp') return { kind: 'tcp', url: h.address };
  return { kind: 'proto', protocol: h.kind, url: h.address };
}

const TAG: Record<string, string> = { http: 'HTTP', tcp: 'TCP', dns: 'DNS', postgres: 'PG', mysql: 'MySQL', mssql: 'MSSQL', mongodb: 'Mongo', redis: 'Redis', kafka: 'Kafka', amqp: 'AMQP' };
const tagOf = (t: Test) => (t.kind === 'proto' ? TAG[t.protocol ?? ''] : t.kind === 'tcp' && t.tls ? 'TLS' : TAG[t.kind ?? 'http']) ?? 'HTTP';

const rowsOf = (hs?: { key: string; value: string }[]): KeyValueTableRow[] => [
  ...(hs ?? []).map(h => ({ id: crypto.randomUUID(), key: h.key, value: h.value, enabled: true })),
  { id: crypto.randomUUID(), key: '', value: '', enabled: true },
];

type Verdict = 'ok' | 'warn' | 'bad' | 'busy';
const verdictOf = (r: { result?: ConnResult; error?: string }): Verdict =>
  !r.result ? 'bad' : !r.result.ok ? 'bad' : r.result.proto?.warn || (r.result.http?.status ?? 0) >= 400 ? 'warn' : 'ok';
const DOT: Record<Verdict, string> = { ok: OK, warn: WARN, bad: BAD, busy: ACCENT };

/** "via perl + openssl + curl", as the run row says it before anything runs. */
function runnerLine(r: ConnRunner | undefined): string {
  if (!r) return 'looking at what it has…';
  if (r.runner === 'none') return 'nothing in it can open a connection';
  if (r.runner === 'unknown') return 'with what it has';
  return `via ${r.label}`;
}

export function ConnectivityTab() {
  const detail = useK8sStore(s => s.detail);
  const logContainer = useK8sStore(s => s.logContainer);
  const setLogContainer = useK8sStore(s => s.setLogContainer);
  const containers = detail?.containers ?? [];
  const container = logContainer ?? containers[0]?.name;
  const target: ConnTarget | undefined = useMemo(() => (detail?.context ? {
    context: detail.context, namespace: detail.namespace, pod: detail.name, container,
  } : undefined), [detail?.context, detail?.namespace, detail?.name, container]);
  const podKey = target ? `${target.context}/${target.namespace}/${target.pod}/${target.container ?? ''}` : '';

  const recent = useRecentConn();
  const [pick, setPick] = useState<Pick>({ kind: 'http' });
  const [url, setUrl] = useState('');
  const [port, setPort] = useState('');
  const [proxy, setProxy] = useState('');
  const [method, setMethod] = useState('GET');
  const [headers, setHeaders] = useState<KeyValueTableRow[]>(rowsOf());
  const [body, setBody] = useState('');
  const [insecure, setInsecure] = useState(false);
  const [tls, setTls] = useState(false);
  const [showHeaders, setShowHeaders] = useState(false);
  const [showBody, setShowBody] = useState(false);
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState<ConnFrom>('pod');
  const [runner, setRunner] = useState<ConnRunner>();
  const [shown, setShown] = useState<{ test: Test; result?: ConnResult; error?: string; canForward?: boolean; at: number }>();
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [results, setResults] = useState<Record<string, { result?: ConnResult; error?: string; at: number; where: ConnFrom }>>({});
  const [targets, setTargets] = useState<ConnTargets & { loading?: boolean }>({ env: [], services: [], loading: true });
  const [checkingAll, setCheckingAll] = useState(false);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setTargets({ env: [], services: [], loading: true });
    setRunner(undefined);
    void fetchConnTargets(target).then(t => { if (live) setTargets(t); });
    void fetchConnRunner(target).then(r => {
      if (!live) return;
      setRunner(r);
      /* Nothing in the container can do it: from this machine is the only way. */
      if (r.runner === 'none') setFrom('machine');
    });
    return () => { live = false; };
  }, [podKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const protocol = pick.kind === 'proto' ? CONN_PROTOCOLS.find(p => p.id === pick.protocol) : undefined;
  const hint = HINTS[pick.kind === 'proto' ? pick.protocol : pick.kind];

  const current = (): Test => {
    if (pick.kind === 'proto') {
      const p = port.trim() || String(protocol?.port ?? '');
      return { kind: 'proto', protocol: pick.protocol, url: `${url.trim()}${p ? `:${p}` : ''}` };
    }
    return {
      kind: pick.kind, url, proxy, method, body, insecure, tls,
      headers: headers.filter(h => h.enabled && h.key.trim()).map(h => ({ key: h.key, value: h.value })),
    };
  };

  /** A test back in the form, all of it. */
  const load = (t: Test) => {
    const kind = t.kind ?? 'http';
    if (kind === 'proto' && t.protocol) {
      setPick({ kind: 'proto', protocol: t.protocol });
      const m = /^(.*?)(?::(\d+))?$/.exec(t.url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''));
      setUrl(m?.[1] ?? t.url); setPort(m?.[2] ?? '');
    } else {
      setPick({ kind: kind as Exclude<ConnKind, 'proto'> }); setUrl(t.url); setPort('');
    }
    setProxy(t.proxy ?? ''); setMethod(t.method ?? 'GET');
    setHeaders(rowsOf(t.headers)); setBody(t.body ?? ''); setInsecure(!!t.insecure); setTls(!!t.tls);
    setShowHeaders(!!t.headers?.length); setShowBody(!!t.body);
  };

  const runOne = async (t: Test, where: ConnFrom = from) => {
    if (!target) return { error: 'No pod.' };
    const k = keyOf(t);
    setVerdicts(v => ({ ...v, [k]: 'busy' }));
    const r = await testConn(target, t, 10, where, runner?.runner === 'shell' || runner?.runner === 'java' || runner?.runner === 'python' ? runner.label : undefined);
    setVerdicts(v => ({ ...v, [k]: verdictOf(r) }));
    setResults(m => ({ ...m, [k]: { ...r, at: Date.now(), where } }));
    return r;
  };

  const go = async (t: Test, where: ConnFrom = from) => {
    if (!t.url.trim() || busy || !target) return;
    const test: Test = { ...t, url: t.url.trim(), proxy: t.proxy?.trim() };
    /* A JSON body nobody labelled: label it, as every HTTP client would. */
    if ((test.kind ?? 'http') === 'http' && test.body?.trim() && !test.headers?.some(h => h.key.toLowerCase() === 'content-type')) {
      try { JSON.parse(test.body); test.headers = [...(test.headers ?? []), { key: 'Content-Type', value: 'application/json' }]; } catch { /* sent as written */ }
    }
    load(test);
    setBusy(true); setShown(undefined);
    const r = await runOne(test, where);
    setBusy(false);
    setShown({ test, ...r, at: Date.now() });
    if (r.result) rememberConn(test);
  };

  const all: { test: Test; label: string; why: string }[] = useMemo(() => [
    ...targets.env.map(h => ({ test: testFor(h), label: h.address, why: h.from })),
    ...targets.services.map(h => ({ test: testFor(h), label: h.address, why: h.from })),
    ...recent.map(t => ({ test: t, label: t.url.replace(/^https?:\/\//, ''), why: t.kind === 'http' || !t.kind ? `${t.method ?? 'GET'}${t.proxy ? ' · via proxy' : ''}` : tagOf(t) })),
  ], [targets, recent]);

  const checkAll = async () => {
    if (checkingAll || busy) return;
    setCheckingAll(true);
    const seen = new Set<string>();
    for (const a of all) {
      const k = keyOf(a.test);
      if (seen.has(k)) continue;
      seen.add(k);
      await runOne(a.test);
    }
    setCheckingAll(false);
  };

  /** A target clicked: its last result from where it is set to run now, else run it. */
  const open = (t: Test) => {
    const had = results[keyOf(t)];
    if (had && had.where === from && !busy) { load(t); setShown({ test: t, ...had }); return; }
    void go(t);
  };

  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void go(current()); };
  const headerCount = headers.filter(h => h.enabled && h.key.trim()).length;
  const https = /^https:/i.test(url.trim());
  const canRun = !!url.trim() && !busy && !!target;
  const look = lookOf(pick);

  if (!target) return null;

  return (
    <div className="h-full min-h-0 grid" style={{ gridTemplateColumns: 'minmax(250px, 310px) minmax(0, 1fr) minmax(320px, 470px)' }}>
      {/* ── Targets ── */}
      <aside aria-label="Targets" className="min-h-0 overflow-y-auto flex flex-col" style={{ gap: 16, padding: 14, borderRight: `1px solid ${BORDER}` }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Targets</Eyebrow>
          <button type="button" disabled={!all.length || checkingAll || busy} onClick={() => void checkAll()}
                  className="cursor-pointer disabled:opacity-50 disabled:cursor-default"
                  style={{ fontSize: 12, fontWeight: 600, color: ACCENT, background: 'transparent', border: 0, padding: 0 }}>
            {checkingAll ? 'Checking…' : `Check all ${new Set(all.map(a => keyOf(a.test))).size}`}
          </button>
        </div>
        <TargetGroup title="Found in this pod's environment" loading={targets.loading} error={targets.envError}
                     empty="No addresses in its env. Values from Secrets and ConfigMaps are not read."
                     items={targets.env.map(h => ({ test: testFor(h), label: h.address, why: h.from }))}
                     verdicts={verdicts} active={shown ? keyOf(shown.test) : ''} onOpen={open} />
        <TargetGroup title={`Services in ${target.namespace}`} loading={targets.loading} error={targets.servicesError}
                     empty="No Services here."
                     items={targets.services.map(h => ({ test: testFor(h), label: h.address, why: h.from }))}
                     verdicts={verdicts} active={shown ? keyOf(shown.test) : ''} onOpen={open} />
        {recent.length > 0 && (
          <TargetGroup title="Tested before"
                       items={recent.map(t => ({ test: t, label: t.url.replace(/^https?:\/\//, ''), why: t.kind === 'http' || !t.kind ? `${t.method ?? 'GET'}${t.proxy ? ' · via proxy' : ''}` : (t.kind === 'proto' ? CONN_PROTOCOLS.find(p => p.id === t.protocol)?.label ?? '' : tagOf(t)) }))}
                       verdicts={verdicts} active={shown ? keyOf(shown.test) : ''} onOpen={open} onForget={forgetConn} />
        )}
      </aside>

      {/* ── What to test ── */}
      <main className="min-h-0 min-w-0 overflow-y-auto flex flex-col" style={{ gap: 18, padding: '16px 22px' }}>
        <div className="flex flex-col" style={{ gap: 12 }}>
          <Eyebrow>What to test</Eyebrow>
          <div role="radiogroup" aria-label="What to test" className="flex flex-col" style={{ gap: 12 }}>
            {GROUPS.map(g => (
              <div key={g.title} className="flex flex-col" style={{ gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-secondary)' }}>{g.title}</span>
                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                  {g.picks.map(p => {
                    const l = lookOf(p);
                    const on = p.kind === pick.kind && (p.kind !== 'proto' || (pick.kind === 'proto' && p.protocol === pick.protocol));
                    return (
                      <button key={l.label} type="button" role="radio" aria-checked={on} className="dkc-card"
                              style={{ '--c': l.color } as React.CSSProperties}
                              onClick={() => { setPick(p); setShown(undefined); if (p.kind === 'proto') setPort(''); }}>
                        <span className="dkc-tile" aria-hidden><l.Icon size={16} /></span>
                        <span className="flex flex-col min-w-0" style={{ gap: 1 }}>
                          <span style={{ fontSize: 13, fontWeight: 600, color: on ? l.color : 'var(--color-text-primary)' }}>{l.label}</span>
                          <span style={{ fontSize: 10.5, fontFamily: MONO, color: MUTED }}>{l.note}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {pick.kind === 'http' && (
          <>
            <div className="flex flex-wrap" role="radiogroup" aria-label="Method" style={{ gap: 6 }}>
              {CONN_METHODS.map(m => (
                <button key={m} type="button" role="radio" aria-checked={m === method} onClick={() => setMethod(m)}
                        className="dkc-chip" style={{ '--c': methodColor(m) } as React.CSSProperties}>
                  {m}
                </button>
              ))}
            </div>
            <Field text="URL">
              <div className="dkc-bar">
                <span className="dkc-method" style={{ '--c': methodColor(method) } as React.CSSProperties}>{method}</span>
                <input value={url} placeholder="https://api.example.com/health" aria-label="URL" spellCheck={false}
                       onChange={e => setUrl(e.target.value)} onKeyDown={enter} />
              </div>
            </Field>
            <Field text="Proxy" hint="Optional. Empty uses the pod's own HTTP_PROXY / HTTPS_PROXY, if it has one.">
              <div className="dkc-bar">
                <input value={proxy} placeholder="http://proxy.internal:3128" aria-label="Proxy" spellCheck={false}
                       onChange={e => setProxy(e.target.value)} onKeyDown={enter} />
              </div>
            </Field>
            <div className="flex flex-col" style={{ gap: 8 }}>
              <Disclosure open={showHeaders} onToggle={() => setShowHeaders(o => !o)} text="Headers" count={headerCount} hint="Sent with the request">
                <BulkEditAssist suggest="headers">
                  <KeyValueTableView rows={headers} onChange={setHeaders} autocompleteKeys maskSensitive
                                     placeholder={{ key: 'Header', value: 'Value' }} accentColor={ACCENT} size="sm" />
                </BulkEditAssist>
              </Disclosure>
              <Disclosure open={showBody} onToggle={() => setShowBody(o => !o)} text="Body" count={body.trim() ? 1 : 0} hint="JSON goes as application/json">
                <textarea value={body} onChange={e => setBody(e.target.value)} spellCheck={false} rows={6} aria-label="Request body"
                          placeholder={'{\n  "id": 42\n}'}
                          style={{
                            width: '100%', resize: 'vertical', padding: '10px 12px', borderRadius: 9, fontFamily: MONO, fontSize: 12.5,
                            color: 'var(--color-text-primary)', background: 'var(--color-input-bg, transparent)',
                            border: '1px solid var(--color-input-border, var(--color-surface-border))', outline: 'none',
                          }} />
              </Disclosure>
            </div>
            {https && <CheckboxView size="sm" accentColor={ACCENT} checked={insecure} onChange={setInsecure}
                                    label="Skip the TLS certificate check (a self-signed or internal certificate)" />}
          </>
        )}

        {pick.kind === 'tcp' && (
          <>
            <Field text="Host and port" hint="A URL works too: redis://cache:6379.">
              <div className="dkc-bar"><input value={url} placeholder="zp-ui-backend:8080" aria-label="Host and port" spellCheck={false}
                                               onChange={e => setUrl(e.target.value)} onKeyDown={enter} /></div>
            </Field>
            <CheckboxView size="sm" accentColor={ACCENT} checked={tls} onChange={setTls} label="Then shake hands over TLS, and show the certificate" />
            {tls && <CheckboxView size="sm" accentColor={ACCENT} checked={insecure} onChange={setInsecure} label="Skip the certificate check" />}
          </>
        )}

        {pick.kind === 'dns' && (
          <Field text="Host">
            <div className="dkc-bar"><input value={url} placeholder="postgres.com-zp-prod.svc" aria-label="Host" spellCheck={false}
                                             onChange={e => setUrl(e.target.value)} onKeyDown={enter} /></div>
          </Field>
        )}

        {pick.kind === 'proto' && (
          <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 120px', gap: 10 }}>
            <Field text="Host">
              <div className="dkc-bar">
                <span className="dkc-method" style={{ '--c': look.color } as React.CSSProperties}><look.Icon size={14} /></span>
                <input value={url} placeholder={protocol?.id === 'postgres' ? 'postgres' : `${protocol?.id ?? 'db'}.svc`} aria-label="Host" spellCheck={false}
                       onChange={e => setUrl(e.target.value)} onKeyDown={enter} />
              </div>
            </Field>
            <Field text="Port">
              <div className="dkc-bar"><input value={port} placeholder={String(protocol?.port ?? '')} aria-label="Port" inputMode="numeric"
                                               onChange={e => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} onKeyDown={enter} /></div>
            </Field>
          </div>
        )}

        {hint && (
          <div className="flex" style={{ gap: 12, padding: '12px 14px', borderRadius: 10, border: `1px solid color-mix(in srgb, ${look.color} 30%, ${BORDER})`,
            background: `color-mix(in srgb, ${look.color} 6%, transparent)` }}>
            <span className="dkc-tile" aria-hidden style={{ '--c': look.color } as React.CSSProperties}><look.Icon size={15} /></span>
            <span className="flex flex-col" style={{ gap: 3 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>{hint.title}</span>
              <span style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--color-text-secondary)' }}>{hint.text}</span>
            </span>
          </div>
        )}

        <div className="flex flex-col" style={{ gap: 10, padding: '12px 14px', borderRadius: 12, border: `1px solid ${BORDER}`, background: 'var(--color-panel, transparent)' }}>
          <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Run from</span>
            <div className="dkc-seg" role="radiogroup" aria-label="Run from">
              <button type="button" role="radio" aria-checked={from === 'pod'} onClick={() => setFrom('pod')} disabled={runner?.runner === 'none'}
                      title={runner?.missing}>
                <ServerIcon size={12} /> This pod
              </button>
              <button type="button" role="radio" aria-checked={from === 'machine'} onClick={() => setFrom('machine')}>
                <PortForwardIcon size={12} /> My machine, through a port-forward
              </button>
            </div>
            {containers.length > 1 && from === 'pod' && (
              <div role="radiogroup" aria-label="Container" className="dkc-seg">
                {containers.map(c => (
                  <button key={c.name} type="button" role="radio" aria-checked={c.name === container} onClick={() => setLogContainer(c.name)}
                          style={{ fontFamily: MONO, fontSize: 11 }}>{c.name}</button>
                ))}
              </div>
            )}
            <span className="flex-1" />
            <button type="button" className="dkc-run" disabled={!canRun} onClick={() => void go(current())}>
              <PlayIcon size={14} />
              {busy ? 'Testing…' : 'Run'}
            </button>
          </div>
          <span style={{ fontSize: 11.5, lineHeight: 1.55, color: MUTED }}>
            {from === 'pod'
              ? <>From inside <span style={{ fontFamily: MONO, color: 'var(--color-text-secondary)' }}>{target.pod}</span>, {runnerLine(runner)}. It goes the way the app goes: the pod's DNS, its network policies, its proxy.</>
              : <>From this machine through <span style={{ fontFamily: MONO }}>kubectl port-forward</span> to the Service or the pod. It proves the server answers; it skips the pod's DNS, network policies and proxy.{runner?.runner === 'none' && runner.missing ? ` ${runner.missing}` : ''}</>}
          </span>
        </div>
      </main>

      {/* ── Result ── */}
      <section aria-label="Result" className="min-h-0 overflow-y-auto flex flex-col" style={{ gap: 14, padding: 16, borderLeft: `1px solid ${BORDER}`, background: 'var(--color-panel, transparent)' }}>
        <div className="flex items-center">
          <Eyebrow>Result</Eyebrow>
          <span className="flex-1" />
          {shown && !busy && (
            <IconButtonView size="sm" icon={<RefreshIcon size={IconSize.action} />} tooltip="Run it again" aria-label="Run it again"
                            onClick={() => void go(shown.test)} />
          )}
        </div>
        {busy && (
          <div className="flex items-center" style={{ gap: 10, fontSize: 12.5, color: MUTED }}>
            <span className="dkc-dot" data-state="busy" style={{ '--c': ACCENT } as React.CSSProperties} />
            {from === 'pod' ? 'Testing from inside the pod…' : 'Opening a port-forward and testing…'}
          </div>
        )}
        {!busy && !shown && (
          <span style={{ fontSize: 12.5, lineHeight: 1.55, color: MUTED }}>
            Pick a target on the left, or fill in what to test and Run. Each step shows on its own: the name, the
            connection, TLS, and what the server said.
          </span>
        )}
        {!busy && shown?.error && (
          <div role="alert" className="flex flex-col" style={{ gap: 10, padding: '12px 14px', borderRadius: 10, fontSize: 12.5, lineHeight: 1.5, color: 'var(--color-text-primary)',
            background: `color-mix(in srgb, ${BAD} 9%, transparent)`, border: `1px solid color-mix(in srgb, ${BAD} 35%, transparent)` }}>
            <span className="flex" style={{ gap: 10 }}>
              <span className="dkc-tile" aria-hidden style={{ '--c': BAD } as React.CSSProperties}><CloseCircleIcon size={15} /></span>
              <span>{shown.error}</span>
            </span>
            {shown.canForward && from === 'pod' && (
              <button type="button" className="dkc-disclosure" style={{ justifyContent: 'center' }}
                      onClick={() => { setFrom('machine'); void go(shown.test, 'machine'); }}>
                <PortForwardIcon size={13} /> Run it from my machine, through a port-forward
              </button>
            )}
          </div>
        )}
        {!busy && shown?.result && <ConnSteps result={shown.result} test={shown.test} />}
      </section>
    </div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.09em', textTransform: 'uppercase', color: MUTED }}>{children}</span>;
}

function Field({ text, hint, children }: { text: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col" style={{ gap: 5 }}>
      <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--color-text-secondary)' }}>{text}</span>
      {children}
      {hint && <span style={{ fontSize: 11, color: MUTED }}>{hint}</span>}
    </label>
  );
}

function Disclosure({ open, onToggle, text, count, hint, children }: { open: boolean; onToggle: () => void; text: string; count: number; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="dkc-disclosure">
        {text}
        {count > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999, color: ACCENT, background: `color-mix(in srgb, ${ACCENT} 15%, transparent)` }}>{count}</span>}
        <span className="flex-1" />
        {hint && <span style={{ fontSize: 11, color: MUTED }}>{hint}</span>}
        <ChevronRightIcon size={12} style={{ color: MUTED, transition: 'transform 120ms', transform: open ? 'rotate(90deg)' : undefined }} />
      </button>
      {open && children}
    </div>
  );
}

function TargetGroup({ title, items, verdicts, active, onOpen, onForget, loading, error, empty }: {
  title: string;
  items: { test: Test; label: string; why: string }[];
  verdicts: Record<string, Verdict>;
  active: string;
  onOpen: (t: Test) => void;
  onForget?: (t: Test) => void;
  loading?: boolean;
  error?: string;
  empty?: string;
}) {
  return (
    <div className="flex flex-col" style={{ gap: 2 }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 4 }}>{title}</span>
      {loading && <span style={{ fontSize: 11.5, color: MUTED }}>Reading the pod spec…</span>}
      {!loading && error && <span style={{ fontSize: 11.5, color: WARN }}>{error}</span>}
      {!loading && !error && !items.length && empty && <span style={{ fontSize: 11.5, color: MUTED, lineHeight: 1.5 }}>{empty}</span>}
      {items.map(it => {
        const k = keyOf(it.test);
        const v = verdicts[k];
        const l = testLook(it.test);
        const m = it.test.kind === 'http' || !it.test.kind ? it.test.method ?? 'GET' : undefined;
        return (
          <div key={k} className="dkc-target" data-on={k === active}>
            <span className="dkc-dot" data-state={v ?? 'idle'} aria-hidden style={{ '--c': v ? DOT[v] : MUTED } as React.CSSProperties} />
            <button type="button" onClick={() => onOpen(it.test)} title={`Test ${it.label}`}
                    className="flex-1 min-w-0 flex flex-col cursor-pointer text-left" style={{ gap: 2, background: 'transparent', border: 0, padding: 0 }}>
              <span className="truncate" style={{ fontFamily: MONO, fontSize: 12, color: 'var(--color-text-primary)' }}>{it.label}</span>
              <span className="truncate" style={{ fontSize: 11, color: MUTED }}>{it.why}</span>
            </button>
            {m && <span className="dkc-badge" style={{ '--c': methodColor(m) } as React.CSSProperties}>{m}</span>}
            <span className="dkc-badge" style={{ '--c': l.color } as React.CSSProperties}>{tagOf(it.test)}</span>
            {onForget && (
              <IconButtonView size="xs" icon={<CloseIcon size={IconSize.inline} />} tooltip="Forget" aria-label={`Forget ${it.label}`}
                              onClick={() => onForget(it.test)} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The response's language for the editor, from its Content-Type, else from how it starts. */
export function languageOf(contentType: string | undefined, text: string): EditorLanguage {
  const ct = (contentType ?? '').toLowerCase();
  if (/json/.test(ct)) return 'json';
  if (/html/.test(ct)) return 'html';
  if (/xml/.test(ct)) return 'xml';
  if (/javascript|ecmascript/.test(ct)) return 'javascript';
  if (/css/.test(ct)) return 'css';
  if (/yaml|yml/.test(ct)) return 'yaml';
  const t = text.trimStart();
  if (!ct) {
    if (t.startsWith('{') || t.startsWith('[')) return 'json';
    if (/^<!doctype html|^<html/i.test(t)) return 'html';
    if (t.startsWith('<')) return 'xml';
  }
  return 'plaintext';
}

const statusColor = (s: number) => (s >= 500 ? BAD : s >= 400 ? WARN : s >= 300 ? INFO : OK);

/** The steps the test took, each with its time; the first that failed says why, and the rest were never tried. */
export function ConnSteps({ result, test }: { result: ConnResult; test?: Test }) {
  const kind = result.kind ?? 'http';
  const viaProxy = !!result.proxy;
  const tls = result.tls;
  const rows: { name: string; step: ConnStep; detail?: string }[] = [
    { name: viaProxy ? 'DNS · proxy' : 'DNS', step: result.dns,
      detail: result.dns.ok
        ? (result.dns.addresses?.length
          ? `${result.dns.host} → ${result.dns.addresses.join(', ')}${result.dns.canonical ? ` (${result.dns.canonical})` : ''}`
          : `${result.dns.host ?? ''}${result.dns.note ? ` · ${result.dns.note}` : ''}`)
        : result.dns.host },
  ];
  if (kind !== 'dns') rows.push({ name: viaProxy ? 'TCP · proxy' : 'TCP', step: result.tcp, detail: result.tcp.to });
  if ((kind === 'tcp' || kind === 'proto') && tls) {
    rows.push({ name: 'TLS', step: tls,
      detail: tls.ok
        ? [tls.version, tls.cipher, tls.subject, tls.notAfter ? `until ${tls.notAfter}` : '', tls.verified ? '' : 'certificate not checked'].filter(Boolean).join(' · ')
        : undefined });
  }
  if (kind === 'http') {
    rows.push({ name: 'HTTP', step: result.http,
      detail: result.http.ok ? `${result.http.status} ${result.http.reason ?? ''}${result.http.server ? ` · ${result.http.server}` : ''}${result.http.note ? ` · ${result.http.note}` : ''}` : result.http.note });
  }
  if (kind === 'proto') {
    const p = result.proto ?? { ok: false };
    rows.push({ name: p.label ?? 'Handshake', step: p, detail: p.ok ? p.summary : undefined });
  }
  const failedAt = rows.findIndex(r => !r.step.ok);
  const warn = !!result.proto?.warn || (kind === 'http' && (result.http.status ?? 0) >= 400);

  const headline = (() => {
    if (!result.ok) return `Not reached: failed at ${rows[failedAt]?.name ?? 'the last step'}`;
    if (kind === 'dns') { const n = result.dns.addresses?.length ?? 0; return `Resolved: ${n} address${n === 1 ? '' : 'es'}`; }
    if (kind === 'tcp') return `Port open: ${result.tcp.to}${tls?.ok ? ` · ${tls.version}` : ''}`;
    if (kind === 'proto') return result.proto?.summary ?? 'It answered';
    return `Reached: ${result.method && result.method !== 'GET' ? `${result.method} ` : 'HTTP '}${result.http.status}${(result.http.status ?? 0) >= 400 ? ' (the server answered; the network is fine)' : ''}`;
  })();
  const tone = !result.ok ? BAD : warn ? WARN : OK;
  const VerdictIcon = !result.ok ? CloseCircleIcon : warn ? WarningTriangleIcon : CheckIcon;
  const via = result.from === 'machine' ? `from this machine · port-forward ${result.forward ?? ''}`.trim() : result.via ? `inside the pod · via ${result.via}` : '';

  return (
    <div className="flex flex-col" style={{ gap: 14 }}>
      <div className="flex items-center" style={{ gap: 12, padding: '12px 14px', borderRadius: 12,
        background: `color-mix(in srgb, ${tone} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${tone} 38%, transparent)` }}>
        <span aria-hidden style={{ width: 38, height: 38, borderRadius: 10, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#fff', background: tone, boxShadow: `0 4px 14px color-mix(in srgb, ${tone} 40%, transparent)` }}>
          <VerdictIcon size={19} />
        </span>
        <div className="flex flex-col min-w-0" style={{ gap: 3 }}>
          <span style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--color-text-primary)' }}>{headline}</span>
          <span className="truncate" style={{ fontSize: 11.5, fontFamily: MONO, color: 'var(--color-text-secondary)' }}>
            {result.url}{viaProxy ? ` · through ${result.proxy}${result.proxyFrom === 'env' ? ' (from the pod’s environment)' : ''}` : ''}
          </span>
          {via && <span style={{ fontSize: 11, color: MUTED }}>{via}</span>}
        </div>
      </div>
      <ol className="dkc-timeline">
        {rows.map((r, i) => {
          const skipped = failedAt >= 0 && i > failedAt;
          const c = skipped ? MUTED : r.step.ok ? OK : BAD;
          return (
            <li key={r.name} className="dkc-step" style={{ '--c': c } as React.CSSProperties}>
              <span className="dkc-node" data-skipped={skipped} aria-hidden>
                {skipped ? null : r.step.ok ? <CheckIcon size={12} /> : <CloseIcon size={11} />}
              </span>
              <span className="flex flex-col min-w-0" style={{ gap: 3, paddingTop: 2 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: skipped ? MUTED : 'var(--color-text-primary)' }}>
                  {r.name}{skipped ? ' · skipped' : !r.step.ok ? ' · failed' : ''}
                </span>
                <span style={{ fontFamily: MONO, fontSize: 11.5, lineHeight: 1.5, color: r.step.error ? BAD : 'var(--color-text-secondary)', wordBreak: 'break-word' }}>
                  {r.step.error ?? r.detail ?? ''}
                </span>
              </span>
              {r.step.ms !== undefined ? <span className="dkc-ms">{r.step.ms} ms</span> : <span />}
            </li>
          );
        })}
      </ol>
      {kind === 'proto' && !!result.proto?.facts?.length && (
        <div className="flex flex-col" style={{ gap: 6 }}>
          <Eyebrow>What the server said</Eyebrow>
          <dl className="dkc-facts">
            {result.proto.facts.map(f => (
              <div key={f.label} className="contents">
                <dt style={{ color: MUTED }}>{f.label}</dt>
                <dd className="m-0 dkc-fact">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {kind === 'http' && result.http.ok && <HttpResponse result={result} test={test} />}
    </div>
  );
}

/** The answer itself: status, type, size, headers, and the body in the editor — or, for HTML, as a page. */
function HttpResponse({ result, test }: { result: ConnResult; test?: Test }) {
  const h = result.http;
  const text = h.preview ?? '';
  const lang = languageOf(h.contentType, text);
  const [view, setView] = useState<'body' | 'headers'>('body');
  const [html, setHtml] = useState<'source' | 'preview'>('source');
  const status = h.status ?? 0;
  const c = statusColor(status);
  const openInRest = () => {
    if (!test) return;
    const tabs = useTabsStore.getState();
    tabs.addTab({
      protocol: 'rest', name: test.url.replace(/^https?:\/\//, '').slice(0, 40), url: test.url, method: test.method ?? 'GET',
      headers: [...(test.headers ?? []).map(x => ({ id: crypto.randomUUID(), key: x.key, value: x.value, enabled: true })),
        { id: crypto.randomUUID(), key: '', value: '', enabled: true }],
      ...(test.body ? { bodyMode: 'raw', bodyRaw: test.body } : {}),
    } as never);
  };
  return (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, fontFamily: MONO, padding: '3px 9px', borderRadius: 7, color: c,
          background: `color-mix(in srgb, ${c} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 40%, transparent)` }}>
          {status} {h.reason ?? ''}
        </span>
        {h.contentType && <span className="truncate" style={{ fontSize: 11.5, fontFamily: MONO, color: 'var(--color-text-secondary)', maxWidth: 180 }}>{h.contentType}</span>}
        {h.bytes !== undefined && <span style={{ fontSize: 11.5, color: MUTED }}>{h.bytes >= 4096 ? 'first 4 KB' : `${h.bytes} B`}</span>}
        <span className="flex-1" />
        <CopyButtonView text={text} size="xs" />
        {test && (
          <IconButtonView size="xs" icon={<ExternalLinkIcon size={12} />} tooltip="Open in a REST tab" aria-label="Open in a REST tab" onClick={openInRest} />
        )}
      </div>
      <div className="flex items-center" style={{ gap: 8 }}>
        <div className="dkc-seg" role="radiogroup" aria-label="Response part">
          <button type="button" role="radio" aria-checked={view === 'body'} onClick={() => setView('body')}>Body</button>
          <button type="button" role="radio" aria-checked={view === 'headers'} onClick={() => setView('headers')}>Headers {h.headers?.length ?? 0}</button>
        </div>
        {view === 'body' && lang === 'html' && (
          <div className="dkc-seg" role="radiogroup" aria-label="HTML view">
            <button type="button" role="radio" aria-checked={html === 'source'} onClick={() => setHtml('source')}>Source</button>
            <button type="button" role="radio" aria-checked={html === 'preview'} onClick={() => setHtml('preview')}>Preview</button>
          </div>
        )}
      </div>
      {view === 'headers' ? (
        h.headers?.length ? (
          <dl className="dkc-facts" style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${BORDER}` }}>
            {h.headers.map((x, i) => (
              <div key={`${x.key}-${i}`} className="contents">
                <dt style={{ color: 'var(--color-text-secondary)', fontFamily: MONO, fontSize: 11.5 }}>{x.key}</dt>
                <dd className="m-0" style={{ fontFamily: MONO, fontSize: 11.5, color: 'var(--color-text-primary)', wordBreak: 'break-all' }}>{x.value}</dd>
              </div>
            ))}
          </dl>
        ) : <span style={{ fontSize: 12, color: MUTED }}>This runner did not report the headers.</span>
      ) : !text ? (
        <span style={{ fontSize: 12, color: MUTED }}>{result.method === 'HEAD' ? 'A HEAD request has no body.' : '(empty body)'}</span>
      ) : (
        // One panel for Source and Preview, so the height dragged to stays when switching.
        <ResizablePanelView defaultHeight={320} minHeight={120} maxHeight={1600} borderRadius={10}>
          {lang === 'html' && html === 'preview' ? (
            <iframe title="Response preview" sandbox="" srcDoc={text}
                    style={{ width: '100%', height: '100%', border: 0, display: 'block', background: '#fff' }} />
          ) : (
            <EditorView value={text} language={lang} readOnly height="100%" wordWrap />
          )}
        </ResizablePanelView>
      )}
    </div>
  );
}
