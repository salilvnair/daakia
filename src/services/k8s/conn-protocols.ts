/**
 * "Is the database there?" — answered by speaking the first words of its
 * protocol, never by logging in.
 *
 * An open port proves something is listening; it does not prove it is
 * PostgreSQL, or that it will talk to this pod. So each check sends what a
 * real client sends first and reads what the server says back: PostgreSQL
 * asks for a password, MySQL greets with its version, Redis answers PING,
 * Kafka lists what it supports. Reaching that point proves the name, the
 * route, the port and the server — which is the question. No credentials are
 * sent, and nothing is ever logged in.
 *
 * The bytes are built and read here, where they can be tested; the pod's
 * python (see pod-conn) only carries them — send these bytes, read one frame
 * of this shape, hand back what came.
 */

export type ProtocolId = 'postgres' | 'mysql' | 'mssql' | 'mongodb' | 'redis' | 'kafka' | 'amqp';

/** How the pod reads one answer: enough bytes for one whole message of this protocol. */
export type Frame = 'byte' | 'line' | 'pg' | 'mysql' | 'tds' | 'len4be' | 'len4le' | 'amqp';

export interface ProtoStep {
  /** Hex of the bytes to send first, if any. */
  send?: string;
  frame: Frame;
  /** Hex of a one-byte answer that means "shake hands over TLS now" (PostgreSQL's 'S'). */
  tlsIf?: string;
}

export interface Fact { label: string; value: string }

export interface Reading {
  /** The server spoke the protocol: the network, the port and the server are all there. */
  answered: boolean;
  summary: string;
  facts: Fact[];
  /** It answered, but with a refusal worth reading — a pg_hba rule, a host not allowed. */
  warn?: boolean;
}

interface Protocol {
  label: string;
  port: number;
  steps: () => ProtoStep[];
  read: (replies: Buffer[]) => Reading;
}

const hex = (b: Buffer) => b.toString('hex');
const cstr = (b: Buffer, at: number): [string, number] => {
  const end = b.indexOf(0, at);
  const stop = end < 0 ? b.length : end;
  return [b.toString('utf8', at, stop), stop + 1];
};
const fact = (label: string, value: string | number | undefined): Fact[] =>
  value === undefined || value === '' ? [] : [{ label, value: String(value) }];
const unreadable = (what: string): Reading => ({ answered: false, summary: `Something answered, but not as ${what} does.`, facts: [] });

// ── PostgreSQL ──────────────────────────────────────────────────────────────

export function pgSslRequest(): Buffer {
  const b = Buffer.alloc(8);
  b.writeInt32BE(8, 0);
  b.writeInt32BE(80877103, 4);
  return b;
}

export function pgStartup(user = 'daakia', database = 'postgres'): Buffer {
  const pairs = ['user', user, 'database', database, 'application_name', 'daakia-conncheck'];
  const body = Buffer.concat([...pairs.map(s => Buffer.from(`${s}\0`, 'utf8')), Buffer.from([0])]);
  const head = Buffer.alloc(8);
  head.writeInt32BE(8 + body.length, 0);
  head.writeInt32BE(196608, 4); // protocol 3.0
  return Buffer.concat([head, body]);
}

const PG_AUTH: Record<number, string> = {
  0: 'no password (trust)', 2: 'Kerberos', 3: 'a cleartext password', 5: 'an MD5 password', 7: 'GSSAPI', 9: 'SSPI',
};

