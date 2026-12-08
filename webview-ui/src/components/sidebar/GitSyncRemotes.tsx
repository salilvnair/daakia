/**
 * Remotes and teams — Git Sync's list of repos.
 *
 * Your own remote (configured further down the page) carries everything of
 * yours. Each team remote added here carries only the workspaces you share
 * with that team, and brings back what its people share — so one workspace can
 * reach the five people on one repo and the ten on another, chosen per
 * workspace in its Share dialog. Sync runs every remote in turn.
 */
import { useEffect, useState } from 'react';
import { ButtonView, TextInputView } from '@salilvnair/dui';
import { postMsg } from '../../vscode';
import { useToastStore } from '../../store/toast-store';
import { GitHubIcon, PlusIcon, UsersIcon } from '../../icons';
import { remoteColor, initials, personColor } from '../workspace/remote-look';

const ACCENT = 'var(--color-settings)';

export interface RemoteTeamInfo {
  id: string;
  name: string;
  remoteUrl: string;
  branch: string;
  cloned: boolean;
  members: { id: string; name: string; isMe: boolean; shared: { id: string; name: string }[] }[];
  sharedByMe: number;
  /** Teams only: whether it gets your dk8s kit, and which scratchpad folders. */
  shareKit?: boolean;
  shareScratchFolders?: { id: string; name: string }[];
  lastSync?: { at: string; ok: boolean; message: string };
}

