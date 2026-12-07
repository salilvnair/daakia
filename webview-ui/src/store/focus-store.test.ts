/**
 * Focus hides tabs, never loses them: the tab in front is always one the strip
 * shows, closing what focus was on ends it, and presentation sizes its text
 * within its bounds.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useTabsStore } from './tabs-store';
import { useFocusStore, inFocus, PRESENT_MAX, PRESENT_MIN } from './focus-store';
import { useAppSettingsStore } from './app-settings-store';

const st = () => useTabsStore.getState();
const f = () => useFocusStore.getState();
const shown = () => st().tabs.filter(t => inFocus(t, f())).map(t => t.name);

const open = (name: string) => { st().addTab({ protocol: 'rest', name }); return st().activeTabId; };

describe('focus mode', () => {
  beforeEach(() => {
    useFocusStore.setState({ mode: 'normal', tabId: undefined, groupId: undefined, joined: [] });
    useTabsStore.setState({ tabs: [], tabGroups: [], activeTabId: '' });
    useTabsStore.setState({ closedTabs: [], recentTabIds: [] });
  });

  it('on a tab: shows only it, and a tab opened or switched to joins', () => {
    const a = open('A');
    open('B');
    const c = open('C');
    f().focusTab(a);
    expect(st().activeTabId).toBe(a);
    expect(shown()).toEqual(['A']);

    open('New');
    expect(shown()).toEqual(['A', 'New']);

    st().setActiveTab(c);
    expect(shown()).toEqual(['A', 'C', 'New']);
  });

  it('on a group: shows its tabs, opens it if folded, and ends when nothing in focus is left', () => {
    const a = open('A');
    const b = open('B');
    open('Other');
    const g = st().createTabGroup([a, b], 'Payments');
    st().toggleTabGroup(g, true);
    f().focusGroup(g);
    expect(f().mode).toBe('focus-group');
    expect(st().tabGroups[0].collapsed).toBe(false);
    expect(shown()).toEqual(['A', 'B']);

    st().closeTab(a);
    expect(f().mode).toBe('focus-group');
    st().closeTab(b);
    expect(f().mode).toBe('normal');
  });

  it('a closed tab leaves the focus, and Exit shows everything again', () => {
    const a = open('A');
    open('B');
    f().focusTab(a);
    const n = open('New');
    expect(f().joined).toEqual([n]);
    st().closeTab(n);
    expect(f().joined).toEqual([]);
    f().exit();
    expect(shown()).toEqual(['A', 'B']);
  });
});

describe('presentation mode', () => {
  it('sizes text by 10 within its bounds, and hides no tabs', () => {
    useAppSettingsStore.setState(s => ({ settings: { ...s.settings, presentationZoom: PRESENT_MAX - 5 } }));
    f().present();
    f().zoomBy(1);
    expect(useAppSettingsStore.getState().settings.presentationZoom).toBe(PRESENT_MAX);
    f().zoomBy(1);
    expect(useAppSettingsStore.getState().settings.presentationZoom).toBe(PRESENT_MAX);

    useAppSettingsStore.setState(s => ({ settings: { ...s.settings, presentationZoom: PRESENT_MIN } }));
    f().zoomBy(-1);
    expect(useAppSettingsStore.getState().settings.presentationZoom).toBe(PRESENT_MIN);

    expect(inFocus({ id: 'x' }, f())).toBe(true);
    f().exit();
    expect(f().mode).toBe('normal');
  });
});
