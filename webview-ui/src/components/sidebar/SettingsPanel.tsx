import { useState, useEffect } from 'react';
import { PaletteSettings } from '../settings/PaletteSettings';
import { useAppThemeStore } from '../../store/app-theme-store';
import { ButtonView, TextInputView, ToggleSwitchView, TabView, SideNavView, SplitPanelView, CopyButtonView, RadioGroupView, type SideNavItem } from '@salilvnair/dui';
import { useDbStatusStore } from '../../store/db-status-store';
import { useAppSettingsStore } from '../../store/app-settings-store';
import type { TabItem } from '@salilvnair/dui';
import { postMsg } from '../../vscode';
import { SettingsIcon, SunIcon, TextSizeIcon, ServerIcon, CpuIcon, CodeBracketsIcon, SparkleIcon, AgentIcon, GitHubIcon, LockIcon, TrashIcon, KeyboardIcon, Dk8sIcon, TerminalIcon,
         CookieIcon, NetworkIcon, ShieldIcon, UptimeIcon, FilterIcon, LayersIcon, BulkEditIcon, GaugeIcon,
         DocumentIcon, ConnectIcon, ClipboardCompareIcon, FolderIcon, BugIcon, IssueOpenedIcon, InfoCircleIcon, SearchIcon, ChartBarIcon, DownloadIcon, PortForwardIcon } from '../../icons';
import { useAiFeaturesStore, type AiFeatureKey } from '../../store/ai-features-store';
import { useTabsStore } from '../../store/tabs-store';
import { AiSchemaDiffModal } from '../ai/AiSchemaDiffModal';
import { AiOpenApiGeneratorModal } from '../ai/AiOpenApiGeneratorModal';
import { AiSecurityAuditModal } from '../ai/AiSecurityAuditModal';
import { AiWebhookDebuggerModal } from '../ai/AiWebhookDebuggerModal';
import { AiScriptTranslatorModal } from '../ai/AiScriptTranslatorModal';
import { AiRequestClusteringModal } from '../ai/AiRequestClusteringModal';
import { AiCrossProtocolOrchestratorModal } from '../ai/AiCrossProtocolOrchestratorModal';
import { AiChaosEngineeringModal } from '../ai/AiChaosEngineeringModal';
import { AiContractNegotiatorModal } from '../ai/AiContractNegotiatorModal';
import { AiLiveTrafficMirrorModal } from '../ai/AiLiveTrafficMirrorModal';
import { Dk8sClusterSettings } from '../settings/Dk8sSettings';
import { TerminalSettings } from '../settings/dk8s/TerminalSettings';
import { PortForwardSettings } from '../settings/dk8s/PortForwardSettings';
import { DkghSettings } from './DkghSettings';
import { LlmProviderSettings } from './LlmProviderSettings';
import { GitSyncSettings } from './GitSyncSettings';
import { VaultSettings } from './VaultSettings';
import { BinSettings } from './BinSettings';
import { CodeScanSettings } from '../settings/CodeScanSettings';
import { Dk8sLogSettings } from '../settings/Dk8sLogSettings';
import { LOG_SETTINGS_PAGES, LOG_SETTINGS_IDS } from '../settings/LogsSettingsNav';
import { FieldsSettings } from '../settings/FieldsSettings';
import { DeterminantsSettings } from '../settings/DeterminantsSettings';
import { KeymapSettings } from './KeymapSettings';
import { PromptLibraryPanel } from './PromptLibraryPanel';
import { AiFeatureSettings } from './AiFeatureSettings';
import type { AiPromptTemplateKey } from '../../store/prompt-template';
import { AiAuditPanel } from './AiAuditPanel';
import { useMockStore } from '../../store/mock-store';
import { useUiStateStore, usePersistedPref } from '../../store/ui-state-store';
import { useRememberedScroll } from '../../store/remembered-scroll';
import { CookieManager } from '../power/CookieManager';
import { ProxySettings } from '../power/ProxySettings';
import { ClientCertificates } from '../power/ClientCertificates';
import { ApiMonitor } from '../power/ApiMonitor';
import { RequestInterceptorPanel } from '../power/RequestInterceptorPanel';
import { ResponseDiffModal } from '../power/ResponseDiffModal';
import { BulkUrlTester } from '../power/BulkUrlTester';
import { LoadTester } from '../power/LoadTester';
import { PerformanceTab } from '../shared/devtools/PerformanceTab';
import { AuditLogTab } from '../settings/devtools/AuditLogTab';
import { DbExplorerTab } from '../settings/devtools/DbExplorerTab';
import { DebugSnapshotTab } from '../settings/devtools/DebugSnapshotTab';
import { AuditConfigTab } from '../settings/devtools/AuditConfigTab';
import { setFixedPortEnabled, useFixedPortEnabled } from '../mock/fixed-port';
import { AboutPanel } from '../settings/AboutPanel';
import { AppearanceSettings } from '../settings/AppearanceSettings';
import { Dk8sGeneralSettings, DkghGeneralSettings } from '../settings/SurfaceGeneralSettings';
import { Dk8sCommandsSection } from '../settings/Dk8sCommandsSection';

type SettingsSection = 'general' | 'theme' | 'appearance' | 'keymap' | 'about' | 'mock-server' | 'git-sync' | 'vault' | 'bin' | 'code-scan' | 'llm' | 'ai-features' | 'prompt-library' | 'ai-audit' | 'devtools' | 'power-features' | 'dk8s-general' | 'dk8s-cluster' | 'dk8s-logs' | 'dk8s-logs-downloads' | 'dk8s-logs-formats' | 'dk8s-logs-archive' | 'dk8s-fields' | 'dk8s-determinants' | 'dk8s-terminal' | 'dk8s-port-forward' | 'dk8s-commands' | 'dkgh-general' | 'dkgh';
type GeneralSubtab = 'general' | 'encoding' | 'proxy';
type PowerSubtab = 'cookies' | 'proxy' | 'certs' | 'monitor' | 'interceptor' | 'diff' | 'bulk' | 'load'
  | 'schema-diff' | 'openapi' | 'security' | 'webhook' | 'postman' | 'clustering'
  | 'orchestrate' | 'chaos' | 'contracts' | 'traffic';

type ActiveNavId = SettingsSection;

