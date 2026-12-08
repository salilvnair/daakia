import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

const posted: Record<string, unknown>[] = [];
vi.mock('../../vscode', () => ({
  postMsg: (m: Record<string, unknown>) => { posted.push(m); },
  getVsCodeApi: () => ({ postMessage: () => {}, getState: () => undefined, setState: () => {} }),
}));
import { ShareWorkspaceModal } from './ShareWorkspaceModal';
import { useWorkspaceStore, type Workspace } from '../../store/workspace-store';

const ws = { id: 'ws-pay', name: 'Payments API', shared: 1 } as Workspace;

let host: HTMLDivElement;
let root: Root;
const text = () => document.body.textContent ?? '';
const button = (label: string) =>
  [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
const box = (name: string) =>
  [...document.body.querySelectorAll('label')].find(l => l.textContent?.includes(name))?.querySelector('input, [role="checkbox"], button') as HTMLElement;

describe('sharing one workspace with several teams', () => {
  beforeEach(() => {
    posted.length = 0;
    useWorkspaceStore.setState({
      remotes: [
        { id: 'main', name: 'Your remote', people: 3, members: [] },
        { id: 'team-a', name: 'Platform team', people: 5, members: [] },
        { id: 'team-b', name: 'Checkout squad', people: 10, members: [] },
      ],
      shareTargets: { 'ws-pay': ['team-a'] },
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('shows every remote, its people, and where the workspace goes now', () => {
    act(() => root.render(<ShareWorkspaceModal workspace={ws} onClose={() => {}} />));
    expect(text()).toContain('Platform team');
    expect(text()).toContain('5 people');
    expect(text()).toContain('Checkout squad');
    expect(text()).toContain('10 people');
    expect(text()).toContain('Read-only for 5 people on Platform team.');
    // Nothing changed yet: nothing to send.
    expect((button('Share with Platform team') as HTMLButtonElement).disabled).toBe(true);
  });

  it('adds a second team, says so, and sends exactly the ticked remotes', () => {
    const onClose = vi.fn();
    act(() => root.render(<ShareWorkspaceModal workspace={ws} onClose={onClose} />));
    act(() => { box('Checkout squad').click(); });
    expect(text()).toContain('Added on next sync');
    expect(text()).toContain('Read-only for 15 people on Platform team and Checkout squad.');
    act(() => { button('Share with 2 remotes')!.click(); });
    expect(posted).toEqual([{ type: 'setWorkspaceShared', id: 'ws-pay', targets: ['team-a', 'team-b'] }]);
    expect(onClose).toHaveBeenCalled();
  });

  it('unticking the last one stops sharing', () => {
    act(() => root.render(<ShareWorkspaceModal workspace={ws} onClose={() => {}} />));
    act(() => { box('Platform team').click(); });
    expect(text()).toContain('Removed on next sync');
    expect(text()).toContain('Only you will see it.');
    act(() => { button('Stop sharing')!.click(); });
    expect(posted).toEqual([{ type: 'setWorkspaceShared', id: 'ws-pay', targets: [] }]);
  });

  it('points to Git Sync when there is nowhere to share to', () => {
    useWorkspaceStore.setState({ remotes: [], shareTargets: {} });
    act(() => root.render(<ShareWorkspaceModal workspace={{ ...ws, shared: 0 }} onClose={() => {}} />));
    expect(button('Open Git Sync settings')).toBeTruthy();
  });
});
