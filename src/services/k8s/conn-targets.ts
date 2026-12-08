/**
 * What this pod talks to, worked out from its own spec — so the first test
 * is a click, not a hunt through YAML for the database's host name.
 *
 * Two sources:
 *  - the containers' environment: `SPRING_DATASOURCE_URL`, `DATABASE_URL`,
 *    `REDIS_HOST` with `REDIS_PORT`, `KAFKA_BOOTSTRAP_SERVERS`… whatever looks
 *    like an address;
 *  - the Services in the pod's namespace, one target per port.
 *
 * An environment value is as likely to hold a password as an address —
 * `postgres://app:s3cret@db:5432/app` — so nothing of a value leaves here but
 * the host and port parsed out of it. A target names the VARIABLE it came
 * from, never what was in it. Values set from a Secret or a ConfigMap are not
 * in the spec at all, and are not fetched.
 */
import type { ProtocolId } from './conn-protocols';

export type TargetKind = 'http' | 'tcp' | ProtocolId;

export interface ConnTargetHint {
  /** host:port, or for http(s) the scheme, host and port — never a path, a query or credentials. */
  address: string;
  kind: TargetKind;
  /** Where it was found: the variable's name, or `Service <name>`. */
  from: string;
  source: 'env' | 'service';
}

const BY_PORT: Record<number, TargetKind> = {
  5432: 'postgres', 3306: 'mysql', 1433: 'mssql', 27017: 'mongodb', 6379: 'redis', 9092: 'kafka', 5672: 'amqp',
  80: 'http', 443: 'http', 8080: 'http', 8443: 'http', 3000: 'http', 8000: 'http', 9200: 'http',
};

const BY_SCHEME: Record<string, { kind: TargetKind; port?: number; tls?: boolean }> = {
  postgres: { kind: 'postgres', port: 5432 }, postgresql: { kind: 'postgres', port: 5432 },
  mysql: { kind: 'mysql', port: 3306 }, mariadb: { kind: 'mysql', port: 3306 },
  sqlserver: { kind: 'mssql', port: 1433 },
  mongodb: { kind: 'mongodb', port: 27017 },
  redis: { kind: 'redis', port: 6379 }, rediss: { kind: 'tcp', port: 6380 },
  amqp: { kind: 'amqp', port: 5672 }, amqps: { kind: 'tcp', port: 5671 },
  kafka: { kind: 'kafka', port: 9092 }, plaintext: { kind: 'kafka', port: 9092 }, sasl_plaintext: { kind: 'kafka', port: 9092 },
  http: { kind: 'http', port: 80 }, https: { kind: 'http', port: 443, tls: true },
};

const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const kindOfPort = (port: number): TargetKind => BY_PORT[port] ?? 'tcp';