interface Draft { name: string; remoteUrl: string; branch: string }
const EMPTY: Draft = { name: '', remoteUrl: '', branch: 'main' };

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function GitSyncRemotes({ remotes, syncing }: { remotes: RemoteTeamInfo[]; syncing: boolean }) {
  const addToast = useToastStore(s => s.addToast);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(EMPTY);
  const [leaving, setLeaving] = useState<string | null>(null);
  /** The remote a request is out for; `new` while adding one. */
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as { type?: string; result?: { ok: boolean; message: string; id?: string } };
      if (msg?.type !== 'gitSync:teamResult' || !msg.result) return;
      setBusy(null);
      addToast({ type: msg.result.ok ? 'success' : 'error', message: msg.result.message });
      if (msg.result.ok) { setAdding(false); setDraft(EMPTY); setEditing(null); setLeaving(null); }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [addToast]);

  const ids = remotes.map(r => r.id);
  const people = new Set(remotes.flatMap(r => r.members.map(m => m.id))).size;
  const teams = remotes.filter(r => r.id !== 'main').length;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Remotes and teams</p>
        <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
          Your own remote keeps everything of yours. A team remote gets only the workspaces you share with that team, and
          brings back what its people share. Pick where each workspace goes from its Share button.
          {people > 0 && ` ${people} ${people === 1 ? 'person' : 'people'} across ${remotes.length} ${remotes.length === 1 ? 'remote' : 'remotes'}.`}
        </p>
      </div>

      {remotes.map(r => {
        const color = remoteColor(r.id, ids);
        const isMain = r.id === 'main';
        const others = r.members.filter(m => !m.isMe);
        const fromOthers = others.reduce((n, m) => n + m.shared.length, 0);
        const state = !r.cloned
          ? { text: isMain ? 'Not cloned — Initialize Repo below' : 'Not connected', color: 'var(--color-warning)' }
          : r.lastSync && !r.lastSync.ok
            ? { text: 'Last sync failed', color: 'var(--color-error)' }
            : r.lastSync
              ? { text: `${r.lastSync.message === 'Connected' ? 'Connected' : 'Synced'} ${ago(r.lastSync.at)}`, color: 'var(--color-success)' }
              : { text: 'Not synced yet', color: 'var(--color-text-muted)' };
        return (
          <div key={r.id} className="rounded-lg border flex flex-col"
               style={{ borderColor: 'var(--color-surface-border)', background: 'var(--color-surface)' }}>
            <div className="flex items-center gap-3 px-3.5 py-3">
              <span className="flex items-center justify-center rounded-md flex-none"
                    style={{ width: 30, height: 30, color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
                {isMain ? <GitHubIcon size={14} /> : <UsersIcon size={14} />}
              </span>
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">{r.name}</span>
                  <span className="text-[9.5px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
                        style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
                    {isMain ? 'Yours' : 'Team'}
                  </span>
                </span>
                <code className="text-[11px] text-[var(--color-text-muted)] truncate" title={r.remoteUrl}>{r.remoteUrl} · {r.branch}</code>
              </div>
              <span className="flex items-center gap-1.5 text-[11.5px] flex-none" style={{ color: state.color }}
                    title={r.lastSync && !r.lastSync.ok ? r.lastSync.message : undefined}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: state.color }} />
                {state.text}
              </span>
            </div>

            {r.lastSync && !r.lastSync.ok && (
              <p className="mx-3.5 mb-2 text-[11px] px-2.5 py-1.5 rounded"
                 style={{ color: 'var(--color-error)', background: 'color-mix(in srgb, var(--color-error) 8%, transparent)', overflowWrap: 'anywhere' }}>
                {r.lastSync.message}
              </p>
            )}

            <div className="flex items-center gap-3 flex-wrap px-3.5 py-2.5"
                 style={{ borderTop: '1px solid var(--color-surface-border)' }}>
              <span className="flex items-center" aria-label={`${r.members.length} people`}>
                {r.members.slice(0, 6).map(m => (
                  <span key={m.id} title={m.isMe ? `${m.name} (you)` : m.name}
                        className="flex items-center justify-center rounded-full text-[9.5px] font-semibold"
                        style={{
                          width: 22, height: 22, marginRight: -5, border: '2px solid var(--color-surface)',
                          color: 'var(--color-surface)', background: personColor(m.id),
                        }}>
                    {initials(m.name)}
                  </span>
                ))}
              </span>
              <span className="text-[11.5px] text-[var(--color-text-secondary)] ml-1">
                {r.members.length === 0 ? 'Nobody has synced to it yet' : `${r.members.length} ${r.members.length === 1 ? 'person' : 'people'}`}
              </span>
              <span className="flex-1 text-[11.5px] text-[var(--color-text-muted)]">
                {isMain && 'Everything of yours, plus '}
                {r.sharedByMe === 0 ? (isMain ? 'nothing shared' : 'You share nothing here yet') : `${isMain ? '' : 'You share '}${r.sharedByMe} workspace${r.sharedByMe === 1 ? '' : 's'}${isMain ? ' shared' : ' here'}`}
                {fromOthers > 0 && ` · ${fromOthers} from others`}
              </span>
              {!isMain && editing !== r.id && leaving !== r.id && (
                <span className="flex items-center gap-1">
                  {!r.cloned && (
                    <ButtonView size="sm" variant="ghost" accentColor={ACCENT} disabled={syncing || busy !== null}
                                onClick={() => { setBusy(r.id); postMsg({ type: 'gitSync:connectTeam', id: r.id }); }}>
                      {busy === r.id ? 'Connecting…' : 'Connect'}
                    </ButtonView>
                  )}
                  <ButtonView size="sm" variant="ghost" accentColor={ACCENT} disabled={busy !== null}
                              onClick={() => { setEditing(r.id); setEditDraft({ name: r.name, remoteUrl: r.remoteUrl, branch: r.branch }); }}>
                    Edit
                  </ButtonView>
                  <ButtonView size="sm" variant="ghost" accentColor={ACCENT} disabled={syncing || busy !== null}
                              onClick={() => setLeaving(r.id)}>
                    Leave
                  </ButtonView>
                </span>
              )}
            </div>

            {leaving === r.id && (
              <div className="flex items-center gap-2 flex-wrap px-3.5 py-2.5 text-[11.5px]"
                   style={{ borderTop: '1px solid var(--color-surface-border)', color: 'var(--color-text-secondary)' }}>
                <span className="flex-1 min-w-[240px]">
                  Leave {r.name}? Its clone goes from this machine and teammates' workspaces that only it offered go from
                  your menu. What you shared there stays in the repo.
                </span>
                <ButtonView size="sm" variant="ghost" onClick={() => setLeaving(null)}>Cancel</ButtonView>
                <ButtonView size="sm" variant="danger"
                            onClick={() => { setBusy(r.id); postMsg({ type: 'gitSync:removeTeam', id: r.id }); }}>
                  Leave
                </ButtonView>
              </div>
            )}

            {editing === r.id && (
              <RemoteForm draft={editDraft} onChange={setEditDraft} busy={busy === r.id}
                          submitLabel="Save" busyLabel="Checking…"
                          onCancel={() => setEditing(null)}
                          onSubmit={() => { setBusy(r.id); postMsg({ type: 'gitSync:updateTeam', id: r.id, team: editDraft }); }} />
            )}
          </div>
        );
      })}

      {adding ? (
        <div className="rounded-lg border" style={{ borderColor: 'var(--color-surface-border)', background: 'var(--color-surface)' }}>
          <p className="px-3.5 pt-3 m-0 text-[12.5px] font-semibold text-[var(--color-text-primary)]">Add a team remote</p>
          <RemoteForm draft={draft} onChange={setDraft} busy={busy === 'new'}
                      submitLabel="Add and connect" busyLabel="Connecting…"
                      onCancel={() => { setAdding(false); setDraft(EMPTY); }}
                      onSubmit={() => { setBusy('new'); postMsg({ type: 'gitSync:addTeam', team: draft }); }} />
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)}
                className="flex items-center gap-2.5 px-3.5 py-3 rounded-lg text-left cursor-pointer"
                style={{ border: '1px dashed var(--color-surface-border)', background: 'transparent', color: 'var(--color-text-secondary)' }}>
          <PlusIcon size={14} />
          <span className="flex flex-col gap-0.5">
            <span className="text-[12.5px] font-medium">Add a team remote</span>
            <span className="text-[11px] text-[var(--color-text-muted)]">
              The SSH URL of a team's repo — one someone gave you, or a new one for a new team.
              {teams > 0 && ` ${teams} so far.`}
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

