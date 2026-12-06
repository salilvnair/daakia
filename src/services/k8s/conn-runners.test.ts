import { describe, it, expect } from 'vitest';
import {
  parseTools, planRunner, cannotRun, shellRequest, javaRequest, octal, parseDnsTool, parseSClient, parseRunner,
  readHeaders, SHELL_RUNNER, PERL_SOCK, JAVA_RUNNER, shellArgs, javaArgs,
} from './conn-runners';
import { checkConnRequest, type ConnRequest } from './pod-conn';
import { splitReplies, plainSteps, mongoCommand, pgStartup, readPostgres } from './conn-protocols';
import { forwardTargetFor, servicePortsFrom } from './conn-forward';

const tools = (...have: string[]) => parseTools(`${have.map(h => `have ${h}`).join('\n')}\ntmp /tmp\n`);
const req = (raw: Record<string, unknown>) => checkConnRequest({ timeoutSeconds: 5, ...raw } as never) as ConnRequest;
const pod = { context: 'c', namespace: 'ns', pod: 'p' };

describe('which runner a container gets', () => {
  it('a JDK runs the check itself; a JRE alone does not', () => {
    expect(planRunner(tools('java', 'javac')).id).toBe('java');
    expect(planRunner(tools('java', 'jdk.compiler')).id).toBe('java');
    expect(planRunner(tools('java', 'perl')).sock).toBe('perl');
  });
  it('perl, else bash with timeout, else nc; helpers alongside', () => {
    const p = planRunner(tools('perl', 'bash', 'timeout', 'od', 'openssl', 'curl', 'getent'));
    expect(p).toMatchObject({ id: 'shell', sock: 'perl', tls: 'openssl', http: 'curl', dns: 'perl', label: 'perl + openssl + curl' });
    expect(planRunner(tools('bash', 'timeout', 'od', 'getent'))).toMatchObject({ sock: 'bash', dns: 'getent' });
    expect(planRunner(tools('bash', 'od', 'getent')).sock).toBeUndefined(); // no timeout: /dev/tcp could hang forever
    expect(planRunner(tools('nc', 'timeout', 'od', 'wget', 'nslookup'))).toMatchObject({ sock: 'nc', http: 'wget', dns: 'nslookup' });
  });
  it('nothing that can open a socket is no runner, and says what it looked for', () => {
    const p = planRunner(tools('sh'));
    expect(p.id).toBe('none');
    expect(cannotRun(p, req({ kind: 'tcp', url: 'db:5432' }))).toMatch(/looked for python3.*nslookup/);
  });
  it('names the missing tool before anything runs', () => {
    const curlOnly = planRunner(tools('curl', 'od'));
    expect(cannotRun(curlOnly, req({ kind: 'http', url: 'http://x/' }))).toBeUndefined();
    expect(cannotRun(curlOnly, req({ kind: 'proto', url: 'db', protocol: 'postgres' }))).toMatch(/no perl, bash with timeout, or nc/);
    expect(cannotRun(planRunner(tools('bash', 'timeout', 'od')), req({ kind: 'tcp', url: 'x:443', tls: true }))).toMatch(/no openssl/);
    expect(cannotRun(planRunner(tools('nc', 'timeout', 'od', 'wget')), req({ kind: 'http', url: 'http://x/', method: 'PUT' }))).toMatch(/busybox.*PUT/);
  });
});

describe('the request, as lines', () => {
  it('octal escapes and nothing a printf could read as a format', () => {
    expect(octal(Buffer.from('A%\n'))).toBe('\\101\\045\\012');
  });
  it('the shell runner sends PostgreSQL its startup in the clear, without the TLS question', () => {
    const lines = shellRequest(req({ kind: 'proto', url: 'postgres', protocol: 'postgres' })).split('\n');
    expect(lines).toContain('host postgres');
    expect(lines).toContain('port 5432');
    expect(lines.find(l => l.startsWith('send '))).toBe(`send ${octal(pgStartup())}`);
  });
  it('a header value that looks like shell stays data on its own line', () => {
    const s = shellRequest(req({ kind: 'http', url: 'http://api/x', headers: [{ key: 'X-A', value: '$(rm -rf /); `id`' }], body: 'hi' }));
    expect(s).toContain('header X-A: $(rm -rf /); `id`\n');
    expect(s).toContain(`body ${octal(Buffer.from('hi'))}\n`);
  });
  it('java gets every step, hex, with the TLS switch', () => {
    const s = javaRequest(req({ kind: 'proto', url: 'pg:5432', protocol: 'postgres' }));
    expect(s).toMatch(/^step 0000000804d2162f byte 53$/m);
    expect(s).toMatch(/^step [0-9a-f]+ pg -$/m);
  });
  it('the scripts and the request travel apart: scripts as argv, values never in them', () => {
    const args = shellArgs(pod, planRunner(tools('perl', 'curl')));
    expect(args.slice(args.indexOf('--'))).toEqual(['--', 'sh', '-c', SHELL_RUNNER, 'sh', 'sock=perl http=curl dns=perl hex=perl', '/tmp', PERL_SOCK]);
    expect(javaArgs(pod, '/tmp').slice(-2)).toEqual(['/tmp', JAVA_RUNNER]);
    /* Small enough for a Windows command line, which kubectl's argv goes through. */
    expect(SHELL_RUNNER.length + PERL_SOCK.length).toBeLessThan(20_000);
    expect(JAVA_RUNNER.length).toBeLessThan(20_000);
  });
});

