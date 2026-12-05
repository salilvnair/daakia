/**
 * The right-click menu on a Quick Search hit, and the one under Download….
 *
 * Drawn inside the dialog rather than with a dui dropdown: those draw on
 * `document.body`, and a pick from one counts as a click outside the modal.
 * Escape and a click elsewhere close this and leave the dialog where it was.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { customAmount, MAX_LINES_EITHER_SIDE, MAX_MINUTES_EITHER_SIDE, type AroundSpec } from './hit-download';
import { ACCENT } from './tone';

export type MenuEntry =
  | { kind: 'item'; label: string; note?: string; onPick: () => void; disabled?: boolean; title?: string }
  | { kind: 'sep' }
  | { kind: 'custom'; minutes: boolean; onPick: (spec: AroundSpec) => void };

interface Props {
  x: number;
  y: number;
  title: string;
  sub?: string;
  entries: MenuEntry[];
  onClose: () => void;
}

const ROW: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box',
  padding: '6px 10px', borderRadius: 5, border: 'none', background: 'transparent',
  color: 'var(--color-text-primary)', font: 'inherit', fontSize: 12, textAlign: 'left', cursor: 'pointer',
};

export function HitDownloadMenu({ x, y, title, sub, entries, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [customOpen, setCustomOpen] = useState(false);

  /* Kept on screen: a hit near the bottom opens the menu upwards. */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
  }, [x, y, customOpen]);

  useEffect(() => {
    /* Capture, on the window, so the dialog's own Escape never hears it. */
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
    };
  }, [onClose]);

  return (
    <div ref={ref} role="menu" aria-label={title}
         onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}
         style={{
           position: 'fixed', left: pos.left, top: pos.top, zIndex: 10001, width: 320,
           padding: 5, borderRadius: 8, background: 'var(--color-surface)',
           border: '1px solid var(--color-surface-border)', boxShadow: '0 16px 40px rgba(0,0,0,.45)',
           fontFamily: 'var(--font-sans, inherit)',
         }}>
      <div style={{ padding: '6px 10px 7px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--color-text-primary)' }}>{title}</span>
        {sub && (
          <span className="truncate" title={sub}
                style={{ fontSize: 11, color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono, monospace)' }}>
            {sub}
          </span>
        )}
      </div>
      {entries.map((e, i) => {
        if (e.kind === 'sep') {
          return <div key={i} aria-hidden style={{ height: 1, margin: '4px 6px', background: 'var(--color-surface-border)' }} />;
        }
        if (e.kind === 'custom') {
          return (
            <div key={i}>
              <button type="button" role="menuitem" aria-expanded={customOpen}
                      onClick={() => setCustomOpen(o => !o)}
                      className="hover:bg-[var(--color-surface-hover)]" style={ROW}>
                <span style={{ flex: 1 }}>Custom…</span>
                <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                  {e.minutes ? 'lines or minutes' : 'lines'}
                </span>
              </button>
              {customOpen && <CustomRange minutes={e.minutes} onPick={e.onPick} />}
            </div>
          );
        }
        return (
          <button key={i} type="button" role="menuitem" disabled={e.disabled} title={e.title}
                  onClick={() => { e.onPick(); onClose(); }}
                  className="hover:bg-[var(--color-surface-hover)] disabled:opacity-50 disabled:cursor-default"
                  style={ROW}>
            <span style={{ flex: 1 }}>{e.label}</span>
            {e.note && (
              <span style={{ fontSize: 11, color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                {e.note}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function CustomRange({ minutes, onPick }: { minutes: boolean; onPick: (spec: AroundSpec) => void }) {
  const [unit, setUnit] = useState<'lines' | 'minutes'>('lines');
  const [before, setBefore] = useState('300');
  const [after, setAfter] = useState('300');
  const cap = unit === 'lines' ? MAX_LINES_EITHER_SIDE : MAX_MINUTES_EITHER_SIDE;
  const b = customAmount(before, cap);
  const a = customAmount(after, cap);
  const pickUnit = (u: 'lines' | 'minutes') => {
    setUnit(u);
    if (u === 'minutes') { setBefore('5'); setAfter('5'); } else { setBefore('300'); setAfter('300'); }
  };
  const field: React.CSSProperties = {
    width: 70, height: 26, boxSizing: 'border-box', padding: '0 7px', borderRadius: 5,
    border: '1px solid var(--color-surface-border)', background: 'var(--color-input-bg, var(--color-bg))',
    color: 'var(--color-text-primary)', font: 'inherit', fontSize: 12, fontVariantNumeric: 'tabular-nums',
  };
  const seg = (on: boolean): React.CSSProperties => ({
    padding: '3px 10px', border: 'none', font: 'inherit', fontSize: 11.5, cursor: 'pointer',
    background: on ? `color-mix(in srgb, ${ACCENT} 18%, transparent)` : 'transparent',
    color: on ? ACCENT : 'var(--color-text-secondary)', fontWeight: on ? 600 : 400,
  });
  return (
    <form onSubmit={ev => { ev.preventDefault(); if (a + b > 0) onPick({ kind: unit, before: b, after: a }); }}
          style={{ margin: '2px 6px 6px', padding: 9, borderRadius: 6, display: 'flex', flexDirection: 'column', gap: 8,
                   background: 'var(--color-surface-hover)', border: '1px solid var(--color-surface-border)' }}>
      {minutes && (
        <div role="radiogroup" aria-label="Measure in" style={{ display: 'flex', alignSelf: 'flex-start', borderRadius: 5, overflow: 'hidden', border: '1px solid var(--color-surface-border)' }}>
          <button type="button" role="radio" aria-checked={unit === 'lines'} style={seg(unit === 'lines')} onClick={() => pickUnit('lines')}>Lines</button>
          <button type="button" role="radio" aria-checked={unit === 'minutes'} style={seg(unit === 'minutes')} onClick={() => pickUnit('minutes')}>Minutes</button>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>before
          <input inputMode="numeric" value={before} onChange={ev => setBefore(ev.target.value)} style={field} autoFocus />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>after
          <input inputMode="numeric" value={after} onChange={ev => setAfter(ev.target.value)} style={field} />
        </label>
      </div>
      <button type="submit" disabled={a + b === 0}
              style={{ alignSelf: 'flex-end', padding: '4px 12px', borderRadius: 5, border: 'none', cursor: 'pointer',
                       font: 'inherit', fontSize: 12, fontWeight: 600, background: ACCENT, color: 'var(--color-bg, #111)',
                       opacity: a + b === 0 ? 0.5 : 1 }}>
        Download
      </button>
    </form>
  );
}
