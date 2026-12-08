/**
 * The workspace tab.
 *
 * What is in this workspace, what you can do next, and the collections
 * themselves — plus the documentation panel down the right, which is the only
 * thing on the screen that tells a newcomer what the project actually is.
 *
 * The counts come from the host rather than being derived from the sidebar: the
 * host is the side that knows what the database contains, and a number computed
 * from a half-loaded view is wrong in a way nobody would think to question.
 */
import { useEffect, useRef, useState } from 'react';
import { ImportModal } from './ImportModal';
import { ImportSharedModal } from './ImportSharedModal';
import { ShareWorkspaceModal } from './ShareWorkspaceModal';
import { remoteColor } from './remote-look';
import { useWorkspaceStore, isReadOnly, useWorkspaceEditable, sharedGroups, type Workspace, type SharingTeammate, type ShareRemote } from '../../store/workspace-store';
import { READ_ONLY_REASON } from '../../services/workspace/editable';
import { useTabsStore } from '../../store/tabs-store';
import { SplitPanelView, AlertDialogView, ContextMenuView } from '@salilvnair/dui';
import { NewItemModal } from '../shared/modals/NewItemModal';
import { useUiStateStore } from '../../store/ui-state-store';
import { postMsg } from '../../vscode';
import {
  LayoutGridIcon, ChevronDownIcon, CheckIcon, PlusIcon, FolderIcon, FolderOpenIcon,
  DownloadIcon, GlobeIcon, SettingsIcon, PencilIcon, TrashIcon, CloseIcon,
  UploadIcon, DocumentIcon, CollectionsFolderIcon, ClockIcon,
  FolderImportIcon, FolderExportIcon, UsersIcon, LockIcon, ChevronRightIcon,
} from '../../icons';
import { WorkspaceDocs } from './WorkspaceDocs';
import {
  WorkspaceCollections, WorkspaceEnvironments, WorkspaceHistory,
} from './ProtocolSections';
import './workspace.css';

type SubTab = 'overview' | 'collections' | 'environments' | 'history';

/* The count beside a tab is the same number the Overview shows, from the same
   place — the host — and it counts every protocol. Reading it off the sidebar
   cache instead would have counted whichever protocol happened to be loaded. */
const SUBTABS: {
  id: SubTab;
  label: string;
  icon: React.ReactNode;
  /** The colour the sidebar already uses for this thing. Collections are purple
      everywhere else in the app; painting them the workspace teal here would
      make one list two colours depending on which panel you opened it from. */
  accent: string;
  count: (s: { collections: number; environments: number; requests: number; history: number }) => number;
}[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutGridIcon size={12} />,
    accent: 'var(--color-workspace)', count: () => 0 },
  { id: 'collections', label: 'Collections', icon: <CollectionsFolderIcon size={12} />,
    accent: 'var(--color-sidebar-collections)', count: s => s.collections },
  { id: 'environments', label: 'Environments', icon: <GlobeIcon size={12} />,
    accent: 'var(--color-sidebar-environments)', count: s => s.environments },
  { id: 'history', label: 'History', icon: <ClockIcon size={12} />,
    accent: 'var(--color-sidebar-history)', count: s => s.history },
];

/**
 * A name, cut to something a header can hold.
 *
 * Truncated at the source rather than by CSS: the same name is drawn in the
 * header, in the switcher, in the sentence under Quick Actions and down the
 * rail, and each of those would need its own overflow rule. One function, and
 * the full name stays in the tooltip.
 */
const MAX_NAME = 20;
/** The rail is a whole window tall, so it can carry a few more characters. */
const MAX_RAIL_NAME = 25;

function cut(name: string | undefined, max: number): string {
  if (!name) return '';
  return name.length > max ? name.slice(0, max) + '…' : name;
}

export const shortWorkspaceName = (name: string | undefined) => cut(name, MAX_NAME);
export const railWorkspaceName = (name: string | undefined) => cut(name, MAX_RAIL_NAME);