export function readPostgres(replies: Buffer[]): Reading {
  /* Two replies when TLS was asked about first; one when the runner went
     straight to the startup message (see `plainSteps`). */
  const asked = replies.length > 1 || (replies[0]?.length === 1 && (replies[0][0] === 0x53 || replies[0][0] === 0x4e));
  const ssl = asked ? replies[0] : undefined;
  const msgs = asked ? replies[1] : replies[0];
  const facts: Fact[] = [];
  if (ssl?.length) facts.push({ label: 'TLS', value: ssl[0] === 0x53 ? 'offered, and used' : 'not offered by the server' });
  else if (!asked) facts.push({ label: 'TLS', value: 'not asked (this runner speaks in the clear)' });
  if (!msgs?.length) return ssl?.length && (ssl[0] === 0x53 || ssl[0] === 0x4e) ? { answered: true, summary: 'PostgreSQL answered the TLS question', facts } : unreadable('PostgreSQL');
  let at = 0;
  let summary = '';
  let warn = false;
  while (at + 5 <= msgs.length) {
    const type = String.fromCharCode(msgs[at]);
    const len = msgs.readInt32BE(at + 1);
    const body = msgs.subarray(at + 5, at + 1 + len);
    at += 1 + len;
    if (type === 'R') {
      const code = body.readInt32BE(0);
      if (code === 10) {
        const mechs: string[] = [];
        let p = 4;
        while (p < body.length && body[p] !== 0) { const [m, next] = cstr(body, p); mechs.push(m); p = next; }
        summary = `PostgreSQL answered · asks for a ${mechs[0] ?? 'SASL'} password`;
        facts.push({ label: 'Login', value: mechs.join(', ') || 'SASL' });
      } else {
        summary = `PostgreSQL answered · asks for ${PG_AUTH[code] ?? `auth method ${code}`}`;
        facts.push({ label: 'Login', value: PG_AUTH[code] ?? String(code) });
      }
    } else if (type === 'S') {
      const [k, n] = cstr(body, 0);
      const [v] = cstr(body, n);
      if (k === 'server_version') facts.push({ label: 'Version', value: v });
    } else if (type === 'E') {
      const fields: Record<string, string> = {};
      let p = 0;
      while (p < body.length && body[p] !== 0) {
        const code = String.fromCharCode(body[p]);
        const [v, next] = cstr(body, p + 1);
        fields[code] = v;
        p = next;
      }
      /* A refusal is still PostgreSQL speaking: the network and the server are fine. */
      summary = 'PostgreSQL answered, and turned this client away';
      warn = true;
      facts.push(...fact('Said', fields.M), ...fact('Code', fields.C));
    }
  }
  if (!summary) summary = 'PostgreSQL answered';
  return { answered: true, summary, facts, ...(warn ? { warn } : {}) };
}

// ── MySQL / MariaDB ─────────────────────────────────────────────────────────

export function readMysql(replies: Buffer[]): Reading {
  const b = replies[0];
  if (!b || b.length < 5) return unreadable('MySQL');
  const p = b.subarray(4);
  if (p[0] === 0xff) {
    const code = p.readUInt16LE(1);
    let msgAt = 3;
    if (p[msgAt] === 0x23) msgAt += 6; // '#' + SQLSTATE
    return { answered: true, warn: true, summary: 'MySQL answered, and turned this client away',
      facts: [{ label: 'Said', value: p.toString('utf8', msgAt) }, { label: 'Code', value: String(code) }] };
  }
  if (p[0] !== 0x0a) return unreadable('MySQL');
  const [version, at0] = cstr(p, 1);
  let at = at0 + 4 + 8 + 1 + 2; // thread id, auth data 1, filler, capabilities (low)
  let plugin = '';
  if (at + 1 + 2 + 2 + 1 + 10 <= p.length) {
    at += 1 + 2 + 2; // charset, status, capabilities (high)
    const authLen = p[at];
    at += 1 + 10;
    at += Math.max(13, authLen - 8);
    if (at < p.length) [plugin] = cstr(p, at);
  }
  const product = /mariadb/i.test(version) ? 'MariaDB' : 'MySQL';
  const shown = version.replace(/^5\.5\.5-/, '');
  return { answered: true, summary: `${product} ${shown.split('-')[0]} answered`,
    facts: [{ label: 'Version', value: shown }, ...fact('Login', plugin)] };
}

// ── SQL Server (TDS pre-login) ──────────────────────────────────────────────

