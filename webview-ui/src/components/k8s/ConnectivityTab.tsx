/**
 * Connectivity — can this pod reach it, and how far does it get?
 *
 * A tab of its own beside Doctor: it used to be a dialog behind the Python
 * tab's ⋯ menu, which is not where anybody looks when the app cannot reach
 * its database. Three columns:
 *
 *  - Targets: what this pod probably talks to, read from its own spec — the
 *    addresses in its environment (by variable NAME; a value can hold a
 *    password) and the Services in its namespace — and the tests run before;
 *  - What to test: an HTTP request, a TCP port, a DNS lookup, or the first
 *    words of a database's or broker's own protocol, never logging in;
 *  - Result: each step on its own, so a failure says where it failed.
 *
 * Everything runs inside the container with its own python (see the host's
 * pod-conn), so the test goes the way the app goes: the pod's DNS, its
 * network policies, its proxy.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ButtonView, IconButtonView, TextInputView, IconSize, CheckboxView, KeyValueTableView, type KeyValueTableRow,
} from '@salilvnair/dui';
import { ChevronRightIcon, CloseIcon, PlayIcon, RefreshIcon } from '../../icons';
import { useK8sStore } from '../../store/k8s-store';
import {
  testConn, rememberConn, forgetConn, useRecentConn, fetchConnTargets, CONN_METHODS, CONN_PROTOCOLS,
  type ConnResult, type ConnTarget, type ConnTest as Test, type ConnStep, type ConnKind, type ConnProtocol,
  type ConnTargetHint, type ConnTargets,
} from '../../store/dk8s-conn-store';
import { BulkEditAssist } from '../shared/controls/BulkEditAssist';
import { ACCENT, ACCENT_SOFT, ACCENT_EDGE, BAD, MUTED, OK, WARN } from './tone';

const MONO = 'ui-monospace, SFMono-Regular, Consolas, monospace';
const RUN = 'var(--color-success)';
const BORDER = 'var(--color-surface-border)';

type Pick = { kind: Exclude<ConnKind, 'proto'> } | { kind: 'proto'; protocol: ConnProtocol };

const PICKS: { pick: Pick; label: string; note: string }[] = [
  { pick: { kind: 'http' }, label: 'HTTP(S)', note: 'any method' },
  { pick: { kind: 'tcp' }, label: 'TCP port', note: 'any port' },
  { pick: { kind: 'dns' }, label: 'DNS', note: 'name only' },
  ...CONN_PROTOCOLS.map(p => ({ pick: { kind: 'proto' as const, protocol: p.id }, label: p.label, note: String(p.port) })),
];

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
  const [shown, setShown] = useState<{ test: Test; result?: ConnResult; error?: string; at: number }>();
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [results, setResults] = useState<Record<string, { result?: ConnResult; error?: string; at: number }>>({});
  const [targets, setTargets] = useState<ConnTargets & { loading?: boolean }>({ env: [], services: [], loading: true });
  const [checkingAll, setCheckingAll] = useState(false);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setTargets({ env: [], services: [], loading: true });
    void fetchConnTargets(target).then(t => { if (live) setTargets(t); });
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

  const runOne = async (t: Test): Promise<{ result?: ConnResult; error?: string }> => {
    if (!target) return { error: 'No pod.' };
    const k = keyOf(t);
    setVerdicts(v => ({ ...v, [k]: 'busy' }));
    const r = await testConn(target, t);
    setVerdicts(v => ({ ...v, [k]: verdictOf(r) }));
    setResults(m => ({ ...m, [k]: { ...r, at: Date.now() } }));
    return r;
  };

  const go = async (t: Test) => {
    if (!t.url.trim() || busy || !target) return;
    const test: Test = { ...t, url: t.url.trim(), proxy: t.proxy?.trim() };
    /* A JSON body nobody labelled: label it, as every HTTP client would. */
    if ((test.kind ?? 'http') === 'http' && test.body?.trim() && !test.headers?.some(h => h.key.toLowerCase() === 'content-type')) {
      try { JSON.parse(test.body); test.headers = [...(test.headers ?? []), { key: 'Content-Type', value: 'application/json' }]; } catch { /* sent as written */ }
    }
    load(test);
    setBusy(true); setShown(undefined);
    const r = await runOne(test);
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

  /** A target clicked: its last result if it has one, else run it. */
  const open = (t: Test) => {
    const had = results[keyOf(t)];
    if (had && !busy) { load(t); setShown({ test: t, ...had }); return; }
    void go(t);
  };

  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void go(current()); };
  const headerCount = headers.filter(h => h.enabled && h.key.trim()).length;
  const https = /^https:/i.test(url.trim());
  const canRun = !!url.trim() && !busy && !!target;

  if (!target) return null;

  return (
    <div className="h-full min-h-0 grid" style={{ gridTemplateColumns: 'minmax(240px, 300px) minmax(0, 1fr) minmax(300px, 440px)' }}>
      {/* ── Targets ── */}
      <aside aria-label="Targets" className="min-h-0 overflow-y-auto flex flex-col" style={{ gap: 14, padding: 14, borderRight: `1px solid ${BORDER}` }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Targets</Eyebrow>
          <button type="button" disabled={!all.length || checkingAll || busy} onClick={() => void checkAll()}
                  className="cursor-pointer border-none bg-transparent p-0 disabled:opacity-50 disabled:cursor-default"
                  style={{ fontSize: 12, color: ACCENT }}>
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
      <main className="min-h-0 min-w-0 overflow-y-auto flex flex-col" style={{ gap: 16, padding: '16px 20px' }}>
        <div className="flex flex-col" style={{ gap: 8 }}>
          <Eyebrow>What to test</Eyebrow>
          <div role="radiogroup" aria-label="What to test" className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 6 }}>
            {PICKS.map(({ pick: p, label, note }) => {
              const on = p.kind === pick.kind && (p.kind !== 'proto' || (pick.kind === 'proto' && p.protocol === pick.protocol));
              return (
                <button key={label} type="button" role="radio" aria-checked={on}
                        onClick={() => { setPick(p); setShown(undefined); if (p.kind === 'proto') setPort(''); }}
                        className="cursor-pointer text-left flex flex-col"
                        style={{
                          gap: 2, padding: '7px 10px', borderRadius: 8,
                          border: `1px solid ${on ? ACCENT_EDGE : BORDER}`, background: on ? ACCENT_SOFT : 'var(--color-panel, transparent)',
                        }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: on ? ACCENT : 'var(--color-text-primary)' }}>{label}</span>
                  <span style={{ fontSize: 10.5, fontFamily: MONO, color: MUTED }}>{note}</span>
                </button>
              );
            })}
          </div>
        </div>

        {pick.kind === 'http' && (
          <>
            <div className="flex flex-wrap" role="radiogroup" aria-label="Method" style={{ gap: 6 }}>
              {CONN_METHODS.map(m => {
                const on = m === method;
                const c = methodColor(m);
                return (
                  <button key={m} type="button" role="radio" aria-checked={on} onClick={() => setMethod(m)} className="cursor-pointer"
                          style={{
                            height: 24, padding: '0 10px', borderRadius: 6, fontFamily: MONO, fontSize: 11, fontWeight: 700,
                            color: on ? c : MUTED, background: on ? `color-mix(in srgb, ${c} 14%, transparent)` : 'transparent',
                            border: `1px solid ${on ? `color-mix(in srgb, ${c} 45%, transparent)` : BORDER}`,
                          }}>
                    {m}
                  </button>
                );
              })}
            </div>
            <Field text="URL">
              <TextInputView size="sm" value={url} placeholder="https://api.example.com/health" aria-label="URL"
                             onChange={e => setUrl((e.target as HTMLInputElement).value)} onKeyDown={enter} accentColor={ACCENT} style={{ width: '100%' }} />
            </Field>
            <Field text="Proxy" hint="Optional. Empty uses the pod's own HTTP_PROXY / HTTPS_PROXY, if it has one.">
              <TextInputView size="sm" value={proxy} placeholder="http://proxy.internal:3128" aria-label="Proxy"
                             onChange={e => setProxy((e.target as HTMLInputElement).value)} onKeyDown={enter} accentColor={ACCENT} style={{ width: '100%' }} />
            </Field>
            <Disclosure open={showHeaders} onToggle={() => setShowHeaders(o => !o)} text="Headers" count={headerCount}>
              <BulkEditAssist suggest="headers">
                <KeyValueTableView rows={headers} onChange={setHeaders} autocompleteKeys maskSensitive
                                   placeholder={{ key: 'Header', value: 'Value' }} accentColor={ACCENT} size="sm" />
              </BulkEditAssist>
            </Disclosure>
            <Disclosure open={showBody} onToggle={() => setShowBody(o => !o)} text="Body" count={body.trim() ? 1 : 0}>
              <textarea value={body} onChange={e => setBody(e.target.value)} spellCheck={false} rows={6} aria-label="Request body"
                        placeholder={'{\n  "id": 42\n}'}
                        style={{
                          width: '100%', resize: 'vertical', padding: '8px 10px', borderRadius: 8, fontFamily: MONO, fontSize: 12,
                          color: 'var(--color-text-primary)', background: 'var(--color-input-bg, transparent)',
                          border: '1px solid var(--color-input-border, var(--color-surface-border))', outline: 'none',
                        }} />
              <span style={{ fontSize: 11, color: MUTED }}>Sent as written. A JSON body with no Content-Type header goes as application/json.</span>
            </Disclosure>
            {https && <CheckboxView size="sm" accentColor={ACCENT} checked={insecure} onChange={setInsecure}
                                    label="Skip the TLS certificate check (a self-signed or internal certificate)" />}
          </>
        )}

        {pick.kind === 'tcp' && (
          <>
            <Field text="Host and port" hint="A URL works too: redis://cache:6379.">
              <TextInputView size="sm" value={url} placeholder="zp-ui-backend:8080" aria-label="Host and port"
                             onChange={e => setUrl((e.target as HTMLInputElement).value)} onKeyDown={enter} accentColor={ACCENT} style={{ width: '100%' }} />
            </Field>
            <CheckboxView size="sm" accentColor={ACCENT} checked={tls} onChange={setTls} label="Then shake hands over TLS, and show the certificate" />
            {tls && <CheckboxView size="sm" accentColor={ACCENT} checked={insecure} onChange={setInsecure} label="Skip the certificate check" />}
          </>
        )}

        {pick.kind === 'dns' && (
          <Field text="Host">
            <TextInputView size="sm" value={url} placeholder="postgres.com-zp-prod.svc" aria-label="Host"
                           onChange={e => setUrl((e.target as HTMLInputElement).value)} onKeyDown={enter} accentColor={ACCENT} style={{ width: '100%' }} />
          </Field>
        )}

        {pick.kind === 'proto' && (
          <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr) 110px', gap: 10 }}>
            <Field text="Host">
              <TextInputView size="sm" value={url} placeholder={protocol?.id === 'postgres' ? 'postgres' : `${protocol?.id ?? 'db'}.svc`} aria-label="Host"
                             onChange={e => setUrl((e.target as HTMLInputElement).value)} onKeyDown={enter} accentColor={ACCENT} style={{ width: '100%' }} />
            </Field>
            <Field text="Port">
              <TextInputView size="sm" value={port} placeholder={String(protocol?.port ?? '')} aria-label="Port"
                             onChange={e => setPort((e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 5))} onKeyDown={enter} accentColor={ACCENT} style={{ width: '100%' }} />
            </Field>
          </div>
        )}

        {hint && (
          <div className="flex flex-col" style={{ gap: 4, padding: '10px 12px', borderRadius: 8, border: `1px solid ${BORDER}`, background: 'var(--color-panel, transparent)' }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>{hint.title}</span>
            <span style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--color-text-secondary)' }}>{hint.text}</span>
          </div>
        )}

        <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
            From inside <span style={{ fontFamily: MONO }}>{target.pod}</span>
          </span>
          {containers.length > 1 && (
            <div role="radiogroup" aria-label="Container" className="flex" style={{ gap: 4 }}>
              {containers.map(c => (
                <button key={c.name} type="button" role="radio" aria-checked={c.name === container} onClick={() => setLogContainer(c.name)}
                        className="cursor-pointer"
                        style={{
                          height: 22, padding: '0 8px', borderRadius: 6, fontSize: 11, fontFamily: MONO,
                          color: c.name === container ? ACCENT : MUTED, background: c.name === container ? ACCENT_SOFT : 'transparent',
                          border: `1px solid ${c.name === container ? ACCENT_EDGE : BORDER}`,
                        }}>{c.name}</button>
              ))}
            </div>
          )}
          <span className="flex-1" />
          <ButtonView size="md" variant="secondary" accentColor={RUN} color={RUN} iconLeft={<PlayIcon size={IconSize.action} />}
                      disabled={!canRun} onClick={() => void go(current())}>
            {busy ? 'Testing…' : 'Run'}
          </ButtonView>
        </div>
        <p className="m-0" style={{ fontSize: 11.5, lineHeight: 1.55, color: MUTED }}>
          The test runs with the container's own python, so it goes the way the app goes: the pod's DNS, its network
          policies, its proxy. A failure here and a pass from your machine points at the cluster, not the server.
        </p>
      </main>

      {/* ── Result ── */}
      <section aria-label="Result" className="min-h-0 overflow-y-auto flex flex-col" style={{ gap: 12, padding: 16, borderLeft: `1px solid ${BORDER}`, background: 'var(--color-panel, transparent)' }}>
        <div className="flex items-center">
          <Eyebrow>Result</Eyebrow>
          <span className="flex-1" />
          {shown && !busy && (
            <IconButtonView size="sm" icon={<RefreshIcon size={IconSize.action} />} tooltip="Run it again" aria-label="Run it again"
                            onClick={() => void go(shown.test)} />
          )}
        </div>
        {busy && <span style={{ fontSize: 12.5, color: MUTED }}>Testing from inside the pod…</span>}
        {!busy && !shown && (
          <span style={{ fontSize: 12.5, lineHeight: 1.55, color: MUTED }}>
            Pick a target on the left, or fill in what to test and Run. Each step shows on its own: the name, the
            connection, TLS, and what the server said.
          </span>
        )}
        {!busy && shown?.error && (
          <div role="alert" style={{ padding: '8px 10px', borderRadius: 8, fontSize: 12, color: BAD,
            background: `color-mix(in srgb, ${BAD} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${BAD} 35%, transparent)` }}>
            {shown.error}
          </div>
        )}
        {!busy && shown?.result && <ConnSteps result={shown.result} />}
      </section>
    </div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: MUTED }}>{children}</span>;
}

