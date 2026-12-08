import { LogFileTab } from './components/k8s/LogFileTab';
import { PayloadTab } from './components/k8s/PayloadTab';
import { ScratchpadTab } from './components/scratchpad/ScratchpadTab';
import { openScratchpads } from './store/scratchpad-store';
import { WindowTab } from './components/k8s/WindowTab';
import { useEffect, useState, useRef, useCallback } from 'react';
import '@salilvnair/convengine-chat/style.css';
import { installDaakiaBridges } from './ai/DaakiaVsCodeBridge';
import { installKeyboardListener } from './services/keyboard';
import { installPasteBridge } from './services/keyboard/paste-bridge';
import { installSyncMirror } from './services/sync-mirror';
import { LockDialogHost } from './components/shared/locks/locks';
import { newTabLikeActive, newScratchpadOfChosenType } from './services/keyboard/new-tab-like-active';
import { useScanStore } from './store/scan-store';
import { installExportToasts } from './components/k8s/export-toasts';

// Install bridges before any React render so ConvEngineChat fetch/EventSource is ready
installDaakiaBridges();
import { useModalStore } from './store/modal-store';
import { SearchCollectionsModal } from './components/shared';
import { useKeyboardShortcut } from './hooks/useKeyboardShortcut';
import { SplitPanelView, ButtonView } from '@salilvnair/dui';
import { TabBar } from './components/tabs/TabBar';
import { UrlBar } from './components/rest/request/UrlBar';
import { SaveRequestModal, RightClickMenu } from './components/shared';
import { VarSuggestPopup } from './components/shared/VarSuggestPopup';
import { RequestPanel } from './components/rest/request/RequestPanel';
import { ResponsePanel } from './components/rest/response/ResponsePanel';
import { SqliteBanner, ToastContainer } from './components/shared';
import { sendRequest, saveRequest } from './services/request';
import { AppSidebar, SidebarSection } from './components/sidebar';
import { SettingsPanel } from './components/sidebar/SettingsPanel';
import { MockServerPanel } from './components/mock/MockServerPanel';
import { K8sPanel } from './components/k8s/K8sPanel';
import { SearchResultsPage } from './components/k8s/SearchResultsPage';
import { WorkspacePage, railWorkspaceName } from './components/workspace/WorkspacePage';
import { useWorkspaceStore } from './store/workspace-store';
import { SmStateMachineTabPage } from './components/mock/SmStateMachineTabPage';
import { GraphQLPanel } from './components/graphql';
import { WebSocketPanel } from './components/websocket';
import { GrpcPanel } from './components/grpc';
import { SoapPanel } from './components/soap';
import { AiPanel } from './components/ai/AiPanel';
import { DaakiaAiPanel } from './components/ai/DaakiaAiPanel';
import { useTabsStore as useTabsForAi } from './store/tabs-store';

/* One panel per Daakia AI tab, each kept mounted: a conversation answering in one tab keeps streaming while another is on screen. */
function DaakiaAiTabs({ activeId }: { activeId?: string }) {
  const ids = useTabsForAi(s => s.tabs.filter(t => t.type === 'daakia-ai').map(t => t.id).join(','));
  return (
    <>
      {ids.split(',').filter(Boolean).map(id => (
        <div key={id} className="flex-1 flex min-w-0 min-h-0" style={{ display: id === activeId ? 'flex' : 'none' }}>
          <DaakiaAiPanel tabId={id} />
        </div>
      ))}
    </>
  );
}
import { McpPanel } from './components/mcp/McpPanel';
import { CommandPaletteView } from './components/shared/command-palette/CommandPaletteView';
import { ApiMonitor } from './components/power/ApiMonitor';
import { useTabsStore } from './store/tabs-store';
import { useSurfaceMenu } from './components/shared/menu/SurfaceMenu';
import {
  MENU_TABLES, requestMenuItems, type KvRow as MenuKvRow,
} from './components/shared/menu/requestMenus';
import { useToastStore } from './store/toast-store';
import { useEnvStore } from './store/env-store';
import { useCollectionsStore } from './store/collections-store';
import { useUrlSuggestionsStore } from './store/url-suggestions-store';
import { useUiStateStore } from './store/ui-state-store';
import { useShowOnToolbar } from './store/toolbar-visibility';
import { useDevToolsStore } from './store/devtools-store';
import { useMockStore } from './store/mock-store';
import { useDebugStore } from './store/debug-store';
import { useAiProvidersStore } from './store/ai-providers-store';
import { useSidebarDataStore } from './store/sidebar-data-store';
import { useAiKeysStore } from './store/ai-keys-store';
import { useAiFeaturesStore } from './store/ai-features-store';
import { useAiHistoryStore } from './store/ai-history-store';
import { useAiPromptTemplatesStore, AI_PROMPT_TEMPLATE_DEFAULTS } from './store/prompt-template';
import { useAiConversationStore } from './store/ai-conversation-store';
import { getVsCodeApi, postMsg } from './vscode';
import { useSMWorkspaceStore } from '@salilvnair/state-machine';
import { DaakiaSMConsumer } from './consumer/DaakiaSMConsumer';
import { getProtocolAccent } from './colors';
import { ProtocolRestBadge, ProtocolGraphQLBadge, ProtocolRealtimeBadge, ProtocolGrpcBadge, ProtocolSoapBadge, ProtocolAiBadge, ProtocolMcpBadge, ServerIcon, StethoscopeIcon, Dk8sIcon, IssueOpenedIcon, DevToolsIcon, LayoutGridIcon, ScratchpadIcon } from './icons';
import { DevToolsPanel } from './components/shared/devtools';
import { DkghPanel } from './components/dkgh/DkghPanel';
import { DebugHud } from './components/shared/debugger';
import { useExtensionMessages } from './app/use-extension-messages';
import { ProtocolIcon, EmptyState } from './app/app-shell';
import { CaptureBridge } from './pages/wiki/daakia-view/capture/CaptureBridge';
import { DaakiaViewPage } from './pages/wiki/daakia-view/DaakiaViewPage';
import { ResponseDiffModal } from './components/power/ResponseDiffModal';
import { ScanModal } from './components/rest/scan/ScanModal';
import { useCompareStore } from './store/compare-store';
import { useAppSettingsStore } from './store/app-settings-store';
import { useFocusStore, isFocusing, inFocus, MODE_KEYS, PRESENT_DEFAULT } from './store/focus-store';
import { PresentationPill } from './components/shared/view-modes/PresentationPill';

type FocusedPanel = 'request' | 'response' | null;

const PROTOCOL_SIDEBAR_PREFIX: Record<string, string> = {
  rest: '', graphql: 'gql-', websocket: 'ws-', grpc: 'grpc-', soap: 'soap-', ai: 'ai-', mcp: 'mcp-',
};