export function tdsPrelogin(): Buffer {
  // Option table: VERSION (6 bytes), ENCRYPTION (1 byte), terminator.
  const table = Buffer.from([0x00, 0x00, 0x0b, 0x00, 0x06, 0x01, 0x00, 0x11, 0x00, 0x01, 0xff]);
  const data = Buffer.from([0, 0, 0, 0, 0, 0, 0x02]); // version 0, ENCRYPT_NOT_SUP: ask what the server insists on
  const payload = Buffer.concat([table, data]);
  const head = Buffer.from([0x12, 0x01, 0, 0, 0, 0, 0x01, 0x00]);
  head.writeUInt16BE(8 + payload.length, 2);
  return Buffer.concat([head, payload]);
}

const SQL_YEAR: Record<number, string> = { 16: '2022', 15: '2019', 14: '2017', 13: '2016', 12: '2014', 11: '2012', 10: '2008' };
const TDS_ENC: Record<number, string> = { 0: 'available, off', 1: 'on', 2: 'not supported', 3: 'required' };

export function readMssql(replies: Buffer[]): Reading {
  const b = replies[0];
  if (!b || b.length < 9 || b[0] !== 0x04) return unreadable('SQL Server');
  const p = b.subarray(8);
  const facts: Fact[] = [];
  let summary = 'SQL Server answered';
  for (let at = 0; at + 5 <= p.length && p[at] !== 0xff; at += 5) {
    const token = p[at];
    const off = p.readUInt16BE(at + 1);
    const len = p.readUInt16BE(at + 3);
    if (off + len > p.length) break;
    if (token === 0x00 && len >= 4) {
      const major = p[off], minor = p[off + 1], build = p.readUInt16BE(off + 2);
      facts.push({ label: 'Version', value: `${major}.${minor}.${build}` });
      if (SQL_YEAR[major]) summary = `SQL Server ${SQL_YEAR[major]} answered`;
    }
    if (token === 0x01 && len >= 1) facts.push({ label: 'Encryption', value: TDS_ENC[p[off]] ?? String(p[off]) });
  }
  return { answered: true, summary, facts };
}

// ── MongoDB (OP_MSG, BSON) ──────────────────────────────────────────────────

type BsonValue = number | string | boolean | null | BsonDoc | BsonValue[] | undefined;
export interface BsonDoc { [k: string]: BsonValue }

export function bsonEncode(doc: Record<string, number | string | boolean>): Buffer {
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(doc)) {
    const key = Buffer.from(`${k}\0`, 'utf8');
    if (typeof v === 'boolean') parts.push(Buffer.from([0x08]), key, Buffer.from([v ? 1 : 0]));
    else if (typeof v === 'number') { const n = Buffer.alloc(4); n.writeInt32LE(v, 0); parts.push(Buffer.from([0x10]), key, n); }
    else { const s = Buffer.from(`${v}\0`, 'utf8'); const n = Buffer.alloc(4); n.writeInt32LE(s.length, 0); parts.push(Buffer.from([0x02]), key, n, s); }
  }
  const body = Buffer.concat(parts);
  const len = Buffer.alloc(4);
  len.writeInt32LE(4 + body.length + 1, 0);
  return Buffer.concat([len, body, Buffer.from([0])]);
}

export function bsonDecode(b: Buffer, at = 0): BsonDoc {
  const end = at + b.readInt32LE(at);
  const out: BsonDoc = {};
  let p = at + 4;
  while (p < end - 1) {
    const type = b[p];
    const [key, next] = cstr(b, p + 1);
    p = next;
    switch (type) {
      case 0x01: out[key] = b.readDoubleLE(p); p += 8; break;
      case 0x02: { const n = b.readInt32LE(p); out[key] = b.toString('utf8', p + 4, p + 4 + n - 1); p += 4 + n; break; }
      case 0x03: case 0x04: {
        const d = bsonDecode(b, p);
        out[key] = type === 0x04 ? Object.values(d) : d;
        p += b.readInt32LE(p);
        break;
      }
      case 0x05: p += 4 + 1 + b.readInt32LE(p); break;
      case 0x07: p += 12; break;
      case 0x08: out[key] = b[p] === 1; p += 1; break;
      case 0x09: case 0x11: case 0x12: out[key] = Number(b.readBigInt64LE(p)); p += 8; break;
      case 0x0a: out[key] = null; break;
      case 0x10: out[key] = b.readInt32LE(p); p += 4; break;
      case 0x13: p += 16; break;
      default: return out; // a type this reader does not need: stop rather than misread
    }
  }
  return out;
}

