/*
  ── Running this in dev ──

      npm run local-server:dev

  Watches, rebuilds, and **restarts the server** on every rebuild.

  Use that rather than `local-server:watch`, which rebuilds the bundle and
  leaves the old process serving it. Everything under `src/services/**` and
  `src/panel/main/handlers/**` compiles INTO this bundle, so with a stale
  process a fix to any of them appears to have done nothing — which reads as
  "the fix is wrong" rather than "the process is old", and costs a debugging
  session every time it happens.
*/
/**
 * router.ts — routes webview postMessage-shaped messages to the REAL
 * extension-host handler functions (src/panel/main/handlers/*), the same
 * functions MainPanel._handleMessage dispatches to inside the real VS Code
 * extension. This is intentionally a parallel router, not a copy of
 * MainPanel's switch — MainPanel itself stays untouched and is still the
 * source of truth for the real extension's message contract.
 *
 * Scope (see local-server/README.md for what's NOT wired yet): request
 * execution (REST/GraphQL/gRPC/SOAP), realtime clients (WebSocket/SSE/
 * Socket.IO/MQTT), mock servers (all protocols), SM workflows, environments,
 * collections, history, UI state, Git Sync — enough to fully exercise
 * mock-server + every protocol client end-to-end against real SQLite + real
 * mock servers. AI/MCP message types are not wired yet and hit the default case
 * (logged, not a crash) — add handlers here the same way as the mock-server
 * block below when needed.
 */
import { handleLocksGet, handleLocksSet, handleLocksRemove, handleLocksUnlock } from '../src/panel/main/handlers/item-lock-handler';
import { startAutoSyncTimer } from '../src/services/git-sync';
import { handleScanPickFolder, handleScanInspect, handleScanRun, handleScanEditorFolders } from '../src/panel/main/handlers/scan-handler';
import {
  getSqliteStatus, getDbPath, getHistory, clearHistory, deleteHistoryById, getSetting, setSetting, getCookies,
  getAllPrompts, upsertPrompt, resetPrompt,
  getAiPromptTemplates, setAiPromptTemplates,
  loadAiConversation, saveAiConversation, clearAiConversation,
  type AiConversationMessage,
  getAuditEntries, deleteAuditEntry, deleteAuditEntries, clearAuditEntries,
  getUiAuditEntries, clearUiAuditEntries, insertUiAudit,
  getDbTables, getDbTableRows, deleteDbRow,
} from '../src/storage/db';
import { handleExecuteRequest, handleGetOAuth2Token, handleGetEffectiveSettings } from '../src/panel/main/handlers/request-handler';
import {
  handleHeapOpen, handleHeapQuery, handleHeapSetBaseline, handleHeapCancel,
  handleHeapLocateClass, handleHeapOpenSource,
} from '../src/panel/main/handlers/heap-handler';
import {
  handleFilesList,
  handleFilesMounts,
  handleFilesDirSize, handleFilesSearch, handleFilesRead,
  handleFilesDownload, handleFilesDownloadDir, handleFilesReveal,
  handleFilesSearchMany,
  handleDk8sCancel,
} from '../src/panel/main/handlers/files-handler';
import { handleJfrOpen, handleJfrAnalyze, handleJfrEvents } from '../src/panel/main/handlers/jfr-handler';
import { cancelRestRequest } from '../src/http/request-executor';
import {
  handleExecuteGraphQL, handleGraphQLConnect, handleGraphQLSubscribe, handleGraphQLUnsubscribe, cancelGraphQLRequest,
} from '../src/panel/main/handlers/graphql-handler';
import {
  handleGrpcInvoke, handleGrpcCancel, handleGrpcStreamSend, handleGrpcStreamEnd, handleGrpcReflect, handleGrpcLoadProto,
} from '../src/panel/main/handlers/grpc-handler';
import {
  handleSoapInvoke, handleSoapCancel, handleLoadWsdl, handleLoadWsdlContent, handleGenerateEnvelope,
  handleExtractFields, handleGenerateSecurity, handleInjectSecurity, handleImportSoapUiProject, handleImportWsdlToCollection,
} from '../src/panel/main/handlers/soap-handler';
import { handleWsConnect, handleWsDisconnect, handleWsSend } from '../src/panel/main/handlers/websocket-handler';
import {
  handleDk8sProbe, handleDk8sCommands, handleDk8sSetClusterTimeout, handleDk8sUseContext, handleDk8sSetDefaultContext, handleDk8sNamespaces, handleDk8sSetNamespace,
  handleDk8sSetSensitivity, handleDk8sSetGuardHeapDump, handleDk8sSearchLogs, handleDk8sProbeAccess, handleDk8sCancelSearch, handleDk8sCancelExport,
  handleDk8sGetFormats, handleDk8sSaveFormat, handleDk8sDeleteFormat,
  handleDk8sTestFormat, handleDk8sSampleLines, handleDk8sDetectFormat,
  handleDk8sListArtifacts, handleDk8sImportArtifact, handleDk8sDeleteArtifact,
  handleDk8sOpenArtifact, handleDk8sSetKubectlPath, handleDk8sSetCache, handleDk8sWatchPods, handleDk8sMetricsActive, handleDk8sPodUsageOnce, handleDk8sRefreshPods, handleDk8sStopWatch,
  handleDk8sPinNamespace, handleDk8sUnpinNamespace,
  handleDk8sUseContexts, handleDk8sSetTargets, handleDk8sExportLogs,
  handleDk8sExportSearch,
  handleDk8sExportAround,
  handleDk8sLogsOpen, handleDk8sLogsClose, handleDk8sDescribe,
  handleDk8sShell, handleDk8sProbePod, handleDk8sMarkRuntime, handleDk8sAsk,
  handleDk8sCollect, handleDk8sAnalyze, handleDk8sRevealArtifacts,
  handleDk8sLoadPv, handleDk8sSavePv, handleDk8sOpenLogFile, handleDk8sSetLogLineNumbers,
  handleDk8sScanLoggers,
  handleDk8sCaptureStart, handleDk8sCaptureRead, handleDk8sCaptureFilter, handleDk8sCaptureLocate, handleDk8sCaptureClose, handleDk8sCaptureSave,
} from '../src/panel/main/handlers/k8s-handler';
import {
  handleDk8sReadProject, handleDk8sReadPodLoggers, handleDk8sAskLog, handleDk8sExportCatalogue,
} from '../src/panel/main/handlers/loggers-handler';
import {
  handleDk8sPodMounts, handleDk8sPvList, handleDk8sPvSearch, handleDk8sPodPicker,
} from '../src/panel/main/handlers/pv-in-pod-handler';
import { handleDk8sHeapInvestigate } from '../src/panel/main/handlers/heap-investigate';
import { handleSseConnect, handleSseDisconnect } from '../src/panel/main/handlers/sse-handler';
import { handleSocketIOConnect, handleSocketIODisconnect, handleSocketIOEmit } from '../src/panel/main/handlers/socketio-handler';
import { handleMqttConnect, handleMqttDisconnect, handleMqttSubscribe, handleMqttUnsubscribe, handleMqttPublish } from '../src/panel/main/handlers/mqtt-handler';
import {
  handleGetEnvironments, handleSaveEnvironments,
} from '../src/panel/main/handlers/environment-handler';
import { handleGetDynamicVariables } from '../src/panel/main/handlers/dynamic-vars-handler';
import { handleGetThemes, handleSaveTheme, handleDeleteTheme } from '../src/panel/main/handlers/theme-handler';
import {
  handleScratchpadsGet, handleScratchpadSave, handleScratchpadDelete,
  handleScratchpadFolderSave, handleScratchpadFoldersDelete, handleScratchpadSetDefault,
} from '../src/panel/main/handlers/scratchpad-handler';
import { archiveHistoryEntry, archiveHistoryBatch } from '../src/services/bin';
import {
  handleGitSyncGetSettings, handleGitSyncPreview, handleGitSyncDecideHold, handleGitSyncLog, handleGitSyncRestore, handleGitSyncInventory, handleGitSyncBringIn, handleGitSyncTeamShares, handleGitSyncTeamOffers, handleGitSyncFollowKit, handleGitSyncCopyTeamFolder, handleSyncMirrorSave, handleSyncedExtras, handleGitSyncSaveSettings, handleGitSyncGetStatus, handleGitSyncInit,
  handleGitSyncNow, handleGitSyncExportOnly, handleGitSyncImportOnly, handleGitSyncSetIdentity,
  handleGitSyncAddTeam, handleGitSyncUpdateTeam, handleGitSyncRemoveTeam, handleGitSyncConnectTeam,
  handleDk8sTeamPrefs,
} from '../src/panel/main/handlers/git-sync-handler';
import {
  handleGetWorkspaces, handleSwitchWorkspace, handleCreateWorkspace,
  handleRenameWorkspace, handleDeleteWorkspace, handleSaveWorkspaceDocs,
  handleWorkspaceDocsContext,
  handleImportWorkspace, handleOpenWorkspace, handleExportWorkspace,
  handleSetWorkspaceShared, refuseIfReadOnly, handleImportSharedWorkspace, handleCopyWorkspaceToMine,
  handleGetSharedWorkspacePreview,
} from '../src/panel/main/handlers/workspace-handler';
import {
  handleGetCollections, handleGetCollectionTree, handleGetCollectionChildren,
  handleImportCollectionUrl,
  handleGetCollectionBreadcrumb, handleCreateCollection, handleCreateFolder,
  handleRenameCollection, handleRenameRequest, handleDeleteCollection,
  handleMoveCollection, handleSaveCollection, handleSaveRequestToCollection,
  handleDeleteRequestFromCollection, handleUpdateCollectionProperties,
  handleGetCollectionProperties, handleClearCollections, handleDuplicateCollection,
  handleDuplicateRequest, handleReorderCollections, handleMoveRequest,
  handleReorderRequests, handleRunCollection, handleStopCollectionRun,
} from '../src/panel/main/handlers/collection-handler';
import { handleOpenApiUrlFetch, handleOpenApiUrlImport } from '../src/panel/main/handlers/openapi-url-handler';
import {
  handleStartMockServer, handleStopMockServer, handleUpdateMockRoutes,
  handleSaveMockConfigs, handleGetMockServerState, handleSetMockPortRange,
  handleUpdateMockGraphQLSchema, handleUpdateMockGraphQLOps, handleUpdateMockWsHandlers,
  handleUpdateMockSoapOps, handleUpdateMockGrpcMethods, handlePatchStateMachine,
  handleImportMockSpec, initMockLogForwarding,
} from '../src/panel/main/handlers/mock-handler';
import {
  initSmWorkflowStorage, handleSmWorkflowGetAll, handleSmWorkflowSave, handleSmWorkflowDelete,
  handleSmWorkflowSaveFolder, handleSmWorkflowDeleteFolder, handleSmWorkflowSaveTodos,
} from '../src/panel/main/handlers/sm-workflow-handler';
import { handleSaveUiState, handleGetUiState, handleSaveWorkspaceSnapshot, handleGetWorkspaceSnapshot } from '../src/panel/main/handlers/ui-state-handler';
import {
  handleAiSend, handleAiCancel, handleAiKubectlSuggest, handleAiChat, handleAiStream, handleAiStreamRequest,
  handleAiSaveConversation, handleAiLoadConversations, handleAiLoadConversation, handleAiDeleteConversation,
} from '../src/panel/main/handlers/ai-handler';
import { handleLoadStart, handleLoadStop } from '../src/panel/main/handlers/load-handler';
import { handleBulkRun, handleBulkStop } from '../src/panel/main/handlers/bulk-handler';
import { handleInterceptorStart, handleInterceptorStop } from '../src/panel/main/handlers/interceptor-handler';
import {
  initDkgh, handleDkghProbe, handleDkghRecheck, handleDkghSetPath,
  handleDkghSetRepo, handleDkghBoard, handleDkghRepoOptions, handleDkghSearchRepos,
  handleDkghPinRepo, handleDkghDiagnose, handleDkghFindGh, handleDkghBrowseGh,
  handleDkghDismissOldGh, handleDkghPlanEdit, handleDkghApplyEdit, handleDkghCommands,
  handleDkghInspectRepo, handleDkghRepoMeta, handleDkghIssue, handleDkghEvidence,
  handleDkghSearchIssues, handleDkghPlanCreate, handleDkghApplyCreate,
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
  handleDkghScheduleRan, handleDkghFieldMap, handleDkghLabelsFrom,
} from '../src/panel/main/handlers/dkgh-handler';
import { window as vscodeWindow, Uri, env as vscodeEnv } from './vscode-shim';
import * as fs from 'fs';