const SETTINGS_SECTION_META: Record<SettingsSection, { label: string; icon: React.ReactNode }> = {
  'general':         { label: 'General',        icon: <SettingsIcon size={14} /> },
  'theme':           { label: 'Theme',           icon: <SunIcon size={14} /> },
  'appearance':      { label: 'Appearance',      icon: <TextSizeIcon size={14} /> },
  'keymap':          { label: 'Keymap',          icon: <KeyboardIcon size={14} /> },
  'about':           { label: 'About',           icon: <InfoCircleIcon size={14} /> },
  'mock-server':     { label: 'Mock Server',     icon: <ServerIcon size={14} /> },
  'git-sync':        { label: 'Git Sync',        icon: <GitHubIcon size={14} /> },
  'vault':           { label: 'Vault',           icon: <LockIcon size={14} /> },
  'bin':             { label: 'Bin',              icon: <TrashIcon size={14} /> },
  'code-scan':       { label: 'Code Scan',      icon: <SearchIcon size={14} /> },
  'llm':             { label: 'LLM Provider',    icon: <CpuIcon size={14} /> },
  'ai-features':     { label: 'AI Features',     icon: <SparkleIcon size={14} /> },
  'prompt-library':  { label: 'Prompt Library',  icon: <AgentIcon size={14} /> },
  'ai-audit':        { label: 'AI Audit',        icon: <SparkleIcon size={14} /> },
  'devtools':        { label: 'Developer Tools', icon: <CodeBracketsIcon size={14} /> },
  'dk8s-general':    { label: 'General',         icon: <SettingsIcon size={14} /> },
  'dk8s-cluster':    { label: 'Cluster',         icon: <Dk8sIcon size={14} /> },
  'dk8s-logs':       { label: 'Logs',            icon: <LayersIcon size={14} /> },
  'dk8s-logs-downloads': { label: 'Downloads',   icon: <DownloadIcon size={14} /> },
  'dk8s-logs-formats': { label: 'Log Formats',     icon: <CodeBracketsIcon size={14} /> },
  'dk8s-logs-archive': { label: 'Archive',         icon: <FolderIcon size={14} /> },
  'dk8s-fields':     { label: 'Fields',          icon: <FilterIcon size={14} /> },
  'dk8s-determinants': { label: 'Determinants',  icon: <ChartBarIcon size={14} /> },
  'dk8s-terminal':   { label: 'Terminal',        icon: <TerminalIcon size={14} /> },
  'dk8s-port-forward': { label: 'Port forwarding', icon: <PortForwardIcon size={14} /> },
  'dk8s-commands':   { label: 'Commands',        icon: <CodeBracketsIcon size={14} /> },
  'dkgh-general':    { label: 'General',         icon: <SettingsIcon size={14} /> },
  'dkgh':            { label: 'GitHub CLI',      icon: <IssueOpenedIcon size={14} /> },
  'power-features':  { label: 'Power Features',  icon: <CodeBracketsIcon size={14} /> },
};

const SETTINGS_NAV_ITEMS: SideNavItem[] = [
  { id: 'g-general', label: 'General', isGroup: true, children: [
    { id: 'general', label: SETTINGS_SECTION_META.general.label, icon: SETTINGS_SECTION_META.general.icon },
    { id: 'theme', label: SETTINGS_SECTION_META.theme.label, icon: SETTINGS_SECTION_META.theme.icon },
    { id: 'appearance', label: SETTINGS_SECTION_META.appearance.label, icon: SETTINGS_SECTION_META.appearance.icon },
    { id: 'keymap', label: SETTINGS_SECTION_META.keymap.label, icon: SETTINGS_SECTION_META.keymap.icon },
    { id: 'about', label: SETTINGS_SECTION_META.about.label, icon: SETTINGS_SECTION_META.about.icon },
  ] },
  { id: 'g-server', label: 'Server', isGroup: true, children: [
    { id: 'mock-server', label: SETTINGS_SECTION_META['mock-server'].label, icon: SETTINGS_SECTION_META['mock-server'].icon },
    { id: 'git-sync', label: SETTINGS_SECTION_META['git-sync'].label, icon: SETTINGS_SECTION_META['git-sync'].icon },
    { id: 'vault', label: SETTINGS_SECTION_META.vault.label, icon: SETTINGS_SECTION_META.vault.icon },
    { id: 'bin', label: SETTINGS_SECTION_META.bin.label, icon: SETTINGS_SECTION_META.bin.icon },
  ] },
  { id: 'g-ai', label: 'AI', isGroup: true, children: [
    { id: 'llm', label: SETTINGS_SECTION_META.llm.label, icon: SETTINGS_SECTION_META.llm.icon },
    { id: 'ai-features', label: SETTINGS_SECTION_META['ai-features'].label, icon: SETTINGS_SECTION_META['ai-features'].icon },
    { id: 'prompt-library', label: SETTINGS_SECTION_META['prompt-library'].label, icon: SETTINGS_SECTION_META['prompt-library'].icon },
    { id: 'ai-audit', label: SETTINGS_SECTION_META['ai-audit'].label, icon: SETTINGS_SECTION_META['ai-audit'].icon },
  ] },
  /*
    Its own group, not an entry under Advanced.

    dk8s has two settings screens that have nothing in common — what it
    does to a cluster, and how a shell looks — and a single Advanced entry
    could only ever lead to one of them with the other buried behind a tab.
    A group puts both in the nav, where every other pair of screens in this
    panel already is.
  */
  { id: 'g-dk8s', label: 'DK8S', isGroup: true, children: [
    { id: 'dk8s-general', label: SETTINGS_SECTION_META['dk8s-general'].label, icon: SETTINGS_SECTION_META['dk8s-general'].icon },
    { id: 'dk8s-cluster', label: SETTINGS_SECTION_META['dk8s-cluster'].label, icon: SETTINGS_SECTION_META['dk8s-cluster'].icon },
    /* Logs is a branch: its pages — General, Downloads, Log Formats, Archive,
       Fields, Determinants — expand under it (LogsSettingsNav). */
    {
      id: 'dk8s-logs-branch', label: 'Logs', icon: SETTINGS_SECTION_META['dk8s-logs'].icon,
      children: LOG_SETTINGS_PAGES.map(p => ({ id: p.id, label: p.label, icon: p.icon })),
    },
    { id: 'dk8s-terminal', label: SETTINGS_SECTION_META['dk8s-terminal'].label, icon: SETTINGS_SECTION_META['dk8s-terminal'].icon },
    { id: 'dk8s-port-forward', label: SETTINGS_SECTION_META['dk8s-port-forward'].label, icon: SETTINGS_SECTION_META['dk8s-port-forward'].icon },
    { id: 'dk8s-commands', label: SETTINGS_SECTION_META['dk8s-commands'].label, icon: SETTINGS_SECTION_META['dk8s-commands'].icon },
  ] },
  { id: 'g-dkgh', label: 'DKGH', isGroup: true, children: [
    { id: 'dkgh-general', label: SETTINGS_SECTION_META['dkgh-general'].label, icon: SETTINGS_SECTION_META['dkgh-general'].icon },
    { id: 'dkgh', label: SETTINGS_SECTION_META['dkgh'].label, icon: SETTINGS_SECTION_META['dkgh'].icon },
  ] },
  { id: 'g-advanced', label: 'Advanced', isGroup: true, children: [
    { id: 'code-scan', label: SETTINGS_SECTION_META['code-scan'].label, icon: SETTINGS_SECTION_META['code-scan'].icon },
    { id: 'devtools', label: SETTINGS_SECTION_META.devtools.label, icon: SETTINGS_SECTION_META.devtools.icon },
    { id: 'power-features', label: SETTINGS_SECTION_META['power-features'].label, icon: SETTINGS_SECTION_META['power-features'].icon },
  ] },
];