let mongoRequestId = 1;
export function mongoCommand(doc: Record<string, number | string | boolean>): Buffer {
  const body = Buffer.concat([Buffer.alloc(4), Buffer.from([0]), bsonEncode(doc)]); // flagBits, section kind 0
  const head = Buffer.alloc(16);
  head.writeInt32LE(16 + body.length, 0);
  head.writeInt32LE(mongoRequestId++, 4);
  head.writeInt32LE(0, 8);
  head.writeInt32LE(2013, 12); // OP_MSG
  return Buffer.concat([head, body]);
}

function mongoReply(b: Buffer | undefined): BsonDoc | undefined {
  if (!b || b.length < 26 || b.readInt32LE(12) !== 2013 || b[20] !== 0) return undefined;
  try { return bsonDecode(b, 21); } catch { return undefined; }
}

export function readMongo(replies: Buffer[]): Reading {
  const hello = mongoReply(replies[0]);
  if (!hello) return unreadable('MongoDB');
  const build = mongoReply(replies[1]);
  const version = typeof build?.version === 'string' ? build.version : undefined;
  const inSet = typeof hello.setName === 'string';
  const role = hello.msg === 'isdbgrid' ? 'a mongos router'
    : (hello.isWritablePrimary === true || hello.ismaster === true) && !inSet ? 'a standalone server'
    : hello.isWritablePrimary === true || hello.ismaster === true ? 'the primary'
    : hello.secondary === true ? 'a secondary'
    : hello.arbiterOnly === true ? 'an arbiter' : undefined;
  const set = typeof hello.setName === 'string' ? hello.setName : undefined;
  return {
    answered: true,
    summary: `MongoDB${version ? ` ${version}` : ''} answered${role ? ` · ${role}${set ? ` of ${set}` : ''}` : ''}`,
    facts: [...fact('Version', version), ...fact('Role', role), ...fact('Replica set', set),
      ...fact('Wire version', typeof hello.maxWireVersion === 'number' ? hello.maxWireVersion : undefined)],
  };
}

// ── Redis ───────────────────────────────────────────────────────────────────

export function readRedis(replies: Buffer[]): Reading {
  const line = replies[0]?.toString('utf8').trim() ?? '';
  if (line === '+PONG') return { answered: true, summary: 'Redis answered PONG', facts: [{ label: 'Login', value: 'none needed' }] };
  if (/^-NOAUTH/i.test(line)) return { answered: true, summary: 'Redis answered · it needs a password', facts: [{ label: 'Said', value: line.slice(1) }] };
  if (line.startsWith('-')) return { answered: true, warn: true, summary: 'Redis answered with an error', facts: [{ label: 'Said', value: line.slice(1) }] };
  return unreadable('Redis');
}

// ── Kafka ───────────────────────────────────────────────────────────────────

export function kafkaApiVersions(correlationId = 7): Buffer {
  const client = Buffer.from('daakia', 'utf8');
  const body = Buffer.alloc(2 + 2 + 4 + 2);
  body.writeInt16BE(18, 0); // ApiVersions
  body.writeInt16BE(0, 2); // v0: every broker answers it
  body.writeInt32BE(correlationId, 4);
  body.writeInt16BE(client.length, 8);
  const msg = Buffer.concat([body, client]);
  const size = Buffer.alloc(4);
  size.writeInt32BE(msg.length, 0);
  return Buffer.concat([size, msg]);
}

const KAFKA_ERR: Record<number, string> = { 35: 'UNSUPPORTED_VERSION', 33: 'UNSUPPORTED_SASL_MECHANISM', 58: 'SASL_AUTHENTICATION_FAILED' };

