/**
 * Focus mode and presentation mode.
 *
 * ── Focus ──
 *
 * Hides every tab but one, or every tab but one group's. Nothing else goes:
 * the rail, the collections and history beside it and the env selector stay,
 * because focus is about the tab strip being noise, not the tools. (Settings →
 * Keymap can make it hide the sidebar too.)
 *
 * A tab you open, duplicate or switch to while focused joins the focus. The
 * alternative — a new tab landing hidden, or the active tab being one the strip
 * does not show — leaves somebody looking at a request they cannot find in the
 * strip in front of them.
 *
 * ── Presentation ──
 *
 * IntelliJ's: no chrome at all, the request and response larger, and a pill to
 * size the text. The size is a setting, so the next presentation starts where
 * the last one was left.
 *
 * Both end on Escape (rebindable), from the right-click menu anywhere, or from
 * the Exit button on screen. Neither is remembered across a reload: coming back
 * to a window with most of it hidden, and no memory of hiding it, is the bug.
 */
import { create } from 'zustand';
import { useTabsStore } from './tabs-store';
import { useAppSettingsStore } from './app-settings-store';
import { resolveCombo, formatCombo, type KeyCombo } from '../services/keyboard';

export type ViewMode = 'normal' | 'focus-tab' | 'focus-group' | 'presentation';

/** The sizes presentation offers, in percent. */
export const PRESENT_SIZES = [115, 125, 135, 145, 155, 165, 175] as const;
export const PRESENT_MIN = 115;
export const PRESENT_MAX = 175;
export const PRESENT_DEFAULT = 135;

/** Default keys, registered in App and listed in Settings → Keymap under View. */
export const MODE_KEYS: Record<string, KeyCombo> = {
  'view.focus-tab': { key: 'f', altKey: true },
  'view.focus-group': { key: 'f', altKey: true, shiftKey: true },
  'view.presentation': { key: 'p', altKey: true, shiftKey: true },
  'view.exit-mode': { key: 'Escape' },
  'view.present-larger': { key: '=', altKey: true },
  'view.present-smaller': { key: '-', altKey: true },
};

/** The keys in force for a mode shortcut, as a menu shows them; empty when unbound. */
export function modeKeys(id: keyof typeof MODE_KEYS): string {
  const c = resolveCombo(id, MODE_KEYS[id]);
  return c ? formatCombo(c) : '';
}

interface FocusState {
  mode: ViewMode;
  /** The tab focus is on (focus-tab). */
  tabId?: string;
  /** The group focus is on (focus-group). */
  groupId?: string;
  /** Tabs opened, duplicated or switched to while focused. */
  joined: string[];
  focusTab: (tabId: string) => void;
  focusGroup: (groupId: string) => void;
  present: () => void;
  exit: () => void;
  /** Presentation text size, by a step of 10 either way. */
  zoomBy: (step: 1 | -1) => void;
}

interface FocusableTab { id: string; groupId?: string }

/**
 * Whether a tab is shown in the strip under the current mode.
 *
 * Presentation hides the strip altogether, so every tab counts as shown: it is
 * not filtering tabs, it is hiding chrome.
 */
export function inFocus(tab: FocusableTab, s: Pick<FocusState, 'mode' | 'tabId' | 'groupId' | 'joined'>): boolean {
  if (s.mode === 'focus-tab') return tab.id === s.tabId || s.joined.includes(tab.id);
  if (s.mode === 'focus-group') return (!!s.groupId && tab.groupId === s.groupId) || s.joined.includes(tab.id);
  return true;
}

export const isFocusing = (mode: ViewMode) => mode === 'focus-tab' || mode === 'focus-group';

export const useFocusStore = create<FocusState>((set, get) => ({
  mode: 'normal',
  joined: [],

  focusTab: (tabId) => {
    useTabsStore.getState().setActiveTab(tabId);
    set({ mode: 'focus-tab', tabId, groupId: undefined, joined: [] });
  },

  focusGroup: (groupId) => {
    const tabs = useTabsStore.getState();
    const active = tabs.tabs.find(t => t.id === tabs.activeTabId);
    /* Land on one of the group's own tabs, so focusing does not join whatever was in front. */
    if (active?.groupId !== groupId) {
      const first = tabs.tabs.find(t => t.groupId === groupId);
      if (!first) return;
      tabs.setActiveTab(first.id);
    }
    /* A folded group would focus on a chip; open it. */
    const group = tabs.tabGroups.find(g => g.id === groupId);
    if (group?.collapsed) tabs.toggleTabGroup(groupId, false);
    set({ mode: 'focus-group', groupId, tabId: undefined, joined: [] });
  },

  present: () => set({ mode: 'presentation', tabId: undefined, groupId: undefined, joined: [] }),

  exit: () => {
    if (get().mode === 'normal') return;
    set({ mode: 'normal', tabId: undefined, groupId: undefined, joined: [] });
  },

  zoomBy: (step) => {
    const { settings, save } = useAppSettingsStore.getState();
    const now = settings.presentationZoom ?? PRESENT_DEFAULT;
    const next = Math.max(PRESENT_MIN, Math.min(PRESENT_MAX, now + step * 10));
    if (next !== now) save({ presentationZoom: next });
  },
}));

/*
  Keep the focus honest as tabs come and go.

  - A tab you open or switch to joins: a new tab, a duplicate, a request opened
    from Collections, Settings opened from the rail.
  - A tab that closes leaves. If it was in front, the store puts its neighbour
    in front, and that neighbour may be hidden; the front moves to a tab in
    focus instead, rather than the neighbour joining by accident.
  - When nothing in focus is left open, focus ends rather than showing an empty
    strip with everything hidden behind it.
*/
/*
  What this listener saw last. Not the `prev` zustand hands over: the store's own
  listeners write during a close (dropping an emptied group), and the nested
  call's `prev` is already past the close, so it would read as a plain switch.
*/
let seen: { order: string[]; active: string } = { order: [], active: '' };

useTabsStore.subscribe(() => {
  /* The store as it is now: a nested call may already have moved past the state this call was for. */
  const s = useTabsStore.getState();
  const last = seen;
  if (s.activeTabId === last.active && s.tabs.length === last.order.length && s.tabs.every((t, i) => t.id === last.order[i])) return;
  seen = { order: s.tabs.map(t => t.id), active: s.activeTabId };
  const f = useFocusStore.getState();
  if (!isFocusing(f.mode)) return;

  const open = new Set(s.tabs.map(t => t.id));
  let joined = f.joined.filter(id => open.has(id));
  const kept = { ...f, joined };
  const visible = s.tabs.filter(t => inFocus(t, kept));
  const active = s.tabs.find(t => t.id === s.activeTabId);
  const frontClosed = !!last.active && last.active !== s.activeTabId && !open.has(last.active);

  if (active && !inFocus(active, kept)) {
    if (frontClosed) {
      if (!visible.length) { f.exit(); return; }
      /* The one nearest where the closed tab stood. */
      const at = last.order.indexOf(last.active);
      const nearest = [...visible].sort((x, y) =>
        Math.abs(last.order.indexOf(x.id) - at) - Math.abs(last.order.indexOf(y.id) - at))[0];
      if (joined.length !== f.joined.length) useFocusStore.setState({ joined });
      useTabsStore.getState().setActiveTab(nearest.id);
      return;
    }
    joined = [...joined, active.id];
  }

  if (!s.tabs.some(t => inFocus(t, { ...f, joined }))) {
    f.exit();
    return;
  }
  if (joined.length !== f.joined.length || joined.some((id, i) => id !== f.joined[i])) {
    useFocusStore.setState({ joined });
  }
});