export function WorkspacePage() {
  const { workspaces, activeId, stats, team, showShared, remotes, shareTargets, load, switchTo, create, rename, remove, importShared: openReadOnly, error } =
    useWorkspaceStore();
  const canEditCollections = useWorkspaceEditable('collections');
  const active = workspaces.find(w => w.id === activeId);
  const readOnly = isReadOnly(active);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  /* Everything the workspace tab remembers.

     This component unmounts on a tab switch, so React state alone reopened
     whatever you had collapsed, sent you back to Overview and forgot the docs
     width. useUiStateStore debounces its prefs to the host and rehydrates them
     on launch — the same mechanism the request/response split uses — so these
     survive a switch and a restart. */
  const setPref = useUiStateStore(s => s.setPref);
  const storedSub = useUiStateStore(s => s.prefs['workspace.subtab']) as SubTab | undefined;
  const docsClosed = useUiStateStore(s => s.prefs['workspace.docsOpen']) === 'closed';
  const storedSplit = useUiStateStore(s => s.prefs['workspace.docsSplit']);

  const sub = storedSub ?? 'overview';
  const setSub = (next: SubTab) => setPref('workspace.subtab', next);
  const docsOpen = !docsClosed;
  const setDocsOpen = (v: boolean) => setPref('workspace.docsOpen', v ? 'open' : 'closed');

  const [importing, setImporting] = useState(false);
  /** The share dialog: which remotes this workspace goes to. */
  const [sharing, setSharing] = useState(false);
  const activeTargets = active ? (shareTargets[active.id] ?? []) : [];
  const targetNames = remotes.filter(r => activeTargets.includes(r.id)).map(r => r.name);
  /** The teammate workspace picked under Import shared, while its dialog is open. */
  const [importShared, setImportShared] = useState<{ ownerId: string; workspaceId: string } | null>(null);
  const [createColl, setCreateColl] = useState(0);
  const [createEnv, setCreateEnv] = useState(0);
  const [naming, setNaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [docsSplit, setDocsSplit] = useState(() => Number(storedSplit) || 68);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { load(); }, [load]);

  /* A menu that stays open after you have clicked past it is a menu you have to
     dismiss twice. */
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <div className="ws-root">
      <WorkspaceHeader
        active={active}
        workspaces={workspaces}
        team={team}
        remotes={remotes}
        shareTargets={shareTargets}
        onImportShared={(ownerId, workspaceId) => { setImportShared({ ownerId, workspaceId }); setMenuOpen(false); }}
        showShared={showShared}
        onOpenShared={(ownerId, workspaceId, localId) => {
          /* Opened before: just go there. First time: bring in the read-only
             copy, which switches to it. */
          if (localId) switchTo(localId); else openReadOnly(ownerId, workspaceId);
          setMenuOpen(false);
        }}
        menuOpen={menuOpen}
        menuRef={menuRef}
        renaming={renaming}
        docsOpen={docsOpen}
        onShowDocs={() => setDocsOpen(true)}
        onToggleMenu={() => setMenuOpen(o => !o)}
        onPick={(id) => { switchTo(id); setMenuOpen(false); }}
        onCreate={() => { setNaming(true); setMenuOpen(false); }}
        onOpen={() => { postMsg({ type: 'openWorkspace' }); setMenuOpen(false); }}
        onImport={() => { postMsg({ type: 'importWorkspace' }); setMenuOpen(false); }}
        onExport={() => { postMsg({ type: 'exportWorkspace' }); setMenuOpen(false); }}
        onRenameStart={() => { setRenaming(true); setMenuOpen(false); }}
        onRenameDone={(name) => { if (active && name.trim()) rename(active.id, name); setRenaming(false); }}
        onDelete={() => { setConfirmingDelete(true); setMenuOpen(false); }}
        onToggleShared={() => setSharing(true)}
      />

      {/* One tab per thing a workspace owns, plus the overview. No Git tab:
          Git Sync has its own settings page, and a second place to set the same
          remote is two screens that can disagree about it. */}
      <nav className="ws-subtabs">
        {SUBTABS.map(t => (
          <button
            key={t.id}
            type="button"
            className={`ws-subtab${sub === t.id ? ' ws-subtab--on' : ''}`}
            style={{ '--ws-subtab-accent': t.accent } as React.CSSProperties}
            onClick={() => setSub(t.id)}
          >
            {t.icon}
            {t.label}
            {t.count(stats) > 0 && <span className="ws-subtab-n">{t.count(stats)}</span>}
          </button>
        ))}
      </nav>

      {error && <div className="ws-error">{error}</div>}

      {/* Not the sidebar's panels: those show one protocol, because that is the
          protocol you are working in. This screen asks what is in the workspace
          at all, so a workspace with GraphQL and SOAP collections was showing
          as a workspace with only REST ones. */}
      {sub === 'collections' ? (
        <div className="ws-panel"><WorkspaceCollections createSignal={createColl} /></div>
      ) : sub === 'environments' ? (
        <div className="ws-panel"><WorkspaceEnvironments createSignal={createEnv} /></div>
      ) : sub === 'history' ? (
        <div className="ws-panel"><WorkspaceHistory /></div>
      ) : (
      <SplitPanelView
        direction="horizontal"
        split={docsSplit}
        defaultSplit={68}
        minFirstPct={35}
        minSecondPct={18}
        accentColor="var(--color-workspace)"
        onResize={setDocsSplit}
        onResizeEnd={next => setPref('workspace.docsSplit', String(next))}
        collapsed={!docsOpen}
        style={{ flex: 1, minHeight: 0 }}
        first={
        <div className="ws-main">
          <div className="ws-stats">
            <Stat n={stats.collections} label="collections" tone="coll" />
            <Stat n={stats.environments} label="environments" tone="env" />
            <Stat n={stats.requests} label="requests" tone="req" />
          </div>

          <div className="ws-caps">Quick actions</div>
          {/* Each goes through a message the app already answers. Written the
              other way round once — from what the buttons ought to do — and
              every one of them was a silent no-op. */}
          <div className="ws-actions">
            {/* The same two glyphs and the same two colours the environments
                menu already uses for import and export — blue in, amber out.
                A third pair of colours for the same two verbs is one more thing
                to learn for nothing. */}
            <Action tone="imp" icon={<FolderImportIcon size={12} />} label="Import"
              disabled={!canEditCollections} onClick={() => setImporting(true)} />
            <Action tone="exp" icon={<FolderExportIcon size={12} />} label="Export"
              onClick={() => postMsg({ type: 'exportWorkspace' })} />
            {/* Both of these open the panel's own dialog rather than a second
                create flow of their own — one flow, so they cannot disagree
                about what a collection or an environment needs. */}
            <Action tone="new" icon={<PlusIcon size={12} />} label="New collection"
              disabled={!canEditCollections} onClick={() => { setSub('collections'); setCreateColl(n => n + 1); }} />
            <Action tone="env" icon={<GlobeIcon size={12} />} label="New environment"
              onClick={() => { setSub('environments'); setCreateEnv(n => n + 1); }} />
            {/* Sharing one click away, not behind the gear. A teammate's
                workspace is theirs to share, so it is not offered there. */}
            {active && !readOnly && (
              <Action tone={active.shared === 1 ? 'shared' : 'share'} icon={<UsersIcon size={12} />}
                label={active.shared === 1
                  ? (targetNames.length > 1 ? `Shared with ${targetNames.length} teams` : `Shared with ${targetNames[0] ?? 'team'}`)
                  : 'Share with team'}
                title={active.shared === 1
                  ? `Read-only for the people on ${targetNames.join(' and ') || 'your Git Sync remote'}. Click to choose who gets it.`
                  : 'Choose the Git Sync remotes whose people get a read-only copy.'}
                onClick={() => setSharing(true)} />
            )}
          </div>

          <div className="ws-caps">This workspace</div>
          <WorkspaceFacts active={active} stats={stats} />
        </div>
        }
        second={<WorkspaceDocs workspace={active} onOpenChange={setDocsOpen} />}
      />
      )}

      {importing && <ImportModal onClose={() => setImporting(false)} />}
      {sharing && active && !readOnly && (
        <ShareWorkspaceModal workspace={active} onClose={() => setSharing(false)} />
      )}
      {importShared && (
        <ImportSharedModal ownerId={importShared.ownerId} workspaceId={importShared.workspaceId}
                           onClose={() => setImportShared(null)} />
      )}

      {/* The app's own dialogs, not the browser's. A VS Code webview has no
          `allow-modals` in its sandbox, so window.prompt returns null and
          window.confirm returns false — silently, which is why Create
          Workspace looked broken while doing exactly what it was told. */}
      <NewItemModal
        open={naming}
        title="New Workspace"
        placeholder="Workspace name"
        accentColor="var(--color-workspace)"
        onSave={name => { create(name); setNaming(false); }}
        onCancel={() => setNaming(false)}
      />

      <AlertDialogView
        open={confirmingDelete}
        title={`Delete "${active?.name ?? 'this workspace'}"?`}
        message={readOnly
          ? `Your copy and the history you sent from it go. ${active?.owner_name ?? 'The owner'} still has theirs.`
          : 'Its collections, environments and history go with it. This cannot be undone.'}
        confirmLabel="Delete"
        danger
        onConfirm={() => { if (active) remove(active.id); setConfirmingDelete(false); }}
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}