function RemoteForm({ draft, onChange, busy, submitLabel, busyLabel, onSubmit, onCancel }: {
  draft: Draft; onChange: (d: Draft) => void; busy: boolean;
  submitLabel: string; busyLabel: string; onSubmit: () => void; onCancel: () => void;
}) {
  const ok = draft.remoteUrl.trim() !== '';
  return (
    <div className="flex flex-col gap-2.5 px-3.5 py-3" style={{ borderTop: '1px solid var(--color-surface-border)' }}>
      <div className="flex gap-2.5 flex-wrap">
        <label className="flex flex-col gap-1 flex-1 min-w-[160px]">
          <span className="text-[11px] text-[var(--color-text-muted)]">Team name</span>
          <TextInputView value={draft.name} onChange={e => onChange({ ...draft, name: e.target.value })}
                         size="sm" accentColor={ACCENT} placeholder="Platform team" />
        </label>
        <label className="flex flex-col gap-1" style={{ width: 120 }}>
          <span className="text-[11px] text-[var(--color-text-muted)]">Branch</span>
          <TextInputView value={draft.branch} onChange={e => onChange({ ...draft, branch: e.target.value })}
                         size="sm" accentColor={ACCENT} placeholder="main" />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-[var(--color-text-muted)]">Remote SSH URL</span>
        <TextInputView value={draft.remoteUrl} onChange={e => onChange({ ...draft, remoteUrl: e.target.value })}
                       size="sm" accentColor={ACCENT} placeholder="git@github.com:org/team-repo.git"
                       onKeyDown={e => { if (e.key === 'Enter' && ok && !busy) onSubmit(); }} />
      </label>
      <div className="flex items-center gap-2 justify-end">
        <ButtonView size="sm" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</ButtonView>
        <ButtonView size="sm" variant="primary" accentColor={ACCENT} disabled={!ok || busy} onClick={onSubmit}>
          {busy ? busyLabel : submitLabel}
        </ButtonView>
      </div>
    </div>
  );
}