const ALL_SECTION_IDS = new Set<string>([
  ...SETTINGS_NAV_ITEMS.flatMap(g => (g.children ?? []).map(c => c.id)),
  ...LOG_SETTINGS_IDS,
]);
/* A branch is not a page. */
ALL_SECTION_IDS.delete('dk8s-logs-branch');

export function SettingsPanel() {
  const [activeSection, setActiveSection] = usePersistedPref<ActiveNavId>(
    'settings.section', 'general', [...ALL_SECTION_IDS] as ActiveNavId[],
  );

  /* Where this section was left, so the control you came back for is where
     you left it rather than somewhere below the fold again. */
  const rememberScroll = useRememberedScroll(`settings.scroll.${activeSection}`);
  const [promptTarget, setPromptTarget] = useState<AiPromptTemplateKey | null>(null);

  /*
    A deep link wins over the remembered section, once.

    Settings reopens where you left it, which is right for the gear in the rail
    and wrong for the `i` beside it — that one is asking for About specifically.
    The request is consumed here so a later visit goes back to remembering.
  */
  const settingsTarget = useTabsStore(s => s.settingsTarget);
  useEffect(() => {
    if (!settingsTarget) return;
    if (ALL_SECTION_IDS.has(settingsTarget)) setActiveSection(settingsTarget as ActiveNavId);
    useTabsStore.getState().clearSettingsTarget();
  }, [settingsTarget, setActiveSection]);

  const handleNavigateToPrompt = (key: AiPromptTemplateKey) => {
    setPromptTarget(key);
    setActiveSection('prompt-library');
  };

  return (
    <div className="flex flex-1 h-full overflow-hidden">
      <SplitPanelView
        direction="horizontal"
        defaultSplit={22}
        minFirstPct={12}
        minSecondPct={40}
        accentColor="var(--color-settings)"
        first={
          // Grouped, searchable, badge-counted nav (same DUI SideNavView the
          // wiki itself uses) — fillContainer lets the split's drag handle
          // control width instead of SideNavView's own fixed-pixel sizing;
          // collapsible is off since dragging narrow already serves that role.
          <SideNavView
            items={SETTINGS_NAV_ITEMS}
            activeId={activeSection}
            /* A dui without branches draws Logs as a plain entry: it opens Logs → General. */
            onSelect={(id) => setActiveSection((id === 'dk8s-logs-branch' ? 'dk8s-logs' : id) as ActiveNavId)}
            defaultOpenIds={['g-general', 'g-server', 'g-ai', 'g-dk8s', 'g-dkgh', 'g-advanced']}
            fillContainer
            collapsible={false}
            accentColor="var(--color-settings)"
            searchable
            searchPlaceholder="Search settings..."
            // md, not sm: this is the primary way around a fourteen-section
            // page, and at sm the entries read as secondary chrome.
            size="md"
            className="border-r border-[var(--color-surface-border)]"
          />
        }
        second={
          /* Keyed by section, not by the panel: each page keeps its own
             place, so coming back to Logs does not land you where you left
             Theme. See `remembered-scroll` for why restoring is not one
             assignment. */
          <div className="h-full flex-1 overflow-y-auto" ref={rememberScroll}>
            {activeSection === 'general' ? (
              <GeneralSettings />
            ) : activeSection === 'keymap' ? (
              <KeymapSettings />
            ) : activeSection === 'mock-server' ? (
              <MockServerSettings />
            ) : activeSection === 'git-sync' ? (
              <GitSyncSettings />
            ) : activeSection === 'vault' ? (
              <VaultSettings />
            ) : activeSection === 'bin' ? (
              <BinSettings />
            ) : activeSection === 'code-scan' ? (
              <CodeScanSettings />
            ) : activeSection === 'llm' ? (
              <LlmProviderSettings />
            ) : activeSection === 'ai-features' ? (
              <AiFeatureSettings onNavigateToPrompt={handleNavigateToPrompt} />
            ) : activeSection === 'prompt-library' ? (
              <PromptLibraryPanel externalTarget={promptTarget} onTargetConsumed={() => setPromptTarget(null)} />
            ) : activeSection === 'ai-audit' ? (
              <AiAuditPanel />
            ) : activeSection === 'power-features' ? (
              <PowerFeaturesPanel />
            ) : activeSection === 'dk8s-general' ? (
              <Dk8sGeneralSettings />
            ) : activeSection === 'dkgh-general' ? (
              <DkghGeneralSettings />
            ) : activeSection === 'dk8s-commands' ? (
              <Dk8sCommandsSection />
            ) : activeSection === 'dk8s-cluster' ? (
              <Dk8sClusterSettings />
            ) : activeSection === 'dk8s-fields' ? (
              <FieldsSettings />
            ) : activeSection === 'dk8s-determinants' ? (
              <DeterminantsSettings />
            ) : activeSection === 'dk8s-logs-downloads' ? (
              <Dk8sLogSettings page="downloads" />
            ) : activeSection === 'dk8s-logs-formats' ? (
              <Dk8sLogSettings page="formats" />
            ) : activeSection === 'dk8s-logs-archive' ? (
              <Dk8sLogSettings page="archive" />
            ) : activeSection === 'dk8s-logs' ? (
              <Dk8sLogSettings page="general" />
            ) : activeSection === 'dk8s-terminal' ? (
              <TerminalSettings />
            ) : activeSection === 'dk8s-port-forward' ? (
              <PortForwardSettings />
            ) : activeSection === 'dkgh' ? (
              <DkghSettings />
            ) : activeSection === 'devtools' ? (
              <DevToolsSettingsPage />
            ) : activeSection === 'theme' ? (
              <ThemeSettings />
            ) : activeSection === 'appearance' ? (
              <AppearanceSettings />
            ) : activeSection === 'about' ? (
              <AboutPanel />
            ) : null}
          </div>
        }
      />
    </div>
  );
}

