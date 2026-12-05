import { describe, it, expect } from 'vitest';
import { tabHost, timeAgo } from './tab-search';

describe('tabHost', () => {
  it('names the host of a full URL, port and all', () => {
    expect(tabHost('https://api.pay.internal/v1/payments?id=3')).toBe('api.pay.internal');
    expect(tabHost('http://localhost:8088/health')).toBe('localhost:8088');
    expect(tabHost('wss://stream.acme.io/prices')).toBe('stream.acme.io');
  });

  it('reads a bare endpoint as host:port, the way gRPC takes it', () => {
    expect(tabHost('inventory:50051')).toBe('inventory:50051');
    expect(tabHost('graph.acme.io/graphql')).toBe('graph.acme.io');
  });

  it('names the variable a URL starts with', () => {
    expect(tabHost('{{baseUrl}}/users')).toBe('{{baseUrl}}');
    expect(tabHost('{{ host }}/a')).toBe('{{host}}');
  });

  it('names nothing when there is nothing to name', () => {
    expect(tabHost('')).toBe('');
    expect(tabHost(undefined)).toBe('');
    expect(tabHost('   ')).toBe('');
  });
});

describe('timeAgo', () => {
  const now = 1_000_000_000_000;
  it('counts up through seconds, minutes, hours and days', () => {
    expect(timeAgo(now - 2_000, now)).toBe('just now');
    expect(timeAgo(now - 8_000, now)).toBe('8s ago');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5m ago');
    expect(timeAgo(now - 11 * 3_600_000, now)).toBe('11h ago');
    expect(timeAgo(now - 12 * 86_400_000, now)).toBe('12d ago');
  });

  it('says nothing without a time', () => {
    expect(timeAgo(undefined, now)).toBe('');
    expect(timeAgo(0, now)).toBe('');
  });
});