export function readKafka(replies: Buffer[]): Reading {
  const b = replies[0];
  if (!b || b.length < 14) return unreadable('a Kafka broker');
  const error = b.readInt16BE(8);
  const count = b.readInt32BE(10);
  if (count < 0 || count > 1000) return unreadable('a Kafka broker');
  return {
    answered: true,
    warn: error !== 0,
    summary: error === 0 ? `Kafka broker answered · ${count} request types` : `Kafka broker answered with ${KAFKA_ERR[error] ?? `error ${error}`}`,
    facts: [{ label: 'Request types', value: String(count) }, ...(error ? [{ label: 'Error', value: KAFKA_ERR[error] ?? String(error) }] : [])],
  };
}

// ── RabbitMQ / AMQP 0-9-1 ───────────────────────────────────────────────────

export const AMQP_HEADER = Buffer.from([0x41, 0x4d, 0x51, 0x50, 0, 0, 9, 1]);

/** A field table, as far as anyone needs it here: the strings, and nested tables walked past. */
export function amqpTable(b: Buffer, at: number): { fields: Record<string, string>; end: number } {
  const end = at + 4 + b.readUInt32BE(at);
  const fields: Record<string, string> = {};
  let p = at + 4;
  const fixed: Record<string, number> = { t: 1, b: 1, B: 1, s: 2, u: 2, I: 4, i: 4, f: 4, l: 8, L: 8, d: 8, T: 8, D: 5, V: 0 };
  while (p < end) {
    const klen = b[p];
    const key = b.toString('utf8', p + 1, p + 1 + klen);
    p += 1 + klen;
    const type = String.fromCharCode(b[p]);
    p += 1;
    if (type === 'S' || type === 'x') {
      const n = b.readUInt32BE(p);
      if (type === 'S') fields[key] = b.toString('utf8', p + 4, p + 4 + n);
      p += 4 + n;
    } else if (type === 'F' || type === 'A') {
      p += 4 + b.readUInt32BE(p);
    } else if (fixed[type] !== undefined) {
      p += fixed[type];
    } else {
      break;
    }
  }
  return { fields, end };
}

export function readAmqp(replies: Buffer[]): Reading {
  const b = replies[0];
  if (!b || b.length < 8) return unreadable('an AMQP broker');
  if (b.subarray(0, 4).toString('latin1') === 'AMQP') {
    return { answered: true, warn: true, summary: `An AMQP broker answered, but speaks ${b[5]}.${b[6]}.${b[7]}, not 0-9-1`, facts: [] };
  }
  if (b[0] !== 1 || b.length < 7 + 4 + 2) return unreadable('an AMQP broker');
  const p = b.subarray(7);
  if (p.readUInt16BE(0) !== 10 || p.readUInt16BE(2) !== 10) return unreadable('an AMQP broker');
  try {
    const { fields, end } = amqpTable(p, 6);
    const mechLen = p.readUInt32BE(end);
    const mechs = p.toString('utf8', end + 4, end + 4 + mechLen);
    const product = fields.product ?? 'AMQP broker';
    return {
      answered: true,
      summary: `${product}${fields.version ? ` ${fields.version}` : ''} answered`,
      facts: [...fact('Product', fields.product), ...fact('Version', fields.version), ...fact('Cluster', fields.cluster_name), ...fact('Login', mechs)],
    };
  } catch {
    return { answered: true, summary: 'An AMQP 0-9-1 broker answered', facts: [] };
  }
}

// ── The list ────────────────────────────────────────────────────────────────

export const PROTOCOLS: Record<ProtocolId, Protocol> = {
  postgres: { label: 'PostgreSQL', port: 5432, read: readPostgres,
    steps: () => [{ send: hex(pgSslRequest()), frame: 'byte', tlsIf: '53' }, { send: hex(pgStartup()), frame: 'pg' }] },
  mysql: { label: 'MySQL', port: 3306, read: readMysql, steps: () => [{ frame: 'mysql' }] },
  mssql: { label: 'SQL Server', port: 1433, read: readMssql, steps: () => [{ send: hex(tdsPrelogin()), frame: 'tds' }] },
  mongodb: { label: 'MongoDB', port: 27017, read: readMongo,
    steps: () => [
      { send: hex(mongoCommand({ hello: 1, $db: 'admin' })), frame: 'len4le' },
      { send: hex(mongoCommand({ buildInfo: 1, $db: 'admin' })), frame: 'len4le' },
    ] },
  redis: { label: 'Redis', port: 6379, read: readRedis, steps: () => [{ send: hex(Buffer.from('PING\r\n')), frame: 'line' }] },
  kafka: { label: 'Kafka', port: 9092, read: readKafka, steps: () => [{ send: hex(kafkaApiVersions()), frame: 'len4be' }] },
  amqp: { label: 'RabbitMQ', port: 5672, read: readAmqp, steps: () => [{ send: hex(AMQP_HEADER), frame: 'amqp' }] },
};