function Field({ text, hint, children }: { text: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col" style={{ gap: 4 }}>
      <span style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>{text}</span>
      {children}
      {hint && <span style={{ fontSize: 11, color: MUTED }}>{hint}</span>}
    </label>
  );
}

function Disclosure({ open, onToggle, text, count, children }: { open: boolean; onToggle: () => void; text: string; count: number; children: React.ReactNode }) {
  return (
    <div className="flex flex-col" style={{ gap: 6 }}>
      <button type="button" onClick={onToggle} aria-expanded={open}
              className="inline-flex items-center cursor-pointer border-none bg-transparent p-0 self-start"
              style={{ gap: 6, fontSize: 10.5, letterSpacing: '.08em', textTransform: 'uppercase', color: MUTED }}>
        <ChevronRightIcon size={11} style={{ transition: 'transform 120ms', transform: open ? 'rotate(90deg)' : undefined }} />
        {text}
        {count > 0 && <span style={{ fontSize: 10, letterSpacing: 0, padding: '0 6px', borderRadius: 999, color: ACCENT, background: ACCENT_SOFT }}>{count}</span>}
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
    <div className="flex flex-col" style={{ gap: 3 }}>
      <span style={{ fontSize: 11.5, color: MUTED, marginBottom: 2 }}>{title}</span>
      {loading && <span style={{ fontSize: 11.5, color: MUTED }}>Reading the pod spec…</span>}
      {!loading && error && <span style={{ fontSize: 11.5, color: WARN }}>{error}</span>}
      {!loading && !error && !items.length && empty && <span style={{ fontSize: 11.5, color: MUTED }}>{empty}</span>}
      {items.map(it => {
        const k = keyOf(it.test);
        const v = verdicts[k];
        const on = k === active;
        return (
          <div key={k} className="flex items-center" style={{
            gap: 8, padding: '6px 6px 6px 9px', borderRadius: 8,
            border: `1px solid ${on ? ACCENT_EDGE : 'transparent'}`, background: on ? ACCENT_SOFT : 'transparent',
          }}>
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none',
              background: v ? DOT[v] : 'transparent', border: v ? 'none' : `1.5px solid ${MUTED}`,
              opacity: v === 'busy' ? 0.5 : 1 }} />
            <button type="button" onClick={() => onOpen(it.test)} title={`Test ${it.label}`}
                    className="flex-1 min-w-0 flex flex-col cursor-pointer border-none bg-transparent p-0 text-left" style={{ gap: 1 }}>
              <span className="truncate" style={{ fontFamily: MONO, fontSize: 12, color: 'var(--color-text-primary)' }}>{it.label}</span>
              <span className="truncate" style={{ fontSize: 11, color: MUTED }}>{it.why}</span>
            </button>
            <span style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 4, color: 'var(--color-text-secondary)', background: 'var(--color-surface-hover, rgba(127,127,127,.12))' }}>
              {tagOf(it.test)}
            </span>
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

/** The steps the test took, each with its time; the first that failed says why, and the rest were never tried. */
export function ConnSteps({ result }: { result: ConnResult }) {
  const kind = result.kind ?? 'http';
  const viaProxy = !!result.proxy;
  const tls = result.tls;
  const rows: { name: string; step: ConnStep; detail?: string }[] = [
    { name: viaProxy ? 'DNS · proxy' : 'DNS', step: result.dns,
      detail: result.dns.ok
        ? `${result.dns.host} → ${(result.dns.addresses ?? []).join(', ')}${result.dns.canonical ? ` (${result.dns.canonical})` : ''}`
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
      detail: result.http.ok ? `${result.http.status} ${result.http.reason ?? ''}${result.http.server ? ` · ${result.http.server}` : ''}` : undefined });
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

  return (
    <div className="flex flex-col" style={{ gap: 10 }}>
      <div className="flex items-center" style={{ gap: 10, padding: '10px 12px', borderRadius: 10,
        background: `color-mix(in srgb, ${tone} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${tone} 35%, transparent)` }}>
        <span aria-hidden style={{ width: 10, height: 10, borderRadius: '50%', background: tone, flex: 'none' }} />
        <div className="flex flex-col min-w-0" style={{ gap: 2 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-primary)' }}>{headline}</span>
          <span className="truncate" style={{ fontSize: 11.5, fontFamily: MONO, color: 'var(--color-text-secondary)' }}>
            {result.url}{viaProxy ? ` · through ${result.proxy}${result.proxyFrom === 'env' ? ' (from the pod’s environment)' : ''}` : ''}
          </span>
        </div>
      </div>
      <ol className="m-0 p-0 flex flex-col" style={{ listStyle: 'none' }}>
        {rows.map((r, i) => {
          const skipped = failedAt >= 0 && i > failedAt;
          const c = skipped ? MUTED : r.step.ok ? OK : BAD;
          return (
            <li key={r.name} className="grid" style={{ gridTemplateColumns: '14px minmax(0, 1fr) 56px', gap: 10, padding: '8px 0', borderBottom: `1px solid ${BORDER}` }}>
              <span aria-hidden style={{ width: 9, height: 9, marginTop: 4, borderRadius: '50%', border: `2px solid ${c}`, background: r.step.ok && !skipped ? c : 'transparent' }} />
              <span className="flex flex-col min-w-0" style={{ gap: 2 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: c }}>{r.name}{skipped ? ' · skipped' : !r.step.ok ? ' · failed' : ''}</span>
                <span style={{ fontFamily: MONO, fontSize: 11.5, lineHeight: 1.5, color: r.step.error ? BAD : 'var(--color-text-secondary)', wordBreak: 'break-word' }}>
                  {r.step.error ?? r.detail ?? ''}
                </span>
              </span>
              <span style={{ textAlign: 'right', fontSize: 11.5, color: MUTED, fontVariantNumeric: 'tabular-nums' }}>{r.step.ms !== undefined ? `${r.step.ms} ms` : ''}</span>
            </li>
          );
        })}
      </ol>
      {kind === 'proto' && !!result.proto?.facts?.length && (
        <dl className="m-0 grid" style={{ gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: '4px 12px', fontSize: 12 }}>
          {result.proto.facts.map(f => (
            <div key={f.label} className="contents">
              <dt style={{ color: MUTED }}>{f.label}</dt>
              <dd className="m-0" style={{ fontFamily: MONO, color: 'var(--color-text-primary)', wordBreak: 'break-word' }}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {kind === 'http' && result.http.preview !== undefined && (
        <div className="flex flex-col" style={{ gap: 4 }}>
          <Eyebrow>Response{result.http.contentType ? ` · ${result.http.contentType}` : ''}{result.http.bytes !== undefined ? ` · first ${result.http.bytes} bytes` : ''}</Eyebrow>
          <pre style={{
            margin: 0, maxHeight: 260, overflow: 'auto', padding: '8px 10px', borderRadius: 8, fontFamily: MONO, fontSize: 11.5,
            whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--color-text-primary)',
            background: 'var(--color-bg, transparent)', border: `1px solid ${BORDER}`,
          }}>{result.http.preview || '(empty body)'}</pre>
        </div>
      )}
    </div>
  );
}