describe('what the tools printed', () => {
  it('getent ahosts', () => {
    const out = '10.96.90.143    STREAM postgres.ns.svc.cluster.local\n10.96.90.143    DGRAM\n10.96.90.143    RAW\n';
    expect(parseDnsTool('getent', 0, out, 'postgres')).toEqual({ ok: true, host: 'postgres', addresses: ['10.96.90.143'], canonical: 'postgres.ns.svc.cluster.local' });
    expect(parseDnsTool('getent', 2, '', 'nope')).toMatchObject({ ok: false, error: 'could not resolve nope' });
  });
  it("busybox nslookup, answered and not", () => {
    const ok = 'Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\nName:\tzz-redis.zz.svc.cluster.local\nAddress: 10.96.60.89\n';
    expect(parseDnsTool('nslookup', 0, ok, 'zz-redis')).toMatchObject({ ok: true, addresses: ['10.96.60.89'], canonical: 'zz-redis.zz.svc.cluster.local' });
    const no = "Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\n** server can't find nope.cluster.local: NXDOMAIN\n";
    expect(parseDnsTool('nslookup', 1, no, 'nope')).toMatchObject({ ok: false, error: "server can't find nope.cluster.local: NXDOMAIN" });
  });
  it('openssl s_client: a handshake, its certificate, and a failed verification', () => {
    const out = 'CONNECTED(00000003)\n---\nNew, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384\nSSL-Session:\n    Protocol  : TLSv1.3\n    Cipher    : TLS_AES_256_GCM_SHA384\n    Verify return code: 0 (ok)\n';
    const x509 = 'subject=CN = api.example.com\nissuer=C = US, O = Example CA\nnotAfter=Feb  3 12:00:00 2027 GMT\n';
    expect(parseSClient(out, x509, 40, false)).toEqual({ tcpOk: true, tls: {
      ok: true, ms: 40, verified: true, version: 'TLSv1.3', cipher: 'TLS_AES_256_GCM_SHA384',
      subject: 'CN = api.example.com', issuer: 'C = US, O = Example CA', notAfter: 'Feb  3 12:00:00 2027 GMT' } });
    const self = out.replace('0 (ok)', '18 (self-signed certificate)');
    expect(parseSClient(self, '', 40, false).tls).toMatchObject({ ok: false, error: 'certificate verify failed: self-signed certificate' });
    expect(parseSClient(self, '', 40, true).tls).toMatchObject({ ok: true, verified: false });
    expect(parseSClient('connect:errno=111\nConnection refused', '', 3, false)).toMatchObject({ tcpOk: false, tcpError: 'Connection refused' });
  });
  it('a header dump: the last block after redirects', () => {
    const h = readHeaders('HTTP/1.1 301 Moved Permanently\r\nLocation: /b\r\n\r\nHTTP/1.1 200 OK\r\nServer: nginx\r\nContent-Type: text/html\r\n\r\n');
    expect(h).toMatchObject({ status: 200, reason: 'OK', server: 'nginx', contentType: 'text/html' });
  });
});