// ────────── General Settings with subtabs ──────────

function GeneralSettings() {
  const [subtab, setSubtab] = usePersistedPref<GeneralSubtab>('settings.general.subtab', 'general');

  return (
    <div className="flex flex-col h-full">
      {/* Subtab bar */}
      <div className="px-3 pt-2 pb-0 border-b border-[var(--color-surface-border)]">
        <TabView
          tabs={[
            { id: 'general', label: 'General' },
            { id: 'encoding', label: 'Encoding' },
            { id: 'proxy', label: 'Proxy' },
          ] as TabItem[]}
          activeTab={subtab}
          onChange={(t) => setSubtab(t as GeneralSubtab)}
          variant="underline"
          size="sm"
          accentColor="var(--color-settings)"
        />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-[24px] py-4">
        {subtab === 'general' ? <GeneralGeneralContent /> : subtab === 'encoding' ? <EncodingContent /> : <ProxyContent />}
      </div>
    </div>
  );
}

// ────────── General > General ──────────

function GeneralGeneralContent() {
  const dbPath = useDbStatusStore((s) => s.dbPath);
  const settings = useAppSettingsStore((s) => s.settings);
  const save = useAppSettingsStore((s) => s.save);

  return (
    <div className="flex flex-col gap-6">
      {/* Follow Redirects */}
      <SettingToggle
        title="Follow Redirects"
        description="Automatically follow HTTP 3xx redirects"
        value={settings.followRedirects}
        onChange={(v) => save({ followRedirects: v })}
      />

      {/* SSL Verification */}
      <SettingToggle
        title="SSL Certificate Verification"
        description="Verify SSL certificates when making requests"
        value={settings.sslVerification}
        onChange={(v) => save({ sslVerification: v })}
      />

      {/* Save Response in History */}
      <SettingToggle
        title="Save Response in History"
        description="Store response body and headers in history entries (increases DB size)"
        value={settings.saveResponseInHistory}
        onChange={(v) => save({ saveResponseInHistory: v })}
      />

      {/* Request Timeout */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Request Timeout</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-2">Maximum time to wait for a response (ms)</p>
        <TextInputView
          type="number"
          value={String(settings.timeout)}
          onChange={(e) => save({ timeout: parseInt(e.target.value) || 0 })}
          size="md"
          accentColor="var(--color-settings)"
          style={{ width: 120 }}
        />
      </div>

      {/* Maximum History Entries */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Maximum History Entries</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-2">Older entries are automatically deleted when this limit is exceeded</p>
        <TextInputView
          type="number"
          value={String(settings.maxHistoryEntries)}
          onChange={(e) => save({ maxHistoryEntries: Math.max(10, parseInt(e.target.value) || 2000) })}
          size="md"
          accentColor="var(--color-settings)"
          style={{ width: 120 }}
        />
      </div>

      {/* Maximum AI Chat Messages */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Maximum AI Chat Messages</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-2">Max messages retained in the Daakia AI conversation (oldest trimmed automatically)</p>
        <TextInputView
          type="number"
          value={String(settings.maxAiChatMessages)}
          onChange={(e) => save({ maxAiChatMessages: Math.max(10, parseInt(e.target.value) || 200) })}
          size="md"
          accentColor="var(--color-settings)"
          style={{ width: 120 }}
        />
      </div>

      {/* dk8s AI follow-up history */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">dk8s AI Conversation History</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-2">
          How many previous question/answer pairs a dk8s follow-up carries. Higher keeps
          more of the thread in view for the model; lower re-sends less on every turn,
          which matters because the evidence is already the large part of the request.
        </p>
        <TextInputView
          type="number"
          value={String(settings.dk8sAiHistoryTurns)}
          onChange={(e) => save({
            // Clamped rather than validated: 0 makes a follow-up a question
            // about nothing, and there is no useful reading of a negative one.
            dk8sAiHistoryTurns: Math.min(20, Math.max(1, parseInt(e.target.value) || 5)),
          })}
          size="md"
          accentColor="var(--color-settings)"
          style={{ width: 120 }}
        />
      </div>

      {/* Database Location (read-only) */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Database Location</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-2">Where Daakia's SQLite database (history, collections, environments, AI data) is stored on disk</p>
        <div className="flex items-center gap-1.5">
          <TextInputView
            value={dbPath || 'Loading…'}
            readOnly
            size="md"
            accentColor="var(--color-settings)"
            style={{ flex: 1, fontFamily: 'var(--vscode-editor-font-family, monospace)', fontSize: 11 }}
          />
          {dbPath && <CopyButtonView text={dbPath} title="Copy path" />}
        </div>
      </div>
    </div>
  );
}

// ────────── General > Encoding ──────────

function EncodingContent() {
  const encoding = useAppSettingsStore((s) => s.settings.encoding);
  const save = useAppSettingsStore((s) => s.save);

  const handleChange = (value: 'enable' | 'disable' | 'auto') => {
    save({ encoding: value });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Query Parameters Encoding */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Query Parameters Encoding</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-3">Configure encoding for query parameters in requests</p>
        {/* The radio circle, its fill, the hover tint and the hidden native
            input were written out by hand here and again for proxy mode below.
            RadioGroupView is that pair, once. */}
        <RadioGroupView
          value={encoding}
          onChange={v => handleChange(v as typeof encoding)}
          accentColor="var(--color-settings)"
          options={[
            { value: 'enable', label: 'Enable' },
            { value: 'disable', label: 'Disable' },
            { value: 'auto', label: 'Auto' },
          ]}
        />
      </div>
    </div>
  );
}

// ────────── General > Proxy ──────────

type ProxyMode = 'none' | 'system' | 'manual';

function ProxyContent() {
  // Seeded from the shared settings store (already loaded at app boot — see
  // app-settings-store.ts), never a hardcoded default, so there's nothing to flicker to.
  const storedProxy = useAppSettingsStore.getState().settings.proxy;
  const saveSettings = useAppSettingsStore((s) => s.save);

  const [mode, setMode] = useState<ProxyMode>(storedProxy.mode);
  const [host, setHost] = useState(storedProxy.host ?? '');
  const [port, setPort] = useState(String(storedProxy.port ?? 8080));
  const [username, setUsername] = useState(storedProxy.username ?? '');
  const [password, setPassword] = useState(storedProxy.password ?? '');
  const [bypass, setBypass] = useState((storedProxy.bypass ?? []).join(', '));

  const save = (patch?: Partial<{ mode: ProxyMode; host: string; port: string; username: string; password: string; bypass: string }>) => {
    const m = patch?.mode ?? mode;
    const h = patch?.host ?? host;
    const p = patch?.port ?? port;
    const u = patch?.username ?? username;
    const pw = patch?.password ?? password;
    const b = patch?.bypass ?? bypass;
    const proxySettings = {
      mode: m,
      host: h,
      port: parseInt(p) || 8080,
      username: u,
      password: pw,
      bypass: b.split(',').map(s => s.trim()).filter(Boolean),
    };
    saveSettings({ proxy: proxySettings });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Proxy Mode */}
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Proxy Configuration</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-3">Route requests through a proxy server</p>
        {/* `description` is a RadioOption field, so the sub-line under each
            mode comes with the component rather than a div beside it. */}
        <RadioGroupView
          value={mode}
          onChange={v => { const next = v as typeof mode; setMode(next); save({ mode: next }); }}
          accentColor="var(--color-settings)"
          options={[
            { value: 'none', label: 'No Proxy', description: 'Connect directly to the server' },
            { value: 'system', label: 'System Proxy', description: 'Use system proxy settings (HTTP_PROXY / HTTPS_PROXY env vars)' },
            { value: 'manual', label: 'Manual Proxy', description: 'Configure proxy host, port, and authentication' },
          ]}
        />
      </div>

      {/* Manual Proxy Fields */}
      {mode === 'manual' && (
        <div className="flex flex-col gap-4 pl-1 border-l-2 border-[rgba(42,157,143,0.3)] ml-2 -mt-2">
          <div className="pl-3">
            <div className="flex gap-2">
              <div className="flex-1">
                <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Proxy Host</p>
                <TextInputView
                  placeholder="proxy.company.com"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  onBlur={() => save()}
                  size="md"
                  accentColor="var(--color-settings)"
                  style={{ width: '100%' }}
                />
              </div>
              <div style={{ width: 80 }}>
                <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Port</p>
                <TextInputView
                  type="number"
                  placeholder="8080"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  onBlur={() => save()}
                  size="md"
                  accentColor="var(--color-settings)"
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </div>

          <div className="pl-3">
            <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Authentication (optional)</p>
            <div className="flex gap-2">
              <TextInputView
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onBlur={() => save()}
                size="md"
                accentColor="var(--color-settings)"
                style={{ flex: 1 }}
              />
              <TextInputView
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => save()}
                size="md"
                accentColor="var(--color-settings)"
                style={{ flex: 1 }}
              />
            </div>
          </div>

          <div className="pl-3">
            <p className="text-[11px] text-[var(--color-text-muted)] mb-1">Bypass List</p>
            <TextInputView
              placeholder="localhost, 127.0.0.1, *.internal.com"
              value={bypass}
              onChange={(e) => setBypass(e.target.value)}
              onBlur={() => save()}
              size="md"
              accentColor="var(--color-settings)"
              style={{ width: '100%' }}
            />
            <p className="text-[10px] text-[var(--color-text-muted)] mt-1">Comma-separated hosts/patterns that bypass the proxy. Use * for wildcard.</p>
          </div>
        </div>
      )}
    </div>
  );
}

// ────────── Shared Components ──────────

function SettingToggle({ title, description, value, onChange }: { title: string; description: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-4 max-w-[500px]">
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">{title}</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">{description}</p>
      </div>
      <ToggleSwitchView
        checked={value}
        onChange={onChange}
        accentColor="var(--color-settings)"
        size="sm"
      />
    </div>
  );
}

// ────────── Mock Server Settings ──────────

function MockServerSettings() {
  const fixedPort = useFixedPortEnabled();
  const [portMin, setPortMin] = useState(8000);
  const [portMax, setPortMax] = useState(9000);
  const mockIconGlow = useMockStore(s => s.mockIconGlow);
  const setMockIconGlow = useMockStore(s => s.setMockIconGlow);
  const [saved, setSaved] = useState(false);

  // Listen for port range updates from extension
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data;
      if (msg.type === 'mockServersInit' && msg.portRange) {
        setPortMin(msg.portRange.min);
        setPortMax(msg.portRange.max);
      }
      if (msg.type === 'mockServer:portRangeUpdated') {
        setPortMin(msg.min);
        setPortMax(msg.max);
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const handleSave = () => {
    const min = Math.max(1024, Math.min(portMin, 65535));
    const max = Math.max(min + 1, Math.min(portMax, 65535));
    postMsg({ type: 'mockServer:setPortRange', min, max });
  };

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-[var(--color-surface-border)] pt-3">
        <div className="flex items-center gap-0 px-[24px]">
          <span className="px-3 py-2 text-[12px] border-b-2 border-[var(--color-settings)] text-[var(--color-settings)] font-medium">
            Configuration
          </span>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-[24px] py-4">
        <div className="flex flex-col gap-6">
          {/* Port Range */}
          <div>
            <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Port Range</p>
            <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5 mb-3">
              Mock servers will be assigned ports within this range. The extension auto-finds a free port.
              {fixedPort && ' A server you have given a port of its own uses that instead, wherever it falls.'}
            </p>
            <div className="flex items-center gap-2">
              <TextInputView
                type="number"
                value={String(portMin)}
                onChange={(e) => setPortMin(parseInt(e.target.value) || 8000)}
                size="md"
                accentColor="var(--color-settings)"
                style={{ width: 100 }}
              />
              <span className="text-[12px] text-[var(--color-text-muted)]">to</span>
              <TextInputView
                type="number"
                value={String(portMax)}
                onChange={(e) => setPortMax(parseInt(e.target.value) || 9000)}
                size="md"
                accentColor="var(--color-settings)"
                style={{ width: 100 }}
              />
              <ButtonView
                size="md"
                variant="primary"
                accentColor="var(--color-settings)"
                onClick={handleSave}
              >
                Save
              </ButtonView>
              {saved && <span className="text-[11px] text-[var(--color-success)]">Saved!</span>}
            </div>
          </div>

          {/*
            Choosing the port yourself.

            Off by default and staying that way: the auto-found port is right
            for almost everybody and never collides. This is for the case where
            something else already decides the port — a client with a hard-coded
            base URL, a compose file that maps 8080 — and for that case nothing
            else will do.
          */}
          <SettingToggle
            title="Let me choose the port"
            description="Adds a port box when you create a mock server and when you open one. Leave it off and a free port is found for you."
            value={fixedPort}
            onChange={setFixedPortEnabled}
          />

          {/* Mock Server Icon Glow */}
          <SettingToggle
            title="Mock Server Icon Glow"
            description="Show breathing/pulsing animation on the Mock Server sidebar icon when a server is running"
            value={mockIconGlow}
            onChange={(v) => setMockIconGlow(v)}
          />

          {/* Storage info */}
          <div>
            <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Storage</p>
            <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
              Mock server configurations are stored in <code className="text-[10px] bg-[color-mix(in_srgb,var(--color-text-primary)_6%,transparent)] px-1 py-0.5 rounded">~/.salilvnair/daakia-vsce/mock-servers.json</code>
            </p>
          </div>

          {/* Info */}
          <div className="p-3 rounded-md bg-[color-mix(in_srgb,var(--color-warning)_6%,transparent)] border border-[color-mix(in_srgb,var(--color-warning)_15%,transparent)]">
            <p className="text-[12px] text-[var(--color-warning)] font-medium mb-1">How it works</p>
            <ul className="text-[11px] text-[var(--color-text-muted)] space-y-1">
              <li>• Mock servers run as real HTTP servers in the extension host</li>
              <li>• Routes are hot-reloaded — changes apply instantly to running servers</li>
              <li>• Servers are automatically stopped when the extension deactivates</li>
              <li>• Path parameters are supported via <code className="text-[10px] bg-[color-mix(in_srgb,var(--color-text-primary)_6%,transparent)] px-1 rounded">:param</code> syntax</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

// ────────── Power Features Panel ──────────

/*
  Icons, not emoji.

  These eight cards carried emoji — glyphs that render as a different picture
  on every platform, sit at a different baseline from every other icon in the
  app, and cannot take the theme's colour. Every other row
  and card here draws from the icon set; these do too now.
*/
/**
 * A card per tool.
 *
 * `group` splits the grid in two. The AI half was a strip of chips on the
 * Daakia Assistant, which is the wrong shelf: most of these have nothing to do
 * with the conversation underneath them, and twelve chips in a row is where a
 * feature goes to be un-findable. Each still opens the same modal, and the
 * strip keeps its copy — two doors to one room is not duplication when the
 * room is hard to find.
 *
 * `flag` gates the AI ones on the same feature switch the strip reads, so a
 * tool turned off in AI Features does not appear here either.
 */
const POWER_SUBTABS: { id: PowerSubtab; label: string; description: string; icon: React.ReactNode; group?: 'ai'; flag?: AiFeatureKey }[] = [
  { id: 'cookies',     label: 'Cookie Manager',      description: 'View, edit, and delete cookies across all domains',   icon: <CookieIcon size={15} /> },
  { id: 'proxy',       label: 'Proxy Settings',      description: 'Configure HTTP/HTTPS/SOCKS proxy for all requests',   icon: <NetworkIcon size={15} /> },
  { id: 'certs',       label: 'Client Certificates', description: 'mTLS client certificate configuration per domain',    icon: <ShieldIcon size={15} /> },
  { id: 'monitor',     label: 'API Monitor',         description: 'Schedule periodic health checks with VS Code alerts', icon: <UptimeIcon size={15} /> },
  { id: 'interceptor', label: 'Request Interceptor', description: 'Capture browser traffic via built-in proxy',          icon: <FilterIcon size={15} /> },
  { id: 'diff',        label: 'Response Diff',       description: 'Compare two responses side-by-side with highlighting', icon: <LayersIcon size={15} /> },
  { id: 'bulk',        label: 'Bulk URL Tester',     description: 'Test multiple URLs at once, get summary table',       icon: <BulkEditIcon size={15} /> },
  { id: 'load',        label: 'Load Tester',         description: 'Concurrent load testing with p50/p95/p99 metrics',    icon: <GaugeIcon size={15} /> },

  // ── AI tools ──────────────────────────────────────────────────────────────
  { id: 'schema-diff', group: 'ai', flag: 'schemaDiff',
    label: 'Schema Diff \u2726',        description: 'Compare two database schemas; anomalies, DDL diff and migration SQL', icon: <LayersIcon size={15} /> },
  { id: 'openapi',     group: 'ai', flag: 'openApiGenerator',
    label: 'OpenAPI Generator \u2726',  description: 'Generate an OpenAPI 3.1 spec from a collection',                     icon: <DocumentIcon size={15} /> },
  { id: 'security',    group: 'ai', flag: 'securityAudit',
    label: 'Security Audit \u2726',     description: 'Scan every open tab for auth gaps, secrets and PII',                 icon: <ShieldIcon size={15} /> },
  { id: 'webhook',     group: 'ai', flag: 'webhookDebugger',
    label: 'Webhook Debugger \u2726',   description: 'Explain a webhook payload and verify its HMAC signature',            icon: <ConnectIcon size={15} /> },
  { id: 'postman',     group: 'ai', flag: 'postmanTranslator',
    label: 'Anything → Daakia ✦',  description: 'Translate Postman, Bruno, Insomnia, Thunder Client, HTTPie or cURL into dk.*', icon: <ClipboardCompareIcon size={15} /> },
  { id: 'clustering',  group: 'ai', flag: 'requestClustering',
    label: 'Request Clustering \u2726', description: 'Group loose requests into collections automatically',                icon: <FolderIcon size={15} /> },
  { id: 'orchestrate', group: 'ai', flag: 'crossProtocolOrchestrator',
    label: 'Cross-Protocol Flow \u2726', description: 'Plan a flow that spans REST, GraphQL, gRPC and realtime',           icon: <NetworkIcon size={15} /> },
  { id: 'chaos',       group: 'ai', flag: 'chaosEngineeringPlanner',
    label: 'Chaos Planner \u2726',      description: 'Design failure experiments against your mock server',                icon: <BugIcon size={15} /> },
  { id: 'contracts',   group: 'ai', flag: 'contractNegotiator',
    label: 'Contract Negotiator \u2726', description: 'Reconcile a producer and consumer contract',                        icon: <ClipboardCompareIcon size={15} /> },
  { id: 'traffic',     group: 'ai', flag: 'liveTrafficMirror',
    label: 'Live Traffic Mirror \u2726', description: 'Replay captured traffic against another environment',               icon: <FilterIcon size={15} /> },
];

function PowerFeaturesPanel() {
  const [subtab, setSubtab] = usePersistedPref<PowerSubtab>('settings.power.subtab', 'cookies');
  // Which tool is *selected* persists above; whether its window is open does
  // not. These are all modals, and launching Daakia into a dialog you opened
  // days ago would be a worse greeting than the one it replaces.
  const [showCookies, setShowCookies] = useState(false);
  const [showProxy, setShowProxy] = useState(false);
  const [showCerts, setShowCerts] = useState(false);
  const [showMonitor, setShowMonitor] = useState(false);
  const [showInterceptor, setShowInterceptor] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  const [showLoad, setShowLoad] = useState(false);
  /* One slot for the AI tools rather than ten booleans: only one modal is ever
     open, and ten flags that must all be false is ten chances to leak one. */
  const [aiTool, setAiTool] = useState<PowerSubtab | null>(null);
  const isEnabled = useAiFeaturesStore(s => s.isEnabled);

  const openTool = (id: PowerSubtab) => {
    setSubtab(id);
    if (id === 'cookies') setShowCookies(true);
    else if (id === 'proxy') setShowProxy(true);
    else if (id === 'certs') setShowCerts(true);
    else if (id === 'monitor') setShowMonitor(true);
    else if (id === 'interceptor') setShowInterceptor(true);
    else if (id === 'diff') setShowDiff(true);
    else if (id === 'bulk') setShowBulk(true);
    else if (id === 'load') setShowLoad(true);
    else setAiTool(id);
  };

  const closeAi = () => setAiTool(null);
  const tools = POWER_SUBTABS.filter(t => !t.flag || isEnabled(t.flag));

  return (
    <div className="p-[24px] flex flex-col gap-3">
      <div>
        <p className="text-[14px] font-semibold text-[var(--color-text-primary)]">Power Features</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">Advanced tools — click any card to open</p>
      </div>
      {/* Two groups, one card design. The AI half is tinted with the AI
          protocol colour rather than the settings accent, so which kind of tool
          you are looking at reads before the label does. */}
      {([
        { key: 'core', heading: null, tint: 'var(--color-settings)' },
        { key: 'ai', heading: 'AI tools', tint: 'var(--color-protocol-ai)' },
      ] as const).map(section => {
        const items = tools.filter(t => (section.key === 'ai' ? t.group === 'ai' : !t.group));
        if (items.length === 0) return null;
        return (
          <div key={section.key} className="flex flex-col gap-2.5">
            {section.heading && (
              <div className="flex items-center gap-2 mt-1">
                <SparkleIcon size={13} style={{ color: section.tint }} />
                <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: section.tint }}>
                  {section.heading}
                </p>
                <span className="flex-1 h-px" style={{ background: 'var(--color-surface-border)' }} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              {items.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openTool(t.id)}
                  className="text-left p-3.5 rounded-xl border cursor-pointer transition-all hover:brightness-105 flex flex-col gap-1.5 min-h-[80px]"
                  style={{
                    borderColor: 'var(--color-surface-border)',
                    backgroundColor: 'var(--color-surface)',
                    ['--hover-tint' as string]: section.tint,
                  }}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = section.tint; }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--color-surface-border)'; }}
                >
                  <div className="flex items-center gap-2">
                    <span className="flex items-center leading-none" style={{ color: section.tint }}>{t.icon}</span>
                    <p className="text-[12px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>{t.label}</p>
                  </div>
                  <p className="text-[10.5px] leading-snug" style={{ color: 'var(--color-text-muted)' }}>{t.description}</p>
                </button>
              ))}
            </div>
          </div>
        );
      })}

      {/* Modals */}
      {showCookies && <CookieManager onClose={() => setShowCookies(false)} />}
      {showProxy && <ProxySettings onClose={() => setShowProxy(false)} />}
      {showCerts && <ClientCertificates onClose={() => setShowCerts(false)} />}
      {showMonitor && <ApiMonitor onClose={() => setShowMonitor(false)} />}
      {showInterceptor && <RequestInterceptorPanel onClose={() => setShowInterceptor(false)} />}
      {showDiff && <ResponseDiffModal onClose={() => setShowDiff(false)} />}
      {showBulk && <BulkUrlTester onClose={() => setShowBulk(false)} />}
      {showLoad && <LoadTester onClose={() => setShowLoad(false)} />}

      {/* The same modals the Daakia Assistant strip opens. */}
      {aiTool === 'schema-diff' && <AiSchemaDiffModal onClose={closeAi} />}
      {aiTool === 'openapi' && <AiOpenApiGeneratorModal onClose={closeAi} />}
      {aiTool === 'security' && <AiSecurityAuditModal onClose={closeAi} />}
      {aiTool === 'webhook' && <AiWebhookDebuggerModal onClose={closeAi} />}
      {aiTool === 'postman' && <AiScriptTranslatorModal onClose={closeAi} />}
      {aiTool === 'clustering' && <AiRequestClusteringModal onClose={closeAi} />}
      {aiTool === 'orchestrate' && <AiCrossProtocolOrchestratorModal onClose={closeAi} />}
      {aiTool === 'chaos' && <AiChaosEngineeringModal onClose={closeAi} />}
      {aiTool === 'contracts' && <AiContractNegotiatorModal onClose={closeAi} />}
      {aiTool === 'traffic' && <AiLiveTrafficMirrorModal onClose={closeAi} />}
    </div>
  );
}

