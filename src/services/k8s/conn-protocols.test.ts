import { describe, it, expect } from 'vitest';
import {
  pgSslRequest, pgStartup, readPostgres, readMysql, tdsPrelogin, readMssql, bsonEncode, bsonDecode, mongoCommand, readMongo,
  readRedis, kafkaApiVersions, readKafka, AMQP_HEADER, readAmqp, readProtocol, PROTOCOLS,
} from './conn-protocols';
import { checkConnRequest, interpretConn, type ConnResult } from './pod-conn';

const int32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n, 0); return b; };
const pgMsg = (type: string, body: Buffer) => Buffer.concat([Buffer.from(type), int32(body.length + 4), body]);

describe('PostgreSQL', () => {
  it('asks about TLS, then starts up as nobody in particular', () => {
    expect(pgSslRequest().toString('hex')).toBe('0000000804d2162f');
    const s = pgStartup();
    expect(s.readInt32BE(0)).toBe(s.length);
    expect(s.readInt32BE(4)).toBe(196608);
    expect(s.toString('utf8')).toContain('user\0daakia\0');
    expect(s.toString('utf8')).not.toMatch(/password/i);
  });

  it('reads the login it asks for', () => {
    const sasl = pgMsg('R', Buffer.concat([int32(10), Buffer.from('SCRAM-SHA-256\0\0')]));
    const r = readPostgres([Buffer.from('N'), sasl]);
    expect(r).toMatchObject({ answered: true, summary: 'PostgreSQL answered · asks for a SCRAM-SHA-256 password' });
    expect(r.facts).toContainEqual({ label: 'TLS', value: 'not offered by the server' });
    expect(readPostgres([Buffer.from('N'), pgMsg('R', int32(5))]).summary).toContain('an MD5 password');
  });

  it('counts a refusal as the server answering, and says what it said', () => {
    const err = pgMsg('E', Buffer.from('SFATAL\0C28000\0Mno pg_hba.conf entry for host "10.1.0.4"\0\0'));
    const r = readPostgres([Buffer.from('S'), err]);
    expect(r).toMatchObject({ answered: true, warn: true });
    expect(r.facts).toContainEqual({ label: 'Said', value: 'no pg_hba.conf entry for host "10.1.0.4"' });
    expect(r.facts).toContainEqual({ label: 'TLS', value: 'offered, and used' });
  });

  it('picks up the version when a trust login lets it through', () => {
    const msgs = Buffer.concat([pgMsg('R', int32(0)), pgMsg('S', Buffer.from('server_version\x0015.4\0')), pgMsg('Z', Buffer.from('I'))]);
    expect(readPostgres([Buffer.from('N'), msgs]).facts).toContainEqual({ label: 'Version', value: '15.4' });
  });
});

describe('MySQL', () => {
  const greeting = (version: string, plugin: string) => {
    const p = Buffer.concat([
      Buffer.from([0x0a]), Buffer.from(`${version}\0`), Buffer.alloc(4), Buffer.alloc(8), Buffer.from([0]),
      Buffer.from([0xff, 0xf7]), Buffer.from([0x21]), Buffer.from([2, 0]), Buffer.from([0xff, 0x81]), Buffer.from([21]),
      Buffer.alloc(10), Buffer.alloc(13), Buffer.from(`${plugin}\0`),
    ]);
    const h = Buffer.from([p.length & 0xff, (p.length >> 8) & 0xff, 0, 0]);
    return Buffer.concat([h, p]);
  };
  it('reads the greeting: version and login method', () => {
    expect(readMysql([greeting('8.0.36', 'caching_sha2_password')])).toEqual({
      answered: true, summary: 'MySQL 8.0.36 answered',
      facts: [{ label: 'Version', value: '8.0.36' }, { label: 'Login', value: 'caching_sha2_password' }],
    });
    expect(readMysql([greeting('5.5.5-10.11.6-MariaDB', 'mysql_native_password')]).summary).toBe('MariaDB 10.11.6 answered');
  });
  it('reads a refusal before the greeting', () => {
    const p = Buffer.concat([Buffer.from([0xff, 0x6a, 0x04]), Buffer.from("Host '10.1.0.4' is not allowed to connect")]);
    const r = readMysql([Buffer.concat([Buffer.from([p.length, 0, 0, 0]), p])]);
    expect(r).toMatchObject({ answered: true, warn: true });
    expect(r.facts[0].value).toContain('is not allowed to connect');
  });
});

describe('SQL Server', () => {
  it('sends a pre-login and reads version and encryption back', () => {
    const req = tdsPrelogin();
    expect(req[0]).toBe(0x12);
    expect(req.readUInt16BE(2)).toBe(req.length);
    const table = Buffer.from([0x00, 0x00, 0x0b, 0x00, 0x06, 0x01, 0x00, 0x11, 0x00, 0x01, 0xff]);
    const payload = Buffer.concat([table, Buffer.from([16, 0, 0x10, 0x68, 0, 0]), Buffer.from([3])]);
    const head = Buffer.from([0x04, 0x01, 0, 8 + payload.length, 0, 0, 1, 0]);
    expect(readMssql([Buffer.concat([head, payload])])).toEqual({
      answered: true, summary: 'SQL Server 2022 answered',
      facts: [{ label: 'Version', value: '16.0.4200' }, { label: 'Encryption', value: 'required' }],
    });
  });
});

