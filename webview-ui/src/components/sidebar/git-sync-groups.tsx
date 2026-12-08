/**
 * The groups Git Sync can carry, as the settings screen describes them: what
 * each one takes, and what it leaves on this machine. Kept beside the screens
 * that use it so the words and the switches cannot drift apart.
 *
 * Every claim here is one the host keeps (services/git-sync.ts and
 * sync-extras.ts). Collections say plainly that saved auth travels as saved —
 * they are written as they are, and the lock is the answer to that.
 */
import type { ReactNode } from 'react';
import { HistoryClockIcon, ClipboardCheckIcon, MessageIcon } from '@salilvnair/dui';
import {
  LayersIcon, ServerIcon, ShieldIcon, SparkleIcon, PaletteIcon, ScratchpadIcon, KeyboardIcon,
  LayoutGridIcon, Dk8sIcon, IssueOpenedIcon,
} from '../../icons';

export type SyncGroupId =
  | 'history' | 'collections' | 'mockServers' | 'environments' | 'aiConfig' | 'themes'
  | 'scratchpads' | 'settings' | 'workspaces' | 'dk8sKit' | 'dkghBoards' | 'auditChoices' | 'aiChats';

export interface SyncGroupInfo {
  id: SyncGroupId;
  label: string;
  /** The settings key that switches it. */
  key: `sync${string}`;
  color: string;
  icon: (size: number) => ReactNode;
  carries: string;
  leaves: string;
  /** Values taken out field by field before it leaves. */
  redacted?: boolean;
  /** Free text, scanned; anything that looks like a credential is held back. */
  checked?: boolean;
}

export const SYNC_GROUP_INFO: SyncGroupInfo[] = [
  { id: 'history', label: 'History', key: 'syncHistory', color: 'var(--color-method-patch)', icon: s => <HistoryClockIcon size={s} />,
    carries: 'Every request you sent, with its response', leaves: 'Authorization, cookies, auth-tab values and secret variables are taken out', redacted: true },
  { id: 'collections', label: 'Collections', key: 'syncCollections', color: 'var(--color-method-put)', icon: s => <LayersIcon size={s} />,
    carries: 'Folders, requests, scripts and tests, and pod scripts', leaves: 'Saved auth goes as saved. Lock your private folder to keep it unreadable in the repo' },
  { id: 'mockServers', label: 'Mock servers', key: 'syncMockServers', color: 'var(--color-mock-server)', icon: s => <ServerIcon size={s} />,
    carries: 'Routes, responses and the state machine', leaves: 'The request log stays on this machine' },
  { id: 'environments', label: 'Environments', key: 'syncEnvironments', color: 'var(--color-success)', icon: s => <ShieldIcon size={s} />,
    carries: 'Every environment and its variables', leaves: 'Secret values are taken out and names kept, so you can see what to fill in', redacted: true },
  { id: 'aiConfig', label: 'AI config', key: 'syncAiConfig', color: 'var(--color-protocol-ai)', icon: s => <SparkleIcon size={s} />,
    carries: 'Prompt library, feature switches, provider choice', leaves: 'Keys stay in the OS keychain' },
  { id: 'themes', label: 'Themes', key: 'syncThemes', color: 'var(--color-warning)', icon: s => <PaletteIcon size={s} />,
    carries: 'The ones you made or imported', leaves: 'Built-in themes are not copied' },

  { id: 'scratchpads', label: 'Scratchpads', key: 'syncScratchpads', color: 'var(--color-scratchpad)', icon: s => <ScratchpadIcon size={s} />, checked: true,
    carries: 'Every scratchpad and its folders', leaves: 'Checked for tokens and keys before each sync; one that has one is held back and named' },
  { id: 'settings', label: 'Settings and keymap', key: 'syncSettings', color: 'var(--color-primary)', icon: s => <KeyboardIcon size={s} />,
    carries: 'Rebound shortcuts, timeouts, redirects, encoding, Wrap, presentation size and the other switches', leaves: 'The proxy and its password stay here' },
  { id: 'workspaces', label: 'Workspaces and tab groups', key: 'syncWorkspaces', color: 'var(--color-workspace)', icon: s => <LayoutGridIcon size={s} />, redacted: true,
    carries: 'Your open tabs, their groups, colours and pins', leaves: 'Responses are not copied and credentials in tabs are taken out. Tabs come in only where none are open' },
  { id: 'dk8sKit', label: 'Dk8s kit', key: 'syncDk8sKit', color: 'var(--color-dk8s)', icon: s => <Dk8sIcon size={s} />, checked: true,
    carries: 'Favourites, marked apps, loggers and patterns, forward sets, saved connectivity tests, log fields and view settings', leaves: 'Project folders and local ports stay; nothing read from a cluster is copied' },
  { id: 'dkghBoards', label: 'DkGH boards', key: 'syncDkghBoards', color: 'var(--color-dkgh)', icon: s => <IssueOpenedIcon size={s} />,
    carries: 'Board layout, grouping, filters and saved views', leaves: 'Issues and your drafts are not copied, only how you look at them' },
  { id: 'auditChoices', label: 'Audit choices', key: 'syncAuditChoices', color: 'var(--color-text-secondary)', icon: s => <ClipboardCheckIcon size={s} />,
    carries: 'Which events the audit records', leaves: 'The audit log itself stays here' },
  { id: 'aiChats', label: 'AI chats', key: 'syncAiChats', color: 'var(--color-method-options)', icon: s => <MessageIcon size={s} />, checked: true,
    carries: 'Daakia AI conversations, to read on another machine', leaves: 'Off unless you turn it on. Checked for tokens like scratchpads' },
];

export const GROUP_BY_ID = Object.fromEntries(SYNC_GROUP_INFO.map(g => [g.id, g])) as Record<SyncGroupId, SyncGroupInfo>;

/** What never leaves, whatever is switched on. */
export const NEVER_SYNCED: { name: string; why: string }[] = [
  { name: 'Cookies', why: 'They are live sessions; a copy in git is a login anyone with the repo can use.' },
  { name: 'AI provider keys', why: 'Kept in the OS keychain, where git cannot reach them.' },
  { name: 'The vault passphrase', why: 'It unlocks everything else; it never leaves this machine.' },
  { name: 'Proxy settings', why: 'They belong to the network this machine is on, password and all.' },
  { name: 'Mock request log', why: 'It holds the traffic your mocks served, payloads and all.' },
  { name: 'Trusted hosts', why: 'Skipping a certificate check is a choice for this machine, not for every machine you sync to.' },
  { name: 'Script console and the Bin', why: 'Scratch output and things you deleted; nothing to bring back.' },
];

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function whenText(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}