// ────────── Developer Tools Settings Page ──────────

type DevToolsSubtab = 'memory' | 'audit' | 'db' | 'snapshot' | 'audit-config';

const DEVTOOLS_TABS: { id: DevToolsSubtab; label: string }[] = [
  { id: 'memory',       label: 'Memory Footprint' },
  { id: 'audit',        label: 'Audit Log' },
  { id: 'audit-config', label: 'Audit Config' },
  { id: 'db',           label: 'DB Explorer' },
  { id: 'snapshot',     label: 'Debug Snapshot' },
];

function DevToolsSettingsPage() {
  const [active, setActive] = usePersistedPref<DevToolsSubtab>('settings.devtools.subtab', 'memory');
  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Sub-tab bar */}
      <div className="px-[24px] pt-2 pb-0 border-b border-[var(--color-surface-border)] shrink-0">
        <TabView
          tabs={DEVTOOLS_TABS as TabItem[]}
          activeTab={active}
          onChange={(t) => setActive(t as DevToolsSubtab)}
          variant="underline"
          size="sm"
          accentColor="var(--color-settings)"
        />
      </div>
      {/* Content */}
      {/* The same 24px each side as every other Settings page. */}
      <div className="flex-1 min-h-0 overflow-hidden px-[24px] pt-2">
        {active === 'memory' && <PerformanceTab inset />}
        {active === 'audit' && <AuditLogTab />}
        {active === 'audit-config' && <AuditConfigTab />}
        {active === 'db' && <DbExplorerTab />}
        {active === 'snapshot' && <DebugSnapshotTab />}
      </div>
    </div>
  );
}

