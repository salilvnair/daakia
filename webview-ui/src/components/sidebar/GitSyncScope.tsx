/**
 * What goes into your folder on each sync: a card per group, with what it
 * carries and what it leaves behind, and a switch. Every group goes to your
 * own remote only; a team remote gets the workspaces you share with it.
 */
import { ToggleSwitchView } from '@salilvnair/dui';
import { LayersIcon } from '../../icons';
import { SYNC_GROUP_INFO, NEVER_SYNCED, type SyncGroupInfo } from './git-sync-groups';
import './git-sync.css';

export function GitSyncScope({ values, onToggle }: {
  values: Record<string, boolean | undefined>;
  onToggle: (key: string, on: boolean) => void;
}) {
  const on = (g: SyncGroupInfo) => values[g.key] === true;
  const count = SYNC_GROUP_INFO.filter(on).length;
  return (
    <section className="gs-section" aria-labelledby="gs-scope-title">
      <div className="gs-head">
        <span className="gs-tile" style={{ '--c': 'var(--color-settings)' } as React.CSSProperties}><LayersIcon size={17} /></span>
        <div className="min-w-0">
          <h3 id="gs-scope-title" className="gs-title">Sync</h3>
          <p className="gs-sub">
            What goes into your folder on each sync, all of it to your own remote only. Anyone who can clone the repo can
            read the files, so every group says what leaves this machine and what stays.
          </p>
        </div>
        <span className="gs-count">{count} of {SYNC_GROUP_INFO.length} synced</span>
      </div>

      <div className="gs-legend">
        <span><i className="gs-badge" style={{ '--b': 'var(--color-success)' } as React.CSSProperties}>Redacted</i> credentials taken out before it leaves</span>
        <span><i className="gs-badge" style={{ '--b': 'var(--color-warning)' } as React.CSSProperties}>Checked</i> scanned; anything like a token is held back for you to decide</span>
      </div>

      <Cards items={SYNC_GROUP_INFO} on={on} onToggle={onToggle} />

      <div className="gs-grouptitle"><b>Never synced, and why</b></div>
      <div className="gs-never">
        {NEVER_SYNCED.map(n => <div key={n.name}><b>{n.name}.</b> {n.why}</div>)}
      </div>
    </section>
  );
}

function Cards({ items, on, onToggle }: {
  items: SyncGroupInfo[];
  on: (g: SyncGroupInfo) => boolean; onToggle: (key: string, on: boolean) => void;
}) {
  return (
    <>
      <div className="gs-cards">
        {items.map(g => (
          <div key={g.id} className={`gs-card${on(g) ? ' is-on' : ''}`} style={{ '--c': g.color } as React.CSSProperties}>
            <div className="gs-card-top">
              <span className="gs-card-tile" aria-hidden>{g.icon(14)}</span>
              <span className="gs-card-name">{g.label}</span>
              <ToggleSwitchView checked={on(g)} onChange={v => onToggle(g.key, v)} size="sm" accentColor={g.color}
                testId={`gs-toggle-${g.id}`} />
            </div>
            <div className="gs-card-what">{g.carries}</div>
            <div className="gs-card-left">{g.leaves}</div>
            {(g.redacted || g.checked) && (
              <div className="gs-badges">
                {g.redacted && <i className="gs-badge" style={{ '--b': 'var(--color-success)' } as React.CSSProperties}>Redacted</i>}
                {g.checked && <i className="gs-badge" style={{ '--b': 'var(--color-warning)' } as React.CSSProperties}>Checked</i>}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
