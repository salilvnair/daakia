import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { AllTabsMenu, type ListedTab } from './AllTabsMenu';

const NOW = Date.now();
const tab = (id: string, name: string, extra: Partial<ListedTab> = {}): ListedTab =>
  ({ id, name, searchText: `${name} ${extra.host ?? ''}`, ...extra });

const open: ListedTab[] = [
  tab('a', 'Create payment intent', { groupId: 'g1', host: 'api.pay.internal', at: NOW }),
  tab('b', 'Payment status', { groupId: 'g1', host: 'api.pay.internal', at: NOW - 120_000 }),
  tab('c', 'Price feed', { host: 'stream.acme.io', at: NOW - 3 * 3_600_000 }),
];
const closed: ListedTab[] = [tab('x', 'Delete test customer', { host: 'api.pay.internal', at: NOW - 11 * 3_600_000 })];
const groups = [{ id: 'g1', name: 'Payments', color: 'var(--color-warning)', collapsed: false }];

function mount(handlers: Partial<Parameters<typeof AllTabsMenu>[0]> = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const props = {
    anchor: new DOMRect(500, 0, 20, 20), tabs: open, groups, closed, activeTabId: 'a',
    renderBadge: () => <span>GET</span>,
    onPick: vi.fn(), onCloseTab: vi.fn(), onReopen: vi.fn(), onDismiss: vi.fn(),
    ...handlers,
  };
  act(() => { createRoot(host).render(<AllTabsMenu {...props} />); });
  return props;
}
const menu = () => document.querySelector('.dk-alltabs') as HTMLElement;
const names = () => [...menu().querySelectorAll('.dk-alltabs__name')].map(n => n.textContent);
const type = (value: string) => act(() => {
  const input = menu().querySelector('input')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const section = (title: string) =>
  [...menu().querySelectorAll<HTMLButtonElement>('.dk-alltabs__section')].find(b => b.textContent?.startsWith(title))!;

describe('the tab list', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('lists open tabs group by group, then the closed ones, each with where it points and when', () => {
    mount();
    expect(names()).toEqual(['Create payment intent', 'Payment status', 'Price feed', 'Delete test customer']);
    expect(menu().querySelector('.dk-alltabs__group')?.textContent).toBe('Payments2');
    const text = menu().textContent!;
    expect(text).toContain('api.pay.internal');
    expect(text).toContain('in front');
    expect(text).toContain('2m ago');
    expect(text).toContain('11h ago');
    expect(text).toContain('Reopen');
  });

  it('folds a section, and a search opens it again', () => {
    mount();
    act(() => { section('Open tabs').click(); });
    expect(names()).toEqual(['Delete test customer']);
    expect(section('Open tabs').getAttribute('aria-expanded')).toBe('false');
    type('price');
    expect(names()).toEqual(['Price feed']);
    act(() => { section('Open tabs').click(); });
  });

  it('runs the actions at the top and closes itself', () => {
    const onGroupByProtocol = vi.fn();
    const p = mount({ onGroupByProtocol, onManageWorkspaces: vi.fn() });
    const action = [...menu().querySelectorAll('button')].find(b => b.textContent === 'Group tabs by protocol')!;
    act(() => { action.click(); });
    expect(onGroupByProtocol).toHaveBeenCalled();
    expect(p.onDismiss).toHaveBeenCalled();
  });

  it('shows no actions it was not given', () => {
    mount();
    expect(menu().querySelector('.dk-alltabs__actions')).toBeNull();
  });
});
