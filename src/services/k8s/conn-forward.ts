/**
 * The connectivity test from this machine, through `kubectl port-forward`.
 *
 * For a container with nothing that can open a socket (distroless, scratch),
 * or when somebody asks for it: forward the Service (or the pod itself) to a
 * free local port and run the same steps from Node. It proves the server is
 * up and speaking; it does not prove the pod can reach it — the pod's DNS,
 * its network policies and its proxy are all skipped — and the result says so.
 *
 * Only a Service in the pod's namespace, or the pod itself, can be forwarded:
 * a database outside the cluster has no Kubernetes object to forward to.
 */
import * as net from 'net';
import * as tls from 'tls';
import * as http from 'http';
import * as https from 'https';
import type { ChildProcess } from 'child_process';
import { forwardArgs, parseForwardLine } from './port-forward';
import { frameLength, type ProtoStep } from './conn-protocols';
import { parseHostPort, interpretConn, type ConnRequest, type ConnResult } from './pod-conn';

export interface ServicePorts { name: string; ports: number[] }

export type ForwardTarget = { kind: 'svc' | 'pod'; name: string; port: number } | { error: string };

/**
 * What to forward for a host:port seen from inside `pod` in `namespace`: a
 * Service there by any of its names, or the pod itself (localhost, its own
 * name). Anything else is outside what a port-forward can reach.
 */
export function forwardTargetFor(host: string, port: number, namespace: string, pod: string, services: ServicePorts[]): ForwardTarget {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === pod) return { kind: 'pod', name: pod, port };
  const parts = h.split('.');
  const name = parts[0];
  const rest = parts.slice(1).join('.');
  const inNs = rest === '' || rest === namespace || rest === `${namespace}.svc` || rest === `${namespace}.svc.cluster.local`;
  const svc = services.find(s => s.name === name);
  if (inNs && svc) {
    if (!svc.ports.includes(port)) return { error: `The Service ${name} has no port ${port} (it has ${svc.ports.join(', ') || 'none'}).` };
    return { kind: 'svc', name, port };
  }
  if (inNs && rest === '' && !svc && !/^[\d.]+$/.test(h)) return { error: `There is no Service called ${name} in ${namespace} to forward to.` };
  return { error: `${host} is not a Service in ${namespace} or this pod, so there is nothing to port-forward to. This needs a runner inside the container.` };
}

export function servicePortsFrom(items: { metadata?: { name?: unknown }; spec?: { ports?: { port?: unknown }[] } }[]): ServicePorts[] {
  return items.map(s => ({
    name: String(s.metadata?.name ?? ''),
    ports: (s.spec?.ports ?? []).map(p => Number(p.port)).filter(p => Number.isInteger(p) && p > 0),
  })).filter(s => s.name);
}

/** Start the forward and wait for kubectl to name the local port. */
async function openForward(spawn: (args: string[]) => Promise<ChildProcess>, context: string, namespace: string, target: { kind: 'svc' | 'pod'; name: string; port: number }, timeoutMs: number):
  Promise<{ child: ChildProcess; local: number } | { error: string; child?: ChildProcess }> {
  const args = forwardArgs({ context, namespace, pod: target.kind === 'pod' ? target.name : '', ...(target.kind === 'svc' ? { service: target.name } : {}), ports: [{ local: 0, remote: target.port }] });
  const child = await spawn(args);
  return new Promise(resolve => {
    let said = '';
    const finish = (r: { child: ChildProcess; local: number } | { error: string; child?: ChildProcess }) => { clearTimeout(timer); resolve(r); };
    const onLine = (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (!line.trim()) continue;
        said = line.trim();
        const l = parseForwardLine(line);
        if (l.kind === 'bound') { finish({ child, local: l.local }); return; }
        if (l.kind === 'forbidden' || l.kind === 'notRunning' || l.kind === 'portTaken') { finish({ error: l.text, child }); return; }
      }
    };
    child.stdout?.on('data', onLine);
    child.stderr?.on('data', onLine);
    child.on('exit', () => finish({ error: said || 'kubectl port-forward stopped before it was ready.' }));
    child.on('error', e => finish({ error: e.message }));
    const timer = setTimeout(() => finish({ error: 'kubectl port-forward did not get ready in time.', child }), timeoutMs);
  });
}

const ms = (t0: number) => Date.now() - t0;

function connectTcp(port: number, timeoutMs: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host: '127.0.0.1', port });
    const timer = setTimeout(() => { s.destroy(); reject(new Error('timed out')); }, timeoutMs);
    s.once('connect', () => { clearTimeout(timer); resolve(s); });
    s.once('error', e => { clearTimeout(timer); reject(e); });
  });
}

