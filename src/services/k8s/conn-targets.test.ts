import { describe, it, expect } from 'vitest';
import { addressesIn, targetsFromEnv, targetsFromServices } from './conn-targets';

describe('addresses in an environment value', () => {
  it('takes the host and port out of a URL, and never the credentials', () => {
    expect(addressesIn('postgres://app:s3cret@db.prod:5433/app?sslmode=require')).toEqual([{ host: 'db.prod', port: 5433, kind: 'postgres' }]);
    expect(addressesIn('jdbc:postgresql://postgres:5432/zp')).toEqual([{ host: 'postgres', port: 5432, kind: 'postgres' }]);
    expect(addressesIn('jdbc:sqlserver://mssql:1433;databaseName=zp;password=x')).toEqual([{ host: 'mssql', port: 1433, kind: 'mssql' }]);
    expect(addressesIn('mongodb://u:p@mongo-0.mongo:27017,mongo-1.mongo:27017/zp')).toHaveLength(2);
    expect(addressesIn('https://api.stg.pay.internal/v1')).toEqual([{ host: 'api.stg.pay.internal', port: 443, kind: 'http', scheme: 'https' }]);
  });

  it('reads a bootstrap list, and leaves plain words and numbers alone', () => {
    expect(addressesIn('kafka-0:9092,kafka-1:9092')).toEqual([
      { host: 'kafka-0', port: 9092, kind: 'kafka' }, { host: 'kafka-1', port: 9092, kind: 'kafka' }]);
    expect(addressesIn('true')).toEqual([]);
    expect(addressesIn('10:30')).toEqual([]);
    expect(addressesIn('ftp://files:21')).toEqual([]);
  });
});

describe('targets from the pod spec', () => {
  it('names the variable, not what it held', () => {
    const t = targetsFromEnv([{ env: [
      { name: 'SPRING_DATASOURCE_URL', value: 'jdbc:postgresql://postgres:5432/zp' },
      { name: 'DB_PASSWORD', value: 'hunter2' },
      { name: 'REDIS_HOST', value: 'redis-master' }, { name: 'REDIS_PORT', value: '6379' },
      { name: 'CACHE_HOST', value: 'memcached' }, { name: 'CACHE_PORT', value: '11211' },
      { name: 'FROM_SECRET', valueFrom: { secretKeyRef: { name: 's', key: 'k' } } } as never,
    ] }]);
    expect(t).toEqual([
      { address: 'postgres:5432', kind: 'postgres', from: 'SPRING_DATASOURCE_URL', source: 'env' },
      { address: 'redis-master:6379', kind: 'redis', from: 'REDIS_HOST, REDIS_PORT', source: 'env' },
      { address: 'memcached:11211', kind: 'tcp', from: 'CACHE_HOST, CACHE_PORT', source: 'env' },
    ]);
    expect(JSON.stringify(t)).not.toContain('hunter2');
  });

  it('one per Service port, kind from the port name or number', () => {
    const t = targetsFromServices([
      { metadata: { name: 'kubernetes' }, spec: { ports: [{ port: 443 }] } },
      { metadata: { name: 'postgres' }, spec: { ports: [{ port: 5432, name: 'tcp-pg' }] } },
      { metadata: { name: 'wiremock' }, spec: { ports: [{ port: 8080, name: 'http' }] } },
      { metadata: { name: 'zp-ui-backend' }, spec: { ports: [{ port: 9000 }] } },
    ]);
    expect(t.map(x => [x.address, x.kind])).toEqual([
      ['postgres:5432', 'postgres'], ['http://wiremock:8080', 'http'], ['zp-ui-backend:9000', 'tcp']]);
  });
});
