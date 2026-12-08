/**
 * Back, where you have been, and All pods — the pod page's way out.
 *
 * Back walks the way you came, tab by tab and pod by pod (see `navBack`).
 * The arrow beside it lists every place, newest first, so a jump five places
 * back is one click; All pods, or Alt+Home, is home from anywhere.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useK8sStore, type DetailTab, type NavEntry } from '../../store/k8s-store';
import { useTabsStore } from '../../store/tabs-store';
import { useDk8sSearchStore } from '../../store/dk8s-search-store';
import { useKeyboardShortcut } from '../../hooks/useKeyboardShortcut';
import { ChevronLeftIcon, ChevronDownIcon, LayoutGridIcon } from '../../icons';
import { placesBack } from './pod-nav';
import { ACCENT, ACCENT_SOFT, ACCENT_EDGE } from './tone';

/** Back, as a function: the Escape handler on the pod page uses it too. */
export function usePodBack() {
  const detail = useK8sStore(s => s.detail);
  const detailTab = useK8sStore(s => s.detailTab);
  const navBack = useK8sStore(s => s.navBack);
  const cameFromSearch = useDk8sSearchStore(s => s.cameFromSearch);
  const returnToSearch = useDk8sSearchStore(s => s.returnToSearch);
  const places = useMemo(() => placesBack(navBack, detail, detailTab), [navBack, detail, detailTab]);

  const goTo = useCallback((index: number) => {
    let i = index;
    for (;;) {
      const k = useK8sStore.getState();
      const entry = i >= 0 ? k.popNavTo(i) : undefined;
      if (!entry) {
        k.closeDetail();
        if (cameFromSearch) returnToSearch();
        return;
      }
      if (entry.kind === 'search') { k.closeDetail(); returnToSearch(); return; }
      if (entry.kind === 'app') {
        const tabs = useTabsStore.getState();
        if (tabs.tabs.some(t => t.id === entry.tabId)) { tabs.setActiveTab(entry.tabId); return; }
        /* That Daakia tab has since been closed: the place before it. */
        const next = placesBack(useK8sStore.getState().navBack, useK8sStore.getState().detail, useK8sStore.getState().detailTab)[0];
        i = next ? next.index : -1;
        continue;
      }
      return; /* a pod or the grid: popNavTo opened it */
    }
  }, [cameFromSearch, returnToSearch]);

  const goBack = useCallback(() => {
    const next = placesBack(useK8sStore.getState().navBack, useK8sStore.getState().detail, useK8sStore.getState().detailTab)[0];
    goTo(next ? next.index : -1);
  }, [goTo]);

  return { places, goTo, goBack, cameFromSearch, detail };
}

const samePodAs = (a: { name: string; namespace: string }, b?: { name: string; namespace: string }) =>
  !!b && a.name === b.name && a.namespace === b.namespace;

function placeName(entry: NavEntry | undefined, cameFromSearch: boolean, appName: (id: string) => string | undefined,
                   here: { name: string; namespace: string } | undefined, tabName: (t: DetailTab) => string): string {
  if (!entry) return cameFromSearch ? 'search results' : 'pods';
  if (entry.kind === 'pods') return 'pods';
  if (entry.kind === 'search') return 'search results';
  if (entry.kind === 'app') return appName(entry.tabId) ?? 'the previous tab';
  return samePodAs(entry.pod, here) ? tabName(entry.tab) : `${entry.pod.name} · ${tabName(entry.tab)}`;
}