import {
  handleTerminalOpen, handleTerminalInput, handleTerminalResize,
  handleTerminalClose, closeAllTerminals,
} from '../src/panel/main/handlers/terminal-handler';
import {
  handlePyProbe, handlePyPods, handlePyRun, handlePyStop, handlePyEndSession,
  handlePyDebugStart, handlePyDebugCmd, handlePyDebugConsole, handlePyDebugBreakpoints,
  handlePyDebugWatches, handlePyDebugStop, handlePyDebugEval, handlePyIntel, handlePyConn, handlePyConnTargets, handlePyConnRunner,
  handlePyScriptsList, handlePyScriptsSave, handlePyScriptsDelete,
} from '../src/panel/main/handlers/python-handler';
import {
  handlePfList, handlePfPorts, handlePfCheck, handlePfStart, handlePfStop, handlePfStopAll, handlePfForget, handlePfRestart,
} from '../src/panel/main/handlers/port-forward-handler';
import { handlePfCall, handlePfAttach, handlePfDump, handlePfOpenApi } from '../src/panel/main/handlers/port-forward-use-handler';

export type PostMessage = (msg: unknown) => void;
import { historyCap } from '../src/services/history-cap';

/**
 * Everything the cap allows — see `MainPanel._sendHistory` for why.
 *
 * The shim's `getConfiguration` returns the caller's default, so `historyCap()`
 * gives both builds the same answer from the same stored setting.
 */
function sendHistory(post: PostMessage, protocol?: string) {
  const entries = getHistory(historyCap(), 0, protocol);
  post({ type: 'historyData', entries, protocol: protocol || 'rest' });
}

/**
 * Everything a sync can have changed, re-sent — mirrors
 * `MainPanel._broadcastSyncedData`, including the environments and themes that
 * one was missing.
 */
export function broadcastSyncedData(post: PostMessage) {
  for (const p of ['rest', 'graphql', 'websocket', 'grpc', 'soap', 'ai', 'mcp']) handleGetCollections(post, p);
  for (const p of ['rest', 'graphql', 'websocket', 'sse', 'socketio', 'mqtt', 'grpc', 'soap', 'ai', 'mcp']) {
    sendHistory(post, p);
  }
  handleGetMockServerState(post);
  handleSmWorkflowGetAll(post);
  handleGetEnvironments(post);
  handleGetThemes(post);
  handleGetWorkspaces(post);
  handleDk8sTeamPrefs(post);
  handleSyncedExtras(post);
}

