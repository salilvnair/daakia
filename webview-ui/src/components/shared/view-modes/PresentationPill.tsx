/**
 * The one control presentation mode leaves on screen: the text size, and the
 * way out. Faint until the pointer comes near it, so it is not in the picture
 * somebody is presenting.
 */
import { useAppSettingsStore } from '../../../store/app-settings-store';
import { useFocusStore, modeKeys, PRESENT_DEFAULT, PRESENT_MAX, PRESENT_MIN } from '../../../store/focus-store';
import { ZoomInIcon, ZoomOutIcon } from '@salilvnair/dui';
import { PresentationIcon } from '../../../icons';
import './view-modes.css';

export function PresentationPill() {
  const pct = useAppSettingsStore(s => s.settings.presentationZoom) ?? PRESENT_DEFAULT;
  const { zoomBy, exit } = useFocusStore.getState();
  const exitKeys = modeKeys('view.exit-mode');
  return (
    <div className="dk-present-pill" role="toolbar" aria-label="Presentation">
      <PresentationIcon size={14} className="dk-present-pill__icon" />
      <button type="button" className="dk-present-pill__step" onClick={() => zoomBy(-1)} disabled={pct <= PRESENT_MIN}
              title={`Smaller text${modeKeys('view.present-smaller') ? ` (${modeKeys('view.present-smaller')})` : ''}`} aria-label="Smaller text">
        <ZoomOutIcon size={14} />
      </button>
      <span className="dk-present-pill__pct" aria-live="polite">{pct}%</span>
      <button type="button" className="dk-present-pill__step" onClick={() => zoomBy(1)} disabled={pct >= PRESENT_MAX}
              title={`Larger text${modeKeys('view.present-larger') ? ` (${modeKeys('view.present-larger')})` : ''}`} aria-label="Larger text">
        <ZoomInIcon size={14} />
      </button>
      <button type="button" className="dk-present-pill__exit" onClick={exit} title="Leave presentation mode">
        Exit {exitKeys && <kbd>{exitKeys}</kbd>}
      </button>
    </div>
  );
}