function startTls(socket: net.Socket, servername: string, insecure: boolean, timeoutMs: number): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ socket, servername: net.isIP(servername) ? undefined : servername, rejectUnauthorized: !insecure });
    const timer = setTimeout(() => { s.destroy(); reject(new Error('the TLS handshake timed out')); }, timeoutMs);
    s.once('secureConnect', () => { clearTimeout(timer); resolve(s); });
    s.once('error', e => { clearTimeout(timer); reject(e); });
  });
}

function tlsFacts(s: tls.TLSSocket, insecure: boolean, t0: number): NonNullable<ConnResult['tls']> {
  const c = s.getPeerCertificate();
  const dn = (o: Record<string, unknown> | undefined) => (o ? Object.entries(o).map(([k, v]) => `${k}=${String(v)}`).join(', ') : undefined);
  return {
    ok: true, ms: ms(t0), verified: !insecure, version: s.getProtocol() ?? undefined, cipher: s.getCipher()?.name,
    ...(c && Object.keys(c).length ? { subject: dn(c.subject as unknown as Record<string, unknown>), issuer: dn(c.issuer as unknown as Record<string, unknown>), notAfter: c.valid_to } : {}),
  };
}

/** Read exactly one frame of `frame`, the way the pod's check would. */
function readFrame(s: net.Socket, frame: ProtoStep['frame'], buffered: { b: Buffer }, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tryCut = () => {
      const n = frameLength(buffered.b, frame);
      if (n === undefined) return false;
      const out = buffered.b.subarray(0, n);
      buffered.b = buffered.b.subarray(n);
      done(); resolve(out); return true;
    };
    const onData = (d: Buffer) => { buffered.b = Buffer.concat([buffered.b, d]); tryCut(); };
    const onEnd = () => { done(); buffered.b.length ? resolve(buffered.b) : reject(new Error('the server closed the connection')); };
    const onErr = (e: Error) => { done(); reject(e); };
    const timer = setTimeout(() => { done(); buffered.b.length ? resolve(buffered.b) : reject(new Error('no answer in time')); }, timeoutMs);
    const done = () => { clearTimeout(timer); s.off('data', onData); s.off('end', onEnd); s.off('error', onErr); };
    s.on('data', onData); s.once('end', onEnd); s.once('error', onErr);
    tryCut();
  });
}

async function exchange(local: number, host: string, req: ConnRequest, out: ConnResult): Promise<void> {
  const T = req.timeoutSeconds * 1000;
  let s: net.Socket;
  let t0 = Date.now();
  try { s = await connectTcp(local, T); out.tcp = { ...out.tcp, ok: true, ms: ms(t0) }; } catch (e) { out.tcp = { ...out.tcp, ok: false, ms: ms(t0), error: (e as Error).message }; return; }
  if (req.kind === 'tcp') {
    if (req.tls) {
      t0 = Date.now();
      try { const x = await startTls(s, host, !!req.insecure, T); out.tls = tlsFacts(x, !!req.insecure, t0); x.destroy(); }
      catch (e) { out.tls = { ok: false, ms: ms(t0), error: (e as Error).message }; s.destroy(); }
    } else s.destroy();
    return;
  }
  const replies: string[] = [];
  out.proto = { ok: false, replies };
  t0 = Date.now();
  const buffered = { b: Buffer.alloc(0) };
  try {
    for (const st of req.steps ?? []) {
      if (st.send) s.write(Buffer.from(st.send, 'hex'));
      const got = await readFrame(s, st.frame, buffered, T);
      replies.push(got.toString('hex'));
      if (st.tlsIf && got[0] === Buffer.from(st.tlsIf, 'hex')[0]) {
        const at = Date.now();
        try { const x = await startTls(s, host, true, T); out.tls = { ...tlsFacts(x, true, at), verified: false }; s = x; }
        catch (e) { out.tls = { ok: false, ms: ms(at), error: (e as Error).message }; out.proto = { ok: false, replies, ms: ms(t0), error: 'the TLS handshake failed' }; return; }
      }
    }
    out.proto = { ok: true, replies, ms: ms(t0) };
  } catch (e) {
    out.proto = { ok: false, replies, ms: ms(t0), error: (e as Error).message };
  } finally { s.destroy(); }
}