describe('a runner’s lines, read like python’s answer', () => {
  it('perl to PostgreSQL in the clear: the plain startup still reads as an answer', () => {
    const r = req({ kind: 'proto', url: 'postgres:5432', protocol: 'postgres' });
    const reply = Buffer.from('52000000170000000a534352414d2d5348412d3235360000', 'hex'); // R, SASL, SCRAM-SHA-256
    const out = parseRunner(['via dns perl', 'dns ok -1 10.96.90.143', 'via tcp perl', 'tcp ok -1 postgres:5432', `rawreply ${reply.toString('hex')}`, 'proto ok -1'].join('\n'), r, 'shell');
    expect(out).toMatchObject({ ok: true, via: 'perl', dns: { ok: true, addresses: ['10.96.90.143'] }, proto: { ok: true, summary: 'PostgreSQL answered · asks for a SCRAM-SHA-256 password' } });
    expect('error' in out ? undefined : out.dns.ms).toBeUndefined(); // -1: perl could not time it
    expect(JSON.stringify(out)).not.toContain('replies');
  });
  it('java: every step native, the TLS facts kept', () => {
    const r = req({ kind: 'tcp', url: 'google.com:443', tls: true });
    const out = parseRunner(['dns ok 20 64.233.176.102', 'tcp ok 28 google.com:443', 'tls ok 228', 'tlsf version TLSv1.3', 'tlsf cipher TLS_AES_256_GCM_SHA384', 'tlsf verified true', 'tlsf subject CN=*.google.com'].join('\n'), r, 'java');
    expect(out).toMatchObject({ ok: true, via: 'java', tls: { ok: true, version: 'TLSv1.3', verified: true, subject: 'CN=*.google.com' } });
  });
  it('curl: status, timings, headers and the first bytes', () => {
    const r = req({ kind: 'http', url: 'http://wiremock:8080/x' });
    const hex = (s: string) => Buffer.from(s).toString('hex');
    const line = `curlraw 0 ${hex('404 0.001 0.002 0.000 0.030 10.96.100.238 text/plain')}- ${hex('HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\n\r\n')}- ${hex('Request was not matched')}- -`;
    const out = parseRunner(`via http curl\n${line}\n`, r, 'shell');
    expect(out).toMatchObject({ ok: true, via: 'curl', dns: { ok: true, ms: 1, addresses: ['10.96.100.238'] }, tcp: { ok: true, ms: 1 },
      http: { ok: true, status: 404, reason: 'Not Found', contentType: 'text/plain', preview: 'Request was not matched', headers: [{ key: 'Content-Type', value: 'text/plain' }] } });
    const refused = parseRunner(`curlraw 7 ${hex('000 0.001 0.000 0.000 0.002  ')}- - - ${hex('curl: (7) Failed to connect to x port 1: Connection refused')}-`, r, 'shell');
    expect(refused).toMatchObject({ ok: false, dns: { ok: true }, tcp: { ok: false, error: 'Failed to connect to x port 1: Connection refused' } });
    const noName = parseRunner(`curlraw 6 ${hex('000 0 0 0 0  ')}- - - ${hex('curl: (6) Could not resolve host: nope')}-`, r, 'shell');
    expect(noName).toMatchObject({ ok: false, dns: { ok: false, error: 'Could not resolve host: nope' } });
  });
  it('a fatal line is the answer', () => {
    expect(parseRunner('fatal could not write to /tmp', req({ kind: 'dns', url: 'x' }), 'java')).toEqual({ error: 'could not write to /tmp' });
  });
});

describe('a pipelined answer, cut back into steps', () => {
  it('MongoDB hello and buildInfo, read as two replies', () => {
    const a = mongoCommand({ ok: 1 }); const b = mongoCommand({ ok: 1, version: 'x' });
    expect(splitReplies(plainSteps('mongodb'), Buffer.concat([a, b]))).toEqual([a.toString('hex'), b.toString('hex')]);
  });
  it('PostgreSQL in the clear has one step, and reads as asked nothing about TLS', () => {
    expect(plainSteps('postgres')).toHaveLength(1);
    expect(readPostgres([Buffer.from('520000000800000003', 'hex')]).facts[0]).toEqual({ label: 'TLS', value: 'not asked (this runner speaks in the clear)' });
  });
});

describe('what a port-forward can reach', () => {
  const svcs = servicePortsFrom([{ metadata: { name: 'postgres' }, spec: { ports: [{ port: 5432 }] } }, { metadata: { name: 'wiremock' }, spec: { ports: [{ port: 8080 }] } }]);
  it('a Service in the namespace, by any of its names', () => {
    for (const h of ['postgres', 'postgres.ns', 'postgres.ns.svc', 'postgres.ns.svc.cluster.local']) {
      expect(forwardTargetFor(h, 5432, 'ns', 'p', svcs)).toEqual({ kind: 'svc', name: 'postgres', port: 5432 });
    }
  });
  it('the pod itself, as localhost', () => {
    expect(forwardTargetFor('localhost', 8080, 'ns', 'p', svcs)).toEqual({ kind: 'pod', name: 'p', port: 8080 });
  });
  it('not a port the Service has, another namespace, or outside the cluster', () => {
    expect(forwardTargetFor('postgres', 5433, 'ns', 'p', svcs)).toMatchObject({ error: expect.stringMatching(/no port 5433/) });
    expect(forwardTargetFor('postgres.other', 5432, 'ns', 'p', svcs)).toMatchObject({ error: expect.stringMatching(/not a Service in ns/) });
    expect(forwardTargetFor('api.example.com', 443, 'ns', 'p', svcs)).toMatchObject({ error: expect.stringMatching(/nothing to port-forward to/) });
  });
});
