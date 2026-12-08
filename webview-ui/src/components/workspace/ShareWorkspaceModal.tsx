/**
 * Share a workspace — with which remotes.
 *
 * Git Sync can have your own remote and any number of team remotes, each with
 * its own people. A workspace goes to the ones ticked here and nowhere else:
 * the five people on one team's repo, the ten on another's, both, or neither.
 * Each remote gets a read-only copy on its next sync; unticking one takes it
 * away from that remote's people on theirs.
 */
import { useMemo, useState } from 'react';
import { ModalView, ButtonView, CheckboxView } from '@salilvnair/dui';
import { useWorkspaceStore, MAIN_REMOTE, type Workspace } from '../../store/workspace-store';
import { useTabsStore } from '../../store/tabs-store';
import { UsersIcon, GitHubIcon } from '../../icons';
import { remoteColor } from './remote-look';

const ACCENT = 'var(--color-workspace)';

export function ShareWorkspaceModal({ workspace, onClose }: { workspace: Workspace; onClose: () => void }) {
  const remotes = useWorkspaceStore(s => s.remotes);
  const current = useWorkspaceStore(s => s.shareTargets[workspace.id]) ?? [];
  const setShareTargets = useWorkspaceStore(s => s.setShareTargets);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(current));
  const ids = useMemo(() => remotes.map(r => r.id), [remotes]);

  const before = new Set(current);
  const changed = picked.size !== before.size || [...picked].some(id => !before.has(id));
  const chosen = remotes.filter(r => picked.has(r.id));
  const people = chosen.reduce((n, r) => n + r.people, 0);
  const toggle = (id: string, on: boolean) => setPicked(prev => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const note = (id: string): { text: string; color: string } => {
    const now = picked.has(id), was = before.has(id);
    if (now && was) return { text: 'Shared', color: 'var(--color-text-muted)' };
    if (now) return { text: 'Added on next sync', color: 'var(--color-success)' };
    if (was) return { text: 'Removed on next sync', color: 'var(--color-warning)' };
    return { text: 'Not shared', color: 'var(--color-text-muted)' };
  };

  const label = chosen.length === 0
    ? (before.size ? 'Stop sharing' : 'Keep private')
    : `Share with ${chosen.length === 1 ? chosen[0].name : `${chosen.length} remotes`}`;

  return (
    <ModalView
      open
      onClose={onClose}
      title={`Share "${workspace.name}"`}
      headerIcon={<UsersIcon size={15} style={{ color: ACCENT }} />}
      headerColor={ACCENT}
      size="md"
      elevated
      footerLeft={remotes.length === 0 ? undefined :
        <span className="text-[12px] text-[var(--color-text-secondary)]">
          {chosen.length === 0
            ? 'Only you will see it.'
            : `Read-only for ${people} ${people === 1 ? 'person' : 'people'} on ${chosen.map(r => r.name).join(' and ')}.`}
        </span>
      }
      footerRight={remotes.length === 0 ? <ButtonView size="sm" variant="ghost" onClick={onClose}>Close</ButtonView> :
        <>
          <ButtonView size="sm" variant="ghost" onClick={onClose}>Cancel</ButtonView>
          <ButtonView size="sm" variant="primary" accentColor={ACCENT} disabled={!changed}
                      onClick={() => { setShareTargets(workspace.id, [...picked]); onClose(); }}>
            {label}
          </ButtonView>
        </>
      }
    >
      {remotes.length === 0 ? (
        <div className="flex flex-col gap-3 text-[12.5px] text-[var(--color-text-secondary)]">
          <p className="m-0">
            Sharing goes through Git Sync: a repo you and your team sync to. Set up your own remote, or add a
            team's, and the workspaces you share there reach everyone who syncs to it.
          </p>
          <div>
            <ButtonView size="sm" variant="primary" accentColor={ACCENT} iconLeft={<GitHubIcon size={12} />}
                        onClick={() => { onClose(); useTabsStore.getState().openSettingsTab('git-sync'); }}>
              Open Git Sync settings
            </ButtonView>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--color-text-secondary)]">
            Each remote you tick gets a read-only copy on its next sync, collections and environments with
            secret values left out. Anyone on it can copy it into a workspace of their own.
          </p>
          <div className="flex flex-col gap-1.5" role="group" aria-label="Remotes to share with">
            {remotes.map(r => {
              const on = picked.has(r.id);
              const color = remoteColor(r.id, ids);
              const n = note(r.id);
              return (
                <label key={r.id}
                       className="flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer"
                       style={{
                         border: `1px solid ${on ? `color-mix(in srgb, ${ACCENT} 45%, var(--color-surface-border))` : 'var(--color-surface-border)'}`,
                         background: on ? `color-mix(in srgb, ${ACCENT} 7%, transparent)` : 'transparent',
                       }}>
                  <CheckboxView size="sm" accentColor={ACCENT} checked={on} onChange={(v: boolean) => toggle(r.id, v)} />
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: color, flex: 'none' }} />
                  <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="text-[13px] font-medium text-[var(--color-text-primary)]">
                      {r.name}
                      {r.id === MAIN_REMOTE && <span className="ml-1.5 text-[11px] font-normal text-[var(--color-text-muted)]">yours</span>}
                    </span>
                    <span className="flex items-center gap-1 text-[11.5px] text-[var(--color-text-muted)]">
                      <UsersIcon size={11} /> {r.people} {r.people === 1 ? 'person' : 'people'}
                    </span>
                  </span>
                  <span className="text-[11.5px] text-right" style={{ color: n.color }}>{n.text}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </ModalView>
  );
}