export const isProtocol = (v: unknown): v is ProtocolId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PROTOCOLS, v);

/**
 * The exchange for a runner that cannot shake hands over TLS half-way (perl,
 * bash, nc): the same steps without the one that asks for TLS. PostgreSQL then
 * gets the startup message in the clear, and its answer — a password question,
 * or a pg_hba refusal for a server that insists on TLS — still proves it is there.
 */
export function plainSteps(id: ProtocolId): ProtoStep[] {
  return PROTOCOLS[id].steps().filter(s => !s.tlsIf);
}

/**
 * One frame of `frame` from the front of `b`: its length, or undefined when
 * `b` does not hold a whole one yet. The same shapes the python check reads.
 */
export function frameLength(b: Buffer, frame: Frame): number | undefined {
  const need = (n: number) => (b.length >= n ? n : undefined);
  switch (frame) {
    case 'byte': return need(1);
    case 'line': { const i = b.indexOf('\r\n'); return i < 0 ? undefined : i + 2; }
    case 'mysql': return b.length < 4 ? undefined : need(4 + b.readUIntLE(0, 3));
    case 'tds': return b.length < 8 ? undefined : need(Math.max(8, b.readUInt16BE(2)));
    case 'len4be': return b.length < 4 ? undefined : need(4 + b.readUInt32BE(0));
    case 'len4le': return b.length < 4 ? undefined : need(Math.max(4, b.readUInt32LE(0)));
    case 'amqp':
      if (b.length < 7) return undefined;
      if (b.subarray(0, 4).toString('latin1') === 'AMQP') return need(8);
      return need(7 + b.readUInt32BE(3) + 1);
    case 'pg': {
      let at = 0;
      while (at + 5 <= b.length) {
        const type = b[at];
        const len = b.readInt32BE(at + 1);
        if (len < 4 || at + 1 + len > b.length) return undefined;
        const body = b.subarray(at + 5, at + 1 + len);
        at += 1 + len;
        if (type === 0x45 || type === 0x5a) return at;
        if (type === 0x52 && body.length >= 4 && body.readInt32BE(0) !== 0) return at;
      }
      return at > 0 ? at : undefined;
    }
  }
}

/**
 * Everything that came back from a pipelined exchange — every step's bytes
 * sent at once, the answers read until the server went quiet — cut back into
 * one reply per step, so the readers above see what they would have seen one
 * step at a time. A tail that is not a whole frame is still handed on: a
 * reader would rather see half an answer than none.
 */
export function splitReplies(steps: ProtoStep[], raw: Buffer): string[] {
  const out: string[] = [];
  let rest = raw;
  for (const s of steps) {
    if (!rest.length) break;
    const n = frameLength(rest, s.frame) ?? rest.length;
    out.push(rest.subarray(0, n).toString('hex'));
    rest = rest.subarray(n);
  }
  return out;
}

/**
 * What the pod carried back, read. A check that broke off half-way — MongoDB
 * answering hello and then closing before buildInfo — still reads what it got.
 */
export function readProtocol(id: ProtocolId, replies: string[] | undefined): Reading {
  const bufs = (replies ?? []).map(h => Buffer.from(h, 'hex'));
  if (!bufs.length) return { answered: false, summary: `No answer from ${PROTOCOLS[id].label}.`, facts: [] };
  try { return PROTOCOLS[id].read(bufs); } catch { return unreadable(PROTOCOLS[id].label); }
}