// ── Header ───────────────────────────────────────────────────────────────────

function WorkspaceHeader({
  active, workspaces, team, remotes, shareTargets, onImportShared, showShared, onOpenShared, menuOpen, menuRef, renaming, docsOpen, onShowDocs,
  onToggleMenu, onPick, onCreate, onOpen, onImport, onExport,
  onRenameStart, onRenameDone, onDelete, onToggleShared,
}: {
  active?: Workspace;
  workspaces: Workspace[];
  /** Teammates' shared workspaces, offered under Import shared. */
  team: SharingTeammate[];
  /** Your remote and each team's: the menu groups teammates by these when there is more than one. */
  remotes: ShareRemote[];
  /** Which remotes each of your workspaces goes to, for its chips in the menu. */
  shareTargets: Record<string, string[]>;
  /** Opens the import dialog for one of them. */
  onImportShared: (ownerId: string, workspaceId: string) => void;
  /** Settings → Git Sync decides whether teammates' workspaces show here at all. */
  showShared: boolean;
  /** Open a teammate's workspace read-only. */
  onOpenShared: (ownerId: string, workspaceId: string, localId?: string) => void;
  /** Whether the documentation panel is showing — see `onShowDocs`. */
  docsOpen: boolean;
  onShowDocs: () => void;
  menuOpen: boolean;
  menuRef: React.RefObject<HTMLDivElement | null>;
  renaming: boolean;
  onToggleMenu: () => void;
  onPick: (id: string) => void;
  onCreate: () => void;
  onOpen: () => void;
  onImport: () => void;
  onExport: () => void;
  onRenameStart: () => void;
  onRenameDone: (name: string) => void;
  onDelete: () => void;
  onToggleShared: () => void;
}) {
  const [overflow, setOverflow] = useState(false);
  const overflowBtn = useRef<HTMLButtonElement>(null);
  const [sharedOpen, setSharedOpen] = useState(false);
  /*
    The flyout closes a moment after the pointer leaves, not on the instant.
    The way from "Import shared" to a workspace in the flyout runs through the
    switcher's padding and the gap beside it, and closing on mouseleave shut
    the flyout on every crossing — it vanished as you reached for it.
  */
  const sharedClose = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holdShared = () => { clearTimeout(sharedClose.current); setSharedOpen(true); };
  const dropShared = () => {
    clearTimeout(sharedClose.current);
    sharedClose.current = setTimeout(() => setSharedOpen(false), 300);
  };
  useEffect(() => () => clearTimeout(sharedClose.current), []);
  const readOnly = isReadOnly(active);
  const mine = workspaces.filter(w => !isReadOnly(w));
  const remoteIds = remotes.map(r => r.id);
  /*
    With teammates on more than one remote, the menu says which team each
    workspace came through — one group per remote, people inside it. With one
    remote (or none) it is the per-person list it always was.
  */
  const sharingRemotes = showShared ? remotes.filter(r => r.members.length > 0) : [];
  const byRemote = sharingRemotes.length > 1;
  const groups = !showShared ? [] : byRemote ? [] : sharedGroups(team, workspaces);
  const remoteGroups = byRemote
    ? sharingRemotes.map(r => ({ remote: r, groups: sharedGroups(r.members, workspaces.filter(w => r.members.some(m => m.id === w.owner_id))) }))
    : [];
  const item = (w: Workspace) => {
    /* Where each of your workspaces goes, when there is more than one place. */
    const chips = remotes.length > 1 ? (shareTargets[w.id] ?? []).map(id => remotes.find(r => r.id === id)).filter(Boolean) as ShareRemote[] : [];
    return (
      <button
        key={w.id}
        type="button"
        className={`ws-menu-item${w.id === active?.id ? ' ws-menu-item--on' : ''}`}
        onClick={() => onPick(w.id)}
      >
        {isReadOnly(w) ? <UsersIcon size={12} /> : <LayoutGridIcon size={12} />}
        <span className="ws-menu-label" title={w.name}>{shortWorkspaceName(w.name)}</span>
        {isReadOnly(w) && <span className="ws-menu-owner">{w.owner_name}</span>}
        {chips.map(r => {
          const c = remoteColor(r.id, remoteIds);
          return (
            <span key={r.id} className="ws-menu-chip" title={`Shared with ${r.name}`}
                  style={{ color: c, background: `color-mix(in srgb, ${c} 14%, transparent)` }}>
              {r.name}
            </span>
          );
        })}
        {w.id === active?.id && <CheckIcon size={12} className="ws-menu-tick" />}
      </button>
    );
  };
  const sharedItems = (g: ReturnType<typeof sharedGroups>[number]) => g.items.map(it => {
    const on = !!it.localId && it.localId === active?.id;
    return (
      <button key={it.workspaceId} type="button"
              className={`ws-menu-item${on ? ' ws-menu-item--on' : ''}`}
              title={`${it.name} — shared by ${g.ownerName}. Open it read-only.`}
              onClick={() => onOpenShared(g.ownerId, it.workspaceId, it.localId)}>
        <LockIcon size={11} />
        <span className="ws-menu-label">{shortWorkspaceName(it.name)}</span>
        <span className="ws-menu-owner">{byRemote ? g.ownerName : 'Read only'}</span>
        {on && <CheckIcon size={12} className="ws-menu-tick" />}
      </button>
    );
  });

  return (
    <header className="ws-head">
      <LayoutGridIcon size={15} className="ws-head-icon" />

      {renaming ? (
        <input
          className="ws-rename"
          defaultValue={active?.name ?? ''}
          autoFocus
          onBlur={e => onRenameDone(e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') onRenameDone(e.currentTarget.value);
            if (e.key === 'Escape') onRenameDone('');
          }}
        />
      ) : (
        <button type="button" className="ws-name" onClick={onToggleMenu}
                title={active?.name ?? 'Workspace'}>
          {active ? shortWorkspaceName(active.name) : 'Workspace'}
          <ChevronDownIcon size={12} className="ws-chev" />
        </button>
      )}

      {/* Whose it is, said where the name is. A read-only workspace that looks
          like your own is an edit that fails for no visible reason. */}
      {readOnly ? (
        <span className="ws-owner-pill ws-owner-pill--theirs"
              title="Shared with you through Git Sync. It refreshes on every sync and cannot be changed here.">
          <LockIcon size={11} /> {active?.owner_name} · read-only
        </span>
      ) : active?.shared === 1 ? (
        <span className="ws-owner-pill" title="Teammates get a read-only copy through Git Sync.">
          <UsersIcon size={11} /> Shared
        </span>
      ) : null}

      <div className="ws-head-spacer" />

      {/*
        The way back to the documentation.

        Closing it writes `workspace.docsOpen: closed`, and the control that
        would open it again lived *inside* the panel that preference hides —
        so the panel could be shut once and never brought back. It is a saved
        preference, so "never" meant across restarts too.
      */}
      {!docsOpen && (
        <button
          type="button"
          className="ws-overflow"
          title="Show the documentation"
          onClick={() => onShowDocs()}
        >
          <DocumentIcon size={13} />
        </button>
      )}

      {/* Nothing to manage on a teammate's workspace: it is theirs, listed
          under their name, and sync drops it when they stop sharing. */}
      {!readOnly && (
        <button
          ref={overflowBtn}
          type="button"
          className="ws-overflow"
          title="Share, rename or delete this workspace"
          onClick={() => setOverflow(o => !o)}
        >
          <SettingsIcon size={13} />
        </button>
      )}

      {/* dui's menu, the same as every other ⋯ in Daakia. */}
      <ContextMenuView
        anchorEl={overflowBtn.current}
        open={overflow && !readOnly}
        onClose={() => setOverflow(false)}
        align="right"
        /* Wide enough that each description is one line, not three. */
        width={340}
        items={[
          {
            id: 'share', label: active?.shared === 1 ? 'Sharing…' : 'Share with team',
            description: active?.shared === 1
              ? 'Choose which teams get it, or stop sharing'
              : 'Pick the Git Sync remotes whose people get a read-only copy',
            icon: <UsersIcon size={14} />, iconColor: 'var(--color-info)',
            onClick: () => { setOverflow(false); onToggleShared(); },
          },
          {
            id: 'rename', label: 'Rename', icon: <PencilIcon size={14} />, iconColor: 'var(--color-ctx-rename)',
            onClick: () => { setOverflow(false); onRenameStart(); },
          },
          { id: 'sep', label: '', separator: true },
          {
            id: 'delete', label: 'Delete', danger: true, icon: <TrashIcon size={14} />,
            onClick: () => { setOverflow(false); onDelete(); },
          },
        ]}
      />

      {menuOpen && (
        <div className="ws-menu" ref={menuRef}>
          <div className="ws-menu-head">Workspaces</div>
          {mine.map(item)}
          {/* One subgroup per teammate sharing with you: open theirs read-only
              here, or take your own editable copy through Import shared. */}
          {groups.map(g => (
            <div key={g.ownerId}>
              <div className="ws-menu-rule" />
              <div className="ws-menu-head ws-menu-head--user" title={g.ownerName}>
                <UsersIcon size={10} /> {g.ownerName}
              </div>
              {sharedItems(g)}
            </div>
          ))}
          {remoteGroups.map(({ remote, groups: inIt }) => {
            const c = remoteColor(remote.id, remoteIds);
            return (
              <div key={remote.id}>
                <div className="ws-menu-rule" />
                <div className="ws-menu-head ws-menu-head--user" title={`${remote.name}: ${remote.people} ${remote.people === 1 ? 'person' : 'people'}`} style={{ color: c }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: c, display: 'inline-block' }} />
                  {remote.name}
                  <span className="ws-menu-count">{remote.people} {remote.people === 1 ? 'person' : 'people'}</span>
                </div>
                {inIt.map(g => <div key={g.ownerId}>{sharedItems(g)}</div>)}
              </div>
            );
          })}
          <div className="ws-menu-rule" />
          {showShared && <div className="ws-menu-subwrap"
               onMouseEnter={holdShared}
               onMouseLeave={dropShared}>
            <button type="button" className={`ws-menu-item${sharedOpen ? ' ws-menu-item--hover' : ''}`}
                    onClick={holdShared}>
              <UsersIcon size={12} /> <span className="ws-menu-label">Import shared</span>
              <ChevronRightIcon size={11} className="ws-menu-tick" />
            </button>
            {sharedOpen && (
              <div className="ws-menu ws-menu-sub">
                {team.length === 0 ? (
                  <div className="ws-menu-empty">
                    Nothing shared with you yet. Teammates share a workspace from its ⚙ menu; it shows
                    up here after a Git Sync.
                  </div>
                ) : team.map(member => (
                  <div key={member.id}>
                    <div className="ws-menu-head ws-menu-head--user" title={member.name}>
                      <UsersIcon size={10} /> {member.name}
                    </div>
                    {member.shared.map(ws => (
                      <button key={ws.id} type="button" className="ws-menu-item"
                              title={`Choose what to import from ${ws.name} into an editable workspace of your own`}
                              onClick={() => onImportShared(member.id, ws.id)}>
                        <LayoutGridIcon size={11} />
                        <span className="ws-menu-label">{ws.name}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>}
          {showShared && <div className="ws-menu-rule" />}
          <button type="button" className="ws-menu-item" onClick={onCreate}>
            <PlusIcon size={12} /> Create workspace
          </button>
          <button type="button" className="ws-menu-item" onClick={onOpen}>
            <FolderOpenIcon size={12} /> Open workspace
          </button>
          <button type="button" className="ws-menu-item" onClick={onImport}>
            <DownloadIcon size={12} /> Import workspace
          </button>
          <button type="button" className="ws-menu-item" onClick={onExport}>
            <UploadIcon size={12} /> Export workspace
          </button>
        </div>
      )}
    </header>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────────

/**
 * A number and what it counts.
 *
 * A zero keeps its colour. Greying it out would say "this does not apply", when
 * what it means is "there are none yet" — and the whole point of the strip is
 * that it reads at a glance either way.
 */
function Stat({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <div className="ws-stat">
      <div className={`ws-stat-n ws-stat-n--${tone}`}>{n}</div>
      <div className="ws-stat-l">{label}</div>
    </div>
  );
}

function Action({ tone, icon, label, onClick, disabled = false, title }: {
  tone: string; icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; title?: string;
}) {
  return (
    <button type="button" className={`ws-act ws-act--${tone}`} onClick={onClick}
            disabled={disabled} title={disabled ? READ_ONLY_REASON : title}>
      {icon}{label}
    </button>
  );
}

/**
 * What this workspace holds, in words.
 *
 * The counts above say how much; this says what — and, more usefully, what is
 * common rather than scoped, because "why can I still see my mock servers?" is
 * the first question a workspace raises.
 */
function WorkspaceFacts({ active, stats }: {
  active?: Workspace;
  stats: { collections: number; environments: number; requests: number };
}) {
  const empty = stats.collections === 0 && stats.environments === 0;
  return (
    <div className="ws-facts">
      {empty ? (
        <div className="ws-empty">
          <FolderIcon size={26} />
          <p>Nothing here yet. Create a collection, or import one you already have.</p>
        </div>
      ) : (
        <p className="ws-fact">
          <b title={active?.name}>{shortWorkspaceName(active?.name)}</b> holds {stats.collections} collection{stats.collections === 1 ? '' : 's'}
          {stats.environments > 0 && <> and {stats.environments} environment{stats.environments === 1 ? '' : 's'}</>}.
        </p>
      )}
      {isReadOnly(active) ? (
        <p className="ws-fact">
          Shared by <b>{active?.owner_name}</b> through Git Sync. It is read-only here and
          refreshes on every sync. Secret variables arrive blank — fill those in yourself.
        </p>
      ) : active?.shared === 1 ? (
        <p className="ws-fact">
          Shared with your team through Git Sync: collections and environments, secrets
          redacted. History stays yours.
        </p>
      ) : null}
      <p className="ws-fact ws-fact--muted">
        Mock servers, dk8s and your model providers are shared across every workspace — a
        workspace scopes what you are testing, not what you are testing it with.
      </p>
    </div>
  );
}

export { CloseIcon };