export default function App() {
  const [sqliteStatus, setSqliteStatus] = useState<{ ok: boolean; error?: string }>({ ok: true });
  const [sidebarSection, setSidebarSection] = useState<SidebarSection>('collections');
  const [saveAsTabId, setSaveAsTabId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [monitorPrefill, setMonitorPrefill] = useState<{ name: string; method: string; url: string } | null>(null);

  // Sidebar "Monitor Request" — opens the Power Features API Monitor pre-filled
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'openMonitorFor') {
        setMonitorPrefill({ name: event.data.name, method: event.data.method, url: event.data.url });
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);
  const compareOpen = useCompareStore(s => s.open);
  const compareA = useCompareStore(s => s.a);
  const compareB = useCompareStore(s => s.b);
  const compareLabelA = useCompareStore(s => s.labelA);
  const compareLabelB = useCompareStore(s => s.labelB);
  const compareFocusB = useCompareStore(s => s.focusB);

  const activeProtocol = useTabsStore(s => s.activeProtocol);
  // Tabs that take over the whole surface, so the protocol rail should show
  // nothing as selected while one of them is open.
  /* A tab that draws its own whole page. Leaving one out of this list does
     not hide its panel — it renders the REQUEST editor underneath it as
     well, which is how a search result came to have a URL bar below it. */
  const STANDALONE_TABS = ['settings', 'mock-server', 'dk8s', 'dk8s-results', 'dk8s-logfile', 'dk8s-payload', 'dk8s-window', 'dkgh', 'state-machine', 'wiki', 'daakia-ai', 'workspace', 'scratchpad'];
  const switchProtocol = useTabsStore(s => s.switchProtocol);
  const devToolsOpen = useDevToolsStore(s => s.isOpen);
  const protocolAccent = getProtocolAccent(activeProtocol);

  // Expose devtools store reference for vscode.ts settings audit interceptor
  // This runs once on mount and gives the interceptor access to addLog
  useEffect(() => {
    (window as any).__devtoolsStoreRef = useDevToolsStore;
    (window as any).__tabsStore = useTabsStore;
    return () => {
      delete (window as any).__devtoolsStoreRef;
      delete (window as any).__tabsStore;
    };
  }, []);

  // Remap sidebar section when protocol changes so icons match active protocol.
  // Generic + symmetric: strips whichever protocol prefix is present, then
  // re-applies the new protocol's prefix. A per-protocol if/else here previously
  // only recognized a subset of "from" prefixes per branch (e.g. rest's branch
  // never recognized `soap-`/`grpc-`), so a `soap-collections` section left over
  // from a prior SOAP visit would survive untouched on every other protocol —
  // invisible there (didn't match that protocol's own section list) but still set —
  // and would then pop back open the instant the user returned to SOAP, looking
  // like SOAP "always" force-opens the panel even after the user closed it.
  const prevProtocolRef = useRef(activeProtocol);
  useEffect(() => {
    if (prevProtocolRef.current === activeProtocol) return;
    prevProtocolRef.current = activeProtocol;
    if (!sidebarSection || sidebarSection === 'environments' || sidebarSection === 'debug') return;
    // gql-docs / gql-schema have no equivalent section in other protocols
    if (sidebarSection === 'gql-docs' || sidebarSection === 'gql-schema') {
      if (activeProtocol !== 'graphql') {
        setSidebarSection(activeProtocol === 'rest' ? 'collections' : `${PROTOCOL_SIDEBAR_PREFIX[activeProtocol]}collections` as SidebarSection);
      }
      return;
    }
    const base = sidebarSection.replace(/^(gql|ws|grpc|soap|ai|mcp)-/, '');
    if (base !== 'collections' && base !== 'history') return;
    const next = `${PROTOCOL_SIDEBAR_PREFIX[activeProtocol] ?? ''}${base}` as SidebarSection;
    if (next !== sidebarSection) setSidebarSection(next);
  }, [activeProtocol, sidebarSection]);

  // Sidebar resizable
  const [sidebarWidth, setSidebarWidth] = useState(260);
  /*
    Closed until something says otherwise.

    This defaulted to open, and the default was reached far more often than it
    looks: the snapshot only restored the sidebar alongside a restored tab, so
    a workspace that had never saved one fell through to it on every launch.
    Worse, the panel is protocol-gated (see `showPanel` in AppSidebar) while
    this flag is not — on a dk8s or settings tab there is no panel to close, so
    the flag stayed true unopposed and the collections list sprang open the
    moment a protocol tab came back. Opening now takes either a snapshot that
    recorded the sidebar open or the user asking for it.
  */
  const [sidebarOpen, setSidebarOpen] = useState(false);

  /*
    A scratchpad tab brings its own panel. Entering one shows the Scratchpads
    tree and remembers what was showing; leaving puts that back, so a REST
    tab does not come back to an empty sidebar. Opened straight onto a
    scratchpad — a restored session — there is nothing remembered, and the
    protocol's own collections are what it goes back to.
  */
  const scratchActive = useTabsStore(s => s.tabs.find(t => t.id === s.activeTabId)?.type === 'scratchpad');
  const sectionBeforeScratch = useRef<SidebarSection | undefined>(undefined);
  useEffect(() => {
    if (scratchActive) {
      setSidebarSection(prev => {
        if (prev === 'scratchpads') return prev;
        sectionBeforeScratch.current = prev;
        return 'scratchpads';
      });
      setSidebarOpen(true);
    } else {
      const remembered = sectionBeforeScratch.current;
      sectionBeforeScratch.current = undefined;
      const protocol = useTabsStore.getState().activeProtocol;
      setSidebarSection(prev => (prev !== 'scratchpads' ? prev
        : remembered !== undefined ? remembered
        : `${PROTOCOL_SIDEBAR_PREFIX[protocol] ?? ''}collections` as SidebarSection));
    }
  }, [scratchActive]);
  const [sidebarDragging, setSidebarDragging] = useState(false);
  const [showSplitterTip, setShowSplitterTip] = useState(false);
  const sidebarDragRef = useRef({ startX: 0, startWidth: 0, moved: false });

  // sidebarWidth is a persisted, user-set preference (e.g. dragged to its 480px max on a
  // wide window) that otherwise never shrinks back down — reopening on a narrower VS Code
  // panel left the sidebar pinned at its old width, overflowing past the viewport instead
  // of adapting. Track available width and clamp what's actually rendered; the raw
  // preference in state is untouched so it snaps back once there's room again.
  const rootRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setContainerWidth(width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const RAIL_WIDTH = 48;
  const MIN_MAIN_CONTENT_WIDTH = 160;
  const maxSidebarWidth = Math.max(0, containerWidth - RAIL_WIDTH - MIN_MAIN_CONTENT_WIDTH);
  const effectiveSidebarWidth = Math.min(sidebarWidth, maxSidebarWidth);

  // Resizable split: percentage of height for request panel (10-90)
  const storedSplit = useUiStateStore(s => s.panelHeights['split.rest.main']);
  const [splitPercent, setSplitPercent] = useState(storedSplit ?? 50);
  const [focusedPanel, setFocusedPanel] = useState<FocusedPanel>(null);
  const prevResponseRef = useRef<string | null>(null);

  // Track response arrival → auto-maximize response
  const { tabs, activeTabId } = useTabsStore();
  const activeTab = tabs.find(t => t.id === activeTabId);

  /*
    The request-shaped menu, for whichever protocol tab is on screen. A tab that
    is not a request — a wiki page, the settings — has no URL and no headers, so
    the builder is handed an empty request and returns nothing, which leaves the
    browser's own menu where it belongs.
  */
  const appMenu = useSurfaceMenu(surface => requestMenuItems(surface, {
    protocol: activeTab?.protocol,
    method: activeTab?.method ?? 'GET',
    url: activeTab?.url ?? '',
    headers: (activeTab?.headers ?? []) as MenuKvRow[],
    params: (activeTab?.params ?? []) as MenuKvRow[],
    body: activeTab?.bodyRaw ?? '',
    /*
      Reads and writes the tables straight off the tab, so a protocol panel
      gets the table menu by marking its table and nothing else — no hook, no
      context of its own, no second copy of this wiring per protocol.
    */
    rowsOf: name => {
      const field = MENU_TABLES[name as keyof typeof MENU_TABLES];
      /* `?? []` because a table nobody has typed in yet is empty rather than
         missing — gRPC metadata is undefined until the first row — and a menu
         that refuses to open on an empty table is a menu you cannot use to add
         the first row to it. */
      return field && activeTab ? ((activeTab[field] as MenuKvRow[]) ?? []) : undefined;
    },
    setRows: (name, rows) => {
      const field = MENU_TABLES[name as keyof typeof MENU_TABLES];
      if (field && activeTab) useTabsStore.getState().updateTab(activeTab.id, { [field]: rows });
    },
    setUrl: url => activeTab && useTabsStore.getState().updateTab(activeTab.id, { url }),
    setBody: bodyRaw => activeTab
      && useTabsStore.getState().updateTab(activeTab.id, { bodyRaw }),
  }));
  const standaloneActive = !!activeTab?.type && STANDALONE_TABS.includes(activeTab.type);
  /* Presentation hides all the chrome; focus hides the sidebar only when asked to. */
  const viewMode = useFocusStore(s => s.mode);
  const presenting = viewMode === 'presentation';
  const presentPct = useAppSettingsStore(s => s.settings.presentationZoom) ?? PRESENT_DEFAULT;
  const focusHidesSidebar = useAppSettingsStore(s => s.settings.focusHidesSidebar);
  const hideSidebar = presenting || (isFocusing(viewMode) && !!focusHidesSidebar);
  /* Each can be taken off the rail — see Settings → DK8S / DKGH → General. */
  const [showDk8s] = useShowOnToolbar('dk8s');
  const [showDkgh] = useShowOnToolbar('dkgh');
  const activeWorkspaceName = useWorkspaceStore(s => s.workspaces.find(w => w.id === s.activeId)?.name);
  // Subscribe to breakpoint changes for snapshot persistence
  const debugBreakpoints = useDebugStore(s => s.breakpoints);
  const debugDisabledBps = useDebugStore(s => s.disabledBreakpoints);
  const debugConditions = useDebugStore(s => s.conditions);
  const anyMockRunning = useMockStore(s => s.servers.some(srv => srv.running));
  const mockRunningCount = useMockStore(s => s.servers.filter(srv => srv.running).length);
  const mockIconGlow = useMockStore(s => s.mockIconGlow);

  useEffect(() => {
    if (activeTab?.response) {
      const responseKey = `${activeTab.id}-${activeTab.response.status}-${activeTab.response.time}`;
      if (prevResponseRef.current !== responseKey) {
        prevResponseRef.current = responseKey;
        setFocusedPanel('response');
        setSplitPercent(25);
      }
    }
  }, [activeTab?.response, activeTab?.id]);

  // Install centralized keyboard listener
  useEffect(() => installKeyboardListener(), []);
  /* Ctrl+V, which a webview cannot do for itself — see `paste-bridge`. */
  useEffect(() => installPasteBridge(), []);
  /* DkGH board views and audit choices, for Git Sync — see services/sync-mirror. */
  useEffect(() => installSyncMirror(), []);
  /* Where a log download went, or why it did not — from any tab. */
  useEffect(() => installExportToasts(), []);

  // Register SM workflow consumer once — loads persisted workflows from extension host DB
  useEffect(() => {
    useSMWorkspaceStore.getState().registerConsumer(new DaakiaSMConsumer());
  }, []);

  // Dynamically set --color-accent based on active protocol/tab so all inputs + scrollbars inherit protocol color
  useEffect(() => {
    const map: Record<string, string> = {
      rest: 'var(--color-protocol-rest)',
      graphql: 'var(--color-protocol-graphql)',
      websocket: 'var(--color-protocol-websocket)',
      grpc: 'var(--color-protocol-grpc)',
      soap: 'var(--color-protocol-soap)',
      ai: 'var(--color-protocol-ai)',
      mcp: 'var(--color-protocol-mcp)',
    };
    const tabProtocol = activeTab?.protocol || activeProtocol;
    const accent = activeTab?.type === 'mock-server' ? 'var(--color-mock-server)'
      : activeTab?.type === 'workspace' ? 'var(--color-workspace)'
      : activeTab?.type === 'dkgh' ? 'var(--color-dkgh)'
      : activeTab?.type === 'dk8s' || activeTab?.type === 'dk8s-results' || activeTab?.type === 'dk8s-logfile' || activeTab?.type === 'dk8s-payload' || activeTab?.type === 'dk8s-window' ? 'var(--color-dk8s)'
      : activeTab?.type === 'state-machine' ? 'var(--color-mock-server)'
      : activeTab?.type === 'settings' ? 'var(--color-settings)'
      : activeTab?.type === 'wiki' ? 'var(--color-wiki)'
      : activeTab?.type === 'daakia-ai' ? 'var(--color-protocol-ai)'
      : activeTab?.type === 'scratchpad' ? 'var(--color-scratchpad)'
      : map[tabProtocol] || map.rest;
    document.documentElement.style.setProperty('--color-accent', accent);
  }, [activeProtocol, activeTab?.type, activeTab?.protocol]);

  // Focus and presentation — see store/focus-store.
  useKeyboardShortcut('view.focus-tab', MODE_KEYS['view.focus-tab'], (e) => {
    e.preventDefault();
    const f = useFocusStore.getState();
    const id = useTabsStore.getState().activeTabId;
    if (f.mode === 'focus-tab' && f.tabId === id) f.exit();
    else if (id) f.focusTab(id);
  }, 'Focus on this tab');
  useKeyboardShortcut('view.focus-group', MODE_KEYS['view.focus-group'], (e) => {
    e.preventDefault();
    const f = useFocusStore.getState();
    const st = useTabsStore.getState();
    const gid = st.tabs.find(t => t.id === st.activeTabId)?.groupId;
    if (!gid) {
      useToastStore.getState().addToast({ type: 'info', message: 'This tab is not in a group. Right-click it to add it to one.' });
      return;
    }
    if (f.mode === 'focus-group' && f.groupId === gid) f.exit();
    else f.focusGroup(gid);
  }, 'Focus on this tab group');
  useKeyboardShortcut('view.presentation', MODE_KEYS['view.presentation'], (e) => {
    e.preventDefault();
    const f = useFocusStore.getState();
    if (f.mode === 'presentation') f.exit(); else f.present();
  }, 'Presentation mode');
  useKeyboardShortcut('view.exit-mode', MODE_KEYS['view.exit-mode'], (e) => {
    if (useFocusStore.getState().mode === 'normal' || e.defaultPrevented) return;
    /* Escape belongs to whatever is open first: a dialog, a menu, a popover. */
    if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [data-dk-modal]')) return;
    e.preventDefault();
    useFocusStore.getState().exit();
  }, 'Exit focus or presentation');
  useKeyboardShortcut('view.present-larger', MODE_KEYS['view.present-larger'], (e) => {
    if (useFocusStore.getState().mode !== 'presentation') return;
    e.preventDefault();
    useFocusStore.getState().zoomBy(1);
  }, 'Presentation: larger text');
  useKeyboardShortcut('view.present-smaller', MODE_KEYS['view.present-smaller'], (e) => {
    if (useFocusStore.getState().mode !== 'presentation') return;
    e.preventDefault();
    useFocusStore.getState().zoomBy(-1);
  }, 'Presentation: smaller text');

  // Keyboard shortcuts
  useKeyboardShortcut('app.toggle-sidebar', { key: 'b', altKey: true }, (e) => {
    e.preventDefault();
    setSidebarOpen(prev => {
      const next = !prev;
      // When opening, ensure a section is active so the panel actually appears
      if (next && !sidebarSection) {
        const proto = activeProtocol;
        if (proto === 'graphql') setSidebarSection('gql-collections');
        else if (proto === 'websocket') setSidebarSection('ws-collections');
        else if (proto === 'grpc') setSidebarSection('grpc-collections');
        else if (proto === 'soap') setSidebarSection('soap-collections');
        else if (proto === 'ai') setSidebarSection('ai-collections');
        else if (proto === 'mcp') setSidebarSection('mcp-collections');
        else setSidebarSection('collections');
      }
      return next;
    });
  }, 'Toggle sidebar');

  /*
    The one search that crosses collections and protocols.

    Ctrl+Shift+F is what every editor binds "find in all files" to, and this
    is the same question asked of requests rather than files.
  */
  const searchCollectionsOpen = useModalStore(s => s.searchCollectionsOpen);

  useKeyboardShortcut('app.search-collections', { key: 'F', ctrlKey: true, shiftKey: true }, (e) => {
    e.preventDefault();
    useModalStore.getState().openSearchCollections();
  }, 'Search all collections');

  useKeyboardShortcut('app.toggle-split', { key: '/', altKey: true }, (e) => {
    e.preventDefault();
    setSplitPercent(prev => prev === 50 ? 25 : 50);
  }, 'Toggle request/response split');

  // Ctrl+Enter — Send request
  useKeyboardShortcut('app.send-request', { key: 'Enter', ctrlKey: true }, (e) => {
    e.preventDefault();
    const { tabs: t, activeTabId: id, updateTab } = useTabsStore.getState();
    const tab = t.find(x => x.id === id);
    if (tab && !tab.loading && tab.url.trim()) {
      sendRequest(tab);
      updateTab(tab.id, { loading: true });
    }
  }, 'Send request');

  // Ctrl+S — Save request
  useKeyboardShortcut('app.save-request', { key: 's', ctrlKey: true }, (e) => {
    e.preventDefault();
    const { tabs: t, activeTabId: id, updateTab } = useTabsStore.getState();
    const tab = t.find(x => x.id === id);
    if (tab) {
      const saved = saveRequest(tab);
      if (saved) updateTab(tab.id, { dirty: false });
    }
  }, 'Save request');

  // Ctrl+N — another of whatever is in front: a REST tab on REST, a scratchpad on a scratchpad.
  useKeyboardShortcut('app.new-tab', { key: 'n', ctrlKey: true }, (e) => {
    e.preventDefault();
    newTabLikeActive();
  }, 'New tab');

  // Ctrl+W — Close current tab
  useKeyboardShortcut('app.close-tab', { key: 'w', ctrlKey: true }, (e) => {
    e.preventDefault();
    const { activeTabId: id, closeTab } = useTabsStore.getState();
    if (id) closeTab(id);
  }, 'Close tab');

  // Ctrl+Shift+I — Import collection
  useKeyboardShortcut('app.import-collection', { key: 'i', ctrlKey: true, shiftKey: true }, (e) => {
    e.preventDefault();
    postMsg({ type: 'importCollectionRequest' });
  }, 'Import collection');

  // Ctrl+L — Focus URL bar
  useKeyboardShortcut('app.focus-url', { key: 'l', ctrlKey: true }, (e) => {
    e.preventDefault();
    const input = document.querySelector<HTMLInputElement>('.url-bar input');
    if (input) { input.focus(); input.select(); }
  }, 'Focus URL bar');

  // Ctrl+⌘K (Mac) / Ctrl+Win+K (Win/Linux) — Global command palette.
  // Not plain ⌘K / Ctrl+K: VS Code and Monaco both use that as a chord prefix
  // (Ctrl+K Ctrl+0 folds all), so the palette kept swallowing their chords.
  useKeyboardShortcut('app.command-palette', { key: 'k', ctrlKey: true, metaKey: true }, (e) => {
    e.preventDefault();
    setPaletteOpen(prev => !prev);
  }, 'Command palette');

  /*
    The rest of the app, each on a rebindable shortcut (Settings → Keymap).

    Alt+letter, like Alt+B and Alt+/ above: VS Code binds next to nothing
    there. Not F, E, S, V, G, R, T or H, which open VS Code's own menus on
    Windows, and not Ctrl+Alt, which is AltGr on many keyboards — where it
    types @, € or a bracket.
  */
  const openSection = (section: SidebarSection) => { setSidebarSection(section); setSidebarOpen(true); };
  const collectionsSection = (protocol: string) => `${PROTOCOL_SIDEBAR_PREFIX[protocol] ?? ''}collections` as SidebarSection;

  useKeyboardShortcut('app.new-scratchpad', { key: 'n', altKey: true }, (e) => {
    e.preventDefault();
    newScratchpadOfChosenType();
  }, 'New scratchpad');

  useKeyboardShortcut('app.new-collection', { key: 'c', altKey: true }, (e) => {
    e.preventDefault();
    const st = useTabsStore.getState();
    const front = st.tabs.find(t => t.id === st.activeTabId);
    /* A scratchpad in front: its tree's own kind of collection, a folder. */
    if (front?.type === 'scratchpad') { window.postMessage({ type: 'scratchpads:new-folder' }, '*'); return; }
    /* The collections panel only shows beside a request tab. */
    if (front?.type !== 'request') st.switchProtocol(st.activeProtocol);
    openSection(collectionsSection(useTabsStore.getState().activeProtocol));
    setTimeout(() => window.postMessage({ type: 'collections:new' }, '*'), 80);
  }, 'New collection');

  useKeyboardShortcut('app.duplicate-tab', { key: 'd', altKey: true }, (e) => {
    e.preventDefault();
    const { activeTabId: id, duplicateTab } = useTabsStore.getState();
    if (id) duplicateTab(id);
  }, 'Duplicate tab');

  const stepTab = (by: number) => {
    const { tabs: every, activeTabId: id, setActiveTab } = useTabsStore.getState();
    /* While focused, next and previous stay among the tabs the strip shows. */
    const f = useFocusStore.getState();
    const t = isFocusing(f.mode) ? every.filter(x => inFocus(x, f)) : every;
    if (t.length < 2) return;
    const at = t.findIndex(x => x.id === id);
    setActiveTab(t[(at + by + t.length) % t.length].id);
  };
  useKeyboardShortcut('app.next-tab', { key: ']', altKey: true }, (e) => { e.preventDefault(); stepTab(1); }, 'Next tab');
  useKeyboardShortcut('app.prev-tab', { key: '[', altKey: true }, (e) => { e.preventDefault(); stepTab(-1); }, 'Previous tab');

  /* Chrome's Tab Search: every tab, searchable, with the recently closed. */
  useKeyboardShortcut('app.all-tabs', { key: 'l', altKey: true }, (e) => {
    e.preventDefault();
    window.dispatchEvent(new Event('daakia:all-tabs'));
  }, 'All tabs');

  useKeyboardShortcut('app.reopen-tab', { key: 't', altKey: true, shiftKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().reopenClosedTab();
  }, 'Reopen closed tab');

  useKeyboardShortcut('app.fold-tab-group', { key: '.', altKey: true }, (e) => {
    e.preventDefault();
    const st = useTabsStore.getState();
    const groupId = st.tabs.find(t => t.id === st.activeTabId)?.groupId;
    if (groupId) st.toggleTabGroup(groupId, true);
  }, 'Fold the tab group in front');

  useKeyboardShortcut('app.close-other-tabs', { key: 'w', altKey: true, shiftKey: true }, (e) => {
    e.preventDefault();
    /* It would close the tabs focus is hiding, unseen. */
    if (isFocusing(useFocusStore.getState().mode)) {
      useToastStore.getState().addToast({ type: 'info', message: 'Close other tabs is off while focused, so hidden tabs are not closed. Exit focus first.' });
      return;
    }
    const { activeTabId: id, closeOtherTabs } = useTabsStore.getState();
    if (id) closeOtherTabs(id);
  }, 'Close other tabs');

  useKeyboardShortcut('app.open-workspace', { key: 'w', altKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().openWorkspaceTab();
  }, 'Open workspace');

  useKeyboardShortcut('app.open-settings', { key: ',', altKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().openSettingsTab();
  }, 'Open settings');

  useKeyboardShortcut('app.open-environments', { key: 'e', altKey: true, shiftKey: true }, (e) => {
    e.preventDefault();
    openSection('environments');
  }, 'Show environments');

  useKeyboardShortcut('app.open-history', { key: 'y', altKey: true }, (e) => {
    e.preventDefault();
    const p = useTabsStore.getState().activeProtocol;
    openSection(`${PROTOCOL_SIDEBAR_PREFIX[p] ?? ''}history` as SidebarSection);
  }, 'Show history');

  useKeyboardShortcut('app.open-scratchpads', { key: 'p', altKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().openScratchpadHome();
  }, 'Open scratchpads');

  useKeyboardShortcut('app.scan-code', { key: 'k', altKey: true }, (e) => {
    e.preventDefault();
    useScanStore.getState().openScan();
  }, 'Scan code for requests');

  useKeyboardShortcut('app.daakia-ai', { key: 'a', altKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().openDaakiaAiTab();
  }, 'Open Daakia AI');

  useKeyboardShortcut('app.mock-server', { key: 'm', altKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().openMockServerTab();
  }, 'Open mock servers');

  useKeyboardShortcut('app.open-wiki', { key: 'i', altKey: true }, (e) => {
    e.preventDefault();
    useTabsStore.getState().openDaakiaWikiTab();
  }, 'Open the wiki');

  // Right-click context menu is handled by <RightClickMenu /> component

  // ── Sidebar splitter drag ──
  const handleSidebarPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    setSidebarDragging(true);
    sidebarDragRef.current = { startX: e.clientX, startWidth: sidebarWidth, moved: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [sidebarWidth]);

  const handleSidebarPointerMove = useCallback((e: React.PointerEvent) => {
    if (!sidebarDragging) return;
    sidebarDragRef.current.moved = true;
    const delta = sidebarDragRef.current.startX - e.clientX;
    const newWidth = Math.min(480, maxSidebarWidth, Math.max(180, sidebarDragRef.current.startWidth + delta));
    setSidebarWidth(newWidth);
  }, [sidebarDragging, maxSidebarWidth]);

  const handleSidebarPointerUp = useCallback((e: React.PointerEvent) => {
    setSidebarDragging(false);
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    if (!sidebarDragRef.current.moved) {
      setSidebarOpen(prev => {
        const next = !prev;
        if (next && !sidebarSection) {
          const proto = activeProtocol;
          if (proto === 'graphql') setSidebarSection('gql-collections');
          else if (proto === 'websocket') setSidebarSection('ws-collections');
          else if (proto === 'grpc') setSidebarSection('grpc-collections');
          else if (proto === 'soap') setSidebarSection('soap-collections');
          else if (proto === 'ai') setSidebarSection('ai-collections');
          else if (proto === 'mcp') setSidebarSection('mcp-collections');
          else setSidebarSection('collections');
        }
        return next;
      });
    }
  }, [sidebarSection, activeProtocol]);

  // ── Req/Resp split callbacks ──
  const handleSplitResize = useCallback((pct: number) => {
    setSplitPercent(pct);
    setFocusedPanel(null);
  }, []);

  const handleSplitResizeEnd = useCallback((pct: number) => {
    useUiStateStore.getState().setHeight('split.rest.main', pct);
  }, []);

  // Focus request when user starts typing in body
  const handleRequestFocus = useCallback(() => {
    if (focusedPanel !== 'request') {
      setFocusedPanel('request');
      setSplitPercent(70);
    }
  }, [focusedPanel]);

  // Focus response when user clicks in response panel
  const handleResponseFocus = useCallback(() => {
    if (focusedPanel !== 'response') {
      setFocusedPanel('response');
      setSplitPercent(25);
    }
  }, [focusedPanel]);

  // Extension host → webview message routing (extracted to app/use-extension-messages.ts)
  useExtensionMessages({ setSqliteStatus, setSaveAsTabId, setSplitPercent, setFocusedPanel, setSidebarSection, setSidebarOpen, setSidebarWidth, setPaletteOpen });

  /*
    Persist env store changes to the database — always mounted.

    Only when the environments or the active one actually change. A plain
    zustand subscription fires on *every* write to that store, and the store
    holds more than environments: opening the edit dialog sets
    `pendingEditEnvId`, and closing it clears it, so a dialog nobody typed in
    wrote every environment back to disk twice.

    The hydration write is skipped for the same reason: the rows had just come
    out of the database, and posting them straight back is a save nobody asked
    for — three of them on every launch, which is what filled the audit log.

    Reference equality is the right test here: every action in the store
    replaces the array rather than mutating it.
  */
  /*
    One environment, two controls that agree.

    A tab pins its own `envId`, and the Environments panel only ever set the
    global active one — so the moment a tab had an environment, the toolbar
    selector and the panel were reporting different answers to the same
    question, and every request went out resolved against whichever of them
    happened to be right.

    The active environment is the truth; the active tab follows it. The
    per-tab field stays because a dozen AI features read it, but it is no
    longer a second opinion.
  */
  useEffect(() => {
    return useEnvStore.subscribe((state, prev) => {
      if (state.activeEnvId === prev.activeEnvId) return;
      const { tabs, activeTabId, updateTab } = useTabsStore.getState();
      const tab = tabs.find(t => t.id === activeTabId);
      if (!tab) return;
      const next = state.activeEnvId && state.activeEnvId !== 'global' ? state.activeEnvId : null;
      if (tab.envId !== next) updateTab(tab.id, { envId: next });
    });
  }, []);

  useEffect(() => {
    let lastEnvironments = useEnvStore.getState().environments;
    let lastActiveId = useEnvStore.getState().activeEnvId;
    const unsubscribe = useEnvStore.subscribe((state) => {
      if (state.environments === lastEnvironments && state.activeEnvId === lastActiveId) return;
      const hydrating = lastEnvironments.length === 0 && state.activeEnvId === lastActiveId;
      lastEnvironments = state.environments;
      lastActiveId = state.activeEnvId;
      if (hydrating) return;
      postMsg({
        type: 'saveEnvironments',
        environments: state.environments,
        activeEnvId: state.activeEnvId,
      });
    });
    return unsubscribe;
  }, []);

  // ─── Settings Audit Trail → DevTools ─────────────────────────────────────
  // Logs any AI provider changes to DevTools console so the user can see what changed
  useEffect(() => {
    let prevProviders = useAiProvidersStore.getState().providers;
    let prevDefaultProviderId = useAiProvidersStore.getState().defaultProviderId;
    let prevDefaultModelId = useAiProvidersStore.getState().defaultModelId;

    const unsub = useAiProvidersStore.subscribe((state) => {
      const changed: string[] = [];
      if (state.defaultProviderId !== prevDefaultProviderId) changed.push(`Default Provider: ${prevDefaultProviderId} → ${state.defaultProviderId}`);
      if (state.defaultModelId !== prevDefaultModelId) changed.push(`Default Model: ${prevDefaultModelId} → ${state.defaultModelId}`);
      if (state.providers !== prevProviders) changed.push(`Providers list updated (${state.providers.length} providers)`);

      if (changed.length > 0) {
        useDevToolsStore.getState().addLog({
          level: 'info',
          args: [
            `[Settings Audit] AI Providers Changed`,
            ...changed,
            { providers: state.providers.map(p => ({ id: p.id, name: p.name, enabled: p.enabled, models: p.models.map(m => m.id) })), defaultProviderId: state.defaultProviderId, defaultModelId: state.defaultModelId, changedAt: new Date().toISOString() },
          ],
          timestamp: Date.now(),
          requestName: 'Settings',
          scriptPhase: 'settings',
        });
      }
      prevProviders = state.providers;
      prevDefaultProviderId = state.defaultProviderId;
      prevDefaultModelId = state.defaultModelId;
    });
    return unsub;
  }, []);

  // Save workspace snapshot — flush function shared by the debounced autosave
  // and the immediate flush-on-hide/unload listeners below.
  const flushWorkspaceSnapshot = useCallback(() => {
    const { tabs: allTabs, activeTabId: atId, activeProtocol: ap, tabGroups: groups } = useTabsStore.getState();
    // Only save request tabs (strip response data to keep snapshot small)
    const tabSnapshot = allTabs.map(t => ({ ...t, response: null, loading: false }));
    // Include breakpoint state for persistence across sessions
    const { breakpoints: bps, disabledBreakpoints: dBps, conditions: conds } = useDebugStore.getState();
    getVsCodeApi().postMessage({
      type: 'saveWorkspaceSnapshot',
      data: {
        tabs: tabSnapshot,
        activeTabId: atId,
        activeProtocol: ap,
        tabGroups: groups,
        sidebarSection,
        sidebarOpen,
        sidebarWidth,
        breakpoints: bps,
        disabledBreakpoints: dBps,
        conditions: conds,
      },
    });
  }, [sidebarSection, sidebarOpen, sidebarWidth]);

  /*
    Which tabs exist is saved the moment it changes. Everything else waits.

    A 2s debounce is right for what people do continuously — typing a URL,
    dragging a splitter, editing a body — where saving on every keystroke would be a
    write per keystroke. It is wrong for opening and closing tabs, which is
    discrete, rare, and the single thing a reader would notice being forgotten.

    Closing three tabs and then closing the panel inside the window left the
    snapshot describing a workspace that no longer existed, and all three came
    back. The unload listeners below were supposed to cover it, but a webview
    being disposed is not a page unloading: the panel can tear the message
    channel down before a postMessage sent from `pagehide` is ever delivered.
    There is no ordering guarantee to lean on, so the fix is not to need one.
  */
  /* A tab's group is part of which tabs exist: grouping is saved at once too. */
  const tabGroups = useTabsStore(s => s.tabGroups);
  const tabSignature = tabs.map(t => `${t.id}:${t.groupId ?? ''}`).join(',') + '|' + tabGroups.map(g => `${g.id}:${g.name}:${g.color}:${g.collapsed}`).join(',');
  const prevSignature = useRef(tabSignature);

  useEffect(() => {
    const structural = tabSignature !== prevSignature.current;
    prevSignature.current = tabSignature;
    if (structural) { flushWorkspaceSnapshot(); return; }
    const timer = setTimeout(flushWorkspaceSnapshot, 2000);
    return () => clearTimeout(timer);
  }, [tabSignature, tabs, activeTabId, activeProtocol, sidebarSection, sidebarOpen, sidebarWidth, debugBreakpoints, debugDisabledBps, debugConditions, flushWorkspaceSnapshot]);

  // The debounced save above can be lost if the webview is disposed (window/panel
  // closed, VS Code quit) within the 2s window — leaving a stale snapshot (e.g. a
  // tab the user already closed) as "latest". Flush immediately when the webview
  // becomes hidden or is about to unload so the snapshot always reflects the real
  // last state.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushWorkspaceSnapshot();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushWorkspaceSnapshot);
    window.addEventListener('beforeunload', flushWorkspaceSnapshot);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushWorkspaceSnapshot);
      window.removeEventListener('beforeunload', flushWorkspaceSnapshot);
    };
  }, [flushWorkspaceSnapshot]);

  const tabProtocol = activeTab?.protocol || activeProtocol;
  const accentVar = activeTab?.type === 'mock-server' ? 'var(--color-mock-server)'
    : activeTab?.type === 'workspace' ? 'var(--color-workspace)'
    : activeTab?.type === 'dkgh' ? 'var(--color-dkgh)'
    : activeTab?.type === 'dk8s' || activeTab?.type === 'dk8s-results' || activeTab?.type === 'dk8s-logfile' || activeTab?.type === 'dk8s-payload' || activeTab?.type === 'dk8s-window' ? 'var(--color-dk8s)'
    : activeTab?.type === 'state-machine' ? 'var(--color-mock-server)'
    : activeTab?.type === 'settings' ? 'var(--color-settings)'
    : activeTab?.type === 'wiki' ? 'var(--color-wiki)'
    : activeTab?.type === 'daakia-ai' ? 'var(--color-protocol-ai)'
    : activeTab?.type === 'scratchpad' ? 'var(--color-scratchpad)'
    : tabProtocol === 'graphql' ? 'var(--color-protocol-graphql)'
    : tabProtocol === 'websocket' ? 'var(--color-protocol-websocket)'
    : tabProtocol === 'grpc' ? 'var(--color-protocol-grpc)'
    : tabProtocol === 'soap' ? 'var(--color-protocol-soap)'
    : tabProtocol === 'ai' ? 'var(--color-protocol-ai)'
    : tabProtocol === 'mcp' ? 'var(--color-protocol-mcp)'
    : 'var(--color-protocol-rest)';

  return (
    <div ref={rootRef} className="flex h-screen w-screen overflow-hidden bg-[var(--color-panel)]" style={{ '--color-accent': accentVar } as React.CSSProperties}>
      {/* Debug HUD — floating toolbar shown during debug sessions */}
      <DebugHud />
      {/* Headless wiki capture automation driver — passive until wiki:capture:run is received */}
      <CaptureBridge />
      {/* Global Ctrl+⌘K / Ctrl+Win+K command palette */}
      <CommandPaletteView
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenSidebarSection={(section) => { setSidebarOpen(true); setSidebarSection(section); }}
      />
      {/* Sidebar "Monitor Request" — pre-filled API Monitor */}
      {monitorPrefill && (
        <ApiMonitor prefill={monitorPrefill} onClose={() => setMonitorPrefill(null)} />
      )}
      {/* A standalone tab — settings, dk8s, doctor, mock-server, wiki, the AI
          tab, the state machine — owns the whole surface. The protocol rail
          must not keep showing REST as selected underneath it. */}
      {/* Left protocol icon rail */}
      {/* data-dk-zoom: Settings → Appearance scales each region on its own (index.css). */}
      <div data-dk-zoom="rail" className="flex flex-col items-center w-12 bg-[var(--color-panel)] border-r border-[var(--color-surface-border)] py-2 gap-1 flex-shrink-0"
           style={presenting ? { display: 'none' } : undefined}>
        {/* Workspace sits above the protocols, behind a rule, because it is not
            one of them — it is the box they all work inside. */}
        <ProtocolIcon
          active={activeTab?.type === 'workspace'}
          open={tabs.some(t => t.type === 'workspace')}
          accentColor="var(--color-workspace)"
          onClick={() => useTabsStore.getState().openWorkspaceTab()}
          title={activeWorkspaceName ? `Workspace — ${activeWorkspaceName}` : 'Workspace'}
        >
          <LayoutGridIcon size={16} strokeWidth={1.8} />
        </ProtocolIcon>

        {/* The name, under the icon it belongs to. Muted until the workspace
            tab is the one you are on — this is a watermark, and a watermark
            that shouts is just another button. */}
        {activeWorkspaceName && (
          <button
            type="button"
            className={`dk-rail-workspace${activeTab?.type === 'workspace' ? ' dk-rail-workspace--on' : ''}`}
            title={`Workspace — ${activeWorkspaceName}`}
            onClick={() => useTabsStore.getState().openWorkspaceTab()}
          >
            <span className="dk-rail-workspace-name">{railWorkspaceName(activeWorkspaceName)}</span>
          </button>
        )}

        <div className="w-6 h-px bg-[var(--color-surface-border)] my-1 flex-shrink-0" />

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'rest'}
          accentColor="var(--color-protocol-rest)"
          onClick={() => switchProtocol('rest')}
          title="REST"
        >
          <ProtocolRestBadge size={32} />
        </ProtocolIcon>

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'graphql'}
          accentColor="var(--color-protocol-graphql)"
          onClick={() => switchProtocol('graphql')}
          title="GraphQL"
        >
          <ProtocolGraphQLBadge size={32} />
        </ProtocolIcon>

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'websocket'}
          accentColor="var(--color-protocol-websocket)"
          onClick={() => switchProtocol('websocket')}
          title="Real time"
        >
          <ProtocolRealtimeBadge size={32} />
        </ProtocolIcon>

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'grpc'}
          accentColor="var(--color-protocol-grpc)"
          onClick={() => switchProtocol('grpc')}
          title="gRPC"
        >
          <ProtocolGrpcBadge size={32} />
        </ProtocolIcon>

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'soap'}
          accentColor="var(--color-protocol-soap)"
          onClick={() => switchProtocol('soap')}
          title="SOAP"
        >
          <ProtocolSoapBadge size={32} />
        </ProtocolIcon>

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'ai'}
          accentColor="var(--color-protocol-ai)"
          onClick={() => switchProtocol('ai')}
          title="AI"
        >
          <ProtocolAiBadge size={32} />
        </ProtocolIcon>

        <ProtocolIcon
          active={!standaloneActive && activeProtocol === 'mcp'}
          accentColor="var(--color-protocol-mcp)"
          onClick={() => switchProtocol('mcp')}
          title="MCP"
        >
          <ProtocolMcpBadge size={32} />
        </ProtocolIcon>

        {/* Scratchpads — IntelliJ's scratch files. Under the protocols rather
            than among them: nothing here is sent anywhere, it is where you keep
            what you are working with. */}
        <ProtocolIcon
          active={activeTab?.type === 'scratchpad'}
          open={tabs.some(t => t.type === 'scratchpad')}
          accentColor="var(--color-scratchpad)"
          onClick={openScratchpads}
          title="Scratchpads"
        >
          {/* Coloured at rest, like the protocol badges above it. */}
          <ScratchpadIcon size={24} strokeWidth={1.8} style={{ color: 'var(--color-scratchpad)' }} />
        </ProtocolIcon>

        {/* Spacer pushes bottom icons down */}
        <div className="flex-1" />

        {/* dkgh — GitHub issues. Above dk8s because that is the order the work
            happens in: dk8s is where you go when the thing under test is
            misbehaving, dkgh is where you go once you have decided it is a
            defect.

            Both of these can be taken off the rail — Settings → DKGH → General,
            and the same under DK8S. They are whole products inside an API
            client, and two icons somebody will never press are clutter in the
            one strip they use constantly. A tab already open keeps its icon:
            hiding a way in should not hide where you are. */}
        {(showDkgh || activeTab?.type === 'dkgh') && (
          <ProtocolIcon
            active={activeTab?.type === 'dkgh'}
            open={tabs.some(t => t.type === 'dkgh')}
            accentColor="var(--color-dkgh)"
            onClick={() => useTabsStore.getState().openDkghTab()}
            title="DkGH — Daakia GitHub"
          >
            <IssueOpenedIcon size={16} strokeWidth={1.8} />
          </ProtocolIcon>
        )}

        {/* dk8s — Kubernetes. Sits above Doctor because that is the workflow:
            dk8s collects the artifact, Doctor analyses it. */}
        {(showDk8s || activeTab?.type === 'dk8s') && (
          <ProtocolIcon
            active={activeTab?.type === 'dk8s'}
            open={tabs.some(t => t.type === 'dk8s')}
            accentColor="var(--color-dk8s)"
            onClick={() => useTabsStore.getState().openDk8sTab()}
            title="Dk8s — Daakia K8s"
          >
            <Dk8sIcon size={16} strokeWidth={1.8} />
          </ProtocolIcon>
        )}

        {/* Mock Server icon — bg stays while tab is open, iOS badge when servers running */}
        <div className="relative">
          <ProtocolIcon
            active={activeTab?.type === 'mock-server'}
            open={tabs.some(t => t.type === 'mock-server')}
            accentColor="var(--color-mock-server)"
            onClick={() => useTabsStore.getState().openMockServerTab()}
            title={anyMockRunning ? `Mock Server (${mockRunningCount} running)` : 'Mock Server'}
            className={anyMockRunning && mockIconGlow ? 'mock-server-running' : ''}
          >
            <ServerIcon size={16} strokeWidth={1.8} />
          </ProtocolIcon>
          {/* iOS-style red badge showing running server count */}
          {anyMockRunning && mockRunningCount > 0 && (
            <span
              className="absolute top-0 right-0 mock-badge-enter flex items-center justify-center font-bold pointer-events-none"
              style={{
                minWidth: 15,
                height: 15,
                borderRadius: 8,
                fontSize: 9,
                lineHeight: 1,
                backgroundColor: 'var(--color-error)',
                color: 'var(--color-btn-primary-text)',
                border: '1.5px solid var(--color-panel)',
                padding: '0 3px',
                transform: 'translate(20%, -20%)',
              }}
            >
              {mockRunningCount > 99 ? '99+' : mockRunningCount}
            </span>
          )}
        </div>

        {/* DevTools toggle */}
        <ProtocolIcon
          active={devToolsOpen}
          accentColor={protocolAccent}
          onClick={() => useDevToolsStore.getState().toggle()}
          title="DevTools (Console / Timeline)"
        >
          <DevToolsIcon size={15} strokeWidth={1.8} />
        </ProtocolIcon>
      </div>

      {/* Main content + sidebar (flex row: content | splitter | sidebar) */}
      <div className="flex-1 min-w-0 overflow-hidden" style={{ height: '100%', display: 'flex' }}>

        {/*
          Main content, and the right-click menu over all of it.

          Every protocol panel is somewhere under here, so one handler gives
          them all a menu; the parts inside say what they are with `data-menu`
          and the shared builder decides what each offers. A panel that has
          marked nothing yet still gets the request-level items rather than the
          browser's Copy and Select All. See `components/shared/menu`.
        */}
        <div className="flex flex-col h-full flex-1 min-w-0 overflow-hidden"
             data-menu="panel" onContextMenu={appMenu.onContextMenu}>
        {appMenu.node}
        {/* SQLite status banner */}
        <SqliteBanner sqliteOk={sqliteStatus.ok} error={sqliteStatus.error} />

        {/* Tab bar */}
        <div data-dk-zoom="tabs" className="flex-shrink-0 min-w-0" style={presenting ? { display: 'none' } : undefined}>
          <TabBar requestAccentColor={protocolAccent} onEnvironmentsClick={() => setSidebarSection('environments')} />
        </div>

        {/* Everything under the tab bar is one region for Settings → Appearance,
            so the main area can be sized apart from the chrome around it. */}
        <div data-dk-zoom="content" className="flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden"
             style={presenting ? {
               zoom: `calc(var(--dk-zoom-content, 1) * ${presentPct / 100})`,
               /* A margin around the work, and room at the top for the pill. */
               padding: '40px 24px 16px',
             } : undefined}>

        {/* DaakiaAiPanel — always mounted when a daakia-ai tab exists so ConvEngineChat
            never loses its internal state across tab switches. Hidden via display:none when
            a different tab is active; shown via display:flex when daakia-ai is active. */}
        {tabs.some(t => t.type === 'daakia-ai') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'daakia-ai' ? 'flex' : 'none' }}
          >
            <DaakiaAiTabs activeId={activeTab?.id} />
          </div>
        )}

        {/* WorkspacePage — kept mounted so a documentation draft somebody is
            part-way through survives a tab switch. Save is a button here, so
            unmounting the panel would throw the unsaved half away. */}
        {tabs.some(t => t.type === 'workspace') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'workspace' ? 'flex' : 'none' }}
          >
            <WorkspacePage />
          </div>
        )}

        {/* DoctorPanel — kept mounted so a parsed dump and the selected analyzer
            survive Daakia tab switches instead of being re-parsed on every visit. */}
        {tabs.some(t => t.type === 'dk8s') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'dk8s' ? 'flex' : 'none' }}
          >
            <K8sPanel />
          </div>
        )}

        {/* The page a search result is read on. Kept mounted like the dk8s
            panel, so switching to the pods and back does not rebuild a result
            somebody opened in order to keep. */}
        {tabs.some(t => t.type === 'dk8s-results') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'dk8s-results' ? 'flex' : 'none' }}
          >
            <SearchResultsPage />
          </div>
        )}

        {/* Downloaded pod logs, one per tab. Kept mounted, so switching away and
            back keeps the place in a long log and the filter that was running. */}
        {tabs.filter(t => t.type === 'dk8s-logfile').map(t => (
          <div
            key={t.id}
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.id === t.id ? 'flex' : 'none' }}
          >
            <LogFileTab tab={t} />
          </div>
        ))}

        {/* A log payload, opened in a tab of its own. */}
        {activeTab?.type === 'dk8s-payload' && <PayloadTab key={activeTab.id} tab={activeTab} />}
        {activeTab?.type === 'dk8s-window' && <WindowTab key={activeTab.id} tab={activeTab} />}
        {activeTab?.type === 'scratchpad' && <ScratchpadTab key={activeTab.id} tab={activeTab} />}

        {tabs.some(t => t.type === 'dkgh') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'dkgh' ? 'flex' : 'none' }}
          >
            <DkghPanel />
          </div>
        )}

        {/* MockServerPanel — always mounted when any mock-server tab exists.
            Keeps ServerDetail sub-tab selection (State Machine, Traffic, etc.)
            alive across Daakia tab switches. */}
        {tabs.some(t => t.type === 'mock-server') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'mock-server' ? 'flex' : 'none' }}
          >
            <MockServerPanel />
          </div>
        )}

        {/* SmStateMachineTabPage — one keep-alive instance per SM tab so the
            canvas, workflow tabs, and registered DaakiaSMConsumer survive
            Daakia tab switches without remounting from scratch. */}
        {tabs.filter(t => t.type === 'state-machine').map(smTab => (
          <div
            key={smTab.id}
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.id === smTab.id ? 'flex' : 'none' }}
          >
            <SmStateMachineTabPage tabId={smTab.id} />
          </div>
        ))}

        {/* DaakiaViewPage (Wiki) — always mounted when a wiki tab exists so the
            selected wiki page/scroll position survives Daakia tab switches. */}
        {tabs.some(t => t.type === 'wiki') && (
          <div
            className="flex-1 flex flex-col min-w-0 overflow-hidden"
            style={{ display: activeTab?.type === 'wiki' ? 'flex' : 'none' }}
          >
            <DaakiaViewPage />
          </div>
        )}

        {/* Settings draws here; every other standalone tab is mounted in its own
            keep-alive block above and renders nothing at this point. Asking
            standaloneActive rather than re-listing the types means a new
            standalone tab cannot end up drawn on top of the request view. */}
        {activeTab?.type === 'settings' ? (
          <SettingsPanel />
        ) : standaloneActive ? null
        : (activeTab?.protocol || activeProtocol) === 'rest' ? (
          !activeTab ? (
            <EmptyState protocol="rest" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
          <>
            {/* URL bar */}
            <UrlBar />

            {/* Resizable split: request (top) / response (bottom) */}
            <SplitPanelView
              direction="vertical"
              split={splitPercent}
              defaultSplit={50}
              minFirst={60}
              minSecond={60}
              accentColor={protocolAccent}
              onResize={handleSplitResize}
              onResizeEnd={handleSplitResizeEnd}
              style={{ flex: 1, minHeight: 0 }}
              first={
                <div
                  className="flex flex-col h-full overflow-hidden"
                  onFocus={handleRequestFocus}
                >
                  <RequestPanel />
                </div>
              }
              second={
                <div
                  className="flex flex-col h-full overflow-hidden"
                  onFocus={handleResponseFocus}
                >
                  <ResponsePanel />
                </div>
              }
            />
          </>
          )
        ) : (activeTab?.protocol || activeProtocol) === 'graphql' ? (
          !activeTab ? (
            <EmptyState protocol="graphql" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
            <GraphQLPanel />
          )
        ) : (activeTab?.protocol || activeProtocol) === 'websocket' ? (
          !activeTab ? (
            <EmptyState protocol="websocket" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
            <WebSocketPanel />
          )
        ) : (activeTab?.protocol || activeProtocol) === 'grpc' ? (
          !activeTab ? (
            <EmptyState protocol="grpc" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
            <GrpcPanel />
          )
        ) : (activeTab?.protocol || activeProtocol) === 'soap' ? (
          !activeTab ? (
            <EmptyState protocol="soap" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
            <SoapPanel />
          )
        ) : (activeTab?.protocol || activeProtocol) === 'ai' ? (
          !activeTab ? (
            <EmptyState protocol="ai" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
            <AiPanel />
          )
        ) : (activeTab?.protocol || activeProtocol) === 'mcp' ? (
          !activeTab ? (
            <EmptyState protocol="mcp" onNewTab={() => useTabsStore.getState().addTab()} />
          ) : (
            <McpPanel />
          )
        ) : null}
        </div>

        {/* DevTools bottom panel — kept mounted through presentation, only hidden. */}
        <div style={{ display: presenting ? 'none' : 'contents' }}>
          <DevToolsPanel />
        </div>
        </div>

        {/* Sidebar splitter — only for protocol tabs that have an expandable panel */}
        {!hideSidebar && !(activeTab?.type === 'mock-server' || activeTab?.type === 'dk8s' || activeTab?.type === 'dk8s-results' || activeTab?.type === 'dk8s-logfile' || activeTab?.type === 'dk8s-payload' || activeTab?.type === 'dk8s-window' || activeTab?.type === 'state-machine' || activeTab?.type === 'settings') && (
          <div
            className="w-[6px] flex-shrink-0 cursor-col-resize relative select-none group"
            onPointerDown={handleSidebarPointerDown}
            onPointerMove={handleSidebarPointerMove}
            onPointerUp={handleSidebarPointerUp}
            onMouseEnter={() => setShowSplitterTip(true)}
            onMouseLeave={() => setShowSplitterTip(false)}
            aria-label="Resize or collapse sidebar"
          >
            <div
              className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[3px] rounded-full transition-all duration-150 ${
                sidebarDragging ? 'h-[80px]' : sidebarOpen ? 'h-[44px] bg-[var(--color-surface-border)] group-hover:h-[80px]' : 'h-[48px] group-hover:h-[80px]'
              }`}
              style={{
                backgroundColor: sidebarDragging ? protocolAccent : sidebarOpen ? undefined : `color-mix(in srgb, ${protocolAccent} 30%, transparent)`,
              }}
              onMouseEnter={(e) => { if (!sidebarDragging) (e.currentTarget as HTMLElement).style.backgroundColor = protocolAccent; }}
              onMouseLeave={(e) => { if (!sidebarDragging) (e.currentTarget as HTMLElement).style.backgroundColor = sidebarOpen ? '' : `color-mix(in srgb, ${protocolAccent} 30%, transparent)`; }}
            />
            {showSplitterTip && !sidebarDragging && (
              <div className="absolute top-1/2 right-4 -translate-y-1/2 bg-[var(--color-surface)] text-[var(--color-text-primary)] text-[11px] px-2.5 py-1.5 rounded-lg border border-[var(--color-surface-border)] shadow-lg whitespace-nowrap pointer-events-none z-50 flex flex-col gap-0.5 leading-tight">
                <div>Click to {sidebarOpen ? 'collapse' : 'expand'} <kbd style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, background: 'var(--color-panel)', fontFamily: 'monospace', border: '1px solid color-mix(in srgb, var(--color-text-primary) 15%, transparent)' }}>Alt+B</kbd></div>
                <div>Drag to resize</div>
              </div>
            )}
          </div>
        )}

        {/* Right sidebar — always visible; icon rail only for mock-server/SM/settings */}
        <div style={{ display: hideSidebar ? 'none' : 'contents' }}>
          <AppSidebar activeSection={sidebarSection} onSectionChange={setSidebarSection} onOpenChange={setSidebarOpen} sidebarOpen={sidebarOpen} sidebarWidth={effectiveSidebarWidth} sidebarDragging={sidebarDragging} />
        </div>

      </div>

      {/* Toast notifications */}
      {/* One search across every collection and protocol — Ctrl+Shift+F, or
          the command palette. Mounted here because nothing else owns it. */}
      <SearchCollectionsModal
        open={searchCollectionsOpen}
        onClose={() => useModalStore.getState().closeSearchCollections()}
      />

      {presenting && <PresentationPill />}
      <ToastContainer />
      <LockDialogHost />
      {/*
        The code scan, mounted here rather than inside the Collections panel.

        Its state is global and a scan takes a while, so living inside one
        sidebar panel meant two things: switching panels mid-scan unmounted
        the modal and lost the result, and opening it from anywhere else — the
        Settings page that configures it, for one — set state nobody rendered
        and looked like a button that does nothing.
      */}
      <ScanModal />
      <RightClickMenu />
      {/* `{{` in any value field. Mounted here because it finds its field
          from the event rather than being wired into each one — see
          services/template/editable-target.ts. */}
      <VarSuggestPopup />
      {/* Opened by "Compare with clipboard" in the right-click menu, from
          wherever the data happened to be. */}
      {compareOpen && (
        <ResponseDiffModal
          initialA={compareA}
          initialB={compareB}
          initialLabelA={compareLabelA}
          initialLabelB={compareLabelB}
          focusB={compareFocusB}
          onClose={() => useCompareStore.getState().close()}
        />
      )}
      <SaveRequestModal
        open={!!saveAsTabId}
        tab={tabs.find(t => t.id === saveAsTabId) ?? null}
        onClose={() => setSaveAsTabId(null)}
      />
    </div>
  );
}