describe('MongoDB', () => {
  it('round-trips the BSON it needs', () => {
    expect(bsonDecode(bsonEncode({ hello: 1, $db: 'admin', ok: true }))).toEqual({ hello: 1, $db: 'admin', ok: true });
  });
  it('asks hello and buildInfo, and says which member answered', () => {
    const cmd = mongoCommand({ hello: 1, $db: 'admin' });
    expect(cmd.readInt32LE(0)).toBe(cmd.length);
    expect(cmd.readInt32LE(12)).toBe(2013);
    const reply = (doc: Record<string, number | string | boolean>) => {
      const body = Buffer.concat([Buffer.alloc(4), Buffer.from([0]), bsonEncode(doc)]);
      const head = Buffer.alloc(16);
      head.writeInt32LE(16 + body.length, 0); head.writeInt32LE(2013, 12);
      return Buffer.concat([head, body]);
    };
    const r = readMongo([reply({ isWritablePrimary: true, setName: 'rs0', maxWireVersion: 21, ok: 1 }), reply({ version: '7.0.5', ok: 1 })]);
    expect(r.summary).toBe('MongoDB 7.0.5 answered · the primary of rs0');
    /* buildInfo refused or never answered: hello alone still says it is there. */
    expect(readMongo([reply({ secondary: true, ok: 1 })]).summary).toBe('MongoDB answered · a secondary');
    expect(readMongo([reply({ isWritablePrimary: true, ok: 1 })]).summary).toBe('MongoDB answered · a standalone server');
  });
});

describe('Redis, Kafka and RabbitMQ', () => {
  it('Redis: PONG, or NOAUTH — up either way', () => {
    expect(readRedis([Buffer.from('+PONG\r\n')]).summary).toBe('Redis answered PONG');
    expect(readRedis([Buffer.from('-NOAUTH Authentication required.\r\n')])).toMatchObject({ answered: true, summary: 'Redis answered · it needs a password' });
    expect(readRedis([Buffer.from('HTTP/1.1 400\r\n')]).answered).toBe(false);
  });

  it('Kafka: ApiVersions v0, and how many request types the broker knows', () => {
    const req = kafkaApiVersions(7);
    expect(req.readInt32BE(0)).toBe(req.length - 4);
    expect(req.readInt16BE(4)).toBe(18);
    const entries = Buffer.alloc(6 * 3);
    const body = Buffer.concat([int32(7), Buffer.from([0, 0]), int32(3), entries]);
    expect(readKafka([Buffer.concat([int32(body.length), body])])).toMatchObject({ answered: true, summary: 'Kafka broker answered · 3 request types' });
  });

  it('RabbitMQ: the protocol header, and Connection.Start read for product and version', () => {
    expect(AMQP_HEADER.toString('latin1')).toBe('AMQP\0\0\t\x01');
    const sstr = (s: string) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]);
    const lstr = (s: string) => Buffer.concat([int32(s.length), Buffer.from(s)]);
    const nested = Buffer.concat([sstr('publisher_confirms'), Buffer.from('t'), Buffer.from([1])]);
    const entries = Buffer.concat([
      sstr('capabilities'), Buffer.from('F'), int32(nested.length), nested,
      sstr('product'), Buffer.from('S'), lstr('RabbitMQ'),
      sstr('version'), Buffer.from('S'), lstr('3.12.10'),
    ]);
    const payload = Buffer.concat([Buffer.from([0, 10, 0, 10, 0, 9]), int32(entries.length), entries, lstr('PLAIN AMQPLAIN'), lstr('en_US')]);
    const frame = Buffer.concat([Buffer.from([1, 0, 0]), int32(payload.length), payload, Buffer.from([0xce])]);
    expect(readAmqp([frame])).toMatchObject({ answered: true, summary: 'RabbitMQ 3.12.10 answered' });
    expect(readAmqp([Buffer.from('AMQP\x00\x01\x00\x00', 'latin1')])).toMatchObject({ answered: true, warn: true });
  });
});

describe('asking the pod', () => {
  it('builds the exchange itself, and always sends host:port', () => {
    const r = checkConnRequest({ kind: 'proto', protocol: 'postgres', url: 'postgres' });
    expect(r).toMatchObject({ kind: 'proto', protocol: 'postgres', url: 'postgres:5432' });
    expect((r as { steps: unknown[] }).steps).toEqual(PROTOCOLS.postgres.steps());
    expect(checkConnRequest({ kind: 'proto', protocol: 'redis', url: 'redis://cache:6380' })).toMatchObject({ url: 'cache:6380' });
    expect(checkConnRequest({ kind: 'proto', protocol: 'oracle', url: 'db' })).toEqual({ error: 'That is not a protocol this test speaks.' });
    /* Steps the page sends are ignored: the host decides what goes on the wire. */
    expect(checkConnRequest({ kind: 'proto', protocol: 'redis', url: 'c', steps: [{ send: 'deadbeef' }] } as never))
      .toMatchObject({ steps: PROTOCOLS.redis.steps() });
  });

  it('reads the answer and drops the raw bytes before the page sees it', () => {
    const raw: ConnResult = {
      kind: 'proto', protocol: 'redis', url: 'cache:6379', ok: true,
      dns: { ok: true }, tcp: { ok: true }, http: { ok: false },
      proto: { ok: true, ms: 2, replies: [Buffer.from('+PONG\r\n').toString('hex')] },
    };
    const r = interpretConn(raw);
    expect(r.proto).toMatchObject({ ok: true, label: 'Redis', summary: 'Redis answered PONG' });
    expect(r.proto).not.toHaveProperty('replies');
    expect(readProtocol('mysql', [])).toMatchObject({ answered: false });
  });
});
