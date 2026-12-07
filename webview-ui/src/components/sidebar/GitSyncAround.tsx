/**
 * Around the sync: when it runs, the lock on your folder, what the next one
 * will send (and what it is holding back), what each remote gets, going back
 * to an earlier sync, and setting up a new machine from your remote.
 */
import { useEffect, useState } from 'react';
import { ButtonView, CheckboxView, ToggleSwitchView, CalendarIcon, LockIcon, LockOpenIcon, RotateIcon, LaptopDeviceIcon } from '@salilvnair/dui';
import { postMsg } from '../../vscode';
import { useToastStore } from '../../store/toast-store';
import { ClockIcon, EyeIcon, UsersIcon, WarningTriangleIcon, RefreshIcon, SaveCheckIcon } from '../../icons';
import { SYNC_GROUP_INFO, GROUP_BY_ID, formatBytes, whenText, type SyncGroupId } from './git-sync-groups';
import type { RemoteTeamInfo } from './GitSyncRemotes';
import './git-sync.css';

const ACCENT = 'var(--color-settings)';

export type SyncWhen = 'manual' | 'start' | 'every' | 'settle';

const WHEN: { id: SyncWhen; name: string; what: string; autosave: string }[] = [
  { id: 'start', name: 'Sync button, on start and on close', what: 'Press Sync any time; it also picks up your other machine on start and leaves nothing behind on close',
    autosave: 'Auto-saved edits go out when Daakia closes. If it is killed instead, they are still here and go out on the next start.' },
  { id: 'manual', name: 'Only when I press Sync', what: 'Nothing runs on its own',
    autosave: 'Auto-save keeps every edit on this machine. It waits here until you press Sync.' },
  { id: 'settle', name: 'Auto sync after auto-save', what: 'A minute after the last change: one commit per burst, never mid-typing',
    autosave: 'Auto-save writes as you type, so a sync on every write would be a commit a keystroke. This waits until nothing has changed for a minute.' },
  { id: 'every', name: 'Auto sync every 15 minutes', what: 'While Daakia is open, and only when something changed',
    autosave: 'Auto-saved edits count as a change. A quarter of an hour with no edits is not a sync.' },
];

