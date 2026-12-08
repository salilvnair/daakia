/**
 * Every open tab in one list — the way to one tab among a hundred without
 * scrolling the strip. Chrome's Tab Search, Edge's tab menu.
 *
 * At the top, what you do to tabs as a whole: group them, manage the
 * workspaces they live in. Then a search, then two sections that fold: the
 * open tabs, as the strip has them, group by group; and the tabs closed
 * recently, which reopen from here. Each row says where the tab points and
 * when it was last in front. Typing searches names and URLs across all of it
 * and opens both sections. Arrow keys move, Enter opens, Escape closes; every
 * open tab has its own close button.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDownIcon, CloseIcon, LayersIcon, LayoutGridIcon, SearchIcon } from '../../icons';
import type { TabGroup } from '../../services/tabs/tab-groups';
import { formatCombo, resolveCombo } from '../../services/keyboard';
import { timeAgo } from './tab-search';

export interface ListedTab {
  id: string;
  name: string;
  groupId?: string;
  pinned?: boolean;
  searchText: string;
  /** Where it points — a host, an endpoint, a variable. Omitted when nothing. */
  host?: string;
  /** Last in front (open tabs) or closed (closed tabs), epoch ms. */
  at?: number;
}

type Row = { kind: 'open' | 'closed'; tab: ListedTab; key: string };
type Block = { key: string; title?: string; color?: string; rows: Row[] };

/* Which sections are folded, for as long as the panel lives. */
const folded = { open: false, closed: false };

export const ALL_TABS_SHORTCUT = { id: 'app.all-tabs', combo: { key: 'l', altKey: true } } as const;