// ────────── Theme Settings ──────────

type ThemeChoice = 'dark' | 'light' | 'system';

/** Resolve the effective dark/light from the OS media query */
function resolveSystemTheme(): 'dark' | 'light' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Apply a resolved dark/light to the DOM (does NOT touch localStorage choice).
 *
 * The palette is repainted alongside it: dark/light and which palette are two
 * separate questions, and a theme only carries the half you are in. Leaving
 * the paint alone here is how you end up wearing a palette's dark seeds on a
 * light `data-theme`.
 */
function applyThemeToDOM(resolved: 'dark' | 'light') {
  document.documentElement.setAttribute('data-theme', resolved);
  document.body.setAttribute('data-theme', resolved);
  useAppThemeStore.getState().repaint(resolved);
}

function ThemeSettings() {
  const [choice, setChoice] = useState<ThemeChoice>(() => {
    return (localStorage.getItem('daakia-theme') as ThemeChoice) || 'dark';
  });

  // When the component mounts, wire up a media-query listener if we're in system mode
  useEffect(() => {
    if (choice !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => applyThemeToDOM(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [choice]);

  const selectTheme = (t: ThemeChoice) => {
    setChoice(t);
    localStorage.setItem('daakia-theme', t);
    if (t === 'system') {
      const resolved = resolveSystemTheme();
      applyThemeToDOM(resolved);
      postMsg({ type: 'saveSettings', key: 'theme', value: t });
    } else {
      applyThemeToDOM(t);
      postMsg({ type: 'saveSettings', key: 'theme', value: t });
    }
  };

  const THEMES: { key: ThemeChoice; label: string; desc: string }[] = [
    { key: 'dark',   label: 'Dark',   desc: 'Always dark' },
    { key: 'light',  label: 'Light',  desc: 'Always light' },
    { key: 'system', label: 'System', desc: 'Follows OS preference' },
  ];

  return (
    <div className="p-[24px] flex flex-col gap-6">
      <div>
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>Theme</h3>
        <p className="text-[11px] mt-1" style={{ color: 'var(--color-text-muted)' }}>Dark, light, or whatever the system is. Fonts and sizes are under Appearance.</p>
      </div>

      <div className="flex gap-3 flex-wrap">
        {THEMES.map(({ key: t, label }) => (
          <button
            key={t}
            type="button"
            onClick={() => selectTheme(t)}
            className="flex flex-col items-center gap-2 p-4 rounded-xl border-2 cursor-pointer transition-all w-[130px]"
            style={{
              borderColor: choice === t ? 'var(--color-primary)' : 'var(--color-surface-border)',
              backgroundColor: choice === t
                ? 'color-mix(in srgb, var(--color-primary) 8%, transparent)'
                : 'var(--color-surface)',
            }}
          >
            {/* Preview swatch */}
            {t === 'system' ? (
              <div className="w-full h-[72px] rounded-lg overflow-hidden border border-[#888] flex">
                <div className="w-1/2 h-full bg-[#1e1e1e]">
                  <div className="h-[20px] bg-[#252526]" />
                  <div className="flex gap-1 p-1.5">
                    <div className="h-1.5 w-5 rounded bg-[#3c3c3c]" />
                    <div className="h-1.5 w-7 rounded bg-[#4b4b4b]" />
                  </div>
                </div>
                <div className="w-1/2 h-full bg-white">
                  <div className="h-[20px] bg-[#f3f4f6]" />
                  <div className="flex gap-1 p-1.5">
                    <div className="h-1.5 w-5 rounded bg-[#e5e7eb]" />
                    <div className="h-1.5 w-7 rounded bg-[#d1d5db]" />
                  </div>
                </div>
              </div>
            ) : (
              <div className={`w-full h-[72px] rounded-lg overflow-hidden border ${t === 'dark' ? 'bg-[#1e1e1e] border-[#414141]' : 'bg-white border-[#e5e7eb]'}`}>
                <div className={`h-[20px] ${t === 'dark' ? 'bg-[#252526]' : 'bg-[#f3f4f6]'}`} />
                <div className="flex gap-1.5 p-2">
                  <div className={`h-2 w-8 rounded ${t === 'dark' ? 'bg-[#3c3c3c]' : 'bg-[#e5e7eb]'}`} />
                  <div className={`h-2 w-12 rounded ${t === 'dark' ? 'bg-[#4b4b4b]' : 'bg-[#d1d5db]'}`} />
                </div>
                <div className="px-2 flex flex-col gap-1">
                  <div className={`h-1.5 w-full rounded ${t === 'dark' ? 'bg-[#333]' : 'bg-[#f3f4f6]'}`} />
                  <div className={`h-1.5 w-3/4 rounded ${t === 'dark' ? 'bg-[#2d2d2d]' : 'bg-[#e5e7eb]'}`} />
                </div>
              </div>
            )}
            <span className="text-[12px] font-medium" style={{ color: 'var(--color-text-primary)' }}>{label}</span>
            {choice === t && (
              <span className="text-[10px] font-medium" style={{ color: 'var(--color-primary)' }}>Active</span>
            )}
          </button>
        ))}
      </div>

      <div className="h-px" style={{ background: 'var(--color-surface-border)' }} />

      <PaletteSettings mode={choice === 'system' ? resolveSystemTheme() : choice} />
    </div>
  );
}