function Section({ icon, color, title, sub, right, children }: {
  icon: React.ReactNode; color: string; title: string; sub?: string; right?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <section className="gs-section">
      <div className="gs-head">
        <span className="gs-tile" style={{ '--c': color } as React.CSSProperties} aria-hidden>{icon}</span>
        <div className="flex-1 min-w-0">
          <h3 className="gs-title">{title}</h3>
          {sub && <p className="gs-sub">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

// ─── When to sync ────────────────────────────────────────────────────────────

export function WhenToSync({ when, onChange }: { when: SyncWhen; onChange: (w: SyncWhen) => void }) {
  const chosen = WHEN.find(w => w.id === when) ?? WHEN[0];
  return (
    <Section icon={<ClockIcon size={17} />} color="var(--color-warning)" title="When to sync">
      <div role="radiogroup" aria-label="When to sync" className="gs-radios">
        {WHEN.map(w => (
          <button key={w.id} type="button" role="radio" aria-checked={w.id === when} className="gs-radio" onClick={() => onChange(w.id)}>
            <b>{w.name}</b>
            <span>{w.what}</span>
          </button>
        ))}
      </div>
      <p className="gs-note">
        <SaveCheckIcon size={14} style={{ color: 'var(--color-warning)', flex: 'none', marginTop: 2 }} />
        <span><b>With auto-save:</b> {chosen.autosave}</span>
      </p>
    </Section>
  );
}

// ─── Lock your private folder ────────────────────────────────────────────────

export function LockPrivate({ locked, vault, onChange }: {
  locked: boolean; vault: { configured: boolean; unlocked: boolean }; onChange: (on: boolean) => void;
}) {
  const note = !vault.configured
    ? { text: 'Set a vault passphrase first, in Settings, Vault. The lock uses it.', color: 'var(--color-text-muted)' }
    : locked && !vault.unlocked
      ? { text: 'The vault is locked, so your remote will not sync until you unlock it. Nothing is written in the clear meanwhile.', color: 'var(--color-warning)' }
      : locked
        ? { text: 'On: your private files are encrypted from the next sync. Use the same passphrase on your other machines.', color: 'var(--color-info)' }
        : { text: 'Off: your private files are plain text in the repo.', color: 'var(--color-text-muted)' };
  return (
    <Section icon={locked ? <LockIcon size={17} /> : <LockOpenIcon size={17} />} color="var(--color-info)" title="Lock your private folder"
      sub="Your private files are encrypted with your vault passphrase before they are committed. Anyone who clones the repo sees ciphertext; your other machines open it with the same passphrase. Shared workspaces stay readable, or teammates could not import them."
      right={<ToggleSwitchView checked={locked} disabled={!vault.configured && !locked} onChange={onChange} size="sm" accentColor="var(--color-info)" testId="gs-lock" />}>
      <span className="text-[11.5px]" style={{ color: note.color }}>{note.text}</span>
    </Section>
  );
}

// ─── Before it leaves ────────────────────────────────────────────────────────

interface PreviewGroup { group: string; label: string; add: number; mod: number; del: number }
interface HeldItem { key: string; group: string; name: string; hit: { kind: string; line: number; preview: string }; decision: 'pending' | 'out' | 'send' }
interface Preview { ok: boolean; message?: string; groups: PreviewGroup[]; total: number; held: HeldItem[] }

export function BeforeItLeaves({ ready, syncing, onSync }: { ready: boolean; syncing: boolean; onSync: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'gitSync:previewData') { setPreview(e.data.preview); setChecking(false); }
      if (e.data?.type === 'gitSync:syncResult' || e.data?.type === 'gitSync:autoSyncTick') setPreview(null);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const check = () => { setChecking(true); postMsg({ type: 'gitSync:preview' }); };
  const decide = (key: string, decision: 'out' | 'send') => { setChecking(true); postMsg({ type: 'gitSync:decideHold', key, decision }); };
  const pending = preview?.held.filter(h => h.decision === 'pending').length ?? 0;

  return (
    <Section icon={<EyeIcon size={17} />} color="var(--color-primary)" title="Before it leaves"
      sub="Every change the next sync will send, by group, and anything that looks like a secret held back until you say."
      right={
        <div className="flex items-center gap-2">
          <ButtonView size="sm" variant="secondary" accentColor={ACCENT} iconLeft={<RefreshIcon size={12} />} disabled={!ready || checking || syncing} onClick={check}>
            {checking ? 'Checking…' : preview ? 'Check again' : 'Check'}
          </ButtonView>
          {preview?.ok && (
            <ButtonView size="sm" variant="primary" accentColor={ACCENT} disabled={syncing || preview.total === 0} onClick={onSync}>
              {preview.total === 0 ? 'Nothing to send' : `Sync ${preview.total} change${preview.total === 1 ? '' : 's'}`}
            </ButtonView>
          )}
        </div>
      }>
      {!ready && <span className="text-[11.5px] text-[var(--color-text-muted)]">Set up your remote below, then check what a sync would send.</span>}
      {preview && !preview.ok && <span className="text-[11.5px] text-[var(--color-warning)]">{preview.message}</span>}
      {preview?.ok && preview.groups.length === 0 && preview.held.length === 0 && (
        <span className="text-[11.5px] text-[var(--color-text-muted)]">Nothing has changed since the last sync.</span>
      )}
      {preview?.ok && preview.groups.length > 0 && (
        <div className="gs-rows" role="table" aria-label="Changes by group">
          {preview.groups.map(g => {
            const info = GROUP_BY_ID[g.group as SyncGroupId];
            return (
              <div key={g.group} className="gs-row" role="row">
                <span style={{ color: info?.color ?? 'var(--color-text-secondary)', display: 'inline-flex' }} aria-hidden>{info?.icon(13)}</span>
                <span className="flex-1 text-[var(--color-text-primary)]">{g.label}</span>
                <span className="gs-num gs-add" title="Added">+{g.add}</span>
                <span className="gs-num gs-mod" title="Changed">~{g.mod}</span>
                <span className="gs-num gs-del" title="Removed">-{g.del}</span>
              </div>
            );
          })}
        </div>
      )}
      {preview?.ok && preview.held.map(h => {
        const tone = h.decision === 'send' ? 'var(--color-error)' : h.decision === 'out' ? 'var(--color-success)' : 'var(--color-warning)';
        const head = h.decision === 'pending' ? `Held back: ${GROUP_BY_ID[h.group as SyncGroupId]?.label.toLowerCase() ?? h.group} "${h.name}" looks like it holds ${h.hit.kind}`
          : h.decision === 'out' ? `Kept out: "${h.name}" stays on this machine`
            : `Will be sent: "${h.name}", ${h.hit.kind} and all`;
        return (
          <div key={h.key} className="gs-hold" style={{ '--h': tone } as React.CSSProperties}>
            <span className="gs-hold-dot" aria-hidden />
            <span className="gs-hold-text">
              {head}
              <code>line {h.hit.line}: {h.hit.preview}</code>
            </span>
            {h.decision !== 'out' && <ButtonView size="sm" variant="secondary" accentColor="var(--color-success)" onClick={() => decide(h.key, 'out')}>Keep it out</ButtonView>}
            {h.decision !== 'send' && <ButtonView size="sm" variant="ghost" accentColor="var(--color-error)" onClick={() => decide(h.key, 'send')}>Send it anyway</ButtonView>}
          </div>
        );
      })}
      {pending > 0 && (
        <span className="text-[11px] text-[var(--color-text-muted)]">
          Held items are left out of every sync until you decide; changing one asks again.
        </span>
      )}
    </Section>
  );
}

// ─── What each remote gets ───────────────────────────────────────────────────

export interface ScratchFolderInfo { id: string; name: string; files: number }

export function WhatEachRemoteGets({ values, remotes, scratchFolders }: {
  values: Record<string, boolean | undefined>; remotes: RemoteTeamInfo[]; scratchFolders: ScratchFolderInfo[];
}) {
  const teams = remotes.filter(r => r.id !== 'main');
  const [picking, setPicking] = useState<string | null>(null);
  if (!teams.length) return null;

  const setShares = (id: string, patch: { kit?: boolean; folders?: string[] }) => postMsg({ type: 'gitSync:teamShares', id, ...patch });
  const folderText = (t: RemoteTeamInfo) => {
    const f = t.shareScratchFolders ?? [];
    if (!f.length) return 'No folders';
    return f.length === 1 ? `Folder: ${f[0].name}` : `${f.length} folders`;
  };
  const rest = SYNC_GROUP_INFO.filter(g => g.id !== 'workspaces' && g.id !== 'dk8sKit' && g.id !== 'scratchpads');
  const pickingTeam = teams.find(t => t.id === picking);

  return (
    <Section icon={<UsersIcon size={17} />} color="var(--color-method-patch)" title="What each remote gets"
      sub="Your own remote takes what is switched on. A team remote takes only what you share with it: workspaces, chosen in each workspace's Share dialog, and here your dk8s kit and scratchpad folders.">
      <div style={{ overflowX: 'auto' }}>
        <table className="gs-table">
          <thead>
            <tr>
              <th scope="col">What</th>
              <th scope="col" style={{ color: 'var(--color-success)' }}>Your remote</th>
              {teams.map(t => <th key={t.id} scope="col" style={{ color: 'var(--color-info)' }}>{t.name}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Workspaces</td>
              <td className={values.syncWorkspaces !== false ? 'gs-yes' : 'gs-no'}>Sent</td>
              {teams.map(t => <td key={t.id} className={t.sharedByMe ? 'gs-shared' : 'gs-no'}>{t.sharedByMe ? `${t.sharedByMe} shared` : 'None shared'}</td>)}
            </tr>
            <tr>
              <td>Dk8s kit</td>
              <td className={values.syncDk8sKit ? 'gs-yes' : 'gs-no'}>{values.syncDk8sKit ? 'Sent' : 'Not sent'}</td>
              {teams.map(t => (
                <td key={t.id}>
                  <span className="gs-cell-switch">
                    <ToggleSwitchView size="sm" checked={t.shareKit === true} accentColor="var(--color-info)"
                      onChange={(on: boolean) => setShares(t.id, { kit: on })} testId={`gs-team-kit-${t.id}`} />
                    <span className={t.shareKit ? 'gs-shared' : 'gs-no'}>
                      {t.shareKit ? 'Shared' : t.sharedByMe ? 'With shared workspaces' : 'Not shared'}
                    </span>
                  </span>
                </td>
              ))}
            </tr>
            <tr>
              <td>Scratchpads</td>
              <td className={values.syncScratchpads ? 'gs-yes' : 'gs-no'}>{values.syncScratchpads ? 'Sent' : 'Not sent'}</td>
              {teams.map(t => (
                <td key={t.id}>
                  <button type="button" className={`gs-cell-btn ${(t.shareScratchFolders ?? []).length ? 'gs-shared' : 'gs-no'}`}
                    aria-expanded={picking === t.id} onClick={() => setPicking(picking === t.id ? null : t.id)}>
                    {folderText(t)}
                  </button>
                </td>
              ))}
            </tr>
            {rest.map(g => (
              <tr key={g.id}>
                <td>{g.label}</td>
                <td className={values[g.key] ? 'gs-yes' : 'gs-no'}>{values[g.key] ? 'Sent' : 'Not sent'}</td>
                {teams.map(t => <td key={t.id} className="gs-no">-</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pickingTeam && (
        <div className="gs-teampick">
          <span className="gs-note"><b>Scratchpad folders {pickingTeam.name} gets</b></span>
          {scratchFolders.length === 0 && <span className="gs-note">You have no scratchpad folders yet. Make one in Scratchpads, then pick it here.</span>}
          <div className="gs-pick" style={{ paddingLeft: 0 }}>
            {scratchFolders.map(f => {
              const chosen = (pickingTeam.shareScratchFolders ?? []).some(x => x.id === f.id);
              return (
                <label key={f.id}>
                  <CheckboxView size="sm" accentColor="var(--color-info)" checked={chosen}
                    onChange={(on: boolean) => {
                      const now = (pickingTeam.shareScratchFolders ?? []).map(x => x.id).filter(id => id !== f.id);
                      setShares(pickingTeam.id, { folders: on ? [...now, f.id] : now });
                    }} />
                  {f.name} <span className="gs-inv-meta">{f.files} file{f.files === 1 ? '' : 's'}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <span className="gs-note">
        A team gets the dk8s kit as loggers with their determinants, field readers and forward sets; connectivity tests
        stay on your own remote. A scratchpad that looks like it holds a token never goes to a team, whatever you
        decided for your own remote.
      </span>
    </Section>
  );
}

// ─── From your teams ─────────────────────────────────────────────────────────

interface TeamOffer {
  ownerId: string;
  ownerName: string;
  teams: string[];
  kit?: { loggers: boolean; fields: boolean; forwardSets: boolean; following: boolean };
  folders: { id: string; name: string; files: number; held: number; copied: boolean; changed: boolean }[];
}

function kitParts(k: NonNullable<TeamOffer['kit']>): string {
  const parts = [k.loggers && 'loggers and determinants', k.fields && 'field readers', k.forwardSets && 'forward sets'].filter(Boolean);
  return parts.join(', ') || 'nothing yet';
}

export function FromYourTeams({ remotes }: { remotes: RemoteTeamInfo[] }) {
  const hasTeams = remotes.some(r => r.id !== 'main');
  const [offers, setOffers] = useState<TeamOffer[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const addToast = useToastStore(s => s.addToast);

  useEffect(() => {
    if (!hasTeams) return;
    postMsg({ type: 'gitSync:teamOffers' });
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'gitSync:teamOffersData') setOffers(Array.isArray(e.data.offers) ? e.data.offers : []);
      if (e.data?.type === 'gitSync:syncResult' || e.data?.type === 'gitSync:autoSyncTick') postMsg({ type: 'gitSync:teamOffers' });
      if (e.data?.type === 'gitSync:teamOfferResult') {
        setBusy(null);
        addToast({ type: e.data.result.ok ? 'success' : 'error', message: e.data.result.message });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [hasTeams, addToast]);

  if (!hasTeams) return null;
  const kitInfo = GROUP_BY_ID.dk8sKit;
  const padInfo = GROUP_BY_ID.scratchpads;

  return (
    <Section icon={<UsersIcon size={17} />} color="var(--color-info)" title="From your teams"
      sub="What teammates share with your teams beyond workspaces, as of the last sync. A dk8s kit you use shows beside your own and changes when theirs does. A scratchpad folder comes in as a copy that is yours to edit.">
      {offers === null && <span className="text-[11.5px] text-[var(--color-text-muted)]">Reading your teams…</span>}
      {offers?.length === 0 && (
        <span className="text-[11.5px] text-[var(--color-text-muted)]">
          Nothing yet. When a teammate shares their dk8s kit or a scratchpad folder with one of your teams, it shows here after a sync.
        </span>
      )}
      {offers && offers.length > 0 && (
        <div className="gs-rows">
          {offers.map(o => (
            <div key={o.ownerId} className="gs-offer">
              <div className="gs-offer-who"><b>{o.ownerName}</b><span>on {o.teams.join(', ')}</span></div>
              {o.kit && (
                <div className="gs-offer-row">
                  <span className="gs-card-tile" style={{ '--c': kitInfo.color } as React.CSSProperties} aria-hidden>{kitInfo.icon(13)}</span>
                  <span className="gs-offer-what"><b>Dk8s kit</b><span>{kitParts(o.kit)}</span></span>
                  <span className="gs-cell-switch">
                    <span className={o.kit.following ? 'gs-shared' : 'gs-no'}>{o.kit.following ? 'In use' : 'Not used'}</span>
                    <ToggleSwitchView size="sm" checked={o.kit.following} accentColor={kitInfo.color} disabled={busy !== null}
                      onChange={(on: boolean) => { setBusy(`kit:${o.ownerId}`); postMsg({ type: 'gitSync:followKit', ownerId: o.ownerId, on }); }}
                      testId={`gs-follow-kit-${o.ownerId}`} />
                  </span>
                </div>
              )}
              {o.folders.map(f => (
                <div key={f.id} className="gs-offer-row">
                  <span className="gs-card-tile" style={{ '--c': padInfo.color } as React.CSSProperties} aria-hidden>{padInfo.icon(13)}</span>
                  <span className="gs-offer-what">
                    <b>{f.name}</b>
                    <span>
                      {f.files} file{f.files === 1 ? '' : 's'}
                      {f.held > 0 && `, ${f.held} kept back by ${o.ownerName} because ${f.held === 1 ? 'it looks' : 'they look'} like ${f.held === 1 ? 'it holds' : 'they hold'} a token`}
                      {f.copied && (f.changed ? '. Changed since your copy' : '. Your copy is up to date')}
                    </span>
                  </span>
                  {(!f.copied || f.changed) && (
                    <ButtonView size="sm" variant={f.copied ? 'secondary' : 'primary'} accentColor={padInfo.color} disabled={busy !== null}
                      onClick={() => { setBusy(`pad:${o.ownerId}:${f.id}`); postMsg({ type: 'gitSync:copyTeamFolder', ownerId: o.ownerId, folderId: f.id }); }}>
                      {f.copied ? 'Update my copy' : 'Add a copy'}
                    </ButtonView>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

// ─── Go back to an earlier sync ──────────────────────────────────────────────

interface LogEntry { sha: string; at: string; files: number; groups: { group: string; label: string }[] }

export function GoBack({ ready, syncing }: { ready: boolean; syncing: boolean }) {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const addToast = useToastStore(s => s.addToast);

  useEffect(() => {
    if (ready) postMsg({ type: 'gitSync:log' });
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'gitSync:logData') setLog(e.data.entries);
      if (e.data?.type === 'gitSync:syncResult' || e.data?.type === 'gitSync:autoSyncTick') postMsg({ type: 'gitSync:log' });
      if (e.data?.type === 'gitSync:restoreResult') {
        setBusy(false);
        addToast({ type: e.data.result.ok ? 'success' : 'error', message: e.data.result.message });
        if (e.data.result.ok) setOpen(null);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [ready, addToast]);

  if (!ready) return null;
  const startRestore = (e: LogEntry) => {
    setOpen(open === e.sha ? null : e.sha);
    setPicked(new Set(e.groups.map(g => g.group)));
  };
  const restore = (sha: string) => {
    setBusy(true);
    postMsg({ type: 'gitSync:restore', sha, groups: [...picked] });
  };

  return (
    <Section icon={<RotateIcon size={17} />} color="var(--color-success)" title="Go back to an earlier sync"
      sub="Restore asks which groups, and keeps today's copy of them in the Bin, so a restore can be undone too. Items made since stay.">
      {log === null && <span className="text-[11.5px] text-[var(--color-text-muted)]">Reading your syncs…</span>}
      {log?.length === 0 && <span className="text-[11.5px] text-[var(--color-text-muted)]">No syncs of yours in this repo yet.</span>}
      {log && log.length > 0 && (
        <div className="gs-log">
          {log.map((e, i) => {
            const first = GROUP_BY_ID[e.groups[0]?.group as SyncGroupId];
            return (
              <div key={e.sha} className="gs-log-row">
                <span className="gs-log-dot" style={{ '--c': first?.color ?? 'var(--color-text-muted)' } as React.CSSProperties} aria-hidden />
                <span className="gs-log-when">{whenText(e.at)}</span>
                <span className="gs-log-what">
                  {e.groups.length ? e.groups.map(g => g.label.toLowerCase()).join(', ') : 'workspace names and colours'}
                  {i === 0 ? ' · latest' : ''}
                </span>
                {i > 0 && (
                  <ButtonView size="sm" variant="ghost" accentColor={ACCENT} disabled={syncing || busy} onClick={() => startRestore(e)}>
                    {open === e.sha ? 'Cancel' : 'Restore…'}
                  </ButtonView>
                )}
                {open === e.sha && (
                  <div className="gs-pick">
                    {SYNC_GROUP_INFO.map(g => (
                      <label key={g.id}>
                        <CheckboxView size="sm" accentColor={ACCENT} checked={picked.has(g.id)}
                          onChange={(on: boolean) => setPicked(prev => { const n = new Set(prev); if (on) n.add(g.id); else n.delete(g.id); return n; })} />
                        {g.label}
                      </label>
                    ))}
                    <ButtonView size="sm" variant="primary" accentColor={ACCENT} disabled={!picked.size || busy} onClick={() => restore(e.sha)}>
                      {busy ? 'Restoring…' : `Restore ${picked.size} group${picked.size === 1 ? '' : 's'}`}
                    </ButtonView>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

// ─── A new machine ───────────────────────────────────────────────────────────

interface InventoryGroup { group: SyncGroupId; label: string; bytes: number; files: number; lastSyncedAt: string | null; on: boolean }
interface Inventory { ok: boolean; message?: string; fresh: boolean; groups: InventoryGroup[] }

export function NewMachine({ ready, syncing }: { ready: boolean; syncing: boolean }) {
  const [inv, setInv] = useState<Inventory | null>(null);
  const [looking, setLooking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bringing, setBringing] = useState(false);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'gitSync:inventoryData') {
        const next = e.data.inventory as Inventory;
        setInv(next);
        setLooking(false);
        setPicked(new Set(next.groups.map(g => g.group)));
      }
      if (e.data?.type === 'gitSync:syncResult') { setBringing(false); if (e.data.result?.ok) setInv(null); }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  if (!ready) return null;
  const total = inv?.groups.filter(g => picked.has(g.group)).length ?? 0;
  return (
    <Section icon={<LaptopDeviceIcon size={17} />} color="var(--color-info)" title="A new machine, set up in one go"
      sub="Daakia lists what your folder on the remote holds, by group, with sizes and when each was last synced. Tick what to bring in; the rest stays on the remote, untouched, until you switch it on."
      right={
        <ButtonView size="sm" variant="secondary" accentColor={ACCENT} iconLeft={<CalendarIcon size={12} />} disabled={looking || syncing} onClick={() => { setLooking(true); postMsg({ type: 'gitSync:inventory' }); }}>
          {looking ? 'Looking…' : inv ? 'Look again' : 'See what is on your remote'}
        </ButtonView>
      }>
      {inv && !inv.ok && <span className="text-[11.5px] text-[var(--color-warning)]">{inv.message}</span>}
      {inv?.ok && inv.groups.length === 0 && (
        <span className="text-[11.5px] text-[var(--color-text-muted)]">
          Nothing of yours on this remote yet. If you sync from another computer, use its sync id above (Use my ID from another computer), then look again.
        </span>
      )}
      {inv?.ok && inv.groups.length > 0 && (
        <>
          {!inv.fresh && (
            <span className="gs-note">
              <WarningTriangleIcon size={13} style={{ color: 'var(--color-warning)', flex: 'none', marginTop: 2 }} />
              <span>This machine already syncs as this id. Bringing in switches the unticked groups off here; they stay on the remote as they are.</span>
            </span>
          )}
          <div className="gs-inv">
            {inv.groups.map(g => {
              const info = GROUP_BY_ID[g.group];
              return (
                <label key={g.group} className={picked.has(g.group) ? 'is-on' : undefined}>
                  <CheckboxView size="sm" accentColor={ACCENT} checked={picked.has(g.group)}
                    onChange={(on: boolean) => setPicked(prev => { const n = new Set(prev); if (on) n.add(g.group); else n.delete(g.group); return n; })} />
                  <span className="flex flex-col gap-0.5 min-w-0">
                    <span className="gs-inv-name" style={{ color: info?.color }}>{g.label}</span>
                    <span className="gs-inv-meta">{formatBytes(g.bytes)} · {whenText(g.lastSyncedAt)}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <div>
            <ButtonView size="md" variant="primary" accentColor={ACCENT} disabled={!total || bringing || syncing}
              onClick={() => { setBringing(true); postMsg({ type: 'gitSync:bringIn', groups: [...picked] }); }}>
              {bringing ? 'Bringing in…' : `Bring in ${total} group${total === 1 ? '' : 's'}`}
            </ButtonView>
          </div>
        </>
      )}
    </Section>
  );
}
