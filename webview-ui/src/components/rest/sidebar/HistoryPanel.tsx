import { useState, useEffect, useMemo, useRef } from 'react';
import { lockMenuItems, LockedList } from '../../shared/locks/locks';
import { TagChips } from '../../shared/tags/TagChips';
import { tagsFromData } from '../../shared/tags/request-tags';
import { postMsg } from '../../../vscode';
import { useUrlSuggestionsStore, type SuggestionProtocol } from '../../../store/url-suggestions-store';

const SUGGESTION_PROTOCOLS = new Set<string>(['rest', 'graphql', 'grpc', 'websocket', 'sse', 'socketio', 'mqtt', 'soap', 'mcp', 'ai']);
import { useSidebarDataStore } from '../../../store/sidebar-data-store';
import { useTabsStore } from '../../../store/tabs-store';
import { useScrollRestore } from '../../../hooks/useScrollRestore';
import { ConfirmDialog, SaveRequestModal } from '../../shared';
import { SearchInputView, IconButtonView, ContextMenuView, type ContextMenuItem as DuiContextMenuItem } from '@salilvnair/dui';
import { useWorkspaceEditable, useWorkspaceStore, isReadOnly } from '../../../store/workspace-store';
import { COLLECTION_PROTOCOL_LABELS } from '../../../services/collections/collection-protocol';
import { lockEdits, HISTORY_EDIT_IDS, HISTORY_TO_COLLECTION_IDS } from '../../../services/workspace/editable';
import { buildGroups, formatFullTimestamp, exportHistoryItem, exportHistoryItems, type TopGroup, type SubGroup } from '../../../services/history';
import { replayHistoryItem } from '../../../services/collections';
import type { CollectionTreeNode } from '../../../services/collections/tree-helpers';
import { AiDocGeneratorModal } from '../../ai/AiDocGeneratorModal';
import { METHOD_COLORS, getProtocolAccent } from '../../../colors';
import { MoreVerticalIcon, ClockIcon, ChevronRightIcon, ExternalLinkIcon, PlusSquareIcon, DownloadIcon, TrashIcon, SaveIcon, ExpandAllIcon, CollapseAllIcon, DocumentIcon, ServerIcon, SearchIcon, ProtocolRestBadge, ProtocolGraphQLBadge, ProtocolRealtimeBadge, ProtocolGrpcBadge, ProtocolSoapBadge, ProtocolAiBadge, ProtocolMcpBadge } from '../../../icons';
import { logUiEvent } from '../../../store/ui-audit-store';
import { FilterIcon } from '../../../icons';
import { useEnvStore } from '../../../store/env-store';
import { EMPTY, activeCount, emptyRoot } from '../../../services/history-filter/filter-model';
import { applyFilter, contextOf } from '../../../services/history-filter/matcher';
import { buildSavedIndex } from '../../../services/history-filter/saved-index';
import { HistoryFilterPopup } from './HistoryFilterPopup';
import { HistoryFilterChips } from './HistoryFilterChips';
import { HistoryInsights } from './HistoryInsights';

/** Long provider/endpoint URLs (e.g. AI base URLs) read poorly at full length in a narrow sidebar row. */
function trimUrl(url: string, max = 42): string {
  return url.length > max ? `${url.slice(0, max)}..` : url;
}

/** Response-time → threshold color, matching the (previously unused) --color-time-* tokens. */
function getTimeColor(ms: number): string {
  if (ms < 300) return 'var(--color-protocol-ai)';
  if (ms < 1000) return 'var(--color-time-moderate)';
  if (ms < 3000) return 'var(--color-time-slow)';
  return 'var(--color-time-critical)';
}

function ProtocolHeaderIcon({ protocol }: { protocol: string }) {
  const size = 20;
  if (protocol === 'graphql') return <ProtocolGraphQLBadge size={size} />;
  if (protocol === 'grpc') return <ProtocolGrpcBadge size={size} />;
  if (protocol === 'soap') return <ProtocolSoapBadge size={size} />;
  if (protocol === 'ai') return <ProtocolAiBadge size={size} />;
  if (protocol === 'mcp') return <ProtocolMcpBadge size={size} />;
  if (protocol === 'websocket' || protocol === 'sse' || protocol === 'mqtt' || protocol === 'socketio') return <ProtocolRealtimeBadge size={size} />;
  return <ProtocolRestBadge size={size} />;
}

const PROTOCOL_LABEL_MAP: Record<string, string> = {
  graphql: 'GQL',
  websocket: 'WS',
  grpc: 'gRPC',
  soap: 'SOAP',
  ai: 'AI',
  mcp: 'MCP',
  sse: 'SSE',
  mqtt: 'MQTT',
  socketio: 'Socket.IO',
};
import { SidebarSkeleton } from '../../shared/display/SidebarSkeleton';