function httpThrough(local: number, req: ConnRequest, out: ConnResult): Promise<void> {
  const u = new URL(req.url);
  const secure = u.protocol === 'https:';
  const T = req.timeoutSeconds * 1000;
  const t0 = Date.now();
  return new Promise(resolve => {
    const headers: Record<string, string> = { 'User-Agent': 'daakia-dk8s-conncheck', Host: u.host };
    for (const h of req.headers ?? []) headers[h.key] = h.value;
    const body = req.body ? Buffer.from(req.body, 'utf8') : undefined;
    if (body) headers['Content-Length'] = String(body.length);
    const opts: https.RequestOptions = {
      host: '127.0.0.1', port: local, method: req.method ?? 'GET', path: `${u.pathname}${u.search}`, headers, timeout: T,
      ...(secure ? { servername: net.isIP(u.hostname) ? undefined : u.hostname, rejectUnauthorized: !req.insecure } : {}),
    };
    const r = (secure ? https : http).request(opts, res => {
      out.tcp = { ...out.tcp, ok: true };
      const chunks: Buffer[] = []; let size = 0;
      res.on('data', (c: Buffer) => { if (size <= 4096) { chunks.push(c); size += c.length; } });
      res.on('end', () => {
        const all = Buffer.concat(chunks);
        out.http = {
          ok: true, ms: ms(t0), status: res.statusCode, reason: res.statusMessage,
          ...(res.headers.server ? { server: String(res.headers.server) } : {}),
          ...(res.headers['content-type'] ? { contentType: String(res.headers['content-type']) } : {}),
          headers: Object.entries(res.headers).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map(x => ({ key: k, value: String(x) }))).slice(0, 80),
          ...(req.method === 'HEAD' ? {} : { bytes: Math.min(all.length, 4096), preview: all.subarray(0, 4096).toString('utf8') + (all.length > 4096 ? '\n...' : '') }),
        };
        resolve();
      });
      res.on('error', e => { out.http = { ok: false, ms: ms(t0), error: e.message }; resolve(); });
    });
    r.on('timeout', () => r.destroy(new Error('timed out waiting for an answer')));
    r.on('error', e => {
      const refused = /ECONNREFUSED|ECONNRESET|socket hang up/.test(e.message) && !out.tcp.ok;
      if (refused) out.tcp = { ...out.tcp, ok: false, error: e.message };
      else { out.tcp = { ...out.tcp, ok: true }; out.http = { ok: false, ms: ms(t0), error: e.message }; }
      resolve();
    });
    if (body) r.write(body);
    r.end();
  });
}

export interface ForwardDeps {
  spawn: (args: string[]) => Promise<ChildProcess>;
  /** The Services in the pod's namespace, by name and port. */
  services: () => Promise<ServicePorts[] | { error: string }>;
}

/** The whole check through a port-forward. The forward is always closed again. */
export async function connThroughForward(t: { context: string; namespace: string; pod: string }, req: ConnRequest, deps: ForwardDeps): Promise<ConnResult | { error: string }> {
  let host: string; let port: number;
  if (req.kind === 'http') {
    const u = new URL(req.url);
    host = u.hostname.replace(/^\[|\]$/g, ''); port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
  } else {
    const hp = parseHostPort(req.url, false);
    if ('error' in hp) return hp;
    if (req.kind === 'dns') return { error: 'A name lookup cannot go through a port-forward: it is the pod’s DNS that would be asked. Run it from the pod.' };
    host = hp.host; port = hp.port ?? 0;
  }
  const services = await deps.services();
  if ('error' in services) return services;
  const target = forwardTargetFor(host, port, t.namespace, t.pod, services);
  if ('error' in target) return target;
  const out: ConnResult = {
    kind: req.kind, url: req.url, ...(req.kind === 'http' ? { method: req.method ?? 'GET' } : {}),
    dns: { ok: true, host, note: 'not looked up: the forward goes straight to the ' + (target.kind === 'svc' ? 'Service' : 'pod') },
    tcp: { ok: false, to: `${target.kind}/${target.name}:${target.port} via 127.0.0.1` }, http: { ok: false }, ok: false,
    ...(req.kind === 'proto' && req.protocol ? { protocol: req.protocol } : {}),
    via: 'port-forward', from: 'machine', forward: `${target.kind}/${target.name} ${target.port}`,
  };
  if (req.kind === 'http' && req.proxy) out.http.note = 'the proxy is not used through a port-forward';
  const opened = await openForward(deps.spawn, t.context, t.namespace, target, 20_000);
  if ('error' in opened) {
    opened.child?.kill();
    out.tcp = { ...out.tcp, ok: false, error: `port-forward: ${opened.error}` };
    return out;
  }
  try {
    out.tcp.to = `127.0.0.1:${opened.local} → ${target.kind}/${target.name}:${target.port}`;
    if (req.kind === 'http') await httpThrough(opened.local, req, out);
    else await exchange(opened.local, host, req, out);
  } finally {
    opened.child.kill();
  }
  out.ok = req.kind === 'tcp' ? out.tcp.ok && (req.tls ? !!out.tls?.ok : true)
    : req.kind === 'proto' ? !!out.proto?.ok : out.http.ok;
  return interpretConn(out);
}