export function PodNav({ tabName }: { tabName: (t: DetailTab) => string }) {
  const { places, goTo, goBack, cameFromSearch, detail } = usePodBack();
  const goAllPods = useK8sStore(s => s.goAllPods);
  const appTabs = useTabsStore(s => s.tabs);
  const appName = (id: string) => appTabs.find(t => t.id === id)?.name;
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useKeyboardShortcut('dk8s.all-pods', { key: 'Home', altKey: true }, (e) => { e.preventDefault(); goAllPods(); }, 'All pods', [goAllPods]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    /* preventDefault tells the pod page the key is taken (`escapeIsTaken`):
       the list may already be gone from the DOM by the time it asks. */
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const backTo = placeName(places[0]?.entry, cameFromSearch, appName, detail, tabName);
  const backLabel = `Back to ${backTo}`;

  return (
    <div ref={wrapRef} className="relative flex items-center gap-2 flex-shrink-0">
      <div className="flex items-stretch rounded-md overflow-hidden" style={{ border: '1px solid var(--color-surface-border)', height: 28 }}>
        <button type="button" onClick={goBack} title={`${backLabel} (Esc). All pods, or Alt+Home, goes straight home.`}
                className="flex items-center gap-1 pl-1.5 pr-2 cursor-pointer border-none bg-transparent text-[12px] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] max-w-[220px]">
          <ChevronLeftIcon size={14} />
          <span className="truncate">{backLabel}</span>
        </button>
        <button type="button" onClick={() => setOpen(o => !o)} aria-label="Where you have been" aria-expanded={open}
                className="flex items-center justify-center w-6 cursor-pointer border-none text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
                style={{ borderLeft: '1px solid var(--color-surface-border)', background: open ? 'var(--color-surface-hover)' : 'transparent' }}>
          <ChevronDownIcon size={11} />
        </button>
      </div>
      <button type="button" onClick={goAllPods} title="All pods (Alt+Home)"
              className="flex items-center gap-1.5 px-2 rounded-md cursor-pointer text-[12px] font-semibold"
              style={{ height: 28, color: ACCENT, background: ACCENT_SOFT, border: `1px solid ${ACCENT_EDGE}` }}>
        <LayoutGridIcon size={13} />
        All pods
      </button>

      {open && (
        <div role="menu" aria-label="Where you have been"
             className="absolute left-0 top-[34px] z-50 w-[360px] p-1.5 rounded-lg flex flex-col gap-px"
             style={{ background: 'var(--color-surface-elevated, var(--color-surface))', border: '1px solid var(--color-surface-border)', boxShadow: '0 16px 40px rgba(0,0,0,.45)' }}>
          <span className="px-2.5 pt-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Where you have been</span>
          {places.length === 0 && (
            <span className="px-2.5 py-1.5 text-[12px] text-[var(--color-text-muted)]">Nowhere else yet: Back goes to the {backTo}.</span>
          )}
          {places.map(({ index, entry }) => (
            <button key={index} type="button" role="menuitem"
                    onClick={() => { setOpen(false); goTo(index); }}
                    className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-md cursor-pointer border-none bg-transparent text-left hover:bg-[var(--color-surface-hover)]">
              <span className="w-[52px] flex-shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                {entry.kind === 'pod' ? (samePodAs(entry.pod, detail) ? 'Tab' : 'Pod') : entry.kind === 'pods' ? 'Pods' : entry.kind === 'search' ? 'Search' : 'Daakia'}
              </span>
              <span className="flex flex-col gap-0.5 min-w-0">
                <span className={`truncate text-[12px] text-[var(--color-text-primary)] ${entry.kind === 'pod' && !samePodAs(entry.pod, detail) ? 'font-mono' : ''}`}>
                  {entry.kind === 'pod' ? (samePodAs(entry.pod, detail) ? tabName(entry.tab) : entry.pod.name) : entry.kind === 'pods' ? 'The pods' : entry.kind === 'search' ? 'Search results' : (appName(entry.tabId) ?? 'A Daakia tab')}
                </span>
                {entry.kind === 'pod' && !samePodAs(entry.pod, detail) && (
                  <span className="text-[11px] text-[var(--color-text-muted)]">{tabName(entry.tab)} · {entry.pod.namespace}</span>
                )}
              </span>
            </button>
          ))}
          <div className="h-px my-1 mx-1.5" style={{ background: 'var(--color-surface-border)' }} />
          <button type="button" role="menuitem" onClick={() => { setOpen(false); goAllPods(); }}
                  className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-md cursor-pointer border-none bg-transparent text-left text-[12px] font-semibold hover:bg-[var(--color-surface-hover)]"
                  style={{ color: ACCENT }}>
            <LayoutGridIcon size={13} />
            <span className="flex-1">All pods</span>
            <span className="font-mono text-[11px] font-normal text-[var(--color-text-muted)]">Alt+Home</span>
          </button>
        </div>
      )}
    </div>
  );
}