/** Everything in a value that looks like an address, as host, port and what speaks there. Credentials never survive. */
export function addressesIn(value: string): { host: string; port: number; kind: TargetKind; scheme?: string }[] {
  const out: { host: string; port: number; kind: TargetKind; scheme?: string }[] = [];
  const v = value.trim().replace(/^jdbc:/i, '');
  /* scheme://[user[:pass]@]host[:port][,host[:port]…][/…] — SQL Server's jdbc form ends in ;key=value instead. */
  const url = /^([a-z][a-z0-9+_-]*):\/\/(?:[^@/]*@)?([^/?#;]+)/i.exec(v);
  if (url) {
    const scheme = url[1].toLowerCase().replace(/\+srv$/, '');
    const known = BY_SCHEME[scheme];
    if (!known) return out;
    for (const part of url[2].split(',')) {
      const m = /^\[?([^\]]+?)\]?(?::(\d+))?$/.exec(part.trim());
      if (!m || !HOST.test(m[1])) continue;
      const port = m[2] ? Number(m[2]) : known.port;
      if (!port || port > 65535) continue;
      out.push({ host: m[1], port, kind: known.kind, scheme: known.kind === 'http' ? (known.tls || port === 443 ? 'https' : 'http') : undefined });
    }
    return out;
  }
  /* host:port[,host:port…] — a Kafka bootstrap list, a Redis address. */
  if (/^[A-Za-z0-9.-]+:\d{2,5}(,\s*[A-Za-z0-9.-]+:\d{2,5})*$/.test(v)) {
    for (const part of v.split(',')) {
      const [host, p] = part.trim().split(':');
      const port = Number(p);
      if (HOST.test(host) && port > 0 && port <= 65535 && /[a-z]/i.test(host)) out.push({ host, port, kind: kindOfPort(port) });
    }
  }
  return out;
}

const fmt = (a: { host: string; port: number; kind: TargetKind; scheme?: string }) =>
  a.kind === 'http' ? `${a.scheme ?? (a.port === 443 ? 'https' : 'http')}://${a.host}${a.port === 80 || a.port === 443 ? '' : `:${a.port}`}` : `${a.host}:${a.port}`;

/** A kind from a variable's name, when the value alone does not say: `REDIS_HOST` is Redis whatever its port. */
function kindFromName(name: string, port: number): TargetKind {
  const n = name.toUpperCase();
  if (/POSTGRES|PG_|PSQL/.test(n)) return 'postgres';
  if (/MYSQL|MARIA/.test(n)) return 'mysql';
  if (/MSSQL|SQLSERVER/.test(n)) return 'mssql';
  if (/MONGO/.test(n)) return 'mongodb';
  if (/REDIS/.test(n)) return 'redis';
  if (/KAFKA/.test(n)) return 'kafka';
  if (/RABBIT|AMQP/.test(n)) return 'amqp';
  return kindOfPort(port);
}

interface EnvVar { name?: unknown; value?: unknown }

/** From the containers' `env` lists (literal values only). */
export function targetsFromEnv(containers: { env?: EnvVar[] }[]): ConnTargetHint[] {
  const out: ConnTargetHint[] = [];
  for (const c of containers) {
    const env = (c.env ?? []).filter((e): e is { name: string; value: string } => typeof e.name === 'string' && typeof e.value === 'string');
    const byName = new Map(env.map(e => [e.name, e.value]));
    for (const e of env) {
      for (const a of addressesIn(e.value)) {
        const kind = a.kind === 'tcp' ? kindFromName(e.name, a.port) : a.kind;
        out.push({ address: fmt({ ...a, kind }), kind, from: e.name, source: 'env' });
      }
      /* FOO_HOST with FOO_PORT beside it. */
      const pair = /^(.*)_(HOST|HOSTNAME|SERVER)$/.exec(e.name);
      if (pair && HOST.test(e.value.trim()) && /[a-z]/i.test(e.value)) {
        const portText = byName.get(`${pair[1]}_PORT`);
        const port = Number(portText);
        if (portText && Number.isInteger(port) && port > 0 && port <= 65535) {
          const kind = kindFromName(e.name, port);
          out.push({ address: fmt({ host: e.value.trim(), port, kind }), kind, from: `${e.name}, ${pair[1]}_PORT`, source: 'env' });
        }
      }
    }
  }
  return dedupe(out);
}

interface ServicePort { port?: unknown; name?: unknown; appProtocol?: unknown }
interface Service { metadata?: { name?: unknown }; spec?: { ports?: ServicePort[]; type?: unknown } }

/** One target per Service port, named the way the pod would reach it. */
export function targetsFromServices(services: Service[]): ConnTargetHint[] {
  const out: ConnTargetHint[] = [];
  for (const s of services) {
    const name = typeof s.metadata?.name === 'string' ? s.metadata.name : '';
    if (!name || !HOST.test(name) || name === 'kubernetes') continue;
    for (const p of s.spec?.ports ?? []) {
      const port = Number(p.port);
      if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
      const hint = `${String(p.name ?? '')} ${String(p.appProtocol ?? '')}`.toLowerCase();
      const kind: TargetKind = /postgres/.test(hint) ? 'postgres' : /mysql/.test(hint) ? 'mysql' : /mongo/.test(hint) ? 'mongodb'
        : /redis/.test(hint) ? 'redis' : /kafka/.test(hint) ? 'kafka' : /amqp/.test(hint) ? 'amqp'
        : /\bhttps?\b|web/.test(hint) ? 'http' : kindOfPort(port);
      out.push({ address: fmt({ host: name, port, kind, scheme: /https/.test(hint) || port === 443 || port === 8443 ? 'https' : 'http' }), kind, from: `Service ${name}`, source: 'service' });
    }
  }
  return dedupe(out);
}

function dedupe(list: ConnTargetHint[]): ConnTargetHint[] {
  const seen = new Set<string>();
  return list.filter(t => { const k = `${t.kind}|${t.address}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
}