export function AllTabsMenu({
  anchor, tabs, groups, closed, activeTabId, renderBadge, onPick, onCloseTab, onReopen, onDismiss,
  onGroupByProtocol, onManageWorkspaces,
}: {
  anchor: DOMRect;
  tabs: ListedTab[];
  groups: TabGroup[];
  closed: ListedTab[];
  activeTabId: string;
  renderBadge: (id: string) => ReactNode;
  onPick: (id: string) => void;
  onCloseTab: (id: string) => void;
  onReopen: (id: string) => void;
  onDismiss: () => void;
  onGroupByProtocol?: () => void;
  onManageWorkspaces?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [fold, setFold] = useState(() => ({ ...folded }));
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const q = query.trim().toLowerCase();
  const hit = (t: ListedTab) => !q || t.searchText.toLowerCase().includes(q);
  const now = Date.now();
  const shortcut = useMemo(() => {
    const combo = resolveCombo(ALL_TABS_SHORTCUT.id, { ...ALL_TABS_SHORTCUT.combo });
    return combo ? formatCombo(combo) : '';
  }, []);

  /* Searching opens both: a hit inside a folded section is a hit you cannot see. */
  const openShown = !!q || !fold.open;
  const closedShown = !!q || !fold.closed;
  const toggle = (which: 'open' | 'closed') => setFold(f => {
    const next = { ...f, [which]: !f[which] };
    folded.open = next.open;
    folded.closed = next.closed;
    return next;
  });

  /* Open tabs as the strip has them: each group where its tabs are, then the rest. */
  const openBlocks = useMemo<Block[]>(() => {
    const byGroup = new Map(groups.map(g => [g.id, g]));
    const blocks: Block[] = [];
    const loose: Row[] = [];
    for (const t of tabs.filter(hit)) {
      const row: Row = { kind: 'open', tab: t, key: `o:${t.id}` };
      const g = t.groupId ? byGroup.get(t.groupId) : undefined;
      if (!g) { loose.push(row); continue; }
      let b = blocks.find(x => x.key === g.id);
      if (!b) { b = { key: g.id, title: g.name || 'Unnamed group', color: g.color, rows: [] }; blocks.push(b); }
      b.rows.push(row);
    }
    if (loose.length) blocks.push({ key: 'loose', title: blocks.length ? 'Not in a group' : undefined, rows: loose });
    return blocks;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, groups, q]);
  const closedRows = useMemo<Row[]>(
    () => closed.filter(hit).map(t => ({ kind: 'closed', tab: t, key: `c:${t.id}` })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [closed, q],
  );
  const openCount = openBlocks.reduce((n, b) => n + b.rows.length, 0);
  const flat = [...(openShown ? openBlocks.flatMap(b => b.rows) : []), ...(closedShown ? closedRows : [])];

  useEffect(() => {
    /* Start on the tab in front, so Enter on an empty search keeps you where you are. */
    const at = q ? 0 : flat.findIndex(r => r.kind === 'open' && r.tab.id === activeTabId);
    setCursor(Math.max(0, at));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  useEffect(() => { if (cursor >= flat.length) setCursor(Math.max(0, flat.length - 1)); }, [flat.length, cursor]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${cursor}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [cursor]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) onDismiss(); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [onDismiss]);

  const choose = (row: Row) => (row.kind === 'open' ? onPick(row.tab.id) : onReopen(row.tab.id));
  const width = 400;
  const left = Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8));
  const top = anchor.bottom + 4;
  let n = -1;

  const renderRow = (row: Row) => {
    n += 1;
    const i = n;
    const t = row.tab;
    const isActive = row.kind === 'open' && t.id === activeTabId;
    const when = isActive ? 'in front' : timeAgo(t.at, now);
    return (
      <div
        key={row.key}
        data-row={i}
        role="option"
        aria-selected={i === cursor}
        aria-current={isActive || undefined}
        className={`dk-alltabs__row${i === cursor ? ' is-cursor' : ''}${isActive ? ' is-active' : ''}${row.kind === 'closed' ? ' is-closed' : ''}`}
        onMouseEnter={() => setCursor(i)}
        onClick={() => choose(row)}
      >
        <span className="dk-alltabs__badge" aria-hidden="true">{renderBadge(t.id)}</span>
        <span className="dk-alltabs__text">
          <span className="dk-alltabs__name">{t.name}</span>
          {(t.host || when) && (
            <span className="dk-alltabs__meta">
              {t.host && <span className="dk-alltabs__host">{t.host}</span>}
              {t.host && when && <span className="dk-alltabs__sep" />}
              {when && <span className="dk-alltabs__when">{when}</span>}
            </span>
          )}
        </span>
        {row.kind === 'closed' ? (
          <span className="dk-alltabs__reopen">Reopen</span>
        ) : !t.pinned && (
          <button
            type="button"
            className="dk-alltabs__close"
            aria-label={`Close ${t.name}`}
            title="Close tab"
            onClick={e => { e.stopPropagation(); onCloseTab(t.id); }}
          >
            <CloseIcon size={14} />
          </button>
        )}
      </div>
    );
  };

  const head = (which: 'open' | 'closed', title: string, count: number, shown: boolean) => (
    <button
      type="button"
      className={`dk-alltabs__section${which === 'open' ? ' is-filled' : ''}`}
      aria-expanded={shown}
      onClick={() => toggle(which)}
    >
      <span className="dk-alltabs__section-title">{title}</span>
      <span className="dk-alltabs__n">{count}</span>
      <ChevronDownIcon size={14} className={`dk-alltabs__caret${shown ? ' is-open' : ''}`} />
    </button>
  );

  return createPortal(
    <div
      ref={boxRef}
      className="dk-alltabs"
      style={{ left, top, width, maxHeight: Math.max(280, window.innerHeight - top - 16) }}
      role="dialog"
      aria-label="All tabs"
      onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); onDismiss(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(flat.length - 1, c + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(0, c - 1)); }
        else if (e.key === 'Enter' && flat[cursor] && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); choose(flat[cursor]); }
      }}
    >
      {(onGroupByProtocol || onManageWorkspaces) && (
        <div className="dk-alltabs__actions">
          {onGroupByProtocol && (
            <button type="button" className="dk-alltabs__action" onClick={() => { onGroupByProtocol(); onDismiss(); }}>
              <LayersIcon size={17} />
              <span>Group tabs by protocol</span>
            </button>
          )}
          {onManageWorkspaces && (
            <button type="button" className="dk-alltabs__action" onClick={() => { onManageWorkspaces(); onDismiss(); }}>
              <LayoutGridIcon size={17} />
              <span>Manage workspaces</span>
            </button>
          )}
        </div>
      )}
      <label className="dk-alltabs__search">
        <SearchIcon size={15} />
        <input
          autoFocus
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search tabs"
          aria-label="Search tabs"
          aria-controls="dk-alltabs-list"
          spellCheck={false}
        />
        {shortcut && <kbd className="dk-alltabs__kbd">{shortcut}</kbd>}
      </label>
      <div className="dk-alltabs__list" id="dk-alltabs-list" ref={listRef} role="listbox" aria-label="Tabs">
        {head('open', 'Open tabs', openCount, openShown)}
        {openShown && openBlocks.map(b => (
          <div key={b.key} className="dk-alltabs__block">
            {b.title && (
              <div className="dk-alltabs__group" style={b.color ? { color: b.color } : undefined}>
                {b.color && <span className="dk-alltabs__dot" style={{ background: b.color }} />}
                <span className="dk-alltabs__group-name">{b.title}</span>
                <span className="dk-alltabs__group-n">{b.rows.length}</span>
              </div>
            )}
            {b.rows.map(renderRow)}
          </div>
        ))}
        {openShown && openCount === 0 && (
          <p className="dk-alltabs__none">{q ? `No open tab matches "${query.trim()}".` : 'No tabs open.'}</p>
        )}
        {closed.length > 0 && head('closed', 'Recently closed', closedRows.length, closedShown)}
        {closedShown && closedRows.map(renderRow)}
        {closedShown && q && closed.length > 0 && closedRows.length === 0 && (
          <p className="dk-alltabs__none">No closed tab matches.</p>
        )}
      </div>
    </div>,
    document.body,
  );
}
