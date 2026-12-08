/**
 * Format | Single line | Wrap — the one control every body editor carries.
 *
 * It replaced a wand icon that said nothing until you hovered it, was offered
 * in some protocols and not others, and could only go one way. Format and
 * Single line are actions on the text; Wrap is a view setting, pressed or not,
 * and one choice for every body editor in every protocol.
 */
import { useAppSettingsStore } from '../../../store/app-settings-store';
import { useToastStore } from '../../../store/toast-store';
import { canFormat, formatBody, singleLineBody, languageName } from '../../../services/body-format';
import { CodeIcon, ShorterLinesIcon, WrapLinesIcon } from '../../../icons';

/** For an EditorView's `wordWrap`: what the Wrap toggle says. */
export function useBodyWrap(): boolean {
  return useAppSettingsStore(s => !!s.settings.bodyWordWrap);
}

interface Props {
  /** The editor's language. Format and Single line show for json, xml and graphql; Wrap always. */
  language: string | undefined;
  value: string;
  onChange: (next: string) => void;
  /** The protocol's colour, for Wrap when it is on. */
  accentColor?: string;
}

const SEG = 'flex items-center gap-1.5 px-2 bg-transparent border-0 text-[11.5px] whitespace-nowrap cursor-pointer '
  + 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] '
  + 'disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent '
  + 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]';

export function BodyFormatBar({ language, value, onChange, accentColor = 'var(--color-primary)' }: Props) {
  const wrap = useAppSettingsStore(s => s.settings.bodyWordWrap);
  const save = useAppSettingsStore(s => s.save);
  const formattable = canFormat(language);
  const empty = !value.trim();

  const apply = (how: 'format' | 'single') => {
    if (!canFormat(language) || empty) return;
    const next = how === 'format' ? formatBody(value, language) : singleLineBody(value, language);
    if (next === null) {
      useToastStore.getState().addToast({ type: 'warning', message: `Not valid ${languageName(language)}, so it was left as it is.` });
      return;
    }
    if (next !== value) onChange(next);
  };

  return (
    <div role="group" aria-label="Body format"
         className="inline-flex items-stretch h-[24px] rounded-md border border-[var(--color-surface-border)] overflow-hidden flex-shrink-0">
      {formattable && (
        <>
          <button type="button" className={SEG} disabled={empty} onClick={() => apply('format')}
                  title="Indent it, one item to a line">
            <CodeIcon size={12} /> Format
          </button>
          <button type="button" className={`${SEG} border-l border-solid border-[var(--color-surface-border)]`} disabled={empty}
                  onClick={() => apply('single')} title="All of it on one line">
            <ShorterLinesIcon size={12} /> Single line
          </button>
        </>
      )}
      <button type="button" aria-pressed={wrap}
              className={`${SEG} ${formattable ? 'border-l border-solid border-[var(--color-surface-border)]' : ''}`}
              style={wrap ? { color: accentColor, background: `color-mix(in srgb, ${accentColor} 12%, transparent)` } : undefined}
              onClick={() => save({ bodyWordWrap: !wrap })}
              title={wrap ? 'Long lines wrap. Click to scroll them instead' : 'Long lines scroll. Click to wrap them'}>
        <WrapLinesIcon size={12} /> Wrap
      </button>
    </div>
  );
}
