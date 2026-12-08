/**
 * MainPanel — core panel shell + message router.
 * All domain logic is delegated to handler modules in ./handlers/.
 */
import { handleLocksGet, handleLocksSet, handleLocksRemove, handleLocksUnlock } from './handlers/item-lock-handler';
import { handleScanPickFolder, handleScanInspect, handleScanRun, handleScanEditorFolders } from './handlers/scan-handler';
import * as vscode from 'vscode';
import { historyCap } from '../../services/history-cap';
import {
  handleTerminalOpen, handleTerminalInput, handleTerminalResize,
  handleTerminalClose, closeAllTerminals,
} from './handlers/terminal-handler';
import {
  handlePyProbe, handlePyPods, handlePyRun, handlePyStop, handlePyEndSession,
  handlePyDebugStart, handlePyDebugCmd, handlePyDebugConsole, handlePyDebugBreakpoints,
  handlePyDebugWatches, handlePyDebugStop, handlePyDebugEval, handlePyIntel, handlePyConn, handlePyConnTargets, handlePyConnRunner,
  handlePyScriptsList, handlePyScriptsSave, handlePyScriptsDelete, disposePython,
} from './handlers/python-handler';
import {
  handlePfList, handlePfPorts, handlePfCheck, handlePfStart, handlePfStop, handlePfStopAll, handlePfForget,
  disposePortForwards, onForwardsChange, handlePfRestart,
} from './handlers/port-forward-handler';
import { handlePfCall, handlePfAttach, handlePfDump, handlePfOpenApi } from './handlers/port-forward-use-handler';
import * as path from 'path';
import * as fs from 'fs';
import { getSqliteStatus, getDbPath, getHistory, getSetting, setSetting, getCookies, setAiKey, deleteAiKey, getAllAiKeys, saveAiChatSession, loadAiChatSessions, deleteAiChatSession, searchAiChatSessions, getAiFeatures, setAiFeatures, getAllPrompts, upsertPrompt, resetPrompt, getAiPromptTemplates, setAiPromptTemplates, saveAiConversation, loadAiConversation, clearAiConversation, type AiConversationMessage, getAuditEntries, deleteAuditEntry, deleteAuditEntries, clearAuditEntries, insertUiAudit, getUiAuditEntries, clearUiAuditEntries, getDbTables, getDbTableRows, deleteDbRow, onDbReloaded, describeDbReload } from '../../storage/db';
import { handleGetDynamicVariables } from './handlers/dynamic-vars-handler';
import { handleGetThemes, handleSaveTheme, handleDeleteTheme } from './handlers/theme-handler';
import {
  handleScratchpadsGet, handleScratchpadSave, handleScratchpadDelete,
  handleScratchpadFolderSave, handleScratchpadFoldersDelete, handleScratchpadSetDefault,
} from './handlers/scratchpad-handler';
import { archiveHistoryEntry, archiveHistoryBatch } from '../../services/bin';
import { getProviderKeyStatus } from '../../services/llm/llm-provider-service';
import { storeApiKey, deleteApiKey, getAllKeyStatus } from '../../services/secret-store';
// Handler imports
import { handleExecuteRequest, handleGetOAuth2Token, handleGetEffectiveSettings } from './handlers/request-handler';
import { cancelRestRequest } from '../../http/request-executor';
import { cancelGraphQLRequest } from './handlers/graphql-handler';
import {
  handleGetEnvironments, handleSaveEnvironments,
  handleExportEnvironmentsJson, handleImportEnvironmentsJson,
  handleImportEnvironmentsPostman, handleImportEnvironmentsInsomnia,
  handleImportEnvironmentsGist, handleExportEnvironmentsGist,
  handleImportEnvironmentsDotEnv,
  handleExportEnvironmentsPostman, handleExportEnvironmentsBruno,
  handleExportEnvironmentsInsomnia, handleExportEnvironmentsHttpie,
} from './handlers/environment-handler';
import {
  handleGetWorkspaces, handleSwitchWorkspace, handleCreateWorkspace,
  handleRenameWorkspace, handleDeleteWorkspace, handleSaveWorkspaceDocs,
  handleWorkspaceDocsContext,
  handleImportWorkspace, handleOpenWorkspace, handleExportWorkspace,
  handleSetWorkspaceShared, refuseIfReadOnly, handleImportSharedWorkspace, handleCopyWorkspaceToMine,
  handleGetSharedWorkspacePreview,
} from './handlers/workspace-handler';
import {
  handleGetCollections, handleGetCollectionTree, handleGetCollectionChildren,
  handleImportCollectionUrl,
  handleGetCollectionBreadcrumb, handleCreateCollection, handleCreateFolder,
  handleRenameCollection, handleRenameRequest, handleDeleteCollection,
  handleMoveCollection, handleSaveCollection, handleSaveRequestToCollection,
  handleDeleteRequestFromCollection, handleUpdateCollectionProperties,
  handleGetCollectionProperties, handleClearCollections, handleDuplicateCollection,
  handleDuplicateRequest, handleReorderCollections, handleMoveRequest,
  handleReorderRequests, handleRunCollection, handleStopCollectionRun, handlePickRunData, handleSearchCollections,
} from './handlers/collection-handler';
import { handleOpenApiUrlFetch, handleOpenApiUrlImport } from './handlers/openapi-url-handler';
import {
  handleExportCollectionDaakia, handleExportCollectionPostman,
  handleExportCollectionBruno, handleExportCollectionInsomnia,
  handleExportCollectionHttpie, handleExportCollectionOpenApi,
  handleExportCollectionDocs, handleExportCollectionDocsHtml,
} from '../../services/collection-exporter';
import {
  handleStartMockServer, handleStopMockServer, handleUpdateMockRoutes,
  handleSaveMockConfigs, handleGetMockServerState, handleSetMockPortRange,
  handleUpdateMockGraphQLSchema, handleUpdateMockGraphQLOps, handleUpdateMockWsHandlers,
  handleUpdateMockSoapOps, handleUpdateMockGrpcMethods, handlePatchStateMachine,
  handleImportMockSpec,
  initMockLogForwarding,
} from './handlers/mock-handler';
import { handleExecuteGraphQL, handleGraphQLConnect, handleGraphQLSubscribe, handleGraphQLUnsubscribe, cleanupAllSubscriptions } from './handlers/graphql-handler';
import { handleWsConnect, handleWsDisconnect, handleWsSend, cleanupAllWsConnections } from './handlers/websocket-handler';
import { handleSseConnect, handleSseDisconnect, cleanupAllSseConnections } from './handlers/sse-handler';
import { handleSocketIOConnect, handleSocketIODisconnect, handleSocketIOEmit, cleanupAllSocketIOConnections } from './handlers/socketio-handler';
import { handleMqttConnect, handleMqttDisconnect, handleMqttSubscribe, handleMqttUnsubscribe, handleMqttPublish, cleanupAllMqttConnections } from './handlers/mqtt-handler';
import { handleGrpcInvoke, handleGrpcCancel, handleGrpcStreamSend, handleGrpcStreamEnd, handleGrpcReflect, handleGrpcLoadProto, cleanupAllGrpcStreams } from './handlers/grpc-handler';
import { handleSoapInvoke, handleSoapCancel, handleLoadWsdl, handleLoadWsdlContent, handleGenerateEnvelope, handleExtractFields, handleGenerateSecurity, handleInjectSecurity, handleImportSoapUiProject, handleImportWsdlToCollection } from './handlers/soap-handler';
import {
  handleAiSend, handleAiCancel, handleAiKubectlSuggest,
  handleAiSaveConversation, handleAiLoadConversations, handleAiLoadConversation,
  handleAiDeleteConversation, handleAiClearConversations,
  handleAiChat, handleAiStream, handleAiStreamRequest,
} from './handlers/ai-handler';
import { handleAiDiscovery } from './handlers/ai-discovery-handler';
import { handleAiFuzz } from './handlers/ai-fuzz-handler';
import { handleLoadStart, handleLoadStop } from './handlers/load-handler';
import { handleBulkRun, handleBulkStop } from './handlers/bulk-handler';
import { handleInterceptorStart, handleInterceptorStop } from './handlers/interceptor-handler';
import { handleMcpConnect, handleMcpDisconnect, handleMcpCallTool, handleMcpGetPrompt, handleMcpReadResource, cleanupAllMcpClients, handleMcpConnectServer, handleMcpDisconnectServer, handleMcpCallToolOnServer } from './handlers/mcp-handler';
import { handleAiMcpConnect, handleAiMcpDisconnect, cleanupAiMcpClients } from './handlers/ai-mcp-handler';
import { handleSaveUiState, handleGetUiState, handleSaveWorkspaceSnapshot, handleGetWorkspaceSnapshot } from './handlers/ui-state-handler';
import {
  handleGitSyncGetSettings, handleGitSyncPreview, handleGitSyncDecideHold, handleGitSyncLog, handleGitSyncRestore, handleGitSyncInventory, handleGitSyncBringIn, handleGitSyncTeamShares, handleGitSyncTeamOffers, handleGitSyncFollowKit, handleGitSyncCopyTeamFolder, handleSyncMirrorSave, handleSyncedExtras, handleGitSyncSaveSettings, handleGitSyncGetStatus,
  handleGitSyncInit, handleGitSyncNow, handleGitSyncExportOnly, handleGitSyncImportOnly, handleGitSyncSetIdentity,
  handleGitSyncAddTeam, handleGitSyncUpdateTeam, handleGitSyncRemoveTeam, handleGitSyncConnectTeam,
  handleDk8sTeamPrefs,
} from './handlers/git-sync-handler';
import {
  handleVaultGetStatus, handleVaultSetPassphrase, handleVaultUnlock, handleVaultLock, handleVaultClear,
} from './handlers/vault-handler';
import {
  handleBinGetEntries, handleBinRestore, handleBinRestoreGroup,
  handleBinPermanentlyDelete, handleBinPermanentlyDeleteGroup, handleBinEmpty,
} from './handlers/bin-handler';
import { handleDebugMessage } from './handlers/debug-handler';
import { noteProtocolSend, auditProtocolResponse } from '../../services/protocol-audit';
import { noteSessionConnect, auditSessionMessage, flushOpenSessions } from '../../services/session-audit';
import {
  handleDk8sReadProject, handleDk8sReadPodLoggers, handleDk8sAskLog, handleDk8sExportCatalogue,
} from './handlers/loggers-handler';
import {
  handleDk8sProbe, handleDk8sCommands, handleDk8sSetClusterTimeout, handleDk8sUseContext, handleDk8sSetDefaultContext, handleDk8sNamespaces,
  handleDk8sSetNamespace, handleDk8sSetSensitivity, handleDk8sSetGuardHeapDump, handleDk8sSetLogLineNumbers, handleDk8sSearchLogs, handleDk8sCancelSearch, handleDk8sCancelExport,
  handleDk8sLoadPv, handleDk8sSavePv, handleDk8sOpenLogFile, handleDk8sProbeAccess,
  handleDk8sGetFormats, handleDk8sSaveFormat, handleDk8sDeleteFormat,
  handleDk8sTestFormat, handleDk8sSampleLines, handleDk8sDetectFormat,
  handleDk8sListArtifacts, handleDk8sImportArtifact, handleDk8sDeleteArtifact,
  handleDk8sScanLoggers,
  handleDk8sCaptureStart, handleDk8sCaptureRead, handleDk8sCaptureFilter, handleDk8sCaptureLocate, handleDk8sCaptureClose, handleDk8sCaptureSave,
  handleDk8sOpenArtifact, handleDk8sSetKubectlPath, handleDk8sSetCache,
  handleDk8sWatchPods, handleDk8sMetricsActive, handleDk8sPodUsageOnce, handleDk8sRefreshPods, handleDk8sStopWatch, disposeDk8s,
  handleDk8sPinNamespace, handleDk8sUnpinNamespace,
  handleDk8sUseContexts, handleDk8sSetTargets, handleDk8sExportLogs,
  handleDk8sExportSearch,
  handleDk8sExportAround,
  handleDk8sLogsOpen,
  handleDk8sLogsClose,
  handleDk8sDescribe,
  handleDk8sShell,
  handleDk8sProbePod, handleDk8sMarkRuntime,
} from './handlers/k8s-handler';
import {
  handleDk8sPodMounts, handleDk8sPvList, handleDk8sPvSearch, handleDk8sPodPicker,
} from './handlers/pv-in-pod-handler';
import {
  handleDk8sAsk, handleDk8sCollect, handleDk8sAnalyze, handleDk8sRevealArtifacts,
} from './handlers/k8s-handler';
import {
  normalizeProxyConfig, toUiProxyConfig, resolveProxy,
  DEFAULT_PROXY, UNPROXIED_PROTOCOLS,
  type ProxyConfig, type ProxyUiConfig,
} from '../../services/proxy-config';
import {
  handleHeapOpen, handleHeapAnalyze, handleHeapCancel, handleHeapQuery,
  handleHeapSetBaseline, handleHeapLocateClass, handleHeapOpenSource,
  handleThreadsOpen, handleThreadsAnalyze, handleLogsOpen, handleLogsAnalyze,
} from './handlers/heap-handler';
import {
  handleFilesList,
  handleFilesMounts,
  handleFilesDirSize, handleFilesSearch, handleFilesRead,
  handleFilesDownload, handleFilesDownloadDir, handleFilesReveal,
  handleFilesSearchMany,
  handleDk8sCancel,
} from './handlers/files-handler';
import { handleJfrOpen, handleJfrAnalyze, handleJfrEvents } from './handlers/jfr-handler';
import { handleDk8sHeapInvestigate } from './handlers/heap-investigate';
import {
  registerMonitor, pauseMonitor, removeMonitor, checkMonitorNow, disposeMonitors,
  type MonitorRule,
} from './handlers/monitor-handler';
import {
  initDkgh, handleDkghProbe, handleDkghRecheck, handleDkghSetPath,
  handleDkghSetRepo, handleDkghBoard, handleDkghRepoOptions, handleDkghSearchRepos,
  handleDkghPinRepo, handleDkghDiagnose, handleDkghFindGh, handleDkghBrowseGh,
  handleDkghDismissOldGh, handleDkghPlanEdit, handleDkghApplyEdit, handleDkghCommands,
  handleDkghInspectRepo, handleDkghRepoMeta, handleDkghIssue, handleDkghEvidence,
  handleDkghTimeline, handleDkghExport,
  handleDkghImport, handleDkghPlanTemplates, handleDkghApplyTemplates,
  handleDkghPlanLabels, handleDkghApplyLabels,
  handleDkghPlanUpload, handleDkghApplyUpload,
  handleDkghProject, handleDkghPlanProject,
  handleDkghPlanProjectItem,
  handleDkghApplyProjectItem, handleDkghApplyProject,
  handleDkghTerminal, handleDkghRelations,
  handleDkghHarvest, handleDkghHarvestCancel,
  handleDkghSchedules, handleDkghSaveSchedule, handleDkghDeleteSchedule,
  handleDkghScheduleRan, disposeDkgh, handleDkghFieldMap, handleDkghLabelsFrom,
  handleDkghSearchIssues, handleDkghPlanCreate, handleDkghApplyCreate,
} from './handlers/dkgh-handler';
import { scheduleAutoExport, COLLECTION_MUTATION_TYPES, SCRIPT_MUTATION_TYPES, startAutoSyncTimer, stopAutoSyncTimer, syncOnClose } from '../../services/git-sync';
import {
  initSmWorkflowStorage,
  handleSmWorkflowGetAll,
  handleSmWorkflowSave,
  handleSmWorkflowDelete,
  handleSmWorkflowSaveFolder,
  handleSmWorkflowDeleteFolder,
  handleSmWorkflowSaveTodos,
} from './handlers/sm-workflow-handler';