/** A history entry's lock id: the same on every machine, unlike its row id (see item-locks.ts on the host). */
function historyLockId(item: { created_at?: string; request_id?: string }): string {
  return `${item.created_at ?? ''}|${item.request_id ?? ''}`;
}

/** What someone without the password sees of a locked entry: when it was, not where it went. */
function historyLockLabel(item: { created_at?: string }): string {
  const at = item.created_at ? new Date(item.created_at) : null;
  return at && !isNaN(at.getTime()) ? `History, ${at.toLocaleString()}` : 'History entry';
}

interface HistoryItem {
  id: number;
  request_id?: string;
  method: string;
  url: string;
  status: number;
  status_text?: string;
  response_time?: number;
  response_size?: number;
  request_data?: string;
  response_data?: string;
  created_at?: string;
}

export function HistoryPanel({ protocol = 'rest' }: { protocol?: string }) {
  const activeWorkspaceId = useWorkspaceStore(s => s.activeId);
  const cachedHistory = useSidebarDataStore(s => s.getHistory(protocol));
  const isLoaded = useSidebarDataStore(s => s.isHistoryLoaded(protocol));
  const setStoreHistory = useSidebarDataStore(s => s.setHistory);
  const [history, setHistory] = useState<HistoryItem[]>(cachedHistory as HistoryItem[]);
  const [search, setSearch] = useState('');
  /*
    The facets and conditions. The text box stays its own piece of state
    because it is typed into constantly and the filter is not — folding them
    into one object would re-run the facet counting on every keystroke in a box
    that the counts do not depend on.
  */
  const [filter, setFilter] = useState(EMPTY);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [collapsedSubGroups, setCollapsedSubGroups] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<{ position: { x: number; y: number }; items: DuiContextMenuItem[] } | null>(null);
  const [headerMenu, setHeaderMenu] = useState<{ position: { x: number; y: number }; items: DuiContextMenuItem[] } | null>(null);
  const [docGeneratorNode, setDocGeneratorNode] = useState<CollectionTreeNode | null>(null);
  const [bulkSaveItems, setBulkSaveItems] = useState<HistoryItem[] | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ position: { x: number; y: number }; items: DuiContextMenuItem[] } | null>(null);

  // Scroll position persistence
  const scrollRef = useScrollRestore(`history.${protocol}`);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data;
      if (msg.type === 'historyData' && (msg.protocol || 'rest') === protocol) {
        const entries = msg.entries ?? [];
        setHistory(entries);
        setStoreHistory(protocol, entries);
        // Feed URLs into suggestions store
        const urls = entries.map((e: HistoryItem) => e.url).filter(Boolean);
        const sugProtocol = SUGGESTION_PROTOCOLS.has(protocol) ? (protocol as SuggestionProtocol) : 'rest';
        useUrlSuggestionsStore.getState().addUrls(urls, sugProtocol);
      }
    };
    window.addEventListener('message', handler);
    // Only fetch from DB if never loaded before
    if (!isLoaded) {
      postMsg({ type: 'getHistory', protocol });
    }
    return () => window.removeEventListener('message', handler);
  }, [protocol]);

  // Sync local state from store cache
  useEffect(() => {
    setHistory(cachedHistory as HistoryItem[]);
  }, [cachedHistory]);

  /*
    Narrow the list to a set of rows a card is about.

    Done as a filter rather than by scrolling to them: the rows in a sweep
    finding are usually scattered across days, and "here they are, and nothing
    else" is the only presentation that lets somebody check all of them. It
    goes through the same `ids` term every other filter does, so the chip says
    what happened and one click puts it back.
  */
  const showRows = (rowIds: number[]) => {
    logUiEvent('history.insight.showRows', { count: rowIds.length, protocol });
    setSearch('');
    setFilter({
      terms: [{ field: 'ids', values: rowIds.map(String) }],
      root: emptyRoot(),
      text: '',
    });
  };

  const openRow = (rowId: number) => {
    const item = history.find(h => h.id === rowId);
    if (item) replayHistoryItem(item, true, protocol);
  };

  const handleClearAll = () => {
    logUiEvent('history.clear', { protocol });
    postMsg({ type: 'clearHistory', protocol });
    setShowClearConfirm(false);
  };

  const handleDelete = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeleteConfirmId(id);
  };

  const confirmDelete = (id: number) => {
    logUiEvent('history.delete', { id, protocol });
    postMsg({ type: 'deleteHistoryEntry', id, protocol });
    setDeleteConfirmId(null);
  };

  const handleReplay = (item: HistoryItem, forceNewTab = false) => {
    logUiEvent('history.open', { method: item.method, url: item.url, protocol });
    replayHistoryItem(item, forceNewTab, protocol);
  };

  const handleExport = (item: HistoryItem) => {
    exportHistoryItem(item);
  };

  /* Two flags, because a history menu reaches two areas: deleting rows is
     history, but "Save to Collection" writes a collection. */
  const canEditHistory = useWorkspaceEditable('history');
  const canEditCollections = useWorkspaceEditable('collections');
  /*
    What a delete actually does, said in the dialog: which workspace, which
    protocol, and that it goes to the Bin rather than away for good. In a
    teammate's shared workspace it also says what it does not touch — the
    rows are the requests you sent from it, and their workspace is theirs.
  */
  const activeWs = useWorkspaceStore(s => s.workspaces.find(w => w.id === s.activeId));
  const protocolLabel = COLLECTION_PROTOCOL_LABELS[protocol] ?? protocol.toUpperCase();
  const wsName = activeWs?.name ?? 'this workspace';
  const sharedNote = isReadOnly(activeWs)
    ? ` This is your own history in ${activeWs?.owner_name ?? 'a teammate'}'s shared workspace — their workspace and collections are not affected.`
    : '';
  const binNote = 'It moves to the Bin (Settings → Bin), where you can restore it for 30 days.';

  const lockMenu = (items: DuiContextMenuItem[]) =>
    lockEdits(lockEdits(items, canEditHistory, HISTORY_EDIT_IDS), canEditCollections, HISTORY_TO_COLLECTION_IDS);

  const openHistoryContextMenu = (e: React.MouseEvent, item: HistoryItem) => {
    e.preventDefault();
    e.stopPropagation();
    const close = () => setContextMenu(null);
    const items: DuiContextMenuItem[] = [
      { id: 'open', label: 'Open', shortcut: 'O', icon: <ExternalLinkIcon size={14} style={{ color: 'var(--color-info)' }} />, onClick: () => { handleReplay(item); close(); } },
      { id: 'open-new-tab', label: 'Open in New Tab', shortcut: 'T', icon: <PlusSquareIcon size={14} style={{ color: 'var(--color-success)' }} />, onClick: () => { handleReplay(item, true); close(); } },
      { id: 'sep1', label: '', separator: true },
      { id: 'save', label: 'Save to Collection', shortcut: 'S', icon: <SaveIcon size={14} style={{ color: 'var(--color-primary)' }} />, onClick: () => { handleReplay(item); setTimeout(() => window.postMessage({ type: 'openSaveAs', tabId: `h_${item.id}` }, '*'), 50); close(); } },
      { id: 'export', label: 'Export as JSON', shortcut: 'E', icon: <DownloadIcon size={14} style={{ color: 'var(--color-warning)' }} />, onClick: () => { exportHistoryItem(item); close(); } },
      { id: 'sep1b', label: '', separator: true },
      { id: 'document-request', label: 'Document Request', shortcut: 'M', icon: <DocumentIcon size={14} style={{ color: 'var(--color-info)' }} />, onClick: () => {
        const req = { id: String(item.id), collection_id: '', name: item.url, method: item.method, url: item.url, data: item.request_data };
        setDocGeneratorNode({ id: req.id, name: req.name, parent_id: null, sort_order: 0, children: [], requests: [req] });
        close();
      } },
      { id: 'mock-request', label: 'Mock Request', shortcut: 'K', icon: <ServerIcon size={14} style={{ color: 'var(--color-warning)' }} />, onClick: () => {
        useTabsStore.getState().openMockServerTab();
        setTimeout(() => window.postMessage({ type: 'mockRequestFromSidebar', protocol, name: item.url, method: item.method, url: item.url }, '*'), 250);
        close();
      } },
      ...lockMenuItems('history', [{ id: historyLockId(item), label: historyLockLabel(item) }], historyLockLabel(item), close, 14),
      { id: 'sep2', label: '', separator: true },
      { id: 'delete', label: 'Delete', danger: true, shortcut: '⌫', icon: <TrashIcon size={14} style={{ color: 'var(--color-error)' }} />, onClick: () => { setDeleteConfirmId(item.id); close(); } },
    ];
    setContextMenu({ position: { x: e.clientX, y: e.clientY }, items });
  };

  const openHeaderMenu = (e: React.MouseEvent) => {
    const close = () => setHeaderMenu(null);
    const items: DuiContextMenuItem[] = [
      // Whole-history scope — export only, no "Save to Collection" (dumping every request ever
      // made into one collection isn't a meaningful action the way a single day/month's worth is).
      { id: 'export-all', label: 'Export as JSON', shortcut: 'E', icon: <DownloadIcon size={14} style={{ color: 'var(--color-warning)' }} />, onClick: () => { exportHistoryItems(history, 'all'); close(); } },
      { id: 'sep-expand', label: '', separator: true },
      { id: 'clear-all', label: 'Delete all history', danger: true, shortcut: 'D', icon: <TrashIcon size={14} style={{ color: 'var(--color-error)' }} />, onClick: () => { setShowClearConfirm(true); close(); } },
    ];
    setHeaderMenu({ position: { x: e.clientX, y: e.clientY }, items });
  };

  // Every HistoryItem nested under a top-level group (Today / June / 2025 / ...), flattened.
  const flattenGroupItems = (group: TopGroup): HistoryItem[] => {
    const items: HistoryItem[] = [];
    for (const sg of group.subGroups) {
      if (sg.subGroups) {
        for (const inner of sg.subGroups) items.push(...inner.items);
      } else {
        items.push(...sg.items);
      }
    }
    return items;
  };

  const openGroupMenu = (e: React.MouseEvent, group: TopGroup) => {
    e.stopPropagation();
    const close = () => setGroupMenu(null);
    const items: DuiContextMenuItem[] = [
      { id: 'save', label: 'Save to Collection', shortcut: 'S', icon: <SaveIcon size={14} style={{ color: 'var(--color-primary)' }} />, onClick: () => { setBulkSaveItems(flattenGroupItems(group)); close(); } },
      { id: 'export', label: 'Export as JSON', shortcut: 'E', icon: <DownloadIcon size={14} style={{ color: 'var(--color-warning)' }} />, onClick: () => { exportHistoryItems(flattenGroupItems(group), group.label); close(); } },
      /* One lock, one password, for the whole group. */
      ...lockMenuItems('history', flattenGroupItems(group).map(i => ({ id: historyLockId(i), label: `History, ${group.label}` })), `History, ${group.label}`, close, 14),
    ];
    setGroupMenu({ position: { x: e.clientX, y: e.clientY }, items });
  };

  const toggleGroup = (label: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  const toggleSubGroup = (key: string) => {
    setCollapsedSubGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Every sub-group key nested under a given sub-group (itself + descendants) —
  // covers both the 2-level leaf case (just subKey) and the 3-level year→month→date case.
  const collectSubGroupKeys = (sg: SubGroup, subKey: string): string[] => {
    const keys = [subKey];
    if (sg.subGroups) {
      for (const inner of sg.subGroups) keys.push(...collectSubGroupKeys(inner, `${subKey}::${inner.label}`));
    }
    return keys;
  };

  // All sub-group keys under a top-level group (used by both the global
  // Expand/Collapse All action and the per-group inline icons).
  const collectGroupSubKeys = (group: TopGroup): string[] => {
    const keys: string[] = [];
    for (const sg of group.subGroups) {
      if (!sg.label) continue; // flat items with no sub-group wrapper
      keys.push(...collectSubGroupKeys(sg, `${group.label}::${sg.label}`));
    }
    return keys;
  };

  // Expand/collapse one top-level group plus every descendant sub-group.
  const expandGroupTree = (group: TopGroup) => {
    setCollapsedGroups((prev) => { const next = new Set(prev); next.delete(group.label); return next; });
    const descendantKeys = collectGroupSubKeys(group);
    setCollapsedSubGroups((prev) => { const next = new Set(prev); descendantKeys.forEach(k => next.delete(k)); return next; });
  };
  const collapseGroupTree = (group: TopGroup) => {
    setCollapsedGroups((prev) => new Set(prev).add(group.label));
    const descendantKeys = collectGroupSubKeys(group);
    setCollapsedSubGroups((prev) => { const next = new Set(prev); descendantKeys.forEach(k => next.add(k)); return next; });
  };

  // Expand/collapse one sub-group plus every descendant (for the 3-level case).
  const expandSubGroupTree = (sg: SubGroup, subKey: string) => {
    const keys = collectSubGroupKeys(sg, subKey);
    setCollapsedSubGroups((prev) => { const next = new Set(prev); keys.forEach(k => next.delete(k)); return next; });
  };
  const collapseSubGroupTree = (sg: SubGroup, subKey: string) => {
    const keys = collectSubGroupKeys(sg, subKey);
    setCollapsedSubGroups((prev) => { const next = new Set(prev); keys.forEach(k => next.add(k)); return next; });
  };

  // Global Expand All / Collapse All — every group and sub-group in the tree.
  const expandAllGroups = () => {
    setCollapsedGroups(new Set());
    setCollapsedSubGroups(new Set());
  };
  const collapseAllGroups = () => {
    setCollapsedGroups(new Set(groups.map(g => g.label)));
    const allSubKeys: string[] = [];
    for (const g of groups) allSubKeys.push(...collectGroupSubKeys(g));
    setCollapsedSubGroups(new Set(allSubKeys));
  };

  /*
    Which history rows are already in a collection.

    Rebuilt when the collections or the environment change, because both move
    the answer: saving a request adds a key, and switching environment changes
    what `{{baseUrl}}` resolves to and therefore which history rows that saved
    request covers.
  */
  const collections = useSidebarDataStore(s => s.getCollections(protocol as never));
  const activeEnvId = useEnvStore(s => s.activeEnvId);
  const resolveVariable = useEnvStore(s => s.resolveVariable);
  const savedIndex = useMemo(
    () => buildSavedIndex(collections as never, resolveVariable),
    [collections, resolveVariable, activeEnvId],
  );

  /*
    `now` is fixed per filter change rather than read inside the matcher, so
    every row in one pass is measured against the same clock — otherwise a list
    long enough to take a millisecond can put two rows sent in the same second
    on opposite sides of "today".
  */
  const ctx = useMemo(() => contextOf(savedIndex, Date.now()), [savedIndex, filter]);

  const filtered = useMemo(
    () => applyFilter(history, { ...filter, text: search }, ctx),
    [history, filter, search, ctx]);

  // Auto-expand all groups when searching or filtering, restore when cleared.
  // A filter that leaves three matches inside collapsed day-groups looks like
  // a filter that found nothing.
  useEffect(() => {
    if (search.trim() || activeCount(filter) > 0) {
      setCollapsedGroups(new Set());
      setCollapsedSubGroups(new Set());
    }
  }, [search, filter]);

  const groups = useMemo(() => buildGroups(filtered), [filtered]);

  const totalItems = (group: TopGroup) => {
    let count = 0;
    for (const sg of group.subGroups) {
      if (sg.subGroups) {
        for (const inner of sg.subGroups) {
          count += inner.items.length;
        }
      } else {
        count += sg.items.length;
      }
    }
    return count;
  };

  const renderItem = (item: HistoryItem) => {
    const timestamp = item.created_at ? formatFullTimestamp(new Date(item.created_at)) : '';
    return (
      <div
        key={item.id}
        onClick={() => handleReplay(item)}
        onContextMenu={(e) => openHistoryContextMenu(e, item)}
        data-context-menu="history"
        className="px-2.5 py-1.5 mx-0.5 my-0.5 rounded-md hover:bg-[color-mix(in_srgb,var(--color-text-primary)_4%,transparent)] cursor-pointer group relative"
        title={timestamp}
      >
        {/* Row: Method | URL | Trash */}
        <div className="flex items-center gap-2">
          <span
            className="text-[10px] font-bold uppercase shrink-0 w-fit px-1.5 text-center py-0.5 rounded-sm"
            style={{
              // AI history stores the provider id lowercase (e.g. "openai"); METHOD_COLORS keys
              // are uppercase for every protocol, so the lookup must normalize case here.
              color: METHOD_COLORS[item.method?.toUpperCase()] || 'var(--color-muted-fallback)',
              backgroundColor: `${METHOD_COLORS[item.method?.toUpperCase()] || 'var(--color-muted-fallback)'}15`,
              // Provider names vary widely in length (GOOGLE vs AZURE-OPENAI) — give AI a wider
              // fixed floor so every chip lines up; other protocols' method labels are short and
              // uniform enough for the default floor.
              minWidth: protocol === 'ai' ? 84 : 38,
            }}
          >
            {item.method}
          </span>

          <span className="text-[12px] text-[var(--color-text-primary)] truncate flex-1 min-w-0" title={item.url}>
            {trimUrl(item.url)}
          </span>

          {/* History keeps a copy of the request blob, so a tag set before the
              send is still on the entry afterwards without history knowing
              tags exist. */}
          <HistoryTags data={item.request_data} />

          <IconButtonView
            icon={<MoreVerticalIcon size={12} style={{ color: 'var(--color-text-muted)' }} />}
            size="sm"
            tooltip="More Options"
            className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            onClick={(e) => { e.stopPropagation(); openHistoryContextMenu(e, item); }}
          />
        </div>

        {/* Sub row: Status | Time */}
        {(item.status >= 0 || item.response_time != null || item.status_text) && (
          <div className="flex items-center gap-2 mt-0.5 pl-[46px]">
            {item.status === 0 && item.status_text ? (
              <span className="text-[10px] font-medium text-[var(--color-error)] truncate max-w-[120px]">
                {item.status_text.match(/\[([A-Z_]+)\]/)?.[1] || (item.status_text.toLowerCase().includes('cancel') ? 'Cancelled' : item.status_text.split(':')[0].slice(0, 20))}
              </span>
            ) : (protocol === 'grpc' ? item.status >= 0 : item.status > 0) ? (
              <span className={`text-[10px] font-medium ${
                protocol === 'grpc'
                  ? (item.status === 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-error)]')
                  : (item.status < 400 ? 'text-[var(--color-success)]' : 'text-[var(--color-error)]')
              }`}>
                {item.status}
              </span>
            ) : null}
            {item.response_time != null && item.response_time > 0 && (
              <span className="text-[10px] font-medium" style={{ color: getTimeColor(item.response_time) }}>{item.response_time}ms</span>
            )}
          </div>
        )}

        {/* Delete confirmation */}
        {deleteConfirmId === item.id && (
          <ConfirmDialog
            title="Delete this request from history?"
            message={`${item.method} ${item.url} — sent from "${wsName}". ${binNote}${sharedNote}`}
            confirmLabel="Delete"
            danger
            onConfirm={() => confirmDelete(item.id)}
            onCancel={() => setDeleteConfirmId(null)}
          />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header label */}
      <div className="px-4 py-3 border-b border-[var(--color-surface-border)] text-[13px] text-[var(--color-text-secondary)] flex items-center gap-2">
        <span className="flex-shrink-0" style={{ color: getProtocolAccent(protocol as any) }}>
          <ProtocolHeaderIcon protocol={protocol} />
        </span>
        <span className="flex-1">History</span>
        {/*
          The filter lives on the header rather than in the More menu: it is a
          thing you switch on and then need to see is on, and a menu item can
          only be one of those two.
        */}
        <button
          ref={filterButton}
          type="button"
          onClick={() => setFilterOpen(o => !o)}
          title="Filter history"
          className="flex items-center gap-1 px-1 py-0.5 rounded cursor-pointer border-none bg-transparent"
          style={{ color: activeCount(filter)
            ? 'var(--color-accent, var(--color-primary))'
            : 'var(--color-text-muted)' }}
        >
          <FilterIcon size={13} color="currentColor" />
          {!!activeCount(filter) && (
            <span className="text-[9px] tabular-nums">{activeCount(filter)}</span>
          )}
        </button>
      </div>

      {filterOpen && (
        <HistoryFilterPopup
          rows={history}
          state={{ ...filter, text: search }}
          onChange={next => { setFilter({ ...next, text: '' }); setSearch(next.text); }}
          ctx={ctx}
          matched={filtered.length}
          anchorRef={filterButton}
          onClose={() => setFilterOpen(false)}
        />
      )}

      {/* Search */}
      <div className="px-3 py-2 border-b border-[var(--color-surface-border)]">
        <SearchInputView
          value={search}
          onChange={setSearch}
          placeholder="Search"
          height={30}
          prefix={<SearchIcon size={13} />}
          suffix={search.trim() ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              title="Clear search"
              style={{ border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', width: 16, height: 16, borderRadius: 4, background: 'transparent', color: 'var(--color-text-muted)' }}
            >
              <span style={{ fontSize: 12, lineHeight: 1, fontWeight: 500 }}>✕</span>
            </button>
          ) : (
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-muted)', padding: '1px 6px', borderRadius: 4, background: 'color-mix(in srgb, var(--color-text-primary) 7%, transparent)' }}>
              {history.length}
            </span>
          )}
        />
      </div>

      <HistoryFilterChips
        state={{ ...filter, text: search }}
        onChange={next => { setFilter({ ...next, text: '' }); setSearch(next.text); }}
      />

      {/*
        A secret somewhere odd, an endpoint that just broke, a request you keep
        sending and never saved — offered here rather than as a toast, because
        this is where you would act on any of them.
      */}
      <HistoryInsights
        rows={history}
        saved={savedIndex}
        collections={collections as never}
        resolve={resolveVariable}
        protocol={protocol}
        onShowSecretRows={showRows}
        onOpenRow={openRow}
      />

      {/* Actions row */}
      {history.length > 0 && (
        <div className="flex items-center justify-end gap-1.5 px-3 py-1.5 border-b border-[var(--color-surface-border)]">
          {/* Beside the menu, as in Collections: one click, not two. */}
          <IconButtonView
            icon={<ExpandAllIcon size={13} className="text-[var(--color-info)]" />}
            size="sm"
            tooltip="Expand all"
            onClick={expandAllGroups}
          />
          <IconButtonView
            icon={<CollapseAllIcon size={13} className="text-[var(--color-warning)]" />}
            size="sm"
            tooltip="Collapse all"
            onClick={collapseAllGroups}
          />
          <IconButtonView
            icon={<MoreVerticalIcon size={14} style={{ color: 'var(--color-text-muted)' }} />}
            size="sm"
            tooltip="More Options"
            onClick={openHeaderMenu}
          />
        </div>
      )}

      <LockedList kinds={['history']} workspaceId={activeWorkspaceId ?? undefined} />

      {/* List grouped by date */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {!isLoaded ? (
          <SidebarSkeleton rows={8} />
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full px-4 text-center">
            <ClockIcon size={40} strokeWidth={1} className="text-[var(--color-text-muted)] opacity-40 mb-3" />
            <p className="text-[12px] text-[var(--color-text-muted)]">No requests yet</p>
            <p className="text-[11px] text-[var(--color-text-muted)] opacity-60 mt-1">Send a request to see it here</p>
          </div>
        ) : (
          groups.map((group) => {
            const isCollapsed = collapsedGroups.has(group.label);
            const count = totalItems(group);
            return (
              <div key={group.label} className="mb-0.5">
                {/* Top-level group header */}
                <div
                  onClick={() => toggleGroup(group.label)}
                  className="w-full flex items-center gap-1.5 px-3 py-1.5 cursor-pointer hover:bg-[color-mix(in_srgb,var(--color-text-primary)_3%,transparent)] transition-colors"
                >
                  <ChevronRightIcon size={10} strokeWidth={2.5} className={`text-[var(--color-text-muted)] shrink-0 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
                  <span className="text-[11px] font-semibold text-[var(--color-text-muted)]">
                    {group.label}
                  </span>
                  <span className="flex items-center gap-0.5 ml-auto">
                    <IconButtonView
                      icon={<ExpandAllIcon size={10} className="text-[var(--color-info)]" />}
                      size="xs"
                      tooltip="Expand all"
                      onClick={(e) => { e.stopPropagation(); expandGroupTree(group); }}
                    />
                    <IconButtonView
                      icon={<CollapseAllIcon size={10} className="text-[var(--color-warning)]" />}
                      size="xs"
                      tooltip="Collapse all"
                      onClick={(e) => { e.stopPropagation(); collapseGroupTree(group); }}
                    />
                    <IconButtonView
                      icon={<MoreVerticalIcon size={10} style={{ color: 'var(--color-text-muted)' }} />}
                      size="xs"
                      tooltip="More Options"
                      onClick={(e) => openGroupMenu(e, group)}
                    />
                    <span className="text-[10px] text-[var(--color-text-muted)] opacity-50">
                      {count}
                    </span>
                  </span>
                </div>

                {/* Group content */}
                <div className={`collapse-wrapper ${!isCollapsed ? 'expanded' : ''}`}>
                  <div className="collapse-inner">
                    <div>
                      {group.subGroups.map((sg) => {
                        // If sub-group has no label, render items directly
                        if (!sg.label) {
                          return (
                            <div key="flat" className="pl-2">
                              {sg.items.map(renderItem)}
                            </div>
                          );
                        }

                        // Sub-group with label
                        const subKey = `${group.label}::${sg.label}`;
                        const isSubCollapsed = collapsedSubGroups.has(subKey);

                        // 3-level nesting: year → month → date (subGroups has subGroups)
                        if (sg.subGroups && sg.subGroups.length > 0) {
                          return (
                            <div key={sg.label}>
                              <div
                                onClick={() => toggleSubGroup(subKey)}
                                className="w-full flex items-center gap-1.5 pl-6 pr-3 py-1 cursor-pointer hover:bg-[color-mix(in_srgb,var(--color-text-primary)_2%,transparent)] transition-colors"
                              >
                                <ChevronRightIcon size={8} strokeWidth={2.5} className={`text-[var(--color-text-muted)] opacity-60 shrink-0 transition-transform ${isSubCollapsed ? '' : 'rotate-90'}`} />
                                <span className="text-[10px] font-medium text-[var(--color-text-muted)] opacity-80">
                                  {sg.label}
                                </span>
                                <span className="flex items-center gap-0.5 ml-auto">
                                  <IconButtonView
                                    icon={<ExpandAllIcon size={9} className="text-[var(--color-info)]" />}
                                    size="xs"
                                    tooltip="Expand all"
                                    onClick={(e) => { e.stopPropagation(); expandSubGroupTree(sg, subKey); }}
                                  />
                                  <IconButtonView
                                    icon={<CollapseAllIcon size={9} className="text-[var(--color-warning)]" />}
                                    size="xs"
                                    tooltip="Collapse all"
                                    onClick={(e) => { e.stopPropagation(); collapseSubGroupTree(sg, subKey); }}
                                  />
                                  <span className="text-[9px] text-[var(--color-text-muted)] opacity-40">
                                    {sg.subGroups.reduce((s, inner) => s + inner.items.length, 0)}
                                  </span>
                                </span>
                              </div>
                              <div className={`collapse-wrapper ${!isSubCollapsed ? 'expanded' : ''}`}>
                                <div className="collapse-inner">
                                  <div>
                                    {sg.subGroups.map((inner) => {
                                      const innerKey = `${subKey}::${inner.label}`;
                                      const isInnerCollapsed = collapsedSubGroups.has(innerKey);
                                      return (
                                        <div key={inner.label}>
                                          <div
                                            onClick={() => toggleSubGroup(innerKey)}
                                            className="w-full flex items-center gap-1.5 pl-10 pr-3 py-0.5 cursor-pointer hover:bg-[color-mix(in_srgb,var(--color-text-primary)_2%,transparent)] transition-colors"
                                          >
                                            <ChevronRightIcon size={7} strokeWidth={2} className={`text-[var(--color-text-muted)] opacity-50 shrink-0 transition-transform ${isInnerCollapsed ? '' : 'rotate-90'}`} />
                                            <span className="text-[9px] text-[var(--color-text-muted)] opacity-70">
                                              {inner.label}
                                            </span>
                                            <span className="flex items-center gap-0.5 ml-auto">
                                              <IconButtonView
                                                icon={<ExpandAllIcon size={8} className="text-[var(--color-info)]" />}
                                                size="xs"
                                                tooltip="Expand all"
                                                onClick={(e) => { e.stopPropagation(); expandSubGroupTree(inner, innerKey); }}
                                              />
                                              <IconButtonView
                                                icon={<CollapseAllIcon size={8} className="text-[var(--color-warning)]" />}
                                                size="xs"
                                                tooltip="Collapse all"
                                                onClick={(e) => { e.stopPropagation(); collapseSubGroupTree(inner, innerKey); }}
                                              />
                                              <span className="text-[8px] text-[var(--color-text-muted)] opacity-35">
                                                {inner.items.length}
                                              </span>
                                            </span>
                                          </div>
                                          <div className={`collapse-wrapper ${!isInnerCollapsed ? 'expanded' : ''}`}>
                                            <div className="collapse-inner">
                                              <div className="pl-14">
                                                {inner.items.map(renderItem)}
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        }

                        // 2-level: normal sub-group (e.g., "May 31" under "May", or hour intervals under "Today")
                        return (
                          <div key={sg.label}>
                            <div
                              onClick={() => toggleSubGroup(subKey)}
                              className="w-full flex items-center gap-1.5 pl-6 pr-3 py-1 cursor-pointer hover:bg-[color-mix(in_srgb,var(--color-text-primary)_2%,transparent)] transition-colors"
                            >
                              <ChevronRightIcon size={8} strokeWidth={2.5} className={`text-[var(--color-text-muted)] opacity-60 shrink-0 transition-transform ${isSubCollapsed ? '' : 'rotate-90'}`} />
                              <span className="text-[10px] font-medium text-[var(--color-text-muted)] opacity-80">
                                {sg.label}
                              </span>
                              <span className="flex items-center gap-0.5 ml-auto">
                                <IconButtonView
                                  icon={<ExpandAllIcon size={9} className="text-[var(--color-info)]" />}
                                  size="xs"
                                  tooltip="Expand all"
                                  onClick={(e) => { e.stopPropagation(); expandSubGroupTree(sg, subKey); }}
                                />
                                <IconButtonView
                                  icon={<CollapseAllIcon size={9} className="text-[var(--color-warning)]" />}
                                  size="xs"
                                  tooltip="Collapse all"
                                  onClick={(e) => { e.stopPropagation(); collapseSubGroupTree(sg, subKey); }}
                                />
                                <span className="text-[9px] text-[var(--color-text-muted)] opacity-40">
                                  {sg.items.length}
                                </span>
                              </span>
                            </div>
                            <div className={`collapse-wrapper ${!isSubCollapsed ? 'expanded' : ''}`}>
                              <div className="collapse-inner">
                                <div className="pl-4">
                                  {sg.items.map(renderItem)}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* History item context menu */}
      {contextMenu && (
        <ContextMenuView
          open={true}
          anchorEl={null}
          position={contextMenu.position}
          onClose={() => setContextMenu(null)}
          items={lockMenu(contextMenu.items)}
        />
      )}

      {/* Header more menu */}
      {headerMenu && (
        <ContextMenuView
          open={true}
          anchorEl={null}
          position={headerMenu.position}
          onClose={() => setHeaderMenu(null)}
          items={lockMenu(headerMenu.items)}
        />
      )}

      {/* Per-group (Today / June / 2025 / ...) more menu */}
      {groupMenu && (
        <ContextMenuView
          open={true}
          anchorEl={null}
          position={groupMenu.position}
          onClose={() => setGroupMenu(null)}
          items={lockMenu(groupMenu.items)}
        />
      )}

      {/* Bulk "Save to Collection" — save every request in a date group to one destination */}
      <SaveRequestModal
        open={!!bulkSaveItems}
        tab={null}
        bulkItems={bulkSaveItems ?? undefined}
        bulkProtocol={protocol}
        onClose={() => setBulkSaveItems(null)}
      />

      {/* Document Request modal */}
      {docGeneratorNode && (
        <AiDocGeneratorModal
          collectionNode={docGeneratorNode}
          onClose={() => setDocGeneratorNode(null)}
        />
      )}

      {/* Clear all confirmation */}
      {showClearConfirm && (
        <ConfirmDialog
          title={`Clear ${protocolLabel} history in "${wsName}"?`}
          message={`All ${history.length} ${protocolLabel} request${history.length === 1 ? '' : 's'} sent from this workspace move to the Bin (Settings → Bin), where you can restore them for 30 days. Other workspaces and other protocols are not affected.${sharedNote}`}
          confirmLabel="Clear history"
          danger
          onConfirm={handleClearAll}
          onCancel={() => setShowClearConfirm(false)}
        />
      )}
    </div>
  );
}

function HistoryTags({ data }: { data?: string | null }) {
  const tags = useMemo(() => {
    if (!data) return [];
    try { return tagsFromData(JSON.parse(data)); } catch { return []; }
  }, [data]);
  if (!tags.length) return null;
  return <TagChips tags={tags} max={2} size="xs" />;
}
