import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

const posted: Record<string, unknown>[] = [];
vi.mock('../../vscode', () => ({
  postMsg: (m: Record<string, unknown>) => { posted.push(m); },
  getVsCodeApi: () => ({ postMessage: () => {}, getState: () => undefined, setState: () => {} }),
}));
const audited: unknown[] = [];
vi.mock('../../store/ui-audit-store', () => ({ logUiEvent: (...a: unknown[]) => { audited.push(a); } }));

import { ConnectivityTab } from './ConnectivityTab';
import { useK8sStore } from '../../store/k8s-store';
import { useUiStateStore } from '../../store/ui-state-store';
import { CONN_RECENT_PREF, parseRecent } from '../../store/dk8s-conn-store';

const pod = { context: 'kind-dk8s-lab', namespace: 'com-zp-dev', pod: 'zp-python-0' };
const reply = (data: unknown) => act(async () => { window.dispatchEvent(new MessageEvent('message', { data })); });
const type = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim().startsWith(label)) as HTMLButtonElement;
const input = (label: string) => document.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
const text = () => document.body.textContent ?? '';

let root: Root;
function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<ConnectivityTab />));
}

describe('the Connectivity tab', () => {
  beforeEach(() => {
    posted.length = 0; audited.length = 0; document.body.innerHTML = '';
    useUiStateStore.setState(s => ({ prefs: { ...s.prefs, [CONN_RECENT_PREF]: '' } }));
    useK8sStore.setState({
      detail: { name: pod.pod, namespace: pod.namespace, context: pod.context, containers: [{ name: 'app' }] } as never,
      logContainer: undefined,
    });
  });

  it('lists what the pod talks to, by variable name, and tests one with a click', async () => {
    mount();
    const ask = posted.find(m => m.type === 'py:conn:targets')!;
    expect(ask).toMatchObject({ ...pod, container: 'app' });
    await reply({ type: 'py:conn:targets', reqId: ask.reqId,
      env: [{ address: 'postgres:5432', kind: 'postgres', from: 'SPRING_DATASOURCE_URL', source: 'env' }],
      services: [{ address: 'http://wiremock:8080', kind: 'http', from: 'Service wiremock', source: 'service' }] });
    expect(text()).toContain('SPRING_DATASOURCE_URL');
    expect(text()).toContain('Services in com-zp-dev');
    expect(text()).toContain('Check all 2');

    await act(async () => { button('postgres:5432').click(); });
    const sent = posted.find(m => m.type === 'py:conn')!;
    expect(sent).toMatchObject({ kind: 'proto', protocol: 'postgres', url: 'postgres:5432' });
    expect(JSON.stringify(audited)).not.toContain('postgres:5432');
    expect(JSON.stringify(audited)).toContain('"protocol":"postgres"');

    await reply({ type: 'py:conn', reqId: sent.reqId, result: {
      kind: 'proto', protocol: 'postgres', url: 'postgres:5432', ok: true,
      dns: { ok: true, ms: 2, host: 'postgres', addresses: ['10.0.3.12'] },
      tcp: { ok: true, ms: 1, to: 'postgres:5432' }, http: { ok: false },
      proto: { ok: true, ms: 6, label: 'PostgreSQL', summary: 'PostgreSQL answered · asks for a SCRAM-SHA-256 password',
        facts: [{ label: 'Login', value: 'SCRAM-SHA-256' }] },
    } });
    expect(text()).toContain('PostgreSQL answered · asks for a SCRAM-SHA-256 password');
    expect(text()).toContain('SCRAM-SHA-256');
    expect(parseRecent(useUiStateStore.getState().prefs[CONN_RECENT_PREF])).toEqual([{ kind: 'proto', protocol: 'postgres', url: 'postgres:5432' }]);
    act(() => root.unmount());
  });

  it('sends a POST with its headers and body, and labels a JSON body', async () => {
    mount();
    await act(async () => { button('POST').click(); });
    type(input('URL'), 'https://orders.internal/v1/orders');
    await act(async () => { button('Body').click(); });
    const body = document.querySelector('textarea[aria-label="Request body"]') as HTMLTextAreaElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(body, '{"id":1}');
      body.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { button('Run').click(); });
    const sent = posted.find(m => m.type === 'py:conn')!;
    expect(sent).toMatchObject({ url: 'https://orders.internal/v1/orders', method: 'POST', body: '{"id":1}', headers: [{ key: 'Content-Type', value: 'application/json' }] });
    expect(JSON.stringify(audited)).not.toContain('orders.internal');
    act(() => root.unmount());
  });

  it('a failure says where it failed, and the rest are skipped', async () => {
    mount();
    type(input('URL'), 'https://billing.internal/health');
    type(input('Proxy'), 'http://proxy.internal:3128');
    await act(async () => { button('Run').click(); });
    const sent = posted.find(m => m.type === 'py:conn')!;
    await reply({ type: 'py:conn', reqId: sent.reqId, result: {
      url: 'https://billing.internal/health', proxy: 'http://proxy.internal:3128', proxyFrom: 'given', ok: false,
      dns: { ok: true, ms: 4, host: 'proxy.internal', addresses: ['10.0.0.9'] },
      tcp: { ok: false, ms: 3001, to: 'proxy.internal:3128', error: 'timed out' },
      http: { ok: false },
    } });
    expect(text()).toContain('Not reached: failed at TCP · proxy');
    expect(text()).toContain('timed out');
    expect(text()).toContain('HTTP · skipped');
    act(() => root.unmount());
  });

  it('a database: host and its usual port', async () => {
    mount();
    await act(async () => { button('Redis').click(); });
    type(input('Host'), 'redis-master');
    await act(async () => { button('Run').click(); });
    expect(posted.find(m => m.type === 'py:conn')).toMatchObject({ kind: 'proto', protocol: 'redis', url: 'redis-master:6379' });
    act(() => root.unmount());
  });
});