export class MainPanel {
  public static currentPanel: MainPanel | undefined;
  private static readonly _viewType = 'daakia.mainPanel';

  /**
   * Wiki capture automation hook (E-wiki-capture-plumbing) — set by the capture
   * orchestration script/test to receive `wiki:capture:result`/`wiki:capture:error`
   * replies from CaptureBridge.tsx. Stays undefined in normal use; the matching
   * `case` in _handleMessage no-ops when it's unset, so this has zero effect on
   * real users.
   */
  public static onCaptureMessage: ((msg: { type: string; id: string; html?: string; error?: string }) => void) | undefined;

  private readonly _panel: vscode.WebviewPanel;
  private readonly _extensionUri: vscode.Uri;
  private _disposables: vscode.Disposable[] = [];

  public static createOrShow(extensionUri: vscode.Uri) {
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn
      : undefined;

    if (MainPanel.currentPanel) {
      MainPanel.currentPanel._panel.reveal(column);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      MainPanel._viewType,
      'Daakia',
      column || vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(extensionUri, 'webview', 'dist'),
          vscode.Uri.joinPath(extensionUri, 'webview-ui', 'dist'),
        ],
      }
    );

    MainPanel.currentPanel = new MainPanel(panel, extensionUri);
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri) {
    this._panel = panel;
    this._extensionUri = extensionUri;

    this._panel.webview.html = this._getHtml();
    /* images/, not media/ — .vscodeignore excludes the whole of media/ to keep the
       27 MB of README GIFs out of the package, and an icon living there ships as
       a broken path: present in the repo, absent once installed, and the tab
       silently loses its mark. */
    this._panel.iconPath = vscode.Uri.joinPath(extensionUri, 'images', 'daakia-tab.svg');

    this._panel.webview.onDidReceiveMessage(
      (msg) => this._handleMessage(msg),
      null,
      this._disposables
    );

    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

    /* Forwards up, in the status bar — a tunnel into a cluster should never be
       something you forgot was open. Hidden when there are none. */
    const pfBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 40);
    pfBar.command = 'daakia.openPanel';
    const offPf = onForwardsChange(forwards => {
      const up = forwards.filter(f => f.state === 'connecting' || f.state === 'forwarding');
      if (!up.length) { pfBar.hide(); return; }
      const prod = up.some(f => f.prod);
      pfBar.text = `$(plug) ${up.length} forwarding${prod ? ' · PROD' : ''}`;
      pfBar.tooltip = up.map(f => `localhost:${f.ports.map(p => p.local).join(', :')} → ${f.pod}${f.prod ? ' (production)' : ''}`).join('\n');
      pfBar.backgroundColor = prod ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;
      pfBar.show();
    });
    this._disposables.push(pfBar, { dispose: offPf });

    /* Another Daakia (the browser build, or a second VS Code window) rewrote
       the database file and it was reloaded here: re-send everything, and
       say so when it matters. See storage/db.ts. */
    const offReload = onDbReloaded(e => {
      this._broadcastSyncedData();
      const note = describeDbReload(e);
      if (note) this._post({ type: 'toast', toastType: note.toastType, message: note.message });
    });
    this._disposables.push({ dispose: offReload });
  }

  public postMessage(msg: unknown) {
    this._panel.webview.postMessage(msg);
  }

  public refreshInitialState() {
    const status = getSqliteStatus();
    this.postMessage({ type: 'init', sqliteOk: status.ok, sqliteError: status.error, dbPath: getDbPath() });

    initMockLogForwarding(this._post);
    initSmWorkflowStorage();
    // A gh path saved in Settings has to be in force before anything asks
    // whether gh exists, or the first probe answers for the wrong binary.
    initDkgh(this._post);
    handleGetMockServerState(this._post);

    handleGetEnvironments(this._post);
    handleGetUiState(this._post);
    handleGetWorkspaceSnapshot(this._post);
    this._sendSettings();
    // AI init state — keys come from OS keychain (async)
    this._refreshKeyStatus();
    this._post({ type: 'aiFeatures:data', features: getAiFeatures() });
    handleGetDynamicVariables(this._post);
    handleGetThemes(this._post);
    this._sendAiProviders();
    this._restartAutoSyncTimer();
  }

  public dispose() {
    MainPanel.currentPanel = undefined;
    // Before the transports are torn down: a live connection has no close event
    // coming, and the long-lived ones are the most worth having recorded.
    flushOpenSessions();
    disposeDk8s();
    // A script mid-run or a pdb at a breakpoint is a process in someone's pod.
    disposePython();
    // A forward is a tunnel into a cluster; none outlives the panel.
    disposePortForwards();
    disposeDkgh();
    stopAutoSyncTimer();
    /* "On start and on close": send what changed since the last sync. */
    void syncOnClose();
    disposeMonitors();
    cleanupAllWsConnections();
    cleanupAllSseConnections();
    cleanupAllSocketIOConnections();
    cleanupAllSubscriptions();
    cleanupAllGrpcStreams();
    cleanupAllMcpClients();
    cleanupAiMcpClients();
    this._panel.dispose();
    while (this._disposables.length) {
      const d = this._disposables.pop();
      d?.dispose();
    }
  }

  // Bound postMessage shorthand for passing to handlers
  /**
   * Every message to the webview passes here, which makes it the one place a
   * protocol response can be audited regardless of which of a handler's return
   * paths produced it. See src/services/protocol-audit.ts.
   */
  private _post = (msg: unknown) => {
    auditProtocolResponse(msg as Record<string, unknown>);
    // Realtime protocols are sessions, not requests: this tallies their traffic
    // and writes one row when the connection ends. See services/session-audit.ts.
    auditSessionMessage(msg as Record<string, unknown>);
    this.postMessage(msg);
  };

  // ────────────────── Git Sync — auto-sync timer + post-sync UI refresh ──────

  private _restartAutoSyncTimer() {
    startAutoSyncTimer((result) => {
      this._post({ type: 'gitSync:autoSyncTick', at: new Date().toISOString(), result });
      if (result.ok) this._broadcastSyncedData();
    });
  }

  /** Re-sends collections/history/mock-servers/state-machine data for every protocol so any
   * currently-open panel reflects what a sync just pulled in, without the user reloading. */
  private _broadcastSyncedData() {
    const COLLECTION_PROTOCOLS = ['rest', 'graphql', 'websocket', 'grpc', 'soap', 'ai', 'mcp'];
    const HISTORY_PROTOCOLS = ['rest', 'graphql', 'websocket', 'sse', 'socketio', 'mqtt', 'grpc', 'soap', 'ai', 'mcp'];
    for (const p of COLLECTION_PROTOCOLS) handleGetCollections(this._post, p);
    for (const p of HISTORY_PROTOCOLS) this._sendHistory(p);
    handleGetMockServerState(this._post);
    handleSmWorkflowGetAll(this._post);
    /* Environments and themes sync as well, and were missing here — a
       teammate's environment or palette landed in the database and stayed
       off screen until the panel was reopened. */
    handleGetEnvironments(this._post);
    handleGetThemes(this._post);
    /* Teammates' shared workspaces arrive, change and leave with a sync. */
    handleGetWorkspaces(this._post);
    /* And the dk8s questions that travel with them. */
    handleDk8sTeamPrefs(this._post);
    /* Settings, the dk8s kit, tabs, scratchpads, boards and audit choices. */
    handleSyncedExtras(this._post);
  }

  // ────────────────── Message Router ──────────────────

  private _handleMessage(msg: { type: string; [key: string]: unknown }) {
    // ── Script Debugger (handle before switch for prefix matching) ──
    if (msg.type.startsWith('scriptDebug:')) {
      handleDebugMessage(msg, this._post);
      return;
    }

    // A teammate's shared workspace is read-only; refuse collection writes here, once.
    if (refuseIfReadOnly(msg, this._post, () => handleGetCollections(this._post, msg.protocol as string | undefined))) {
      return;
    }

    // ── Git-native sync: write collections through to workspace files (debounced) ──
    if (COLLECTION_MUTATION_TYPES.has(msg.type) || SCRIPT_MUTATION_TYPES.has(msg.type)) {
      queueMicrotask(() => scheduleAutoExport());
    }

    // Stash sends so the response hook on _post can pair them into one audit row.
    noteProtocolSend(msg);
    noteSessionConnect(msg);

    switch (msg.type) {
      case 'ready':
        this.refreshInitialState();
        break;

      // ── Request Execution ──
      case 'executeRequest':
        handleExecuteRequest(msg, this._post, () => handleGetEnvironments(this._post), () => this._sendHistory((msg.protocol as string) || 'rest'));
        break;
      // What a request or collection would inherit, for the Inherit labels in
      // its Settings tab. Resolved on the host so there is one implementation.
      // dkgh. One probe answers all three first-run screens; they are three
      // states of the same question and must not be asked separately.
      // Themes somebody made — kept in the database so Git Sync carries them.
      case 'themes:get':
        handleGetThemes(this._post);
        break;
      case 'themes:save':
        handleSaveTheme(msg, this._post);
        break;
      case 'themes:delete':
        handleDeleteTheme(msg, this._post);
        break;

      // Scratchpads — global, like themes. Saves are not answered; see the handler.
      case 'scratchpads:get':
        handleScratchpadsGet(this._post);
        break;
      case 'scratchpads:save':
        handleScratchpadSave(msg);
        break;
      case 'scratchpads:delete':
        handleScratchpadDelete(msg);
        break;
      case 'scratchpads:saveFolder':
        handleScratchpadFolderSave(msg);
        break;
      case 'scratchpads:deleteFolders':
        handleScratchpadFoldersDelete(msg);
        break;
      case 'scratchpads:setDefault':
        handleScratchpadSetDefault(msg);
        break;

      case 'dkgh:probe':
        handleDkghProbe(this._post);
        break;
      case 'dkgh:recheck':
        handleDkghRecheck(this._post);
        break;
      case 'dkgh:setPath':
        handleDkghSetPath(msg, this._post);
        break;
      case 'dkgh:setRepo':
        handleDkghSetRepo(msg, this._post);
        break;
      case 'dkgh:repoOptions':
        handleDkghRepoOptions(this._post);
        break;
      case 'dkgh:searchRepos':
        handleDkghSearchRepos(msg, this._post);
        break;
      case 'dkgh:pinRepo':
        handleDkghPinRepo(msg, this._post);
        break;
      case 'dkgh:diagnose':
        handleDkghDiagnose(this._post);
        break;
      case 'dkgh:findGh':
        handleDkghFindGh(this._post);
        break;
      case 'dkgh:browseGh':
        handleDkghBrowseGh(this._post);
        break;
      case 'dkgh:dismissOldGh':
        handleDkghDismissOldGh(msg, this._post);
        break;
      case 'dkgh:planEdit':
        handleDkghPlanEdit(msg, this._post);
        break;
      case 'dkgh:applyEdit':
        handleDkghApplyEdit(msg, this._post);
        break;
      case 'dkgh:commands':
        handleDkghCommands(this._post);
        break;
      case 'dkgh:board':
        handleDkghBoard(msg, this._post);
        break;
      case 'dkgh:inspectRepo':
        handleDkghInspectRepo(msg, this._post);
        break;
      case 'dkgh:repoMeta':
        handleDkghRepoMeta(msg, this._post);
        break;
      case 'dkgh:issue':
        handleDkghIssue(msg, this._post);
        break;
      case 'dkgh:labelsFrom':
        handleDkghLabelsFrom(msg, this._post);
        break;
      case 'dkgh:fieldMap':
        handleDkghFieldMap(msg, this._post);
        break;
      case 'dkgh:schedules':
        handleDkghSchedules(msg, this._post);
        break;
      case 'dkgh:schedule:save':
        handleDkghSaveSchedule(msg, this._post);
        break;
      case 'dkgh:schedule:delete':
        handleDkghDeleteSchedule(msg, this._post);
        break;
      case 'dkgh:schedule:ran':
        handleDkghScheduleRan(msg, this._post);
        break;
      case 'dkgh:harvest':
        handleDkghHarvest(msg, this._post);
        break;
      case 'dkgh:harvest:cancel':
        handleDkghHarvestCancel(msg, this._post);
        break;
      case 'dkgh:relations':
        handleDkghRelations(msg, this._post);
        break;
      case 'dkgh:timeline':
        handleDkghTimeline(msg, this._post);
        break;
      case 'dkgh:export':
        handleDkghExport(msg, this._post);
        break;
      case 'dkgh:import':
        handleDkghImport(msg, this._post);
        break;
      case 'dkgh:planTemplates':
        handleDkghPlanTemplates(msg, this._post);
        break;
      case 'dkgh:applyTemplates':
        handleDkghApplyTemplates(msg, this._post);
        break;
      case 'dkgh:planLabels':
        handleDkghPlanLabels(msg, this._post);
        break;
      case 'dkgh:applyLabels':
        handleDkghApplyLabels(msg, this._post);
        break;
      case 'dkgh:planUpload':
        handleDkghPlanUpload(msg, this._post);
        break;
      case 'dkgh:applyUpload':
        handleDkghApplyUpload(msg, this._post);
        break;
      case 'dkgh:terminal':
        handleDkghTerminal(msg, this._post);
        break;
      case 'dkgh:project':
        handleDkghProject(msg, this._post);
        break;
      case 'dkgh:planProject':
        handleDkghPlanProject(msg, this._post);
        break;
      case 'dkgh:planProjectItem':
        handleDkghPlanProjectItem(msg, this._post);
        break;
      case 'dkgh:applyProjectItem':
        handleDkghApplyProjectItem(msg, this._post);
        break;
      case 'dkgh:applyProject':
        handleDkghApplyProject(msg, this._post);
        break;
      case 'dkgh:searchIssues':
        handleDkghSearchIssues(msg, this._post);
        break;
      case 'dkgh:planCreate':
        handleDkghPlanCreate(msg, this._post);
        break;
      case 'dkgh:applyCreate':
        handleDkghApplyCreate(msg, this._post);
        break;
      case 'dkgh:evidence':
        handleDkghEvidence(msg, this._post);
        break;
      // Scheduled API checks. The panel has posted these since it was built;
      // until now nothing answered, so no check ever ran.
      case 'monitor:register':
        registerMonitor(msg.rule as MonitorRule, this._post);
        break;
      case 'monitor:pause':
        pauseMonitor((msg.rule as MonitorRule)?.id ?? (msg.ruleId as string));
        break;
      case 'monitor:remove':
        removeMonitor(msg.ruleId as string);
        break;
      case 'monitor:checkNow':
        checkMonitorNow(msg.rule as MonitorRule, this._post);
        break;
      case 'settings:getEffective':
        handleGetEffectiveSettings(msg, this._post);
        break;
      case 'cancelRequest':
        cancelRestRequest(msg.tabId as string);
        cancelGraphQLRequest(msg.tabId as string);
        break;
      case 'getOAuth2Token':
        handleGetOAuth2Token(msg, this._post);
        break;

      // ── GraphQL ──
      case 'graphql:connect':
        handleGraphQLConnect(msg, this._post);
        break;
      case 'executeGraphQL':
        handleExecuteGraphQL(msg, this._post, () => this._sendHistory('graphql'));
        break;
      case 'gql:subscribe':
        handleGraphQLSubscribe(msg, this._post);
        break;
      case 'gql:unsubscribe':
        handleGraphQLUnsubscribe(msg);
        break;

      // ── WebSocket Client ──
      case 'ws:connect':
        handleWsConnect(msg, this._post, () => this._sendHistory('websocket'));
        break;
      case 'ws:disconnect':
        handleWsDisconnect(msg, this._post);
        break;
      case 'ws:send':
        handleWsSend(msg, this._post);
        break;

      // ── SSE Client ──
      case 'sse:connect':
        handleSseConnect(msg, this._post, () => this._sendHistory('websocket'));
        break;
      case 'sse:disconnect':
        handleSseDisconnect(msg);
        break;

      // ── Socket.IO Client ──
      case 'socketio:connect':
        handleSocketIOConnect(msg, this._post, () => this._sendHistory('websocket'));
        break;
      case 'socketio:disconnect':
        handleSocketIODisconnect(msg, this._post);
        break;
      case 'socketio:emit':
        handleSocketIOEmit(msg, this._post);
        break;

      // ── MQTT Client ──
      case 'mqtt:connect':
        handleMqttConnect(msg, this._post, () => this._sendHistory('websocket'));
        break;
      case 'mqtt:disconnect':
        handleMqttDisconnect(msg);
        break;
      case 'mqtt:subscribe':
        handleMqttSubscribe(msg, this._post);
        break;
      case 'mqtt:unsubscribe':
        handleMqttUnsubscribe(msg, this._post);
        break;
      case 'mqtt:publish':
        handleMqttPublish(msg, this._post);
        break;

      // ── Dk8s — Daakia K8s ──
      case 'dk8s:probe':
        handleDk8sProbe(this._post);
        break;
      /* What has been run lately, for a panel that opened after the fact. */
      case 'dk8s:commands':
        handleDk8sCommands(this._post);
        break;
      case 'dk8s:useContext':
        handleDk8sUseContext(msg, this._post);
        break;
      case 'dk8s:setDefaultContext':
        handleDk8sSetDefaultContext(msg, this._post);
        break;
      case 'dk8s:useContexts':
        handleDk8sUseContexts(msg, this._post);
        break;
      case 'dk8s:setTargets':
        handleDk8sSetTargets(msg, this._post);
        break;
      case 'dk8s:exportLogs':
        handleDk8sExportLogs(msg, this._post);
        break;
      case 'dk8s:exportSearch':
        handleDk8sExportSearch(msg, this._post);
        break;
      case 'dk8s:exportAround':
        void handleDk8sExportAround(msg, this._post);
        break;
      case 'dk8s:namespaces':
        handleDk8sNamespaces(msg, this._post);
        break;
      case 'dk8s:setNamespace':
        handleDk8sSetNamespace(msg, this._post);
        break;
      case 'dk8s:setSensitivity':
        handleDk8sSetSensitivity(msg, this._post);
        break;
      case 'dk8s:setGuardHeapDump':
        handleDk8sSetGuardHeapDump(msg, this._post);
        break;
      case 'dk8s:listArtifacts':
        handleDk8sListArtifacts(this._post);
        break;
      case 'dk8s:importArtifact':
        handleDk8sImportArtifact(this._post);
        break;
      case 'dk8s:scanLoggers':
        void handleDk8sScanLoggers(msg, this._post);
        break;
      // The Loggers tab: Add loggers' project and pod sources, Ask the log,
      // and Export catalogue. See loggers-handler.ts.
      case 'dk8s:readProject':
        void handleDk8sReadProject(msg, this._post);
        break;
      case 'dk8s:readPodLoggers':
        void handleDk8sReadPodLoggers(msg, this._post);
        break;
      case 'dk8s:askLog':
        void handleDk8sAskLog(msg, this._post);
        break;
      case 'dk8s:exportCatalogue':
        void handleDk8sExportCatalogue(msg, this._post);
        break;
      case 'dk8s:captureStart':
        void handleDk8sCaptureStart(msg, this._post);
        break;
      case 'dk8s:captureRead':
        handleDk8sCaptureRead(msg, this._post);
        break;
      case 'dk8s:captureFilter':
        void handleDk8sCaptureFilter(msg, this._post);
        break;
      case 'dk8s:captureLocate':
        handleDk8sCaptureLocate(msg, this._post);
        break;
      case 'dk8s:captureClose':
        handleDk8sCaptureClose(msg);
        break;
      case 'dk8s:captureSave':
        void handleDk8sCaptureSave(msg, this._post);
        break;
      case 'dk8s:deleteArtifact':
        handleDk8sDeleteArtifact(msg, this._post);
        break;
      case 'dk8s:openArtifact':
        handleDk8sOpenArtifact(msg, this._post, this._extensionUri.fsPath);
        break;
      case 'dk8s:getFormats':
        handleDk8sGetFormats(this._post);
        break;
      // Archived logs on a mounted volume.
      case 'dk8s:probeAccess':
        void handleDk8sProbeAccess(msg, this._post);
        break;
      case 'dk8s:openLogFile':
        void handleDk8sOpenLogFile(msg);
        break;
      case 'dk8s:setLogLineNumbers':
        handleDk8sSetLogLineNumbers(msg, this._post);
        break;
      case 'dk8s:loadPv':
        handleDk8sLoadPv(msg, this._post);
        break;
      case 'dk8s:savePv':
        void handleDk8sSavePv(msg, this._post);
        break;
      case 'dk8s:saveFormat':
        handleDk8sSaveFormat(msg, this._post);
        break;
      case 'dk8s:deleteFormat':
        handleDk8sDeleteFormat(msg, this._post);
        break;
      case 'dk8s:testFormat':
        handleDk8sTestFormat(msg, this._post);
        break;
      case 'dk8s:sampleLines':
        handleDk8sSampleLines(msg, this._post);
        break;
      case 'dk8s:detectFormat':
        handleDk8sDetectFormat(msg, this._post);
        break;
      case 'dk8s:searchLogs':
        handleDk8sSearchLogs(msg, this._post);
        break;
      case 'dk8s:cancelExport':
        handleDk8sCancelExport(this._post);
        break;
      case 'dk8s:cancelSearch':
        handleDk8sCancelSearch(this._post, msg);
        break;
      case 'dk8s:setKubectlPath':
        handleDk8sSetKubectlPath(msg, this._post);
        break;
      case 'dk8s:setCache':
        void handleDk8sSetCache(msg, this._post);
        break;
      case 'dk8s:setClusterTimeout':
        handleDk8sSetClusterTimeout(msg, this._post);
        break;
      case 'scan:pickFolder':
        void handleScanPickFolder(msg, this._post);
        break;
      case 'scan:inspect':
        void handleScanInspect(msg, this._post);
        break;
      case 'scan:editorFolders':
        handleScanEditorFolders(msg, this._post);
        break;
      case 'scan:run':
        void handleScanRun(msg, this._post);
        break;
      case 'dk8s:watchPods':
        handleDk8sWatchPods(msg, this._post);
        break;
      case 'dk8s:refreshPods':
        handleDk8sRefreshPods(this._post);
        break;
      case 'dk8s:podUsageOnce':
        void handleDk8sPodUsageOnce(msg, this._post);
        break;
      case 'dk8s:metricsActive':
        handleDk8sMetricsActive(msg);
        break;
      case 'dk8s:stopWatch':
        handleDk8sStopWatch();
        break;
      case 'dk8s:pinNamespace':
        handleDk8sPinNamespace(msg, this._post);
        break;
      case 'dk8s:unpinNamespace':
        handleDk8sUnpinNamespace(msg, this._post);
        break;
      case 'dk8s:openLogs':
        void handleDk8sLogsOpen(msg, this._post);
        break;
      case 'dk8s:closeLogs':
        handleDk8sLogsClose(msg);
        break;
      case 'dk8s:describe':
        handleDk8sDescribe(msg, this._post);
        break;
      case 'term:open':
        void handleTerminalOpen(msg, this._post);
        break;
      case 'term:input':
        handleTerminalInput(msg);
        break;
      case 'term:resize':
        handleTerminalResize(msg);
        break;
      case 'term:close':
        handleTerminalClose(msg);
        break;
      // ── Port forwarding: the Ports tab and the Forwards panel ──
      case 'dk8s:pf:list':
        handlePfList(msg, this._post);
        break;
      case 'dk8s:pf:ports':
        void handlePfPorts(msg, this._post);
        break;
      case 'dk8s:pf:check':
        void handlePfCheck(msg, this._post);
        break;
      case 'dk8s:pf:start':
        void handlePfStart(msg, this._post);
        break;
      case 'dk8s:pf:stop':
        handlePfStop(msg, this._post);
        break;
      case 'dk8s:pf:stopAll':
        handlePfStopAll(msg, this._post);
        break;
      case 'dk8s:pf:forget':
        handlePfForget(msg, this._post);
        break;
      case 'dk8s:pf:call':
        void handlePfCall(msg, this._post);
        break;
      case 'dk8s:pf:attach':
        void handlePfAttach(msg, this._post);
        break;
      case 'dk8s:pf:dump':
        void handlePfDump(msg, this._post, this._extensionUri.fsPath);
        break;
      case 'dk8s:pf:openapi':
        void handlePfOpenApi(msg, this._post);
        break;
      case 'dk8s:pf:restart':
        handlePfRestart(msg, this._post);
        break;
      // ── Python in a pod: the pod tab and the Scripts screen ──
      case 'py:probe':
        void handlePyProbe(msg, this._post);
        break;
      case 'py:pods':
        void handlePyPods(msg, this._post);
        break;
      case 'py:run':
        void handlePyRun(msg, this._post);
        break;
      case 'py:stop':
        handlePyStop(msg);
        break;
      case 'py:endSession':
        void handlePyEndSession(msg, this._post);
        break;
      case 'py:debug:start':
        void handlePyDebugStart(msg, this._post);
        break;
      case 'py:debug:cmd':
        handlePyDebugCmd(msg);
        break;
      case 'py:debug:console':
        handlePyDebugConsole(msg);
        break;
      case 'py:debug:breakpoints':
        handlePyDebugBreakpoints(msg);
        break;
      case 'py:debug:watches':
        handlePyDebugWatches(msg);
        break;
      case 'py:debug:eval':
        handlePyDebugEval(msg, this._post);
        break;
      case 'py:intel':
        void handlePyIntel(msg, this._post);
        break;
      case 'py:conn':
        void handlePyConn(msg, this._post);
        break;
      case 'py:conn:targets':
        void handlePyConnTargets(msg, this._post);
        break;
      case 'py:conn:runner':
        void handlePyConnRunner(msg, this._post);
        break;
      case 'py:debug:stop':
        handlePyDebugStop(msg, this._post);
        break;
      case 'py:scripts:list':
        handlePyScriptsList(msg, this._post);
        break;
      case 'py:scripts:save':
        handlePyScriptsSave(msg, this._post);
        break;
      case 'py:scripts:delete':
        handlePyScriptsDelete(msg, this._post);
        break;
      case 'dk8s:shell':
        void handleDk8sShell(msg, this._post);
        break;
      case 'dk8s:probePod':
        handleDk8sProbePod(msg, this._post);
        break;
      case 'dk8s:markRuntime':
        void handleDk8sMarkRuntime(msg, this._post);
        break;
      case 'dk8s:podMounts':
        void handleDk8sPodMounts(msg, this._post);
        break;
      case 'dk8s:pvList':
        void handleDk8sPvList(msg, this._post);
        break;
      case 'dk8s:pvSearch':
        void handleDk8sPvSearch(msg, this._post);
        break;
      case 'dk8s:podPicker':
        void handleDk8sPodPicker(msg, this._post);
        break;
      case 'dk8s:ask':
        handleDk8sAsk(msg, this._post);
        break;
      // The heap gets its own entry point because it is the one artifact the
      // model can ask follow-up questions about — see heap-investigate.
      case 'dk8s:heapInvestigate':
        handleDk8sHeapInvestigate(msg, this._post);
        break;
      case 'dk8s:collect':
        handleDk8sCollect(msg, this._post);
        break;
      case 'dk8s:analyze':
        handleDk8sAnalyze(msg, this._post, this._extensionUri.fsPath);
        break;
      case 'dk8s:revealArtifacts':
        handleDk8sRevealArtifacts();
        break;

      // ── gRPC Client ──
      case 'grpc:invoke':
        handleGrpcInvoke(msg, this._post, () => this._sendHistory('grpc'));
        break;
      case 'grpc:cancel':
        handleGrpcCancel(msg, this._post);
        break;
      case 'grpc:streamSend':
        handleGrpcStreamSend(msg, this._post);
        break;
      case 'grpc:streamEnd':
        handleGrpcStreamEnd(msg, this._post);
        break;
      case 'grpc:reflect':
        handleGrpcReflect(msg, this._post);
        break;
      case 'grpc:loadProto':
        handleGrpcLoadProto(msg, this._post);
        break;
      case 'grpc:upload-proto': {
        const tabId = msg.tabId as string;
        vscode.window.showOpenDialog({
          canSelectMany: false,
          filters: { 'Proto files': ['proto'] },
          title: 'Select .proto file',
        }).then(uris => {
          if (uris && uris.length > 0) {
            const protoPath = uris[0].fsPath;
            this._post({ type: 'grpc:protoUploaded', tabId, protoPath });
            handleGrpcLoadProto({ tabId, protoPath }, this._post);
          }
        });
        break;
      }

      // ── SOAP Client ──
      case 'soap:invoke':
        handleSoapInvoke(msg, this._post, () => this._sendHistory('soap'));
        break;
      case 'soap:cancel':
        handleSoapCancel(msg, this._post);
        break;
      case 'soap:loadWsdl':
        handleLoadWsdl(msg, this._post);
        break;
      case 'soap:loadWsdlContent':
        handleLoadWsdlContent(msg, this._post);
        break;
      case 'soap:generateEnvelope':
        handleGenerateEnvelope(msg, this._post);
        break;
      case 'soap:extractFields':
        handleExtractFields(msg, this._post);
        break;
      case 'soap:generateSecurity':
        handleGenerateSecurity(msg, this._post);
        break;
      case 'soap:injectSecurity':
        handleInjectSecurity(msg, this._post);
        break;
      case 'soap:importSoapUi':
        handleImportSoapUiProject(msg, this._post);
        break;
      case 'soap:importWsdlToCollection':
        handleImportWsdlToCollection(msg, this._post);
        break;

      // ── AI Protocol ──
      case 'ai:send':
        handleAiSend(msg, this._post);
        break;
      case 'ai:cancel':
        handleAiCancel(msg, this._post);
        break;
      case 'ai:kubectlSuggest':
        void handleAiKubectlSuggest(msg, this._post);
        break;
      case 'ai:saveConversation':
        handleAiSaveConversation(msg, this._post);
        break;
      case 'ai:loadConversations':
        handleAiLoadConversations(msg, this._post);
        break;
      case 'ai:loadConversation':
        handleAiLoadConversation(msg, this._post);
        break;
      case 'ai:deleteConversation':
        handleAiDeleteConversation(msg, this._post);
        break;
      case 'ai:clearConversations':
        handleAiClearConversations(msg, this._post);
        break;
      case 'ai:discovery:start':
        handleAiDiscovery(msg, this._post);
        break;
      // Legacy streaming contract used by 31 AI modals — see ai-handler.ts's
      // runLegacyAiStream doc comment (E-ai-dead-message-contracts-fix).
      case 'aiChat':
        handleAiChat(msg, this._post);
        break;
      case 'aiStream':
        handleAiStream(msg, this._post);
        break;
      case 'aiStreamRequest':
        handleAiStreamRequest(msg, this._post);
        break;
      // ── Load testing — real requests, measured. The panel used to invent
      // its own latencies and status codes in the webview.
      // ── Bulk URL checks — real responses, run with a worker pool.
      // ── Request interceptor — the panel posted these to nothing at all.
      case 'interceptor:start':
        handleInterceptorStart(msg, this._post);
        break;
      case 'interceptor:stop':
        handleInterceptorStop(msg, this._post);
        break;
      case 'bulk:run':
        handleBulkRun(msg, this._post);
        break;
      case 'bulk:stop':
        handleBulkStop(msg);
        break;
      /*
        The clipboard, read where it can actually be read.

        A webview frequently denies `clipboard-read`, so
        `navigator.clipboard.readText()` there fails with no way to ask the
        user for permission. The extension host has no such restriction.
      */
      case 'clipboard:read': {
        const requestId = msg.requestId as string | undefined;
        void vscode.env.clipboard.readText().then(
          text => this._post({ type: 'clipboard:text', requestId, text }),
          () => this._post({ type: 'clipboard:text', requestId, text: '', failed: true }),
        );
        break;
      }
      case 'load:start':
        handleLoadStart(msg, this._post);
        break;
      case 'load:stop':
        handleLoadStop(msg);
        break;
      case 'fuzz:run':
        handleAiFuzz(msg, this._post);
        break;
      case 'copilot:models': {
        const { getCopilotModels } = require('../../ai/copilot-executor');
        getCopilotModels().then((models: Array<{ id: string; name: string; family: string }>) => {
          this._post({ type: 'copilot:models', models });
        }).catch(() => {
          this._post({ type: 'copilot:models', models: [] });
        });
        break;
      }
      case 'ai:mcp:connect':
        handleAiMcpConnect(msg, this._post);
        break;
      case 'ai:mcp:disconnect':
        handleAiMcpDisconnect(msg, this._post);
        break;

      // ── MCP Protocol ──
      case 'mcp:connect':
        handleMcpConnect(msg, this._post);
        break;
      case 'mcp:disconnect':
        handleMcpDisconnect(msg, this._post);
        break;
      case 'mcp:callTool':
        handleMcpCallTool(msg, this._post, () => this._sendHistory('mcp'));
        break;
      case 'mcp:getPrompt':
        handleMcpGetPrompt(msg, this._post);
        break;
      case 'mcp:readResource':
        handleMcpReadResource(msg, this._post);
        break;
      case 'mcp:connectServer':
        handleMcpConnectServer(msg, this._post);
        break;
      case 'mcp:disconnectServer':
        handleMcpDisconnectServer(msg, this._post);
        break;
      case 'mcp:callToolOnServer':
        handleMcpCallToolOnServer(msg, this._post);
        break;
      case 'mcp:showServerConfig':
        this._showMcpServerConfig();
        break;

      // ── Mock Server ──
      case 'mockServer:start':
        handleStartMockServer(msg, this._post);
        break;
      case 'mockServer:stop':
        handleStopMockServer(msg, this._post);
        break;
      case 'mockServer:updateRoutes':
        handleUpdateMockRoutes(msg);
        break;
      case 'mockServer:saveAll':
        handleSaveMockConfigs(msg);
        break;
      // ── Doctor / heap ──
      // ── Proxy ──
      // These two cases did not exist. The settings dialog posted
      // 'proxy:configure' into the void and kept its own copy in webview
      // localStorage, so the extension host never learned about a proxy at all.
      case 'proxy:configure': {
        const normalized = normalizeProxyConfig(msg.config as ProxyUiConfig);
        const existing = getSetting<Record<string, unknown>>('general') ?? {};
        setSetting('general', { ...existing, proxy: normalized });
        const summary = resolveProxy(normalized, 'https://example.invalid/');
        this._post({ type: 'proxy:configured', config: toUiProxyConfig(normalized), summary });
        this._post({
          type: 'toast',
          toastType: normalized.mode === 'none' ? 'info' : 'success',
          message: normalized.mode === 'none'
            ? 'Proxy disabled — requests will go direct.'
            : `Proxy saved: ${summary.description}`,
        });
        break;
      }
      case 'proxy:get': {
        const stored = (getSetting<Record<string, unknown>>('general') ?? {}).proxy as ProxyConfig | undefined;
        const cfg = stored ?? DEFAULT_PROXY;
        this._post({
          type: 'proxy:state',
          config: toUiProxyConfig(cfg),
          summary: resolveProxy(cfg, 'https://example.invalid/'),
          unproxied: UNPROXIED_PROTOCOLS,
        });
        break;
      }

      case 'heap:open':
        handleHeapOpen(this._post, this._extensionUri.fsPath);
        break;
      case 'heap:analyze':
        handleHeapAnalyze(msg, this._post, this._extensionUri.fsPath);
        break;
      case 'heap:cancel':
        handleHeapCancel(this._post);
        break;
      case 'heap:query':
        handleHeapQuery(msg, this._post);
        break;
      case 'heap:setBaseline':
        handleHeapSetBaseline(this._post);
        break;
      case 'heap:locateClass':
        handleHeapLocateClass(msg, this._post);
        break;
      case 'heap:openSource':
        handleHeapOpenSource(msg);
        break;
      case 'jfr:open':
        void handleJfrOpen(this._post);
        break;
      case 'files:searchMany':
        void handleFilesSearchMany(msg, this._post);
        break;
      // One stop for every long dk8s operation — see cancel.ts.
      case 'dk8s:cancel':
        handleDk8sCancel(msg, this._post);
        break;
      case 'files:revealFolder':
        void handleFilesReveal(msg, this._post);
        break;
      case 'files:dirSize':
        void handleFilesDirSize(msg, this._post);
        break;
      case 'files:mounts':
        void handleFilesMounts(msg, this._post);
        break;
      case 'files:list':
        void handleFilesList(msg, this._post);
        break;
      case 'files:search':
        void handleFilesSearch(msg, this._post);
        break;
      case 'files:read':
        void handleFilesRead(msg, this._post);
        break;
      case 'files:download':
        void handleFilesDownload(msg, this._post);
        break;
      case 'files:downloadDir':
        void handleFilesDownloadDir(msg, this._post);
        break;
      case 'jfr:analyze':
        handleJfrAnalyze(msg, this._post);
        break;
      case 'jfr:events':
        handleJfrEvents(msg, this._post);
        break;
      case 'threads:open':
        handleThreadsOpen(this._post, this._extensionUri.fsPath);
        break;
      case 'threads:analyze':
        handleThreadsAnalyze(msg, this._post, this._extensionUri.fsPath);
        break;
      case 'logs:open':
        handleLogsOpen(this._post, this._extensionUri.fsPath);
        break;
      case 'logs:analyze':
        handleLogsAnalyze(msg, this._post, this._extensionUri.fsPath);
        break;

      case 'mockServer:getAll':
        handleGetMockServerState(this._post);
        break;
      case 'mockServer:patchStateMachine':
        handlePatchStateMachine(msg);
        break;
      case 'mockServer:importSpec':
        handleImportMockSpec(msg, this._post);
        break;
      case 'mockServer:pickBodyFile': {
        const callbackId = msg.callbackId as string;
        vscode.window.showOpenDialog({
          canSelectMany: false,
          canSelectFolders: false,
          openLabel: 'Select file',
          title: 'Select response body file',
        }).then(uris => {
          if (uris && uris.length > 0) {
            this._post({ type: 'mockServer:bodyFilePicked', callbackId, filePath: uris[0].fsPath });
          }
        });
        break;
      }

      /*
        Save any text the webview has already produced.

        Every export before this one was a bespoke case that knew how to build
        its own content. Schema Diff builds its report and its migration SQL in
        the webview -- the comparison lives there -- so the host's only job is
        the save dialog. The extension chooses the filter, so a .sql is offered
        as SQL and a .md as Markdown without the caller having to say.
      */
      case 'saveTextFile': {
        const content = (msg.content as string) ?? '';
        const filename = (msg.filename as string) ?? 'daakia-export.txt';
        const ext = filename.includes('.') ? filename.split('.').pop()! : 'txt';
        vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.file(filename),
          filters: { [ext.toUpperCase()]: [ext], 'All Files': ['*'] },
          saveLabel: 'Save',
          title: (msg.title as string) ?? 'Save file',
        }).then(uri => {
          if (uri) { fs.writeFileSync(uri.fsPath, content, 'utf-8'); }
        });
        break;
      }

      case 'exportMockServer': {
        const content = msg.content as string ?? '';
        const filename = msg.filename as string ?? 'mock-server.js';
        vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.file(filename),
          filters: { 'All Files': ['*'] },
          saveLabel: 'Save',
          title: 'Save Mock Server File',
        }).then(uri => {
          if (uri) {
            fs.writeFileSync(uri.fsPath, content, 'utf-8');
          }
        });
        break;
      }

      // Real WireMock project export — mappings/*.json + __files/*, zipped so it
      // can be unzipped straight into a WireMock --root-dir.
      case 'exportMockServerWiremockZip': {
        const mappings = (msg.mappings as { filename: string; content: string }[]) ?? [];
        const files = (msg.files as { filename: string; content: string }[]) ?? [];
        const filename = (msg.filename as string) ?? 'wiremock-export.zip';
        vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.file(filename),
          filters: { 'Zip Archive': ['zip'] },
          saveLabel: 'Save',
          title: 'Save WireMock Export',
        }).then(uri => {
          if (!uri) return;
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const { ZipArchive } = require('archiver');
          const output = fs.createWriteStream(uri.fsPath);
          const archive = new ZipArchive({ zlib: { level: 9 } });
          archive.pipe(output);
          for (const m of mappings) archive.append(m.content, { name: `mappings/${m.filename}` });
          for (const f of files) archive.append(f.content, { name: `__files/${f.filename}` });
          archive.finalize();
        });
        break;
      }

      // ── State Machine Workflows ──
      case 'smWorkflow:getAll':
        handleSmWorkflowGetAll(this._post);
        break;
      case 'smWorkflow:save':
        handleSmWorkflowSave(msg);
        break;
      case 'smWorkflow:delete':
        handleSmWorkflowDelete(msg);
        break;
      case 'smWorkflow:saveFolder':
        handleSmWorkflowSaveFolder(msg);
        break;
      case 'smWorkflow:deleteFolder':
        handleSmWorkflowDeleteFolder(msg);
        break;
      case 'smWorkflow:saveTodos':
        handleSmWorkflowSaveTodos(msg);
        break;
      case 'mockServer:setPortRange':
        handleSetMockPortRange(msg, this._post);
        break;
      case 'mockServer:updateSchema':
        handleUpdateMockGraphQLSchema(msg);
        break;
      case 'mockServer:updateGraphQLOps':
        handleUpdateMockGraphQLOps(msg);
        break;
      case 'mockServer:updateWsHandlers':
        handleUpdateMockWsHandlers(msg);
        break;
      case 'mockServer:updateSoapOps':
        handleUpdateMockSoapOps(msg);
        break;
      case 'mockServer:updateGrpcMethods':
        handleUpdateMockGrpcMethods(msg);
        break;

      // ── Cookie Jar ──
      case 'getCookiesForDomain': {
        const domain = msg.domain as string;
        const cookies = domain ? getCookies(domain) : [];
        this._post({ type: 'cookiesForDomain', domain, cookies });
        break;
      }

      // ── Utility ──
      case 'rebuildSqlite':
        vscode.commands.executeCommand('daakia.rebuildSqlite');
        break;
      case 'openExternalUrl':
        if (msg.url && typeof msg.url === 'string') {
          vscode.env.openExternal(vscode.Uri.parse(msg.url));
        }
        break;
      case 'openFilePath':
        if (msg.filePath && typeof msg.filePath === 'string' && fs.existsSync(msg.filePath)) {
          vscode.env.openExternal(vscode.Uri.file(msg.filePath));
        }
        break;
      case 'replSendRequest':
        this._handleReplSendRequest(msg);
        break;
      case 'replEval':
        this._handleReplEval(msg);
        break;
      case 'importCollectionRequest':
        vscode.commands.executeCommand('daakia.importCollection');
        break;
      case 'importBrunoRequest':
        vscode.commands.executeCommand('daakia.importBrunoCollection');
        break;
      case 'importCollectionDaakia':
        vscode.commands.executeCommand('daakia.importDaakiaCollection');
        break;
      case 'openSaveAs':
        this.postMessage({ type: 'openSaveAs', tabId: msg.tabId });
        break;
      case 'checkFilePaths': {
        // Verify which file paths still exist on disk (for history/collection file uploads)
        const paths = msg.filePaths as string[] || [];
        const exists = paths.map(p => !!p && fs.existsSync(p));
        this._post({ type: 'checkFilePathsResult', tabId: msg.tabId, rowId: msg.rowId, fileExists: exists });
        break;
      }

      // ── History ──
      case 'getHistory':
        this._sendHistory(msg.protocol as string | undefined);
        break;
      case 'clearHistory':
        archiveHistoryBatch(msg.protocol as string | undefined);
        this._sendHistory(msg.protocol as string | undefined);
        break;
      case 'deleteHistoryEntry':
        archiveHistoryEntry(msg.id as number);
        this._sendHistory(msg.protocol as string | undefined);
        break;

      // ── Environments ──
      // -- Workspaces --
      case 'getWorkspaces':
        handleGetWorkspaces(this._post);
        break;
      case 'switchWorkspace':
        handleSwitchWorkspace(msg, this._post);
        break;
      case 'createWorkspace':
        handleCreateWorkspace(msg, this._post);
        break;
      case 'renameWorkspace':
        handleRenameWorkspace(msg, this._post);
        break;
      case 'deleteWorkspace':
        handleDeleteWorkspace(msg, this._post);
        break;
      case 'setWorkspaceShared':
        handleSetWorkspaceShared(msg, this._post);
        break;
      case 'importSharedWorkspace':
        handleImportSharedWorkspace(msg, this._post);
        break;
      case 'copyWorkspaceToMine':
        handleCopyWorkspaceToMine(msg, this._post);
        break;
      case 'getSharedWorkspacePreview':
        handleGetSharedWorkspacePreview(msg, this._post);
        break;
      case 'saveWorkspaceDocs':
        handleSaveWorkspaceDocs(msg, this._post);
        break;
      case 'openapiUrl:fetch':
        void handleOpenApiUrlFetch(msg, this._post);
        break;
      case 'openapiUrl:import':
        handleOpenApiUrlImport(msg, this._post);
        break;
      case 'importCollectionUrl':
        void handleImportCollectionUrl(msg, this._post);
        break;
      case 'importWorkspace':
        void handleImportWorkspace(this._post);
        break;
      case 'openWorkspace':
        void handleOpenWorkspace(this._post);
        break;
      case 'exportWorkspace':
        void handleExportWorkspace(this._post);
        break;
      case 'workspaceDocsContext':
        handleWorkspaceDocsContext(this._post);
        break;

      case 'getEnvironments':
        handleGetEnvironments(this._post);
        break;
      case 'saveEnvironments':
        handleSaveEnvironments(msg);
        break;
      case 'exportEnvironmentsJson':
        handleExportEnvironmentsJson(msg, this._post);
        break;
      case 'importEnvironmentsJson':
        handleImportEnvironmentsJson(this._post);
        break;
      case 'importEnvironmentsPostman':
        handleImportEnvironmentsPostman(this._post);
        break;
      case 'importEnvironmentsInsomnia':
        handleImportEnvironmentsInsomnia(this._post);
        break;
      case 'importEnvironmentsGist':
        handleImportEnvironmentsGist(msg, this._post);
        break;
      case 'exportEnvironmentsGist':
        handleExportEnvironmentsGist(msg, this._post);
        break;
      case 'importEnvironmentsDotEnv':
        handleImportEnvironmentsDotEnv(this._post);
        break;
      case 'exportEnvironmentsPostman':
        handleExportEnvironmentsPostman(msg, this._post);
        break;
      case 'exportEnvironmentsBruno':
        handleExportEnvironmentsBruno(msg, this._post);
        break;
      case 'exportEnvironmentsInsomnia':
        handleExportEnvironmentsInsomnia(msg, this._post);
        break;
      case 'exportEnvironmentsHttpie':
        handleExportEnvironmentsHttpie(msg, this._post);
        break;

      // ── Collections ──
      case 'getCollections':
        handleGetCollections(this._post, msg.protocol as string | undefined);
        break;
      case 'clearCollections':
        handleClearCollections(this._post, msg.protocol as string | undefined);
        break;
      case 'getCollectionTree':
        handleGetCollectionTree(this._post, msg.protocol as string | undefined);
        break;
      case 'getCollectionChildren':
        handleGetCollectionChildren(msg, this._post);
        break;
      case 'getCollectionBreadcrumb':
        handleGetCollectionBreadcrumb(msg, this._post);
        break;
      case 'createCollection':
        handleCreateCollection(msg, this._post);
        break;
      case 'createFolder':
        handleCreateFolder(msg, this._post);
        break;
      case 'renameCollection':
        handleRenameCollection(msg, this._post);
        break;
      case 'renameRequest':
        handleRenameRequest(msg, this._post);
        break;
      case 'deleteCollection':
        handleDeleteCollection(msg, this._post);
        break;
      case 'moveCollection':
        handleMoveCollection(msg, this._post);
        break;
      case 'saveCollection':
        handleSaveCollection(msg, this._post);
        break;
      case 'saveRequestToCollection':
        handleSaveRequestToCollection(msg, this._post);
        break;
      case 'deleteRequestFromCollection':
        handleDeleteRequestFromCollection(msg, this._post);
        break;
      case 'updateCollectionProperties':
        handleUpdateCollectionProperties(msg);
        break;
      case 'getCollectionProperties':
        handleGetCollectionProperties(msg, this._post);
        break;
      case 'duplicateCollection':
        handleDuplicateCollection(msg, this._post);
        break;
      case 'duplicateRequest':
        handleDuplicateRequest(msg, this._post);
        break;
      case 'reorderCollections':
        handleReorderCollections(msg, this._post);
        break;
      case 'moveRequest':
        handleMoveRequest(msg, this._post);
        break;
      case 'reorderRequests':
        handleReorderRequests(msg, this._post);
        break;
      case 'exportCollectionDaakia':
        handleExportCollectionDaakia(msg, this._post);
        break;
      case 'exportCollectionPostman':
        handleExportCollectionPostman(msg, this._post);
        break;
      case 'exportCollectionBruno':
        handleExportCollectionBruno(msg, this._post);
        break;
      case 'exportCollectionInsomnia':
        handleExportCollectionInsomnia(msg, this._post);
        break;
      case 'exportCollectionHttpie':
        handleExportCollectionHttpie(msg, this._post);
        break;
      case 'exportCollectionOpenApi':
        handleExportCollectionOpenApi(msg, this._post);
        break;
      case 'exportCollectionDocs':
        handleExportCollectionDocs(msg, this._post);
        break;
      case 'exportCollectionDocsHtml':
        handleExportCollectionDocsHtml(msg, this._post);
        break;
      case 'runCollection':
        handleRunCollection(msg, this._post);
        break;
      case 'pickRunData':
        handlePickRunData(msg, this._post);
        break;
      case 'searchCollections':
        handleSearchCollections(msg, this._post);
        break;
      case 'stopCollectionRun':
        handleStopCollectionRun();
        break;

      // ── Settings ──
      case 'getSettings':
        this._sendSettings();
        break;
      case 'saveSettings':
        this._saveSettings(msg);
        break;

      // ── AI Providers ──
      case 'aiProviders:load':
        this._sendAiProviders();
        break;
      case 'aiProviders:save':
        this._saveAiProviders(msg);
        break;

      // ── AI Keys (OS keychain via SecretStorage) ──
      case 'aiKeys:save': {
        const { providerId, token } = msg as unknown as { providerId: string; token: string };
        if (providerId && token) {
          storeApiKey(providerId, token).then(() => {
            this._refreshKeyStatus();
          }).catch((err) => {
            console.error('[aiKeys:save] SecretStorage error:', err);
          });
        }
        break;
      }
      case 'aiKeys:delete': {
        const { providerId } = msg as unknown as { providerId: string };
        if (providerId) {
          deleteApiKey(providerId).then(() => {
            this._refreshKeyStatus();
          }).catch((err) => {
            console.error('[aiKeys:delete] SecretStorage error:', err);
          });
        }
        break;
      }
      case 'aiKeys:load':
        this._refreshKeyStatus();
        break;

      // ── AI Chat History ──
      case 'aiHistory:save': {
        const session = msg as unknown as Parameters<typeof saveAiChatSession>[0];
        saveAiChatSession(session);
        break;
      }
      case 'aiHistory:load':
        this._post({ type: 'aiHistory:data', sessions: loadAiChatSessions() });
        break;
      case 'aiHistory:delete': {
        const { id } = msg as unknown as { id: string };
        if (id) deleteAiChatSession(id);
        break;
      }
      case 'aiHistory:search': {
        const { query } = msg as unknown as { query: string };
        this._post({ type: 'aiHistory:results', sessions: searchAiChatSessions(query || '') });
        break;
      }

      // ── Daakia AI Conversation (persistent, survives tab close/reopen) ──
      case 'aiConversation:load':
        this._post({ type: 'aiConversation:data', messages: loadAiConversation() });
        break;
      case 'aiConversation:save': {
        const { messages } = msg as unknown as { messages: AiConversationMessage[] };
        if (Array.isArray(messages)) {
          // Trim to maxAiChatMessages from general settings (default 200)
          const general = getSetting<Record<string, unknown>>('general') ?? {};
          const maxAiChat = (general.maxAiChatMessages as number) ?? 200;
          const trimmed = maxAiChat > 0 ? messages.slice(-maxAiChat) : messages;
          saveAiConversation(trimmed);
        }
        break;
      }
      case 'aiConversation:clear':
        clearAiConversation();
        break;

      // ── AI Audit ──
      case 'aiAudit:load': {
        const limit = (msg as unknown as { limit?: number }).limit ?? 100;
        this._post({ type: 'aiAudit:data', entries: getAuditEntries(limit) });
        break;
      }
      case 'aiAudit:delete': {
        const { auditId } = msg as unknown as { auditId: number };
        if (auditId != null) deleteAuditEntry(auditId);
        break;
      }
      case 'aiAudit:deleteMany': {
        const { auditIds } = msg as unknown as { auditIds: number[] };
        if (Array.isArray(auditIds) && auditIds.length > 0) deleteAuditEntries(auditIds);
        break;
      }
      case 'aiAudit:clear':
        clearAuditEntries();
        break;

      // ── UI Audit ──
      case 'uiAudit:log': {
        const { event_type, module, button, action, metadata } = msg as unknown as { event_type: string; module: string; button?: string; action?: string; metadata?: Record<string, unknown> };
        if (event_type && module) {
          insertUiAudit({ event_type, module, button, action, metadata: metadata ? JSON.stringify(metadata) : undefined });
        }
        break;
      }
      case 'uiAudit:load': {
        const limit = (msg as unknown as { limit?: number }).limit ?? 200;
        this._post({ type: 'uiAudit:data', entries: getUiAuditEntries(limit) });
        break;
      }
      case 'uiAudit:clear':
        clearUiAuditEntries();
        break;

      // ── DB Explorer (7.4) ──
      case 'dbExplorer:getTables':
        this._post({ type: 'dbExplorer:tables', tables: getDbTables() });
        break;
      case 'dbExplorer:getRows': {
        const { tableName, limit, offset } = msg as unknown as { tableName: string; limit?: number; offset?: number };
        this._post({ type: 'dbExplorer:rows', tableName, rows: getDbTableRows(tableName, limit ?? 100, offset ?? 0) });
        break;
      }
      case 'dbExplorer:deleteRow': {
        const { tableName, pkCol, pkVal } = msg as unknown as { tableName: string; pkCol: string; pkVal: unknown };
        deleteDbRow(tableName, pkCol, pkVal);
        this._post({ type: 'dbExplorer:rowDeleted', tableName, pkVal });
        break;
      }

      // ── AI Feature Flags ──
      case 'aiFeatures:load':
        this._post({ type: 'aiFeatures:data', features: getAiFeatures() });
        break;
      case 'aiFeatures:save': {
        const { features } = msg as unknown as { features: Parameters<typeof setAiFeatures>[0] };
        if (features) setAiFeatures(features);
        break;
      }

      // ── Prompt Library ──
      case 'promptLibrary:load':
        this._post({ type: 'promptLibrary:data', prompts: getAllPrompts() });
        break;
      case 'promptLibrary:save': {
        const { scenario, prompt } = msg as unknown as { scenario: string; prompt: Parameters<typeof upsertPrompt>[1] };
        if (scenario && prompt) upsertPrompt(scenario, prompt);
        this._post({ type: 'promptLibrary:data', prompts: getAllPrompts() });
        break;
      }
      case 'promptLibrary:reset': {
        const { scenario } = msg as unknown as { scenario: string };
        if (scenario) resetPrompt(scenario);
        this._post({ type: 'promptLibrary:data', prompts: getAllPrompts() });
        break;
      }

      // ── AI Prompt Templates ──
      case 'aiPromptTemplates:load':
        this._post({ type: 'aiPromptTemplates:data', templates: getAiPromptTemplates() });
        break;
      case 'aiPromptTemplates:save': {
        const { templates: tpls } = msg as unknown as { templates: Record<string, string> };
        if (tpls && typeof tpls === 'object') setAiPromptTemplates(tpls);
        break;
      }

      // ── UI State ──
      case 'saveUiState':
        handleSaveUiState(msg as unknown as { data: { panelHeights: Record<string, number>; scrollPositions: Record<string, number>; prefs?: Record<string, string> } });
        break;
      case 'getUiState':
        handleGetUiState(this._post);
        break;
      case 'saveWorkspaceSnapshot':
        handleSaveWorkspaceSnapshot(msg as any);
        break;
      case 'getWorkspaceSnapshot':
        handleGetWorkspaceSnapshot(this._post);
        break;

      // ── Git Sync ──
      case 'gitSync:getSettings':
        handleGitSyncGetSettings(this._post);
        break;
      case 'gitSync:saveSettings':
        handleGitSyncSaveSettings(msg as unknown as {
          settings: {
            autoSyncSeconds?: number; remoteUrl?: string; branch?: string;
            syncHistory?: boolean; syncCollections?: boolean; syncMockServers?: boolean;
            syncEnvironments?: boolean; syncAiConfig?: boolean;
          };
        }, this._post)
          .then(() => this._restartAutoSyncTimer());
        break;
      case 'gitSync:getStatus':
        handleGitSyncGetStatus(this._post);
        break;
      case 'gitSync:init':
        handleGitSyncInit(this._post);
        break;
      case 'gitSync:syncNow':
        handleGitSyncNow(this._post).then(() => this._broadcastSyncedData());
        break;
      case 'gitSync:exportOnly':
        handleGitSyncExportOnly(this._post);
        break;
      case 'gitSync:importOnly':
        handleGitSyncImportOnly(this._post);
        this._broadcastSyncedData();
        break;
      case 'gitSync:setIdentity':
        handleGitSyncSetIdentity(msg as { id?: string }, this._post);
        break;
      case 'gitSync:dk8sTeamPrefs':
        handleDk8sTeamPrefs(this._post);
        break;
      case 'gitSync:teamShares':
        handleGitSyncTeamShares(msg as { id?: string; kit?: unknown; folders?: unknown }, this._post);
        break;
      case 'gitSync:teamOffers':
        handleGitSyncTeamOffers(this._post);
        break;
      case 'gitSync:followKit':
        handleGitSyncFollowKit(msg as { ownerId?: string; on?: unknown }, this._post);
        break;
      case 'locks:get':
        handleLocksGet(this._post);
        break;
      case 'locks:set':
        handleLocksSet(msg as { kind?: unknown; items?: unknown; label?: unknown; password?: unknown }, this._post);
        break;
      case 'locks:remove':
        handleLocksRemove(msg as { kind?: unknown; ids?: unknown }, this._post);
        break;
      case 'locks:unlock':
        handleLocksUnlock(msg as { key?: unknown; password?: unknown }, this._post, () => this._broadcastSyncedData());
        break;
      case 'gitSync:copyTeamFolder':
        handleGitSyncCopyTeamFolder(msg as { ownerId?: string; folderId?: string }, this._post);
        break;
      case 'gitSync:addTeam':
        void handleGitSyncAddTeam(msg as { team?: unknown }, this._post);
        break;
      case 'gitSync:updateTeam':
        void handleGitSyncUpdateTeam(msg as { id?: string; team?: unknown }, this._post);
        break;
      case 'gitSync:removeTeam':
        handleGitSyncRemoveTeam(msg as { id?: string }, this._post);
        this._broadcastSyncedData();
        break;
      case 'gitSync:connectTeam':
        void handleGitSyncConnectTeam(msg as { id?: string }, this._post);
        break;
      case 'gitSync:preview':
        void handleGitSyncPreview(this._post);
        break;
      case 'gitSync:decideHold':
        void handleGitSyncDecideHold(msg as { key?: string; decision?: string }, this._post);
        break;
      case 'gitSync:log':
        void handleGitSyncLog(this._post);
        break;
      case 'gitSync:restore':
        void handleGitSyncRestore(msg as { sha?: string; groups?: unknown }, this._post).then(() => this._broadcastSyncedData());
        break;
      case 'gitSync:inventory':
        void handleGitSyncInventory(this._post);
        break;
      case 'gitSync:bringIn':
        void handleGitSyncBringIn(msg as { groups?: unknown }, this._post).then(() => { this._broadcastSyncedData(); this._restartAutoSyncTimer(); });
        break;
      case 'syncMirror:save':
        handleSyncMirrorSave(msg as { mirror?: unknown });
        break;

      // ── Vault (Environments secret encryption) ──
      case 'vault:getStatus':
        handleVaultGetStatus(this._post);
        break;
      case 'vault:setPassphrase':
        handleVaultSetPassphrase(msg as unknown as { passphrase: string }, this._post)
          .then(() => handleGetEnvironments(this._post));
        break;
      case 'vault:unlock':
        handleVaultUnlock(msg as unknown as { passphrase: string }, this._post)
          .then(() => handleGetEnvironments(this._post));
        break;
      case 'vault:lock':
        handleVaultLock(this._post);
        break;
      case 'vault:clear':
        handleVaultClear(this._post);
        break;

      // ── Bin (soft delete / restore) ──
      case 'bin:getEntries':
        handleBinGetEntries(msg as unknown as { category?: 'history' | 'collection' | 'collection_request' | 'mock_server' | 'environment' }, this._post);
        break;
      case 'bin:restore':
        handleBinRestore(msg as unknown as { id: string }, this._post);
        this._broadcastSyncedData();
        handleGetEnvironments(this._post);
        break;
      case 'bin:restoreGroup':
        handleBinRestoreGroup(msg as unknown as { groupId: string }, this._post);
        this._broadcastSyncedData();
        handleGetEnvironments(this._post);
        break;
      case 'bin:permanentlyDelete':
        handleBinPermanentlyDelete(msg as unknown as { id: string }, this._post);
        break;
      case 'bin:permanentlyDeleteGroup':
        handleBinPermanentlyDeleteGroup(msg as unknown as { groupId: string }, this._post);
        break;
      case 'bin:empty':
        handleBinEmpty(msg as unknown as { category?: 'history' | 'collection' | 'collection_request' | 'mock_server' | 'environment' }, this._post);
        break;

      case 'getPerformanceData':
        this._sendPerformanceData();
        break;

      case 'fetchUrl': {
        const { reqId, url: fetchUrlTarget } = msg as unknown as { reqId: string; url: string };
        this._fetchExternalUrl(reqId, fetchUrlTarget);
        break;
      }

      // ── Wiki capture automation (E-wiki-capture-plumbing, test/orchestrator only) ──
      case 'wiki:capture:ack':
        console.log('[wiki:capture] webview acked', (msg as unknown as { id: string }).id);
        break;
      case 'wiki:capture:result':
      case 'wiki:capture:error':
        MainPanel.onCaptureMessage?.(msg as unknown as { type: string; id: string; html?: string; error?: string });
        break;

      default:
        break;
    }
  }

  // ─────────────────── External URL Fetch (proxy for webview) ──────────────────

  private async _fetchExternalUrl(reqId: string, url: string): Promise<void> {
    try {
      const https = await import('https');
      const http = await import('http');
      const urlModule = await import('url');

      const parsed = new urlModule.URL(url);
      const lib = parsed.protocol === 'https:' ? https : http;

      const content = await new Promise<string>((resolve, reject) => {
        const req = lib.get(url, {
          headers: {
            'Accept': 'application/json,application/yaml,text/yaml,text/plain,*/*',
            'User-Agent': 'Daakia/1.0',
          },
          timeout: 15000,
        }, (res: any) => {
          let data = '';
          res.on('data', (chunk: any) => { data += chunk; });
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              resolve(data);
            } else {
              reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
            }
          });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
      });

      this.postMessage({ type: 'fetchUrlResult', reqId, content, error: null });
    } catch (err: any) {
      this.postMessage({ type: 'fetchUrlResult', reqId, content: null, error: err?.message || 'Fetch failed' });
    }
  }

  // ────────────────── Performance Data ──────────────────

  private _sendPerformanceData() {
    const memUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    const uptimeSeconds = process.uptime();
    // CPU percentage approximation (microseconds to percentage of 1 core)
    const cpuPercent = ((cpuUsage.user + cpuUsage.system) / (uptimeSeconds * 1_000_000)) * 100;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const os = require('os') as typeof import('os');
    this.postMessage({
      type: 'performanceData',
      data: {
        cpuUsage: Math.min(cpuPercent, 100),
        memoryUsage: memUsage.rss,
        uptime: uptimeSeconds,
        processId: process.pid,
        // Extended memory breakdown (7.1)
        heapUsed: memUsage.heapUsed,
        heapTotal: memUsage.heapTotal,
        rss: memUsage.rss,
        external: memUsage.external,
        arrayBuffers: memUsage.arrayBuffers,
        osFreeMemory: os.freemem(),
        osTotalMemory: os.totalmem(),
        nodeVersion: process.version,
      },
    });
  }

  // ────────────────── MCP Server Config ──────────────────

  private _showMcpServerConfig(): void {
    const extensionPath = this._extensionUri.fsPath;
    const serverPath = path.join(extensionPath, 'dist', 'daakia-mcp-server.js');

    const configJson = JSON.stringify({
      mcpServers: {
        daakia: {
          command: 'node',
          args: [serverPath],
        },
      },
    }, null, 2);

    const message = [
      'Add to your Claude Desktop config (~/.config/claude/claude_desktop_config.json):',
      '',
      configJson,
      '',
      'Or for Cursor/other clients, add under "mcpServers":',
      `  "daakia": { "command": "node", "args": ["${serverPath}"] }`,
    ].join('\n');

    void vscode.window.showInformationMessage(
      'Daakia MCP Server Config',
      { modal: true, detail: message },
      'Copy Config',
    ).then(selection => {
      if (selection === 'Copy Config') {
        void vscode.env.clipboard.writeText(configJson);
        void vscode.window.showInformationMessage('Daakia MCP config copied to clipboard!');
      }
    });
  }

  // ────────────────── History (inline — too small to extract) ──────────────────

  /**
   * Everything the cap allows, not the first hundred.
   *
   * The sidebar used to show a list you scrolled, so a hundred rows was a
   * screenful and more than enough. It now *filters* — by header, by body, by
   * JSONPath, by what a script called — and a filter that searches the newest
   * hundred of two thousand rows answers "no matches" to questions it never
   * asked, which is worse than not offering the filter.
   *
   * So the page size is the retention cap: whatever is kept is what is
   * searchable. Raising the cap in Settings raises both together, which is the
   * relationship somebody changing that number expects.
   */
  private _sendHistory(protocol?: string) {
    const entries = getHistory(historyCap(), 0, protocol);
    this.postMessage({ type: 'historyData', entries, protocol: protocol || 'rest' });
  }

  // ────────────────── REPL sendRequest (HTTP via extension host) ──────────────────

  private async _handleReplSendRequest(msg: Record<string, unknown>) {
    const nonce = msg.nonce as string;
    const opts = msg.opts as { method?: string; url?: string; headers?: Record<string, string>; body?: string; timeout?: number } | undefined;

    if (!opts?.url) {
      this.postMessage({ type: 'replSendRequestResult', nonce, result: { status: 0, statusText: 'Missing URL', headers: {}, body: '', time: 0 } });
      return;
    }

    const startTime = Date.now();
    try {
      const axios = (await import('axios')).default;
      const resp = await axios({
        method: (opts.method || 'GET').toLowerCase() as any,
        url: opts.url,
        headers: opts.headers || {},
        data: opts.body || undefined,
        timeout: opts.timeout || 30000,
        validateStatus: () => true, // Don't throw on non-2xx
        transformResponse: [(data: any) => data], // Keep raw string
      });

      const elapsed = Date.now() - startTime;
      const respHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(resp.headers || {})) {
        respHeaders[k] = String(v);
      }

      this.postMessage({
        type: 'replSendRequestResult',
        nonce,
        result: {
          status: resp.status,
          statusText: resp.statusText,
          headers: respHeaders,
          body: typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data),
          time: elapsed,
        },
      });
    } catch (err: any) {
      const elapsed = Date.now() - startTime;
      this.postMessage({
        type: 'replSendRequestResult',
        nonce,
        result: {
          status: 0,
          statusText: err.code || err.message || 'Request failed',
          headers: {},
          body: err.message || String(err),
          time: elapsed,
        },
      });
    }
  }

  // ────────────────── REPL Eval (vm sandbox) ──────────────────

  private async _handleReplEval(msg: Record<string, unknown>) {
    const nonce = msg.nonce as string;
    const code = msg.code as string;
    const context = msg.context as {
      envVars: Record<string, string>;
      globalVars: Record<string, string>;
      collectionVars: Record<string, string>;
      request: { method: string; url: string; headers: Record<string, string>; body: string | null };
      response: { status: number; statusText: string; headers: Record<string, string>; body: string; time: number; size: number } | null;
    } | undefined;

    if (!code) {
      this.postMessage({ type: 'replEvalResult', nonce, result: { logs: [], result: undefined, error: undefined, envUpdates: {}, globalUpdates: {} } });
      return;
    }

    try {
      const vm = await import('vm');
      const crypto = await import('crypto');

      const envVars = { ...(context?.envVars || {}) };
      const globalVars = { ...(context?.globalVars || {}) };
      const collectionVars = { ...(context?.collectionVars || {}) };
      const logs: { level: string; args: unknown[]; timestamp: number }[] = [];

      // Safe clone for structured logs
      const safeClone = (arg: unknown): unknown => {
        if (arg === null || arg === undefined) return arg;
        if (typeof arg === 'string' || typeof arg === 'number' || typeof arg === 'boolean') return arg;
        try { return JSON.parse(JSON.stringify(arg)); } catch { return String(arg); }
      };

      // Sandboxed console
      const sandboxConsole = {
        log: (...args: unknown[]) => { logs.push({ level: 'log', args: args.map(safeClone), timestamp: Date.now() }); },
        info: (...args: unknown[]) => { logs.push({ level: 'info', args: args.map(safeClone), timestamp: Date.now() }); },
        warn: (...args: unknown[]) => { logs.push({ level: 'warn', args: args.map(safeClone), timestamp: Date.now() }); },
        error: (...args: unknown[]) => { logs.push({ level: 'error', args: args.map(safeClone), timestamp: Date.now() }); },
        debug: (...args: unknown[]) => { logs.push({ level: 'debug', args: args.map(safeClone), timestamp: Date.now() }); },
      };

      // Response object
      const responseObj = context?.response ? Object.freeze({
        ...context.response,
        json: () => { try { return JSON.parse(context.response!.body); } catch { return null; } },
        text: () => context.response!.body,
      }) : { status: 0, statusText: '', headers: {}, body: '', time: 0, size: 0, json: () => null, text: () => '' };

      // dk.sendRequest — uses axios (async)
      const sendRequest = async (opts: { method?: string; url: string; headers?: Record<string, string>; body?: string; timeout?: number }) => {
        const axios = (await import('axios')).default;
        const startTime = Date.now();
        try {
          const resp = await axios({
            method: (opts.method || 'GET').toLowerCase() as any,
            url: opts.url,
            headers: opts.headers || {},
            data: opts.body || undefined,
            timeout: opts.timeout || 30000,
            validateStatus: () => true,
            transformResponse: [(data: any) => data],
          });
          const elapsed = Date.now() - startTime;
          const respHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(resp.headers || {})) { respHeaders[k] = String(v); }
          return {
            status: resp.status,
            statusText: resp.statusText,
            headers: respHeaders,
            body: typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data),
            time: elapsed,
            json: () => { try { return JSON.parse(typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data)); } catch { return null; } },
            text: () => typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data),
          };
        } catch (err: any) {
          return { status: 0, statusText: err.message || 'Request failed', headers: {}, body: '', time: Date.now() - startTime, json: () => null, text: () => '' };
        }
      };

      // Variable stores
      const makeVarStore = (vars: Record<string, string>) => ({
        get: (key: string) => vars[key],
        set: (key: string, val: unknown) => { vars[key] = String(val); },
        has: (key: string) => key in vars,
        unset: (key: string) => { delete vars[key]; },
        toObject: () => ({ ...vars }),
        clear: () => { Object.keys(vars).forEach(k => delete vars[k]); },
      });

      // Expect assertion helper
      const createExpect = (actual: unknown) => ({
        toBe: (expected: unknown) => { if (actual !== expected) throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); },
        toEqual: (expected: unknown) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected deep equal to ${JSON.stringify(expected)}`); },
        toBeTruthy: () => { if (!actual) throw new Error(`Expected truthy, got ${JSON.stringify(actual)}`); },
        toBeFalsy: () => { if (actual) throw new Error(`Expected falsy, got ${JSON.stringify(actual)}`); },
        toBeGreaterThan: (n: number) => { if ((actual as number) <= n) throw new Error(`Expected > ${n}, got ${actual}`); },
        toBeLessThan: (n: number) => { if ((actual as number) >= n) throw new Error(`Expected < ${n}, got ${actual}`); },
        toContain: (item: unknown) => { if (!(actual as any[]).includes(item)) throw new Error(`Does not contain ${JSON.stringify(item)}`); },
        toHaveProperty: (key: string) => { if (typeof actual !== 'object' || actual === null || !(key in actual)) throw new Error(`Missing property "${key}"`); },
        toHaveLength: (n: number) => { if ((actual as any[]).length !== n) throw new Error(`Expected length ${n}, got ${(actual as any[]).length}`); },
        toMatch: (pattern: RegExp) => { if (!pattern.test(String(actual))) throw new Error(`Does not match ${pattern}`); },
        toBeNull: () => { if (actual !== null) throw new Error(`Expected null, got ${JSON.stringify(actual)}`); },
        toBeUndefined: () => { if (actual !== undefined) throw new Error(`Expected undefined`); },
        toBeDefined: () => { if (actual === undefined) throw new Error(`Expected defined`); },
        toMatchSchema: (schema: Record<string, unknown>) => {
          const errors = validateJsonSchemaLight(actual, schema, '$');
          if (errors.length > 0) {
            throw new Error(`Schema validation failed:\n  - ${errors.slice(0, 10).join('\n  - ')}${errors.length > 10 ? `\n  ... and ${errors.length - 10} more` : ''}`);
          }
        },
        not: {
          toBe: (expected: unknown) => { if (actual === expected) throw new Error(`Expected NOT ${JSON.stringify(expected)}`); },
          toEqual: (expected: unknown) => { if (JSON.stringify(actual) === JSON.stringify(expected)) throw new Error(`Expected NOT deep equal`); },
          toBeTruthy: () => { if (actual) throw new Error(`Expected NOT truthy`); },
          toContain: (item: unknown) => { if ((actual as any[]).includes(item)) throw new Error(`Should not contain ${JSON.stringify(item)}`); },
        },
      });

      const daakiaApi = {
        env: makeVarStore(envVars),
        environment: makeVarStore(envVars),
        globals: makeVarStore(globalVars),
        collectionVariables: makeVarStore(collectionVars),
        request: Object.freeze({ ...(context?.request || { method: 'GET', url: '', headers: {}, body: null }), params: {} }),
        response: responseObj,
        test: (name: string, fn: () => void) => {
          try { fn(); sandboxConsole.info(`✓ ${name}`); }
          catch (e: any) { sandboxConsole.error(`✗ ${name}: ${e.message}`); }
        },
        expect: createExpect,
        sendRequest,
        interpolate: (str: string) => {
          return str.replace(/\{\{([\w.\-]+)\}\}|\$\{([\w.\-]+)\}/g, (match: string, braceVar: string, dollarVar: string) => {
            const varName = braceVar || dollarVar;
            if (varName in envVars) return envVars[varName];
            if (varName in globalVars) return globalVars[varName];
            if (varName in collectionVars) return collectionVars[varName];
            return match;
          });
        },
        runner: { setNextRequest: (_name: string) => {} },
        info: () => ({ version: '1.0.0', runtime: 'Daakia REPL (extension host vm sandbox)' }),
      };

      const sandbox: Record<string, unknown> = {
        dk: daakiaApi,
        daakia: daakiaApi,
        console: sandboxConsole,
        JSON, parseInt, parseFloat, isNaN, isFinite,
        encodeURIComponent, decodeURIComponent, encodeURI, decodeURI,
        atob: (str: string) => Buffer.from(str, 'base64').toString('binary'),
        btoa: (str: string) => Buffer.from(str, 'binary').toString('base64'),
        Date, Math, Object, Array, String, Number, Boolean, RegExp,
        Error, TypeError, RangeError, Map, Set, WeakMap, WeakSet,
        Promise, Symbol, Proxy, Reflect,
        crypto: {
          randomUUID: () => crypto.randomUUID(),
          randomBytes: (size: number) => crypto.randomBytes(size),
          createHash: (algo: string) => crypto.createHash(algo),
          createHmac: (algo: string, key: string) => crypto.createHmac(algo, key),
        },
        setTimeout: undefined,
        setInterval: undefined,
      };

      const vmContext = vm.createContext(sandbox);

      // Expression-first: try wrapping as (expr), fall back to statements
      let wrappedCode: string;
      try {
        new vm.Script(`"use strict"; return (${code});`, { filename: 'repl-check.js' });
        wrappedCode = `"use strict"; (async () => { return (${code}); })()`;
      } catch {
        wrappedCode = `"use strict"; (async () => { ${code} })()`;
      }

      const script = new vm.Script(wrappedCode, { filename: 'repl.js' });
      const resultPromise = script.runInContext(vmContext, { timeout: 10000 });
      const result = await resultPromise;

      // Compute diffs for env/global var updates
      const envUpdates: Record<string, string> = {};
      const globalUpdates: Record<string, string> = {};
      for (const [k, v] of Object.entries(envVars)) {
        if (v !== (context?.envVars?.[k] ?? undefined)) envUpdates[k] = v;
      }
      for (const [k, v] of Object.entries(globalVars)) {
        if (v !== (context?.globalVars?.[k] ?? undefined)) globalUpdates[k] = v;
      }

      this.postMessage({
        type: 'replEvalResult',
        nonce,
        result: { logs, result: safeClone(result), error: undefined, envUpdates, globalUpdates },
      });
    } catch (err: any) {
      this.postMessage({
        type: 'replEvalResult',
        nonce,
        result: { logs: [], result: undefined, error: err.message || String(err), envUpdates: {}, globalUpdates: {} },
      });
    }
  }

  // ────────────────── Settings (inline — too small to extract) ──────────────────

  private _sendSettings() {
    const defaults = {
      followRedirects: true,
      sslVerification: true,
      timeout: 0,
      encoding: 'enable',
      saveResponseInHistory: true,
      proxy: { mode: 'none' },
    };
    const stored = getSetting<Record<string, unknown>>('general') ?? {};
    const settings = { ...defaults, ...stored };
    this.postMessage({ type: 'settingsData', settings });
  }

  private _saveSettings(msg: Record<string, unknown>) {
    const settings = msg.settings as Record<string, unknown>;
    const existing = getSetting<Record<string, unknown>>('general') ?? {};
    setSetting('general', { ...existing, ...settings });
  }

  // ────────────────── AI Providers (inline — small) ──────────────────

  private _sendAiProviders() {
    const providers = getSetting<unknown[]>('aiProviders');
    const defaultProviderId = getSetting<string>('aiDefaultProvider') ?? 'copilot';
    const defaultModelId = getSetting<string>('aiDefaultModel') ?? 'auto';
    this.postMessage({ type: 'aiProviders:data', providers: providers ?? null, defaultProviderId, defaultModelId });
  }

  private _saveAiProviders(msg: Record<string, unknown>) {
    const providers = msg.providers as unknown[];
    setSetting('aiProviders', providers);
    if (msg.defaultProviderId) { setSetting('aiDefaultProvider', msg.defaultProviderId as string); }
    if (msg.defaultModelId) { setSetting('aiDefaultModel', msg.defaultModelId as string); }
  }

  private _refreshKeyStatus() {
    const { AI_PROVIDERS } = require('../../ai/ai-providers');
    const providerIds = (AI_PROVIDERS as { id: string }[]).map(p => p.id);
    getAllKeyStatus(providerIds).then((status) => {
      this._post({ type: 'aiKeys:status', status });
    }).catch(() => {
      this._post({ type: 'aiKeys:status', status: {} });
    });
  }

  // ────────────────── HTML ──────────────────

  private _getHtml(): string {
    const webview = this._panel.webview;

    const distPath = vscode.Uri.joinPath(this._extensionUri, 'webview', 'dist');
    const indexHtmlPath = path.join(distPath.fsPath, 'index.html');

    if (fs.existsSync(indexHtmlPath)) {
      let html = fs.readFileSync(indexHtmlPath, 'utf-8');
      const baseUri = webview.asWebviewUri(distPath);
      html = html.replace(/(href|src)="\.?\/?/g, `$1="${baseUri.toString()}/`);
      html = html.replace(
        '<head>',
        `<head>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'unsafe-inline' blob:; font-src ${webview.cspSource} data:; worker-src ${webview.cspSource} blob:;">`
      );
      return html;
    }

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
  <style>
    body { font-family: var(--vscode-font-family); background: #1e1e2e; color: #e4e4ed; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .center { text-align: center; }
    h1 { color: #6366f1; margin-bottom: 8px; }
    p { color: #a1a1b5; font-size: 13px; }
    code { background: #2e2e42; padding: 2px 6px; border-radius: 3px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="center">
    <h1>Daakia</h1>
    <p>Webview not built yet. Run:</p>
    <p><code>cd webview-ui && npm install && npm run build</code></p>
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}

// ────────────── JSON Schema Validator (lightweight, for REPL) ──────────────

function validateJsonSchemaLight(value: unknown, schema: Record<string, unknown>, path: string): string[] {
  const errors: string[] = [];
  const p = path || '$';

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actualType = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    if (actualType === 'number' && types.includes('integer')) {
      if (!Number.isInteger(value)) errors.push(`${p}: expected integer, got float`);
    } else if (!types.includes(actualType)) {
      errors.push(`${p}: expected type ${types.join('|')}, got ${actualType}`);
      return errors;
    }
  }

  if (schema.enum && Array.isArray(schema.enum)) {
    if (!schema.enum.includes(value)) {
      errors.push(`${p}: value ${JSON.stringify(value)} not in enum`);
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) errors.push(`${p}: string length < minLength ${schema.minLength}`);
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) errors.push(`${p}: string length > maxLength ${schema.maxLength}`);
    if (schema.pattern && typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) errors.push(`${p}: string does not match pattern`);
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${p}: ${value} < minimum ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${p}: ${value} > maximum ${schema.maximum}`);
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < (schema.minItems as number)) errors.push(`${p}: array length < minItems`);
    if (typeof schema.maxItems === 'number' && value.length > (schema.maxItems as number)) errors.push(`${p}: array length > maxItems`);
    if (schema.items && typeof schema.items === 'object') {
      for (let i = 0; i < Math.min(value.length, 20); i++) {
        errors.push(...validateJsonSchemaLight(value[i], schema.items as Record<string, unknown>, `${p}[${i}]`));
      }
    }
  }

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const required = (schema.required as string[]) || [];
    for (const req of required) {
      if (!(req in obj)) errors.push(`${p}: missing required property "${req}"`);
    }
    if (schema.properties && typeof schema.properties === 'object') {
      const props = schema.properties as Record<string, Record<string, unknown>>;
      for (const [key, propSchema] of Object.entries(props)) {
        if (key in obj) errors.push(...validateJsonSchemaLight(obj[key], propSchema, `${p}.${key}`));
      }
    }
    if (schema.additionalProperties === false) {
      const allowed = Object.keys((schema.properties || {}) as object);
      for (const key of Object.keys(obj)) {
        if (!allowed.includes(key)) errors.push(`${p}: unexpected property "${key}"`);
      }
    }
  }

  return errors;
}