/** Mirrors MainPanel.refreshInitialState() for the subsystems wired here. */
export function sendInitialState(post: PostMessage) {
  const status = getSqliteStatus();
  post({ type: 'init', sqliteOk: status.ok, sqliteError: status.error, dbPath: getDbPath() });

  initMockLogForwarding(post);
  initSmWorkflowStorage();
  initDkgh(post);
  handleGetMockServerState(post);

  handleGetEnvironments(post);
  handleGetUiState(post);
  handleGetWorkspaceSnapshot(post);
  handleGetDynamicVariables(post);
  handleGetThemes(post);
  restartSyncSchedule(post);
}

/*
  Git Sync's "When to sync", for the browser build. The server outlives any one
  page, so the schedule is (re)started from whichever page opened last, and
  that page is the one told when a scheduled sync ran.
*/
function restartSyncSchedule(post: PostMessage): void {
  startAutoSyncTimer(result => {
    post({ type: 'gitSync:autoSyncTick', at: new Date().toISOString(), result });
    if (result.ok) broadcastSyncedData(post);
  });
}

export async function routeMessage(msg: { type: string; [key: string]: unknown }, post: PostMessage) {
  // A teammate's shared workspace is read-only; refuse collection writes here, once.
  if (refuseIfReadOnly(msg, post, () => handleGetCollections(post, msg.protocol as string | undefined))) return;

  switch (msg.type) {
    case 'ready':
      sendInitialState(post);
      break;

    // ── dkgh — GitHub. Same reason as dk8s below: the first-run screens are
    //    the part most likely to be wrong on somebody else's machine, and
    //    driving them in a browser is how they get looked at. ──
    case 'themes:get':
      handleGetThemes(post);
      break;

    /*
      ── Git Sync ──

      Was not wired here at all, so in the browser build the Git Sync screen
      sent messages into the default case and sat empty. Its settings used to
      be VS Code settings, which this build cannot read, so wiring it was
      pointless until they moved into the database; now it is the same code
      path as the extension. The auto-sync timer is the one piece left out —
      it belongs to an open panel, and this build has no panel lifecycle to
      hang it on.
    */
    case 'gitSync:getSettings':
      handleGitSyncGetSettings(post);
      break;
    case 'gitSync:saveSettings':
      await handleGitSyncSaveSettings(msg as never, post);
      restartSyncSchedule(post);
      break;
    case 'gitSync:getStatus':
      await handleGitSyncGetStatus(post);
      break;
    case 'gitSync:init':
      await handleGitSyncInit(post);
      break;
    case 'gitSync:syncNow':
      await handleGitSyncNow(post);
      broadcastSyncedData(post);
      break;
    case 'gitSync:exportOnly':
      handleGitSyncExportOnly(post);
      break;
    case 'gitSync:importOnly':
      handleGitSyncImportOnly(post);
      broadcastSyncedData(post);
      break;
    case 'gitSync:setIdentity':
      handleGitSyncSetIdentity(msg as { id?: string }, post);
      break;
    case 'gitSync:dk8sTeamPrefs':
      handleDk8sTeamPrefs(post);
      break;
    case 'gitSync:teamShares':
      handleGitSyncTeamShares(msg as { id?: string; kit?: unknown; folders?: unknown }, post);
      break;
    case 'gitSync:teamOffers':
      handleGitSyncTeamOffers(post);
      break;
    case 'gitSync:followKit':
      handleGitSyncFollowKit(msg as { ownerId?: string; on?: unknown }, post);
      break;
    case 'locks:get':
      handleLocksGet(post);
      break;
    case 'locks:set':
      handleLocksSet(msg as { kind?: unknown; items?: unknown; label?: unknown; password?: unknown }, post);
      break;
    case 'locks:remove':
      handleLocksRemove(msg as { kind?: unknown; ids?: unknown }, post);
      break;
    case 'locks:unlock':
      handleLocksUnlock(msg as { key?: unknown; password?: unknown }, post, () => broadcastSyncedData(post));
      break;
    case 'gitSync:copyTeamFolder':
      handleGitSyncCopyTeamFolder(msg as { ownerId?: string; folderId?: string }, post);
      break;
    case 'gitSync:addTeam':
      await handleGitSyncAddTeam(msg as { team?: unknown }, post);
      break;
    case 'gitSync:updateTeam':
      await handleGitSyncUpdateTeam(msg as { id?: string; team?: unknown }, post);
      break;
    case 'gitSync:removeTeam':
      handleGitSyncRemoveTeam(msg as { id?: string }, post);
      broadcastSyncedData(post);
      break;
    case 'gitSync:connectTeam':
      await handleGitSyncConnectTeam(msg as { id?: string }, post);
      break;
    case 'gitSync:preview':
      await handleGitSyncPreview(post);
      break;
    case 'gitSync:decideHold':
      await handleGitSyncDecideHold(msg as { key?: string; decision?: string }, post);
      break;
    case 'gitSync:log':
      await handleGitSyncLog(post);
      break;
    case 'gitSync:restore':
      await handleGitSyncRestore(msg as { sha?: string; groups?: unknown }, post);
      broadcastSyncedData(post);
      break;
    case 'gitSync:inventory':
      await handleGitSyncInventory(post);
      break;
    case 'gitSync:bringIn':
      await handleGitSyncBringIn(msg as { groups?: unknown }, post);
      broadcastSyncedData(post);
      break;
    case 'syncMirror:save':
      handleSyncMirrorSave(msg as { mirror?: unknown });
      break;
    case 'themes:save':
      handleSaveTheme(msg, post);
      break;
    case 'themes:delete':
      handleDeleteTheme(msg, post);
      break;

    case 'scratchpads:get':
      handleScratchpadsGet(post);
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
      await handleDkghProbe(post);
      break;
    case 'dkgh:recheck':
      await handleDkghRecheck(post);
      break;
    case 'dkgh:setPath':
      await handleDkghSetPath(msg, post);
      break;
    case 'dkgh:setRepo':
      await handleDkghSetRepo(msg, post);
      break;
    case 'dkgh:repoOptions':
      await handleDkghRepoOptions(post);
      break;
    case 'dkgh:searchRepos':
      await handleDkghSearchRepos(msg, post);
      break;
    case 'dkgh:pinRepo':
      await handleDkghPinRepo(msg, post);
      break;
    case 'dkgh:diagnose':
      await handleDkghDiagnose(post);
      break;
    case 'dkgh:findGh':
      await handleDkghFindGh(post);
      break;
    case 'dkgh:browseGh':
      await handleDkghBrowseGh(post);
      break;
    case 'dkgh:dismissOldGh':
      await handleDkghDismissOldGh(msg, post);
      break;
    case 'dkgh:planEdit':
      await handleDkghPlanEdit(msg, post);
      break;
    case 'dkgh:applyEdit':
      await handleDkghApplyEdit(msg, post);
      break;
    case 'dkgh:commands':
      await handleDkghCommands(post);
      break;
    case 'dkgh:board':
      await handleDkghBoard(msg, post);
      break;
    case 'dkgh:inspectRepo':
      await handleDkghInspectRepo(msg, post);
      break;
    case 'dkgh:repoMeta':
      await handleDkghRepoMeta(msg, post);
      break;
    case 'dkgh:issue':
      await handleDkghIssue(msg, post);
      break;
    case 'dkgh:labelsFrom':
      await handleDkghLabelsFrom(msg, post);
      break;
    case 'dkgh:fieldMap':
      await handleDkghFieldMap(msg, post);
      break;
    case 'dkgh:schedules':
      await handleDkghSchedules(msg, post);
      break;
    case 'dkgh:schedule:save':
      await handleDkghSaveSchedule(msg, post);
      break;
    case 'dkgh:schedule:delete':
      await handleDkghDeleteSchedule(msg, post);
      break;
    case 'dkgh:schedule:ran':
      await handleDkghScheduleRan(msg, post);
      break;
    case 'dkgh:harvest':
      await handleDkghHarvest(msg, post);
      break;
    case 'dkgh:harvest:cancel':
      await handleDkghHarvestCancel(msg, post);
      break;
    case 'dkgh:relations':
      await handleDkghRelations(msg, post);
      break;
    case 'dkgh:timeline':
      await handleDkghTimeline(msg, post);
      break;
    case 'dkgh:export':
      await handleDkghExport(msg, post);
      break;
    case 'dkgh:import':
      await handleDkghImport(msg, post);
      break;
    case 'dkgh:planTemplates':
      await handleDkghPlanTemplates(msg, post);
      break;
    case 'dkgh:applyTemplates':
      await handleDkghApplyTemplates(msg, post);
      break;
    case 'dkgh:planLabels':
      await handleDkghPlanLabels(msg, post);
      break;
    case 'dkgh:applyLabels':
      await handleDkghApplyLabels(msg, post);
      break;
    case 'dkgh:planUpload':
      await handleDkghPlanUpload(msg, post);
      break;
    case 'dkgh:applyUpload':
      await handleDkghApplyUpload(msg, post);
      break;
    /*
      A link out of the webview.

      `window.open` is inert inside a VS Code webview — a sandboxed iframe with
      no `allow-popups` — so every external link in the app goes through here.
      It was wired in MainPanel and not out here, which made the browser build
      the *only* place those buttons appeared to work.
    */
    case 'openExternalUrl': {
      const url = String(msg.url ?? '');
      if (url) await vscodeEnv.openExternal(Uri.parse(url));
      break;
    }
    case 'dkgh:terminal':
      await handleDkghTerminal(msg, post);
      break;
    case 'dkgh:project':
      await handleDkghProject(msg, post);
      break;
    case 'dkgh:planProject':
      await handleDkghPlanProject(msg, post);
      break;
    case 'dkgh:planProjectItem':
      await handleDkghPlanProjectItem(msg, post);
      break;
    case 'dkgh:applyProjectItem':
      await handleDkghApplyProjectItem(msg, post);
      break;
    case 'dkgh:applyProject':
      await handleDkghApplyProject(msg, post);
      break;
    case 'dkgh:searchIssues':
      await handleDkghSearchIssues(msg, post);
      break;
    case 'dkgh:planCreate':
      await handleDkghPlanCreate(msg, post);
      break;
    case 'dkgh:applyCreate':
      await handleDkghApplyCreate(msg, post);
      break;
    case 'dkgh:evidence':
      await handleDkghEvidence(msg, post);
      break;

    // ── dk8s — Kubernetes. Routed here so the pod grid can be driven and
    //    screenshotted in a real browser without an extension host. ──
    case 'dk8s:probe':
      await handleDk8sProbe(post);
      break;
    case 'dk8s:commands':
      handleDk8sCommands(post);
      break;
    case 'dk8s:useContext':
      await handleDk8sUseContext(msg, post);
      break;
    case 'dk8s:setDefaultContext':
      await handleDk8sSetDefaultContext(msg, post);
      break;
    case 'dk8s:useContexts':
      await handleDk8sUseContexts(msg, post);
      break;
    case 'dk8s:setTargets':
      handleDk8sSetTargets(msg, post);
      break;
    case 'dk8s:exportLogs':
      await handleDk8sExportLogs(msg, post);
      break;
    case 'dk8s:exportSearch':
      await handleDk8sExportSearch(msg, post);
      break;
    case 'dk8s:exportAround':
      await handleDk8sExportAround(msg, post);
      break;

    /*
      Five messages the webview has always sent and this mirror never answered.

      Each one silently did nothing in browser mode: the archived-logs settings
      screen accepted a mount path and a template, said Save, and wrote
      nothing — so every PV feature looked broken to anyone testing here, with
      no error to explain it. Found by pointing dk8s at a real volume for the
      first time.
    */
    case 'dk8s:savePv':
      await handleDk8sSavePv(msg, post);
      break;
    case 'dk8s:loadPv':
      handleDk8sLoadPv(msg, post);
      break;
    case 'dk8s:openLogFile':
      await handleDk8sOpenLogFile(msg);
      break;
    case 'dk8s:setLogLineNumbers':
      handleDk8sSetLogLineNumbers(msg, post);
      break;
    case 'dk8s:heapInvestigate':
      await handleDk8sHeapInvestigate(msg, post);
      break;

    /*
      Audit events, which were reaching nothing in browser mode.

      The extension host has written these to SQLite for a long time; this
      mirror never wired the message, so every dk8s action audited itself into
      the server's "no handler wired" warning and the Audit Log stayed empty
      for anyone testing here. The whole point of an audit trail is that it is
      there afterwards, so a path that silently drops it is worse than one that
      never claimed to record.
    */
    case 'uiAudit:log': {
      const { event_type, module, button, action, metadata } = msg as unknown as {
        event_type: string; module: string;
        button?: string; action?: string; metadata?: Record<string, unknown>;
      };
      if (event_type && module) {
        insertUiAudit({
          event_type, module, button, action,
          metadata: metadata ? JSON.stringify(metadata) : undefined,
        });
      }
      break;
    }
    case 'dk8s:namespaces':
      await handleDk8sNamespaces(msg, post);
      break;
    case 'dk8s:setNamespace':
      handleDk8sSetNamespace(msg, post);
      break;
    case 'dk8s:setSensitivity':
      handleDk8sSetSensitivity(msg, post);
      break;
    case 'dk8s:setGuardHeapDump':
      handleDk8sSetGuardHeapDump(msg, post);
      break;
    case 'dk8s:listArtifacts':
      handleDk8sListArtifacts(post);
      break;
    case 'dk8s:importArtifact':
      handleDk8sImportArtifact(post);
      break;
    /* In the browser there is no folder dialog to fall back to, so a scan
       without a path is a scan that cannot be run — say so rather than hang. */
    case 'dk8s:scanLoggers':
      void handleDk8sScanLoggers(msg, post);
      break;
    /* The Loggers tab — the same four MainPanel routes. A folder read without
       a path gets the shim's folder, so type the path here. */
    case 'dk8s:readProject':
      void handleDk8sReadProject(msg, post);
      break;
    case 'dk8s:readPodLoggers':
      void handleDk8sReadPodLoggers(msg, post);
      break;
    case 'dk8s:askLog':
      void handleDk8sAskLog(msg, post);
      break;
    case 'dk8s:exportCatalogue':
      void handleDk8sExportCatalogue(msg, post);
      break;
    case 'dk8s:captureStart':
      void handleDk8sCaptureStart(msg, post);
      break;
    case 'dk8s:captureRead':
      handleDk8sCaptureRead(msg, post);
      break;
    case 'dk8s:captureFilter':
      void handleDk8sCaptureFilter(msg, post);
      break;
    case 'dk8s:captureLocate':
      handleDk8sCaptureLocate(msg, post);
      break;
    case 'dk8s:captureClose':
      handleDk8sCaptureClose(msg);
      break;
    case 'dk8s:captureSave':
      void handleDk8sCaptureSave(msg, post);
      break;
    case 'dk8s:deleteArtifact':
      handleDk8sDeleteArtifact(msg, post);
      break;
    case 'dk8s:openArtifact':
      handleDk8sOpenArtifact(msg, post, process.cwd());
      break;
    case 'dk8s:getFormats':
      handleDk8sGetFormats(post);
      break;
    case 'dk8s:saveFormat':
      handleDk8sSaveFormat(msg, post);
      break;
    case 'dk8s:deleteFormat':
      handleDk8sDeleteFormat(msg, post);
      break;
    case 'dk8s:testFormat':
      handleDk8sTestFormat(msg, post);
      break;
    case 'dk8s:sampleLines':
      handleDk8sSampleLines(msg, post);
      break;
    case 'dk8s:detectFormat':
      handleDk8sDetectFormat(msg, post);
      break;
    case 'dk8s:probeAccess':
      void handleDk8sProbeAccess(msg, post);
      break;
    case 'dk8s:searchLogs':
      handleDk8sSearchLogs(msg, post);
      break;
    case 'dk8s:cancelExport':
      handleDk8sCancelExport(post);
      break;
    case 'dk8s:cancelSearch':
      handleDk8sCancelSearch(post, msg);
      break;
    case 'dk8s:setKubectlPath':
      await handleDk8sSetKubectlPath(msg, post);
      break;
    case 'dk8s:setCache':
      await handleDk8sSetCache(msg, post);
      break;
    case 'dk8s:setClusterTimeout':
      await handleDk8sSetClusterTimeout(msg, post);
      break;
    case 'scan:pickFolder':
      await handleScanPickFolder(msg, post);
      break;
    case 'scan:inspect':
      await handleScanInspect(msg, post);
      break;
    case 'scan:editorFolders':
      handleScanEditorFolders(msg, post);
      break;
    case 'scan:run':
      await handleScanRun(msg, post);
      break;
    case 'dk8s:watchPods':
      handleDk8sWatchPods(msg, post);
      break;
    case 'dk8s:refreshPods':
      handleDk8sRefreshPods(post);
      break;
    case 'dk8s:podUsageOnce':
      await handleDk8sPodUsageOnce(msg, post);
      break;
    case 'dk8s:metricsActive':
      handleDk8sMetricsActive(msg);
      break;
    case 'dk8s:stopWatch':
      handleDk8sStopWatch();
      break;
    case 'dk8s:pinNamespace':
      handleDk8sPinNamespace(msg, post);
      break;
    case 'dk8s:unpinNamespace':
      handleDk8sUnpinNamespace(msg, post);
      break;
    case 'dk8s:openLogs':
      await handleDk8sLogsOpen(msg, post);
      break;
    case 'dk8s:closeLogs':
      handleDk8sLogsClose(msg);
      break;
    case 'dk8s:describe':
      await handleDk8sDescribe(msg, post);
      break;
    case 'term:open':
      void handleTerminalOpen(msg, post);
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
    // ── Port forwarding — the forwards live as long as this server, not the page ──
    case 'dk8s:pf:list':
      handlePfList(msg, post);
      break;
    case 'dk8s:pf:ports':
      await handlePfPorts(msg, post);
      break;
    case 'dk8s:pf:check':
      await handlePfCheck(msg, post);
      break;
    case 'dk8s:pf:start':
      await handlePfStart(msg, post);
      break;
    case 'dk8s:pf:stop':
      handlePfStop(msg, post);
      break;
    case 'dk8s:pf:stopAll':
      handlePfStopAll(msg, post);
      break;
    case 'dk8s:pf:forget':
      handlePfForget(msg, post);
      break;
    case 'dk8s:pf:call':
      await handlePfCall(msg, post);
      break;
    case 'dk8s:pf:attach':
      await handlePfAttach(msg, post);
      break;
    case 'dk8s:pf:dump':
      await handlePfDump(msg, post, process.cwd());
      break;
    case 'dk8s:pf:openapi':
      await handlePfOpenApi(msg, post);
      break;
    case 'dk8s:pf:restart':
      handlePfRestart(msg, post);
      break;
    // ── Python in a pod — the same handlers the extension routes to ──
    case 'py:probe':
      await handlePyProbe(msg, post);
      break;
    case 'py:pods':
      await handlePyPods(msg, post);
      break;
    case 'py:run':
      /* Not awaited: a run lasts as long as the script does, and the socket
         has other messages to deliver meanwhile — a Stop among them. */
      void handlePyRun(msg, post);
      break;
    case 'py:stop':
      handlePyStop(msg);
      break;
    case 'py:endSession':
      await handlePyEndSession(msg, post);
      break;
    case 'py:debug:start':
      void handlePyDebugStart(msg, post);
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
      handlePyDebugEval(msg, post);
      break;
    case 'py:intel':
      void handlePyIntel(msg, post);
      break;
    case 'py:conn':
      void handlePyConn(msg, post);
      break;
    case 'py:conn:targets':
      void handlePyConnTargets(msg, post);
      break;
    case 'py:conn:runner':
      void handlePyConnRunner(msg, post);
      break;
    case 'py:debug:stop':
      handlePyDebugStop(msg, post);
      break;
    case 'py:scripts:list':
      handlePyScriptsList(msg, post);
      break;
    case 'py:scripts:save':
      handlePyScriptsSave(msg, post);
      break;
    case 'py:scripts:delete':
      handlePyScriptsDelete(msg, post);
      break;
    case 'dk8s:shell':
      await handleDk8sShell(msg, post);
      break;
    case 'dk8s:probePod':
      await handleDk8sProbePod(msg, post);
      break;
    case 'dk8s:markRuntime':
      await handleDk8sMarkRuntime(msg, post);
      break;
    case 'dk8s:podMounts':
      await handleDk8sPodMounts(msg, post);
      break;
    case 'dk8s:pvList':
      await handleDk8sPvList(msg, post);
      break;
    case 'dk8s:pvSearch':
      await handleDk8sPvSearch(msg, post);
      break;
    case 'dk8s:podPicker':
      await handleDk8sPodPicker(msg, post);
      break;
    case 'dk8s:ask':
      await handleDk8sAsk(msg, post);
      break;
    case 'dk8s:collect':
      await handleDk8sCollect(msg, post);
      break;
    case 'dk8s:analyze':
      await handleDk8sAnalyze(msg, post, process.cwd());
      break;
    case 'dk8s:revealArtifacts':
      await handleDk8sRevealArtifacts();
      break;

    /*
      Heap analyzer.

      `dk8s:analyze` already forks the parse worker here — the same code the
      extension host runs — but the channel the views read back on was never
      routed, so the analyzer opened and then sat empty forever. Every heap
      screen queries: the histogram, the treemap, the retention tree, growth
      and the evidence pack all go through `heap:query`.
    */
    case 'heap:open':
      await handleHeapOpen(post, process.cwd());
      break;
    case 'heap:query':
      handleHeapQuery(msg, post);
      break;
    case 'heap:setBaseline':
      handleHeapSetBaseline(post);
      break;
    case 'heap:cancel':
      handleHeapCancel(post);
      break;
    case 'heap:locateClass':
      await handleHeapLocateClass(msg, post);
      break;
    case 'heap:openSource':
      await handleHeapOpenSource(msg);
      break;

    /*
      The recording analyzer, wired here as well as in the extension.

      A message type this router does not name logs "no handler wired" and the
      view sits empty forever — which is exactly how the heap screens above
      came to be opened and never filled. Same handler, both paths.
    */
    case 'jfr:open':
      await handleJfrOpen(post);
      break;
    case 'files:searchMany':
      void handleFilesSearchMany(msg, post);
      break;
    // One stop for every long dk8s operation — see cancel.ts.
    case 'dk8s:cancel':
      handleDk8sCancel(msg, post);
      break;
    case 'files:revealFolder':
      void handleFilesReveal(msg, post);
      break;
    case 'files:dirSize':
      void handleFilesDirSize(msg, post);
      break;
    case 'files:mounts':
      void handleFilesMounts(msg, post);
      break;
    case 'files:list':
      void handleFilesList(msg, post);
      break;
    case 'files:search':
      void handleFilesSearch(msg, post);
      break;
    case 'files:read':
      void handleFilesRead(msg, post);
      break;
    case 'files:download':
      void handleFilesDownload(msg, post);
      break;
    case 'files:downloadDir':
      void handleFilesDownloadDir(msg, post);
      break;
    case 'jfr:analyze':
      handleJfrAnalyze(msg, post);
      break;
    case 'jfr:events':
      handleJfrEvents(msg, post);
      break;

    // ── Request Execution ──
    case 'executeRequest':
      await handleExecuteRequest(msg, post, () => handleGetEnvironments(post), () => sendHistory(post, (msg.protocol as string) || 'rest'));
      break;
    case 'cancelRequest':
      cancelRestRequest(msg.tabId as string);
      cancelGraphQLRequest(msg.tabId as string);
      break;
    case 'getOAuth2Token':
      await handleGetOAuth2Token(msg, post);
      break;

    // ── GraphQL ──
    case 'graphql:connect':
      await handleGraphQLConnect(msg, post);
      break;
    case 'executeGraphQL':
      await handleExecuteGraphQL(msg, post, () => sendHistory(post, 'graphql'));
      break;
    case 'gql:subscribe':
      handleGraphQLSubscribe(msg, post);
      break;
    case 'gql:unsubscribe':
      handleGraphQLUnsubscribe(msg);
      break;

    // ── gRPC Client ──
    case 'grpc:invoke':
      await handleGrpcInvoke(msg, post, () => sendHistory(post, 'grpc'));
      break;
    case 'grpc:cancel':
      handleGrpcCancel(msg, post);
      break;
    case 'grpc:streamSend':
      handleGrpcStreamSend(msg, post);
      break;
    case 'grpc:streamEnd':
      handleGrpcStreamEnd(msg, post);
      break;
    case 'grpc:reflect':
      await handleGrpcReflect(msg, post);
      break;
    case 'grpc:loadProto':
      await handleGrpcLoadProto(msg, post);
      break;

    // ── SOAP ──
    case 'soap:invoke':
      await handleSoapInvoke(msg, post, () => sendHistory(post, 'soap'));
      break;
    case 'soap:cancel':
      handleSoapCancel(msg, post);
      break;
    case 'soap:loadWsdl':
      await handleLoadWsdl(msg, post);
      break;
    case 'soap:loadWsdlContent':
      await handleLoadWsdlContent(msg, post);
      break;
    case 'soap:generateEnvelope':
      handleGenerateEnvelope(msg, post);
      break;
    case 'soap:extractFields':
      handleExtractFields(msg, post);
      break;
    case 'soap:generateSecurity':
      handleGenerateSecurity(msg, post);
      break;
    case 'soap:injectSecurity':
      handleInjectSecurity(msg, post);
      break;
    case 'soap:importSoapUi':
      handleImportSoapUiProject(msg, post);
      break;
    case 'soap:importWsdlToCollection':
      await handleImportWsdlToCollection(msg, post);
      break;

    // ── WebSocket Client ──
    case 'ws:connect':
      handleWsConnect(msg, post, () => sendHistory(post, 'websocket'));
      break;
    case 'ws:disconnect':
      handleWsDisconnect(msg, post);
      break;
    case 'ws:send':
      handleWsSend(msg, post);
      break;

    // ── SSE Client ──
    case 'sse:connect':
      handleSseConnect(msg, post, () => sendHistory(post, 'websocket'));
      break;
    case 'sse:disconnect':
      handleSseDisconnect(msg);
      break;

    // ── Socket.IO Client ──
    case 'socketio:connect':
      handleSocketIOConnect(msg, post, () => sendHistory(post, 'websocket'));
      break;
    case 'socketio:disconnect':
      handleSocketIODisconnect(msg, post);
      break;
    case 'socketio:emit':
      handleSocketIOEmit(msg, post);
      break;

    // ── MQTT Client ──
    case 'mqtt:connect':
      handleMqttConnect(msg, post, () => sendHistory(post, 'websocket'));
      break;
    case 'mqtt:disconnect':
      handleMqttDisconnect(msg);
      break;
    case 'mqtt:subscribe':
      handleMqttSubscribe(msg, post);
      break;
    case 'mqtt:unsubscribe':
      handleMqttUnsubscribe(msg, post);
      break;
    case 'mqtt:publish':
      handleMqttPublish(msg, post);
      break;

    // ── Mock Server ──
    case 'mockServer:start':
      await handleStartMockServer(msg, post);
      break;
    case 'mockServer:stop':
      await handleStopMockServer(msg, post);
      break;
    case 'mockServer:updateRoutes':
      handleUpdateMockRoutes(msg);
      break;
    case 'mockServer:saveAll':
      handleSaveMockConfigs(msg);
      break;
    case 'mockServer:getAll':
      handleGetMockServerState(post);
      break;
    case 'mockServer:patchStateMachine':
      handlePatchStateMachine(msg);
      break;
    case 'mockServer:importSpec':
      handleImportMockSpec(msg, post);
      break;
    case 'mockServer:setPortRange':
      handleSetMockPortRange(msg, post);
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
    case 'mockServer:pickBodyFile': {
      const callbackId = msg.callbackId as string;
      const uri = await vscodeWindow.showOpenDialog();
      if (uri) post({ type: 'mockServer:bodyFilePicked', callbackId, filePath: (uri as any).fsPath });
      break;
    }
    case 'exportMockServer': {
      const content = (msg.content as string) ?? '';
      const filename = (msg.filename as string) ?? 'mock-server.js';
      const uri = await vscodeWindow.showSaveDialog({ defaultUri: Uri.file(filename) });
      if (uri) fs.writeFileSync((uri as any).fsPath, content, 'utf-8');
      break;
    }
    case 'exportMockServerWiremockZip': {
      const mappings = (msg.mappings as { filename: string; content: string }[]) ?? [];
      const files = (msg.files as { filename: string; content: string }[]) ?? [];
      const filename = (msg.filename as string) ?? 'wiremock-export.zip';
      const uri = await vscodeWindow.showSaveDialog({ defaultUri: Uri.file(filename) });
      if (uri) {
        const { ZipArchive } = require('archiver');
        const output = fs.createWriteStream((uri as any).fsPath);
        const archive = new ZipArchive({ zlib: { level: 9 } });
        archive.pipe(output);
        for (const m of mappings) archive.append(m.content, { name: `mappings/${m.filename}` });
        for (const f of files) archive.append(f.content, { name: `__files/${f.filename}` });
        archive.finalize();
      }
      break;
    }

    // ── State Machine Workflows ──
    case 'smWorkflow:getAll':
      handleSmWorkflowGetAll(post);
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

    // ── Environments ──
    // -- Workspaces --
    case 'getWorkspaces':
      handleGetWorkspaces(post);
      break;
    case 'switchWorkspace':
      handleSwitchWorkspace(msg, post);
      break;
    case 'createWorkspace':
      handleCreateWorkspace(msg, post);
      break;
    case 'renameWorkspace':
      handleRenameWorkspace(msg, post);
      break;
    case 'deleteWorkspace':
      handleDeleteWorkspace(msg, post);
      break;
    case 'setWorkspaceShared':
      handleSetWorkspaceShared(msg, post);
      break;
    case 'importSharedWorkspace':
      handleImportSharedWorkspace(msg, post);
      break;
    case 'copyWorkspaceToMine':
      handleCopyWorkspaceToMine(msg, post);
      break;
    case 'getSharedWorkspacePreview':
      handleGetSharedWorkspacePreview(msg, post);
      break;
    case 'saveWorkspaceDocs':
      handleSaveWorkspaceDocs(msg, post);
      break;
    case 'openapiUrl:fetch':
      void handleOpenApiUrlFetch(msg, post);
      break;
    case 'openapiUrl:import':
      handleOpenApiUrlImport(msg, post);
      break;
    case 'importCollectionUrl':
      void handleImportCollectionUrl(msg, post);
      break;
    case 'importWorkspace':
      void handleImportWorkspace(post);
      break;
    case 'openWorkspace':
      void handleOpenWorkspace(post);
      break;
    case 'exportWorkspace':
      void handleExportWorkspace(post);
      break;
    case 'workspaceDocsContext':
      handleWorkspaceDocsContext(post);
      break;

    case 'getEnvironments':
      handleGetEnvironments(post);
      break;
    case 'saveEnvironments':
      // No echo back — matches MainPanel.ts's real dispatch exactly. The webview
      // subscribes to its own env store and re-posts 'saveEnvironments' on every
      // change (App.tsx), so echoing environmentsData here re-triggers that
      // subscription and creates an infinite save -> echo -> re-save loop that
      // floods the DevTools console log (observed: 100k+ entries in seconds).
      handleSaveEnvironments(msg);
      break;

    // ── Collections ──
    case 'getCollections':
      handleGetCollections(post, msg.protocol as string | undefined);
      break;
    case 'getCollectionTree':
      handleGetCollectionTree(post, msg.protocol as string | undefined);
      break;
    case 'getCollectionChildren':
      handleGetCollectionChildren(msg, post);
      break;
    case 'getCollectionBreadcrumb':
      handleGetCollectionBreadcrumb(msg, post);
      break;
    case 'createCollection':
      handleCreateCollection(msg, post);
      break;
    case 'createFolder':
      handleCreateFolder(msg, post);
      break;
    case 'renameCollection':
      handleRenameCollection(msg, post);
      break;
    case 'renameRequest':
      handleRenameRequest(msg, post);
      break;
    case 'deleteCollection':
      handleDeleteCollection(msg, post);
      break;
    case 'moveCollection':
      handleMoveCollection(msg, post);
      break;
    case 'saveCollection':
      handleSaveCollection(msg, post);
      break;
    case 'saveRequestToCollection':
      handleSaveRequestToCollection(msg, post);
      break;
    case 'deleteRequestFromCollection':
      handleDeleteRequestFromCollection(msg, post);
      break;
    case 'updateCollectionProperties':
      handleUpdateCollectionProperties(msg);
      break;
    case 'getCollectionProperties':
      handleGetCollectionProperties(msg, post);
      break;
    case 'settings:getEffective':
      handleGetEffectiveSettings(msg, post);
      break;
    case 'clearCollections':
      handleClearCollections(post, msg.protocol as string | undefined);
      break;
    case 'duplicateCollection':
      handleDuplicateCollection(msg, post);
      break;
    case 'duplicateRequest':
      handleDuplicateRequest(msg, post);
      break;
    case 'reorderCollections':
      handleReorderCollections(msg, post);
      break;
    case 'moveRequest':
      handleMoveRequest(msg, post);
      break;
    case 'reorderRequests':
      handleReorderRequests(msg, post);
      break;
    case 'runCollection':
      await handleRunCollection(msg, post);
      break;
    case 'stopCollectionRun':
      handleStopCollectionRun();
      break;

    // ── History ──
    case 'getHistory':
      sendHistory(post, msg.protocol as string | undefined);
      break;
    /* To the Bin, as the extension does — this build deleted for good, so the
       same click was undoable in VS Code and gone in the browser. */
    case 'clearHistory':
      archiveHistoryBatch(msg.protocol as string | undefined);
      sendHistory(post, msg.protocol as string | undefined);
      break;
    /*
      Both names, because the webview only ever sends the second one.

      This case was wired as `deleteHistoryById` while `HistoryPanel` posts
      `deleteHistoryEntry` — the name `MainPanel` dispatches on. In the real
      extension deleting a history row worked; in the browser build it fell
      through to the default case, logged "no handler wired", and the row
      stayed exactly where it was with no error anywhere the user could see.
      Keeping the old name too costs nothing and cannot break a caller.
    */
    case 'deleteHistoryEntry':
    case 'deleteHistoryById':
      archiveHistoryEntry(msg.id as number);
      sendHistory(post, msg.protocol as string | undefined);
      break;

    // ── UI State ──
    case 'saveUiState':
      handleSaveUiState(msg as any);
      break;
    case 'getUiState':
      handleGetUiState(post);
      break;
    case 'saveWorkspaceSnapshot':
      handleSaveWorkspaceSnapshot(msg as any);
      break;
    case 'getWorkspaceSnapshot':
      handleGetWorkspaceSnapshot(post);
      break;

    // ── Cookies ──
    case 'getCookiesForDomain': {
      const domain = msg.domain as string;
      const cookies = domain ? getCookies(domain) : [];
      post({ type: 'cookiesForDomain', domain, cookies });
      break;
    }

    // ── Generic settings (subset) ──
    case 'getSetting':
      post({ type: 'settingValue', key: msg.key, value: getSetting(msg.key as string) });
      break;
    case 'setSetting':
      setSetting(msg.key as string, msg.value);
      break;

    // ── AI Providers ──
    case 'aiProviders:load': {
      const providers = getSetting<unknown[]>('aiProviders');
      const defaultProviderId = getSetting<string>('aiDefaultProvider') ?? 'copilot';
      const defaultModelId = getSetting<string>('aiDefaultModel') ?? 'auto';
      post({ type: 'aiProviders:data', providers: providers ?? null, defaultProviderId, defaultModelId });
      break;
    }
    case 'aiProviders:save': {
      const providers = msg.providers as unknown[];
      setSetting('aiProviders', providers);
      if (msg.defaultProviderId) setSetting('aiDefaultProvider', msg.defaultProviderId as string);
      if (msg.defaultModelId) setSetting('aiDefaultModel', msg.defaultModelId as string);
      break;
    }
    // ── AI Keys — no vscode.SecretStorage outside a real extension host,
    // so just report everything as unset rather than hanging the UI forever.
    case 'aiKeys:load':
      post({ type: 'aiKeys:status', status: {} });
      break;

    // ── AI streaming — legacy contract used by 14 AI modals (see ai-handler.ts's
    // runLegacyAiStream doc comment). Real handler verbatim, same as everything else
    // in this router; retrieveApiKey() gracefully returns undefined outside a real
    // extension host (no SecretStorage) instead of throwing, so this degrades to a
    // real aiStream:error instead of hanging silently like the unwired default case did.
    /* The contract every AI feature in the app actually uses. It was missing
       here, so in the browser dev build every sparkle button posted into the
       unwired default case: no reply, no error, and a spinner that ran until
       the panel was closed. The real handler, same as everything else in this
       router — outside a real extension host it degrades to an ai:error about
       the missing provider rather than hanging. */
    case 'ai:send':
      handleAiSend(msg, post);
      break;
    case 'ai:cancel':
      handleAiCancel(msg, post);
      break;
    case 'ai:kubectlSuggest':
      void handleAiKubectlSuggest(msg, post);
      break;

    // ── Load testing — real requests, measured.
    // ── Bulk URL checks — real responses, run with a worker pool.
    // ── Request interceptor — the panel posted these to nothing at all.
    case 'interceptor:start':
      handleInterceptorStart(msg, post);
      break;
    case 'interceptor:stop':
      handleInterceptorStop(msg, post);
      break;

    case 'bulk:run':
      handleBulkRun(msg, post);
      break;
    case 'bulk:stop':
      handleBulkStop(msg);
      break;

    /* The clipboard, read where it can actually be read — see MainPanel. */
    case 'clipboard:read': {
      const requestId = msg.requestId as string | undefined;
      void vscodeEnv.clipboard.readText().then(
        (text: string) => post({ type: 'clipboard:text', requestId, text }),
        () => post({ type: 'clipboard:text', requestId, text: '', failed: true }),
      );
      break;
    }

    case 'load:start':
      handleLoadStart(msg, post);
      break;
    case 'load:stop':
      handleLoadStop(msg);
      break;

    case 'aiChat':
      handleAiChat(msg, post);
      break;
    case 'aiStream':
      handleAiStream(msg, post);
      break;
    case 'aiStreamRequest':
      handleAiStreamRequest(msg, post);
      break;

    // ── Prompt Library ──
    case 'promptLibrary:load':
      post({ type: 'promptLibrary:data', prompts: getAllPrompts() });
      break;
    case 'promptLibrary:save':
      upsertPrompt(msg.scenario as string, msg.prompt as Parameters<typeof upsertPrompt>[1]);
      post({ type: 'promptLibrary:data', prompts: getAllPrompts() });
      break;
    case 'promptLibrary:reset':
      resetPrompt(msg.scenario as string);
      post({ type: 'promptLibrary:data', prompts: getAllPrompts() });
      break;

    /*
      ── AI Prompt Templates ──

      Unwired here, these logged "no handler wired" and the Prompt Library then
      showed the built-in defaults with no sign that anything was missing —
      every edit made in the browser was accepted, posted, and dropped. Which
      is the worse half of the failure: not that it did not work, but that it
      looked exactly like it had.
    */
    case 'aiPromptTemplates:load':
      post({ type: 'aiPromptTemplates:data', templates: getAiPromptTemplates() });
      break;
    case 'aiPromptTemplates:save': {
      const templates = msg.templates as Record<string, string> | undefined;
      if (templates && typeof templates === 'object') setAiPromptTemplates(templates);
      break;
    }

    // ── Daakia AI conversation history (the rail) — the same handlers the extension routes ──
    case 'ai:saveConversation':
      handleAiSaveConversation(msg, post);
      break;
    case 'ai:loadConversations':
      handleAiLoadConversations(msg, post);
      break;
    case 'ai:loadConversation':
      handleAiLoadConversation(msg, post);
      break;
    case 'ai:deleteConversation':
      handleAiDeleteConversation(msg, post);
      break;

    // ── Daakia AI conversation ──
    case 'aiConversation:load':
      post({ type: 'aiConversation:data', messages: loadAiConversation() });
      break;
    case 'aiConversation:save': {
      const messages = msg.messages as AiConversationMessage[] | undefined;
      if (Array.isArray(messages)) {
        // The same cap the extension applies, read from the same setting.
        const general = getSetting<Record<string, unknown>>('general') ?? {};
        const maxAiChat = (general.maxAiChatMessages as number) ?? 200;
        saveAiConversation(maxAiChat > 0 ? messages.slice(-maxAiChat) : messages);
      }
      break;
    }
    case 'aiConversation:clear':
      clearAiConversation();
      break;

    // ── AI Audit ──
    case 'aiAudit:load': {
      const limit = (msg.limit as number) ?? 100;
      post({ type: 'aiAudit:data', entries: getAuditEntries(limit) });
      break;
    }
    case 'aiAudit:delete': {
      const auditId = msg.auditId as number;
      if (auditId != null) deleteAuditEntry(auditId);
      break;
    }
    case 'aiAudit:deleteMany': {
      const auditIds = msg.auditIds as number[];
      if (Array.isArray(auditIds) && auditIds.length > 0) deleteAuditEntries(auditIds);
      break;
    }
    case 'aiAudit:clear':
      clearAuditEntries();
      break;

    // ── Developer Tools: Memory Footprint (pure process/os stats, no vscode API) ──
    case 'getPerformanceData': {
      const memUsage = process.memoryUsage();
      const cpuUsage = process.cpuUsage();
      const uptimeSeconds = process.uptime();
      const cpuPercent = ((cpuUsage.user + cpuUsage.system) / (uptimeSeconds * 1_000_000)) * 100;
      const os = require('os') as typeof import('os');
      post({
        type: 'performanceData',
        data: {
          cpuUsage: Math.min(cpuPercent, 100),
          memoryUsage: memUsage.rss,
          uptime: uptimeSeconds,
          processId: process.pid,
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
      break;
    }

    // ── UI Audit ──
    case 'uiAudit:load': {
      const limit = (msg.limit as number) ?? 200;
      post({ type: 'uiAudit:data', entries: getUiAuditEntries(limit) });
      break;
    }
    case 'uiAudit:clear':
      clearUiAuditEntries();
      break;

    // ── DB Explorer ──
    case 'dbExplorer:getTables':
      post({ type: 'dbExplorer:tables', tables: getDbTables() });
      break;
    case 'dbExplorer:getRows': {
      const tableName = msg.tableName as string;
      const limit = (msg.limit as number) ?? 100;
      const offset = (msg.offset as number) ?? 0;
      post({ type: 'dbExplorer:rows', tableName, rows: getDbTableRows(tableName, limit, offset) });
      break;
    }
    case 'dbExplorer:deleteRow': {
      const { tableName, pkCol, pkVal } = msg as unknown as { tableName: string; pkCol: string; pkVal: unknown };
      deleteDbRow(tableName, pkCol, pkVal);
      post({ type: 'dbExplorer:rowDeleted', tableName, pkVal });
      break;
    }

    // ── Settings (mirrors MainPanel._sendSettings/_saveSettings verbatim) ──
    case 'getSettings': {
      const defaults = {
        followRedirects: true,
        sslVerification: true,
        timeout: 0,
        encoding: 'enable',
        saveResponseInHistory: true,
        proxy: { mode: 'none' },
      };
      const stored = getSetting<Record<string, unknown>>('general') ?? {};
      post({ type: 'settingsData', settings: { ...defaults, ...stored } });
      break;
    }
    case 'saveSettings': {
      const settings = msg.settings as Record<string, unknown>;
      const existing = getSetting<Record<string, unknown>>('general') ?? {};
      setSetting('general', { ...existing, ...settings });
      break;
    }

    default:
      console.log(`[local-server] no handler wired for message type "${msg.type}" — add one in local-server/router.ts if you need it`);
  }
}
