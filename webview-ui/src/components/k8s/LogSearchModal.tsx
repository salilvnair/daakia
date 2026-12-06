/**
 * Search several pods' logs at once.
 *
 * The results list is virtualised and hand-rolled rather than a Monaco
 * instance: Monaco holds a full text model per editor and has no notion of
 * "grouped by pod", so a dozen pods of results would be both heavier and less
 * useful than a flat list that knows what it is showing.
 *
 * Rows are flattened once, up front — headers and matches in one array — so
 * scrolling is a slice of a flat list rather than a nested map over groups on
 * every frame.
 */
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  ModalView, ButtonView, SearchInputView, CheckboxView, SelectInputView,
  SegmentedControlView, FilterInputView, SearchFieldView, EmptyStateView,
  CheckSquareIcon, EmptySquareIcon, BadgeChipView, IconSize } from '@salilvnair/dui';
import {
  SearchIcon, SpinnerIcon, WarningTriangleIcon, ChevronDownIcon, ChevronRightIcon,
  FolderExportIcon, FilterIcon, ClockIcon, CodeIcon, RefreshIcon, StopSquareIcon,
  CheckCircleIcon, CloseCircleIcon,
} from '../../icons';
import { useResultTabStore } from '../../store/dk8s-result-tab-store';
import { useTabsStore } from '../../store/tabs-store';
import { useK8sStore } from '../../store/k8s-store';
import { useFavoriteKeys, starredView } from '../../store/dk8s-favorites-store';
import { useFileSearch, FileSearchResults, type HitTarget } from './FileSearchPane';
import { literalOf } from './search-pattern';
import { FileViewer } from './FileViewer';
import { TimeWindowPicker, describeWindow, windowError } from './TimeWindow';
import { ExportSearchModal } from './ExportSearchModal';
import { postMsg } from '../../vscode';
import {
  useDk8sSearchStore, groupKey, type SearchMatch, type PodGroup, type PvFileResult,
} from '../../store/dk8s-search-store';
import { levelColor } from './log-view';
import { severityOf, severityColor, shortAge, workloadColor } from './pod-view';
import { softPrimary } from './button-style';

import { ACCENT, MUTED } from './tone';
import { mergeContext } from './search-context';
import { HitDownloadMenu, type MenuEntry } from './HitDownloadMenu';
import { MENU } from '../shared/menu/SurfaceMenu';
import { FileTextIcon, FileSearchIcon, LayersIcon, DownloadIcon, ExternalLinkIcon, CopyIcon } from '../../icons';
import {
  hitKey, hitKeysOf, pickedHits, aroundGroups, minutesPossible, livePods, tickedLabel,
  AROUND_CHOICES, type AroundSpec, type Picked,
} from './hit-download';
import { copyText } from '../shared/menu/SurfaceMenu';
import { logUiEvent } from '../../store/ui-audit-store';
import { useUiStateStore } from '../../store/ui-state-store';
import {
  logLineSettings, onLadder, contextLabel,
  ALL_LINES, searchDepthLabel, readsEverything,
} from './log-settings';
const ROW_H = 19;
const OVERSCAN = 20;

type Row =
  | { kind: 'header'; group: PodGroup }
  | { kind: 'file'; file: PvFileResult; pod: string; key: string }
  | { kind: 'context'; text: string; pod: string; key: string }
  | { kind: 'gap'; key: string }
  | { kind: 'match'; match: SearchMatch; key: string; group: PodGroup; hit: string };

/**
 * Flatten groups into a single row list.
 *
 * Done once per result change rather than per render: nesting maps inside the
 * virtualiser is what makes a "virtualised" list scroll like an unvirtualised
 * one.
 */
function buildRows(
  groups: PodGroup[], collapsed: string[], contextLines: number, filesOpen: string[],
): Row[] {
  const rows: Row[] = [];
  for (const group of groups) {
    const key = groupKey(group);
    rows.push({ kind: 'header', group });
    if (collapsed.includes(key)) continue;

    // Which archived files the hits came from. A pod's logs can be spread
    // across a week of rotated files, and "3 hits" says nothing about whether
    // they are from today or from the restart you are actually chasing.
    if (group.source === 'archive' && filesOpen.includes(key)) {
      for (const f of group.files ?? []) {
        rows.push({ kind: 'file', file: f, pod: group.result.pod, key: `${key}:${f.rel}` });
      }
    }
    /*
      The file, and the position in the list, both belong in a hit's key.

      A pod plus a line number is not unique in an archive: a week of rotated
      files each begin at line 1, so three hits on line 1 of three different
      days collided — React kept one row and dropped the others, or reused the
      wrong one on the next render. The index settles the last case, where one
      file genuinely has two hits reported at one line.

      Context comes merged, like grep -C: hits a line or two apart share their
      lines instead of each printing the other.
    */
    let lastId = `${key}:start`;
    let n = 0;
    for (const item of mergeContext(group.matches, contextLines)) {
      if (item.kind === 'match') {
        const m = item.match;
        lastId = `${m.pod}:${(m as { file?: string }).file ?? ''}:${m.line}:${item.index}`;
        rows.push({ kind: 'match', match: m, key: lastId, group, hit: hitKey(group, item.index) });
      } else if (item.kind === 'context') {
        rows.push({ kind: 'context', text: item.text, pod: group.result.pod, key: `${lastId}:c${n++}` });
      } else {
        rows.push({ kind: 'gap', key: `${lastId}:g${n++}` });
      }
    }
  }
  return rows;
}

function Highlighted({ text, hits }: { text: string; hits: [number, number][] }) {
  if (!hits.length) return <>{text}</>;
  const out: React.ReactNode[] = [];
  let at = 0;
  hits.forEach(([from, to], i) => {
    if (from > at) out.push(text.slice(at, from));
    out.push(
      <mark key={i} style={{
        background: `color-mix(in srgb, ${ACCENT} 38%, transparent)`,
        color: 'var(--color-text-primary)', borderRadius: 2, padding: '0 1px',
      }}>
        {text.slice(from, to)}
      </mark>,
    );
    at = to;
  });
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

function time(ts?: number): string {
  if (ts === undefined) return '';
  const d = new Date(ts);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * The one box every control in the results row is drawn in.
 *
 * They were built three different ways — a bare text button, a `ButtonView`
 * with accent props, and a `ButtonView` with an inline style — and read as
 * three different classes of thing sitting in a row. Same height, padding and
 * radius from one object; only the colour says what each one does.
 */
const BTN: React.CSSProperties = {
  height: 24,
  paddingLeft: 8,
  paddingRight: 8,
  borderRadius: 4,
  fontWeight: 600,
  whiteSpace: 'nowrap',
};

export function LogSearchModal({ onClose }: { onClose: () => void }) {
  /* Every "how many lines" ladder in this dialog, from Settings → DK8S → Logs. */
  const prefs = useUiStateStore(p => p.prefs);
  const lineSettings = useMemo(() => logLineSettings(prefs), [prefs]);

  const { pods, selected, openDetail, setDetailTab, openExplorerAt } = useK8sStore();
  const {
    options, running, progress, groups, summary, collapsed,
    picked, pickerOpen, setPicked, setPickerOpen,
    archiveSearched, scanningArchive, filesOpen, toggleFiles,
    setOptions, run, cancel, toggleCollapsed,
    timeWindow, setTimeWindow,
  } = useDk8sSearchStore();

  // A range whose end precedes its start cannot match anything. Better to say
  // so and hold the button than to run a search that is guaranteed to be empty
  // and let the empty result imply the logs are.
  const windowProblem = windowError(timeWindow);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(360);

  /*
    Which result groups are ticked for export.

    Separate from `picked`, which chooses what to SEARCH. Once a search has
    run, the interesting subset is usually smaller than what was scanned —
    twenty-eight pods go in and five come back with hits — so the thing you
    want to keep is picked from the results, not from the pod list.

    Undefined means "not touched yet", which is what lets the default be
    "every pod that matched" without having to re-tick them each time a search
    finishes with a different set.
  */
  const [exportOpen, setExportOpen] = useState(false);
  /*
    Which hits are ticked, for downloading the lines around them.

    One tick per hit; a pod's box ticks all of its hits. Nothing is ticked to
    begin with — a download is about the hits you chose, and "everything"
    already has its own button in Export.
  */
  const [tickedHits, setTickedHits] = useState<ReadonlySet<string>>(() => new Set());
  const [hitMenu, setHitMenu] = useState<
    | { x: number; y: number; kind: 'hit'; pick: Picked; hit: string }
    | { x: number; y: number; kind: 'sel' }
    | null>(null);

  /**
   * Which pods get searched.
   *
   * `picked` when the search chose its own — Search Everywhere starts from
   * inside one pod's log, where the grid's selection is not what you meant —
   * and the grid's selection otherwise, so opening this from the pod list
   * still just works.
   */
  const useGrid = picked.length === 0 && !pickerOpen;
  const chosen = useGrid
    ? pods.filter(p => selected.includes(p.uid))
    : pods.filter(p => picked.includes(p.uid));

  const [podFilter, setPodFilter] = useState('');
  /** The hit being read in place, over the results. */
  const [preview, setPreview] = useState<HitTarget | null>(null);
  /*
    How deep each pod walks, adjustable here too.

    Quick Search starts at `/` because it is opened without a pod in mind, so
    depth is the only thing standing between a name and a walk of every
    filesystem in the namespace. Announcing the cap and not offering it was the
    worst of both: you could see why a result was short and do nothing about it.
  */
  /* Any depth, as `find /` — the walk streams and Stop ends it. */
  const [fileDepth, setFileDepth] = useState(0);

  /*
    Logs or files, over the same pod selection.

    One panel rather than two: the pod picking, the pattern and the
    regex/case switches are identical either way, and the question people
    arrive with is "where is this", not "which subsystem should I ask".
  */
  const searchIn = useDk8sSearchStore(s => s.searchIn);
  const setSearchIn = useDk8sSearchStore(s => s.setSearchIn);
  const fileSearch = useFileSearch();
  /*
    The picker offers what the list behind it is showing.

    On the starred tab it offered every pod in the cluster, so the choice on
    screen had nothing to do with the four pods you had been looking at — and
    picking from thirty to search four is the work starring was meant to save.
    Falls back to everything when nothing is starred, which is the same rule
    the list itself follows.
  */
  const podScope = useK8sStore(s => s.podScope);
  const favKeys = useFavoriteKeys();
  const scoped = useMemo(() => {
    if (podScope !== 'fav') return pods;
    return starredView(pods, favKeys);
  }, [pods, podScope, favKeys]);

  const pickable = useMemo(() => {
    const q = podFilter.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(p =>
      p.name.toLowerCase().includes(q) || p.namespace.toLowerCase().includes(q));
  }, [pods, podFilter]);

  const rows = useMemo(
    () => buildRows(groups, collapsed, options.contextLines, filesOpen),
    [groups, collapsed, options.contextLines, filesOpen],
  );

  /*
    The pods that actually matched, and which of them are ticked.

    A group with zero hits is not offered: exporting "no matches from this pod"
    is a file nobody wants, and having it tickable makes the count in the
    button wrong.
  */
  const matchedKeys = useMemo(
    () => groups.filter(g => g.result.matched > 0 && !g.result.error).map(groupKey),
    [groups],
  );
  /* The pods Export writes: those with a ticked hit, or every one that matched. */
  const ticked = useMemo(() => {
    if (!tickedHits.size) return matchedKeys;
    const keys = new Set([...tickedHits].map(k => k.slice(0, k.lastIndexOf('|'))));
    return matchedKeys.filter(k => keys.has(k));
  }, [tickedHits, matchedKeys]);
  /*
    The pods behind the ticked rows, deduplicated.

    A pod ticked in both its halves is still one pod to export — the exporter
    writes each source it finds for the pods it is given, so handing it the
    same pod twice would write the same pair of files twice.
  */
  const tickedPods = useMemo(() => {
    const names = new Set(ticked.map((k: string) => k.slice(k.indexOf(':') + 1)));
    return pods.filter(p => names.has(p.name));
  }, [pods, ticked]);
  const picks = useMemo(() => pickedHits(groups, tickedHits), [groups, tickedHits]);
  const toggleHit = (key: string) => setTickedHits(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const groupTicked = (g: PodGroup) => g.matches.length > 0 && hitKeysOf(g).every(k => tickedHits.has(k));
  const toggleGroup = (g: PodGroup) => setTickedHits(prev => {
    const next = new Set(prev);
    const keys = hitKeysOf(g);
    if (keys.every(k => next.has(k))) keys.forEach(k => next.delete(k)); else keys.forEach(k => next.add(k));
    return next;
  });
  const tickAll = () => setTickedHits(new Set(
    groups.filter(g => g.result.matched > 0 && !g.result.error).flatMap(hitKeysOf),
  ));
  const clearTicks = () => { setTickedHits(new Set()); setHitMenu(null); };
  /* A new search is a new set of hits; ticks on the old ones mean nothing. */
  useEffect(() => { if (running) { setTickedHits(new Set()); setHitMenu(null); } }, [running]);

  const podInfo = useCallback((name: string, namespace: string) => {
    const p = pods.find(x => x.name === name && x.namespace === namespace);
    return p ? { containers: p.containers.map(c => c.name), workload: p.workload?.name } : undefined;
  }, [pods]);

  /**
   * Download for a set of hits: the lines around them, or the whole logs.
   *
   * The whole live log goes the way the pod list's Export goes, archive and
   * all. Everything else is the host's "around" export: the log is fetched
   * and only the windows around these hits are kept, one file per pod.
   */
  const download = useCallback((which: Picked[], spec: AroundSpec) => {
    if (!which.length) return;
    const live = livePods(which);
    logUiEvent('dk8s.logs_export', {
      kind: 'around', range: spec.kind === 'whole' ? 'whole' : `${spec.kind}:${spec.before}/${spec.after}`,
      hits: which.length, podCount: new Set(which.map(p => p.match.pod)).size,
      pods: [...new Set(which.map(p => p.match.pod))].slice(0, 25),
    });
    if (spec.kind === 'whole' && live.length) {
      postMsg({
        type: 'dk8s:exportLogs',
        targets: live.map(t => ({ ...t, ...(podInfo(t.pod, t.namespace) ?? { containers: [] }) })),
        options: {
          range: { kind: 'all' }, slice: { kind: 'all' },
          includePrevious: options.includePrevious, keepTimestamps: true,
        },
      });
      const archived = which.filter(p => p.group.source === 'archive');
      if (!archived.length) return;
      which = archived;
    }
    postMsg({ type: 'dk8s:exportAround', groups: aroundGroups(which, podInfo), around: spec, keepTimestamps: true });
  }, [podInfo, options.includePrevious]);

  /** The ranges, as menu rows, for a set of hits. */
  const rangeEntries = (which: Picked[], each: boolean): MenuEntry[] => {
    const archiveOnly = which.every(p => p.group.source === 'archive');
    const around = (n: number) => `${n.toLocaleString()} lines around ${each ? 'each' : 'this hit'}`;
    /* One colour a size, cool to warm as the file grows. */
    const SIZE_COLOR = ['var(--color-info)', 'var(--color-dk8s)', 'var(--color-success)', 'var(--color-warning)'];
    return [
      ...AROUND_CHOICES.map((n, i): MenuEntry => ({
        kind: 'item', label: around(n), note: `±${n.toLocaleString()}`,
        icon: <FileTextIcon size={15} />, color: SIZE_COLOR[i % SIZE_COLOR.length],
        description: `${n.toLocaleString()} before and ${n.toLocaleString()} after${each ? ', windows that touch merged' : ''}`,
        onPick: () => download(which, { kind: 'lines', before: n, after: n }),
      })),
      { kind: 'custom', minutes: minutesPossible(which), onPick: spec => { download(which, spec); setHitMenu(null); } },
      { kind: 'sep' },
      {
        kind: 'item',
        label: archiveOnly
          ? (each ? 'Each whole file' : 'The whole file')
          : (each ? 'Whole log of each pod' : 'Whole log of this pod'),
        note: each
          ? (n => `${n} pod${n === 1 ? '' : 's'}`)(new Set(which.map(p => p.match.pod)).size)
          : undefined,
        icon: <LayersIcon size={15} />, color: MENU.narrow,
        description: archiveOnly
          ? 'Every line of the file, up to 8 MB'
          : 'Everything the pod still holds. Kubernetes rotates it, so not forever',
        onPick: () => download(which, { kind: 'whole' }),
      },
    ];
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + viewportH) / ROW_H) + OVERSCAN);
  const slice = rows.slice(first, last);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewportH(el.clientHeight));
    ro.observe(el);
    setViewportH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const history = useDk8sSearchStore(s => s.history);
  const remember = useDk8sSearchStore(s => s.remember);
  const forget = useDk8sSearchStore(s => s.forget);
  const clearHistory = useDk8sSearchStore(s => s.clearHistory);

  /**
   * Run a search over a given set of pods.
   *
   * Takes its targets rather than reading `chosen`, because picking a remembered
   * search restores the pods and runs it in one gesture — and the state holding
   * that selection has not re-rendered yet at the moment the search starts. The
   * query is read from the store by `run`, so callers that change it must do so
   * before calling this; `setOptions` is synchronous, so that is enough.
   */
  const submitWith = useCallback((targets: typeof pods) => {
    if (targets.length === 0) return;
    /*
      Recorded here, where every search actually starts.

      It began at the Enter handler, which meant the footer's own Search button
      ran searches the history never heard about — the same search, remembered
      or not depending on which of the two controls you used. One chokepoint,
      so there is no second way to run something that skips it.
    */
    remember(useDk8sSearchStore.getState().options.query, targets, searchIn);
    if (searchIn === 'files') {
      /*
        Files search from `/`, not from a remembered path.

        Quick Search is opened without a pod in mind, so there is no current
        directory to inherit — and the depth cap in `find` is what keeps that
        honest rather than expensive.
      */
      fileSearch.run(
        targets.map(p => ({
          uid: p.uid, name: p.name, namespace: p.namespace, context: p.context!,
        })),
        useDk8sSearchStore.getState().options.query, '/', options.caseSensitive, fileDepth,
      );
      return;
    }
    run(targets.map(p => ({
      context: p.context!, namespace: p.namespace, pod: p.name,
      containers: p.containers.map(c => c.name),
      // Kubernetes' own answer for what this pod belongs to, so the archive
      // search does not have to guess it back out of the pod name.
      workload: p.workload?.name,
    })));
  }, [run, searchIn, fileSearch, options.caseSensitive, fileDepth, remember]);

  const submit = useCallback(() => submitWith(chosen), [submitWith, chosen]);

  /*
    Enter searches — once.

    This is the dialog-wide fallback, so that Enter works after ticking pods or
    changing a level chip, where focus is on something with no opinion about
    the key. The search box has its own `onSearch`, and Enter pressed there
    bubbles up to here as well: both handlers fired, two sweeps started on the
    host, and only the newer one was reachable by Stop.

    So anything that is itself a text field is left alone. The search box
    submits through `onSearch`; the pod filter narrows a list and Enter in it
    should not launch a search at all.
  */
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || running || !options.query.trim()) return;
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable) return;
    submit();
  };

  const jumpToPod = (m: SearchMatch) => {
    /*
      An archived hit opens the file, not the pod.

      The pod behind an archive hit has usually been replaced — that is why the
      log is on the volume in the first place — so sending you to a live log
      would either land on a different container or do nothing at all. The file
      opens in the editor at the line that matched.

      The pod travels with it all the same: the file lives inside a container,
      and this is the only way back in to fetch it.
    */
    const archive = m as SearchMatch & { source?: string; file?: string };
    if (archive.source === 'archive' && archive.file) {
      postMsg({
        type: 'dk8s:openLogFile',
        file: archive.file,
        line: m.line,
        pod: m.pod,
        namespace: m.namespace,
        context: m.context,
      });
      return;
    }

    const pod = pods.find(p => p.name === m.pod && p.namespace === m.namespace);
    if (!pod) return;
    // Not onClose(): that is the deliberate-exit path, which forgets where you
    // were. This one records it so the pod's Back returns to these results.
    useDk8sSearchStore.getState().jumpedToPod(scrollRef.current?.scrollTop ?? 0);
    /*
      Logs, at the line — not openDetail, which puts the pod back on the tab it
      was last read on. A pod last left on Ports opened on Ports, and the hit
      you clicked was nowhere on screen. A link to the line is what this is.
    */
    useK8sStore.getState().openPodLink(
      { pod: m.pod, namespace: m.namespace, context: m.context, ts: m.ts, text: m.text },
      { from: { kind: 'search' } },
    );
  };

  // Reopened from a pod's Back — put the list back where it was. One frame
  // late because the rows have to exist before there is anything to scroll.
  useEffect(() => {
    const y = useDk8sSearchStore.getState().resultScroll;
    if (!y) return;
    const id = requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = y;
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const allPicked = pickable.length > 0 && pickable.every(p => picked.includes(p.uid));

  /**
   * Which of a remembered search's pods are still here.
   *
   * A search run an hour ago names pods, and some of them have since been
   * replaced — that is usually the reason it is being run again. The ones that
   * survived are restored and the rest are dropped silently; the count in the
   * dropdown is what says so, rather than an error about pods nobody asked
   * about by name.
   */
  const survivorsOf = useCallback((entry: { pods: { name: string; namespace: string; context: string }[] }) =>
    pods.filter(p => entry.pods.some(
      x => x.name === p.name && x.namespace === p.namespace && x.context === (p.context ?? ''))),
  [pods]);

  /*
    The history, as the box offers it.

    The right-hand detail is how many of the pods it ran over are still here,
    because that is the one thing about a remembered search that can have
    changed since — and it decides what clicking it will actually do.
  */
  const suggestions = useMemo(() => history.filter(h => h.where === searchIn).map(h => {
    const alive = survivorsOf(h).length;
    const meta = h.pods.length === 0
      ? undefined
      : alive === h.pods.length
        ? `${alive} pod${alive === 1 ? '' : 's'}`
        : `${alive} of ${h.pods.length} pods still here`;
    return { value: h.query, meta };
  }), [history, survivorsOf, searchIn]);

  /**
   * Running a remembered search.
   *
   * Restores what it was run against as well as what it said, which is the
   * whole difference between a history and a list of strings: the pods are
   * most of the work of setting a search up, and re-picking twenty-eight of
   * them by hand is not a shortcut.
   *
   * Falls back to the current selection when nothing it named is left, rather
   * than searching nothing and reporting no matches.
   */
  const rerun = useCallback((query: string) => {
    const entry = history.find(h => h.query === query && h.where === searchIn);
    const alive = entry ? survivorsOf(entry) : [];
    const targets = alive.length ? alive : chosen;

    setOptions({ query });
    if (alive.length) {
      setPicked(alive.map(p => p.uid));
      // The strip says what is selected, and it is now right — nothing to open
      // the table for.
      setPickerOpen(false);
    }
    if (!query.trim() || targets.length === 0) return;
    submitWith(targets);
  }, [history, survivorsOf, chosen, setOptions, setPicked, setPickerOpen, submitWith, searchIn]);

  const canSearch = !!options.query.trim() && chosen.length > 0
    // The time window only constrains a log search; a bad one must not disable
    // a file search that never reads it.
    && (searchIn === 'files' || !windowProblem);
  const totalHits = groups.reduce((n, g) => n + g.result.matched, 0);
  const anyCapped = groups.some(g => g.result.capped);

  return (
    /* dui's widest preset is a hard 920px inline, which truncates most hits
       mid-message — and this dialog exists to let you read them. `inline` mode
       is dui's own escape hatch for "the parent handles positioning", so the
       backdrop and centring are ours and the width is whatever the content
       actually needs. */
    <div
      // Centred on the page, both ways. This was top-aligned on the argument
      // that the query box should not start halfway down — but the dialog is
      // tall enough that top-aligning put it against the tab bar and left the
      // slack at the bottom, which reads as a panel that has come loose rather
      // than a dialog. The padding below is the minimum margin, so on a short
      // window it still cannot touch the edges.
      className="fixed inset-0 z-50 flex items-center justify-center px-6"
      style={{ background: 'rgba(0,0,0,.55)', paddingTop: '3vh', paddingBottom: '3vh' }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
    {/* Back to sizing from content with the original 90vh ceiling. Forcing a
        viewport-relative height made the dialog the whole screen; only the
        vertical alignment above needed to change. */}
    <div className="flex" style={{ width: 'min(1500px, 94vw)', maxHeight: '90vh' }}>
    <ModalView
      open
      mode="inline"
      onClose={onClose}
      title="Quick Search"
      subtitle={`${chosen.length} pod${chosen.length === 1 ? '' : 's'} selected`}
      headerColor={ACCENT}
      footerRight={
        <div className="flex items-center gap-2">
          <ButtonView label="Close" size="sm" variant="secondary" onClick={onClose} />
          {(searchIn === 'logs' ? running : fileSearch.running)
            /* Stop goes to whichever search is running. The file one used to
               fall through to the log store's cancel, which meant it stopped
               nothing at all — the sweep on the host had no idea. */
            ? <ButtonView label="Stop" size="sm" variant="secondary"
                          accentColor="var(--color-error)" color="var(--color-error)"
                          iconLeft={<StopSquareIcon size={IconSize.action} color="var(--color-error)" />}
                          onClick={() => (searchIn === 'logs' ? cancel() : fileSearch.stop())} />
            : <ButtonView label="Search" size="sm" variant="secondary" accentColor={ACCENT}
                          color={canSearch ? ACCENT : 'var(--color-text-muted)'}
                          disabled={!canSearch}
                          iconLeft={<SearchIcon size={IconSize.action} color={canSearch ? ACCENT : 'var(--color-text-muted)'} />}
                          onClick={submit}
                          style={softPrimary(ACCENT, canSearch)} />}
        </div>
      }
    >
      <div className="flex flex-col gap-3" style={{ minHeight: 520 }} onKeyDown={onKey}>
        {/* ── Which pods ──
            Started from a pod's log there is no grid selection to inherit, so
            the choice has to be made here. Shown as a strip when the pods are
            already settled, and expanded when they are not. */}
        <div className="rounded-md overflow-hidden shrink-0"
             style={{ border: '1px solid var(--color-surface-border)' }}>
          <button
            type="button"
            onClick={() => {
              // Opening the table for the first time carries the grid's
              // selection in, so expanding it never silently clears a choice.
              if (!pickerOpen && picked.length === 0 && chosen.length > 0) {
                setPicked(chosen.map(p => p.uid));
              }
              setPickerOpen(!pickerOpen);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 cursor-pointer border-none text-left"
            style={{ background: 'var(--color-surface-hover)' }}
          >
            <ChevronRightIcon
              size={IconSize.action}
              color="var(--color-text-muted)"
              style={{ transform: pickerOpen ? 'rotate(90deg)' : 'none', transition: 'transform .12s' }}
            />
            {/*
              How many of how many.

              "0 pods selected" said nothing about what there was to choose
              from, so the one number that matters — is this 0 of 4 or 0 of
              300 — was missing. The counts carry the colour and the size; the
              words between them are scaffolding and recede.
            */}
            <span className="flex items-baseline gap-1 shrink-0">
              <span className="text-[14px] font-bold tabular-nums"
                    style={{ color: chosen.length ? ACCENT : 'var(--color-text-muted)' }}>
                {chosen.length}
              </span>
              <span className="text-[10.5px]" style={{ color: 'var(--color-text-muted)' }}>of</span>
              <span className="text-[14px] font-bold tabular-nums"
                    style={{ color: 'var(--color-text-secondary)' }}>
                {scoped.length}
              </span>
              <span className="text-[10.5px]" style={{ color: 'var(--color-text-muted)' }}>selected</span>
            </span>
            <span className="text-[10.5px] truncate" style={{ color: 'var(--color-text-muted)' }}>
              {chosen.length === 0
                ? 'pick the pods to search'
                : chosen.slice(0, 3).map(p => p.name).join(', ')
                  + (chosen.length > 3 ? ` and ${chosen.length - 3} more` : '')}
            </span>
            <div className="flex-1" />
            <span className="text-[10.5px]" style={{ color: ACCENT }}>
              {pickerOpen ? 'done' : 'change'}
            </span>
          </button>

          {pickerOpen && (
            <div className="flex flex-col" style={{ borderTop: '1px solid var(--color-surface-border)' }}>
              <div className="flex items-center gap-2 px-3 py-2">
                {/*
                  Select-all moved into the table, as the header checkbox.

                  It was a button beside the filter, which put the control that
                  ticks every row a long way from the rows it ticks and made the
                  filter bar taller than it needed to be. A checkbox at the head
                  of the column of checkboxes is where people already look for
                  it, and it can show a third state the button could not: some
                  picked, not all.
                */}
                <div className="flex-1">
                  <FilterInputView value={podFilter} onChange={setPodFilter}
                                   placeholder="Filter pods" size="sm"
                                   accentColor={ACCENT} />
                </div>
              </div>

              <div className="overflow-auto" style={{ maxHeight: 260 }}>
                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: 'var(--color-surface)' }}>
                      {/* Type sits beside the pod it qualifies. Picking pods
                          to search is exactly when "is this a service or last
                          night's job" decides whether a row belongs in the
                          search at all. */}
                      {['', 'pod', 'type', 'namespace', 'status', 'restarts', 'age'].map((h, i) => (
                        <th key={i}
                            className={`text-left text-[9.5px] uppercase tracking-wider py-1.5 sticky top-0 ${i === 0 ? '' : 'px-2'}`}
                            style={{
                              color: 'var(--color-text-muted)', fontWeight: 500,
                              background: 'var(--color-surface)',
                              borderBottom: '1px solid var(--color-surface-border)',
                              width: i === 0 ? 34 : undefined,
                            }}>
                          {/*
                            The header cell gets the same square the pod grid
                            uses to enter selection mode, not dui's filled
                            checkbox: this row is a header, and it should look
                            like the control people already know rather than
                            like a nineteenth pod.
                          */}
                          {i === 0 ? (
                            /*
                              Centred in the cell, not floated at its left
                              padding.

                              The header glyph and dui's checkbox are different
                              widths, so two cells with the same left padding
                              still put their marks on different vertical
                              lines — which is exactly what a column of
                              checkboxes makes obvious. Centring both in a cell
                              of one width lines them up whatever either glyph
                              measures.
                            */
                            <button
                              type="button"
                              title={allPicked ? 'Clear all' : 'Select all'}
                              aria-label={allPicked ? 'Clear all' : 'Select all'}
                              className="flex items-center justify-center cursor-pointer border-none bg-transparent p-0 mx-auto"
                              style={{ width: 18, height: 18 }}
                              onClick={() => setPicked(
                                allPicked
                                  ? picked.filter(u => !pickable.some(p => p.uid === u))
                                  : [...new Set([...picked, ...pickable.map(p => p.uid)])],
                              )}
                            >
                              {allPicked
                                ? <CheckSquareIcon size={IconSize.row} color={ACCENT} />
                                : <EmptySquareIcon size={IconSize.row} color="var(--color-text-muted)" />}
                            </button>
                          ) : h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pickable.map(p => {
                      const on = picked.includes(p.uid);
                      return (
                        <tr
                          key={p.uid}
                          onClick={() => setPicked(on ? picked.filter(u => u !== p.uid) : [...picked, p.uid])}
                          className="cursor-pointer"
                          style={{
                            background: on ? `color-mix(in srgb, ${ACCENT} 8%, transparent)` : 'transparent',
                          }}
                        >
                          <td className="py-1.5" style={{ width: 34 }}>
                            <span className="flex items-center justify-center"
                                  style={{ width: 18, height: 18, margin: '0 auto' }}>
                              <CheckboxView checked={on} size="xs" accentColor={ACCENT} onChange={() => {}} />
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-[11px] font-mono"
                              style={{ color: 'var(--color-text-primary)' }}>{p.name}</td>
                          <td className="px-2 py-1.5">
                            {p.workload ? (
                              <span
                                className="text-[9px] px-1 py-px rounded uppercase tracking-wide"
                                title={`${p.workload.kind}/${p.workload.name}`}
                                style={{
                                  color: workloadColor(p.workload.kind),
                                  background: `color-mix(in srgb, ${workloadColor(p.workload.kind)} 14%, transparent)`,
                                }}
                              >
                                {p.workload.kind}
                              </span>
                            ) : (
                              <span className="text-[10.5px]"
                                    style={{ color: 'var(--color-text-muted)' }}>—</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-[10.5px]"
                              style={{ color: 'var(--color-text-muted)' }}>{p.namespace}</td>
                          <td className="px-2 py-1.5 text-[10.5px]"
                              style={{ color: severityColor(severityOf(p)) }}>{p.phase}</td>
                          <td className="px-2 py-1.5 text-[10.5px]"
                              style={{ color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                            {p.restarts}
                          </td>
                          <td className="px-2 py-1.5 text-[10.5px]"
                              style={{ color: 'var(--color-text-muted)' }}>{shortAge(p.startedAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {pickable.length === 0 && (
                  <div className="grid place-items-center px-6 py-7">
                    <EmptyStateView
                      compact
                      variant="medallion"
                      icon={<SearchIcon size={IconSize.medallion} />}
                      title="No pod matches"
                      message="Every pod in the watched namespaces was checked."
                      accentColor={MUTED}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── What to search, then the query ── */}
        <div className="flex items-center gap-3 flex-wrap">
          <SegmentedControlView
            options={[
              { value: 'logs', label: 'Logs' },
              { value: 'files', label: 'Files' },
            ]}
            value={searchIn}
            onChange={v => setSearchIn(v as 'logs' | 'files')}
            size="sm" density="compact" accentColor={ACCENT}
          />
          <span className="flex-1" style={{ minWidth: 220 }}>
            <SearchFieldView
              value={options.query}
              onChange={(v: string) => setOptions({ query: v })}
              onSearch={() => { if (canSearch) submit(); }}
              /* What you searched before, under the box — the same gesture a
                 URL bar has, rather than a row of chips taking width from a
                 dialog to show something wanted for one second. */
              suggestions={suggestions}
              /* Named for the half it belongs to: the two lists live in one
                 dropdown position and nothing else on screen says which one
                 you are looking at. */
              suggestionsLabel={searchIn === 'files' ? 'Recent file searches' : 'Recent log searches'}
              onPick={rerun}
              onForget={q => forget(q, searchIn)}
              onClearAll={() => clearHistory(searchIn)}
              placeholder={searchIn === 'logs'
                ? 'Search across the selected pods’ logs — Enter to search'
                : 'File name, glob or regex — *invoice*, \.ya?ml$ — Enter to search'}
              size="md"
              accentColor={ACCENT}
            />
          </span>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <CheckboxView label="regex" checked={options.regex} size="md" accentColor={ACCENT}
                        onChange={v => setOptions({ regex: v })} />
          <CheckboxView label="match case" checked={options.caseSensitive} size="md" accentColor={ACCENT}
                        onChange={v => setOptions({ caseSensitive: v })} />
          {searchIn === 'files' && (
            <span title="How many directories deep each pod walks">
              <SelectInputView
                value={String(fileDepth)}
                onChange={v => setFileDepth(Number(v))}
                options={[0, 2, 4, 6, 8, 12].map(d => ({ value: String(d), label: d ? `depth ${d}` : 'any depth' }))}
                size="md" width={112} accentColor={ACCENT}
              />
            </span>
          )}
          {/*
            Log-only switches, and the reason they disappear rather than grey
            out: a disabled control on a Files search still asks the reader to
            work out why it is there. `previous runs`, a tail length and
            surrounding lines are all properties of a log stream, and a
            filesystem has none of them.
          */}
          {searchIn === 'logs' && (
          <CheckboxView label="previous runs" checked={options.includePrevious} size="md"
                        accentColor="var(--color-warning)"
                        onChange={v => setOptions({ includePrevious: v })} />
          )}
          <div className="flex-1" />
          {/*
            How far back each pod is read.

            Every rung but the last is a bound — the last N lines, which is a
            server-side slice and costs what it says. `everything` is the one
            that guarantees a hit cannot be missed for being old, and it is
            also the one that pulls the pod's whole log across the wire, so it
            says so underneath rather than surprising somebody on a VPN.
          */}
          {searchIn === 'logs' && (
          <SelectInputView
            value={String(options.tailLines)}
            onChange={v => setOptions({ tailLines: Number(v) })}
            options={[
              ...lineSettings.archiveLadder.map(v => ({
                value: String(v), label: searchDepthLabel(v),
              })),
              { value: String(ALL_LINES), label: searchDepthLabel(ALL_LINES) },
            ]}
            size="md" width={186} accentColor={ACCENT}
          />
          )}
          {/*
            How far either side of a hit to show.

            This stopped at five, which does not answer "what happened around
            this logger" — the question somebody is asking when they turn
            context on at all. The rungs come from Settings → DK8S → Logs now,
            and reach a hundred either side out of the box.
          */}
          {searchIn === 'logs' && (
          <SelectInputView
            value={String(onLadder(options.contextLines, lineSettings.contextLadder, lineSettings.contextDefault))}
            onChange={v => setOptions({ contextLines: Number(v) })}
            options={lineSettings.contextLadder.map(v => ({ value: String(v), label: contextLabel(v) }))}
            size="md" width={192} accentColor={ACCENT}
          />
          )}
        </div>

        {/*
          The window sits below the switches, not above them.

          Files puts its two switches directly under the Logs|Files toggle, and
          Logs put six time choices and two date fields there instead — so the
          same gesture landed on a different control depending on which half of
          the toggle was lit. The switches are the shared row and they go
          first; the window is what Logs adds, and additions go after.

          It stays on its own line regardless: six choices and two date fields
          do not fit beside the checkboxes, and this is the control most likely
          to be the reason a search comes back empty.
        */}
        {searchIn === 'logs' && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--color-text-muted)' }}>
            how far back
          </span>
          <TimeWindowPicker value={timeWindow} onChange={setTimeWindow} accent={ACCENT} />
          <span className="text-[10.5px]"
                style={{ color: windowProblem ? 'var(--color-error)' : 'var(--color-text-muted)' }}>
            {describeWindow(timeWindow)}
          </span>

          {/*
            Said before it runs, not after it has been running a while.

            Every other depth is a bound the API server applies before anything
            crosses the wire. This one is the pod's whole log, and on a chatty
            service behind a VPN that is the difference between a search and a
            wait — worth knowing while the choice is still in front of you.

            A time window takes the edge off it, because `--since-time` IS
            server-side: everything, bounded to the hour that matters, reads
            far less than everything.
          */}
          {readsEverything(options.tailLines) && (
            <span className="text-[10.5px] px-2.5 py-1.5 rounded-md"
                  style={{
                    color: 'var(--color-warning)',
                    background: 'color-mix(in srgb, var(--color-warning) 9%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--color-warning) 26%, transparent)',
                  }}>
              Reading every line each pod still holds — nothing is capped, so a
              hit cannot be missed for being old. It is also the whole log across
              the wire per pod; narrowing the window above keeps that in hand,
              since the start of a window is applied by the cluster.
            </span>
          )}
        </div>
        )}

        {/* ── Progress and summary ── */}
        {searchIn === 'files' && (fileSearch.running || fileSearch.ran) && (
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-md text-[11.5px]"
               style={{ background: 'var(--color-surface-hover)' }}>
            {fileSearch.running && <SpinnerIcon size={IconSize.action} color={ACCENT} />}
            <span style={{ color: fileSearch.running ? ACCENT : 'var(--color-text-secondary)' }}>
              {fileSearch.running
                ? `Scanning ${fileSearch.scanned} of ${fileSearch.total} pods`
                : `${fileSearch.matched.toLocaleString()} match${fileSearch.matched === 1 ? '' : 'es'} `
                  + `in ${fileSearch.podsWithHits} of ${fileSearch.scanned} pods`}
            </span>
            {!fileSearch.running && (
              <span style={{ color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                · {fileSearch.results.reduce((a, r) => a + r.hits.length, 0).toLocaleString()} files listed
              </span>
            )}
            {fileSearch.running && (
              <div className="flex-1" style={{ height: 3, borderRadius: 2, background: 'var(--color-surface)' }}>
                <div style={{
                  height: '100%', borderRadius: 2, background: ACCENT,
                  width: `${fileSearch.total ? (fileSearch.scanned / fileSearch.total) * 100 : 0}%`,
                  transition: 'width .2s ease',
                }} />
              </div>
            )}
          </div>
        )}

        {searchIn === 'logs' && (running || summary) && (
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-md text-[11.5px]"
               style={{ background: 'var(--color-surface-hover)' }}>
            {running && <SpinnerIcon size={IconSize.action} color={ACCENT} />}
            <span style={{ color: running ? ACCENT : 'var(--color-text-secondary)' }}>
              {running
                // The archive pass is the slow half and runs after the live
                // one, so it says so — otherwise a long scan reads as a hang
                // right after the live results have already appeared.
                ? `${scanningArchive ? 'Searching archived logs' : 'Scanning'} `
                  + `${progress.done} of ${progress.total}${progress.pod ? ` · ${progress.pod}` : ''}`
                : summary?.stopped
                  ? `Stopped. ${totalHits.toLocaleString()} matches in ${groups.length} pod${groups.length === 1 ? '' : 's'}.`
                  : `${totalHits.toLocaleString()} match${totalHits === 1 ? '' : 'es'} in ${groups.length} of ${summary?.pods ?? 0} pods`}
            </span>
            {!running && summary && (
              <span style={{ color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                · {summary.scanned.toLocaleString()} lines scanned
              </span>
            )}
            {/*
              Where the archive half looked, whether or not it found anything.

              An empty archive and a mistyped path are the same empty list on
              screen. Shown once rather than per pod: it is the same set of
              paths for every pod nearly every time, and a line each would
              bury the results it is supposed to explain.
            */}
            {!running && !!summary?.archiveRoots?.length && (
              <span
                className="truncate"
                title={summary.archiveRoots.join('\n')}
                style={{ color: 'var(--color-text-muted)', maxWidth: '40%' }}
              >
                · searched in-pod under{' '}
                <code style={{ fontFamily: 'var(--font-mono, monospace)' }}>
                  {summary.archiveRoots.join('  ')}
                </code>
              </span>
            )}
            {running && (
              <div className="flex-1" style={{ height: 3, borderRadius: 2, background: 'var(--color-surface)' }}>
                <div style={{
                  height: '100%', borderRadius: 2, background: ACCENT,
                  width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`,
                  transition: 'width .2s ease',
                }} />
              </div>
            )}

            {/*
              Keeping the results.

              On the same row as the counts rather than in the footer, because
              it acts on what that sentence just described — and because the
              footer already has Search, which is the other, opposite thing you
              do from here.
            */}
            {!running && matchedKeys.length > 0 && (
              <>
                <div className="flex-1" />
                {/*
                  Ticking, as a control rather than as a sentence.

                  It sat in this row as bare text at a different size and with
                  no box, so three things that act on the same result read as
                  two buttons and a link. Same height, same padding, same
                  radius as the two beside it — the row is one set of controls
                  and should look like one.
                */}
                {/*
                  What is ticked, and what can be done with it. Ticking is per
                  hit — a pod's box ticks all of its hits — and Download… takes
                  the lines around each of them, or the whole logs.
                */}
                {picks.length > 0 ? (
                  <>
                    <span style={{ color: ACCENT, fontWeight: 600, whiteSpace: 'nowrap' }}>{tickedLabel(picks)}</span>
                    <ButtonView
                      label="Download…"
                      size="sm" variant="secondary"
                      iconLeft={<FolderExportIcon size={IconSize.inline} />}
                      onClick={(e: React.MouseEvent) => {
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        setHitMenu({ x: r.left, y: r.bottom + 4, kind: 'sel' });
                      }}
                      title="Download the lines around each ticked hit, or the whole logs"
                      style={{ ...BTN, ...softPrimary(ACCENT) }}
                    />
                    <ButtonView
                      label="Clear"
                      size="sm" variant="secondary"
                      iconLeft={<CloseCircleIcon size={IconSize.inline} />}
                      onClick={clearTicks}
                      title="Untick every hit"
                      style={BTN}
                    />
                  </>
                ) : (
                  <ButtonView
                    label="Select all"
                    size="sm" variant="secondary"
                    iconLeft={<CheckCircleIcon size={IconSize.inline} />}
                    onClick={tickAll}
                    title="Tick every hit listed, to download the lines around them. Or right-click a hit."
                    style={BTN}
                  />
                )}
                {/*
                  Out of the dialog and onto a page.

                  This box answers "did it find anything". Reading is what
                  people do next, and a few hits per pod in a scrolling box
                  inside a modal is the wrong place for it — the pods are off
                  screen, there is no way to narrow what came back, and closing
                  this to go and look at something loses the answer.
                */}
                <ButtonView
                  label="Open as page"
                  size="sm" variant="secondary"
                  iconLeft={<SearchIcon size={IconSize.inline} />}
                  onClick={() => {
                    useResultTabStore.getState().open({
                      query: options.query,
                      regex: options.regex,
                      caseSensitive: options.caseSensitive,
                      /* The ceiling for the page's own context selector: it
                         can only show neighbours the search brought back. */
                      contextLines: options.contextLines,
                      groups,
                      scanned: summary?.scanned ?? 0,
                      archiveRoots: summary?.archiveRoots ?? [],
                      /* Every pod it covered, so the Overview can show the
                         ones that matched nothing — `groups` drops those. */
                      searched: chosen.map(p2 => ({
                        pod: p2.name,
                        namespace: p2.namespace,
                        /* Carried so the page can ask the cluster again — a
                           download wider than what is on screen re-runs the
                           search, and a target with no context cannot run. */
                        context: p2.context ?? '',
                        containers: p2.containers.map(c => c.name),
                      })),
                    });
                    useTabsStore.getState().openDk8sResultsTab(
                      `Search: ${options.query.length > 22
                        ? `${options.query.slice(0, 22)}…`
                        : options.query}`,
                    );
                    /*
                      A jump rather than a close — the same one a hit's pod
                      takes. The dialog goes off screen with its query, its
                      counts and its rows intact, so the page's own Back can
                      put the reader back in front of them.

                      `onClose` here would wipe all of it, and Back would land
                      on an empty dialog: the question retyped, the search run
                      again, for a result that was on screen a second ago.
                    */
                    useDk8sSearchStore.getState()
                      .jumpedToPod(scrollRef.current?.scrollTop ?? 0);
                  }}
                  title="Read these results full width, with a filter and the pods they came from"
                  style={{
                    ...BTN,
                    color: ACCENT,
                    background: `color-mix(in srgb, ${ACCENT} 14%, transparent)`,
                    borderColor: `color-mix(in srgb, ${ACCENT} 42%, transparent)`,
                  }}
                />
                <ButtonView
                  label={`Export ${ticked.length || ''}`.trim()}
                  size="sm" variant="secondary"
                  iconLeft={<FolderExportIcon size={IconSize.inline} />}
                  disabled={!ticked.length}
                  onClick={() => setExportOpen(true)}
                  title={ticked.length
                    ? `Write every match from ${ticked.length} pod${ticked.length === 1 ? '' : 's'} to disk`
                    : 'Tick a pod to export its matches'}
                  style={{
                    ...BTN,
                    background: ticked.length
                      ? 'color-mix(in srgb, var(--color-warning) 16%, transparent)'
                      : 'transparent',
                    borderColor: ticked.length
                      ? 'color-mix(in srgb, var(--color-warning) 45%, transparent)'
                      : 'var(--color-surface-border)',
                    color: ticked.length ? 'var(--color-warning)' : 'var(--color-text-muted)',
                  }}
                />
              </>
            )}
          </div>
        )}

        {exportOpen && (
          <ExportSearchModal pods={tickedPods} onClose={() => setExportOpen(false)} />
        )}

        {hitMenu?.kind === 'hit' && (
          <HitDownloadMenu
            x={hitMenu.x} y={hitMenu.y}
            title={hitMenu.pick.group.source === 'archive' ? 'Download from this file' : 'Download from this pod'}
            sub={`${hitMenu.pick.match.pod}${hitMenu.pick.match.ts !== undefined ? ` · ${time(hitMenu.pick.match.ts)}` : ''}${
              hitMenu.pick.group.source === 'archive' ? ` · ${(hitMenu.pick.match as { file?: string }).file ?? ''}` : ''}`}
            onClose={() => setHitMenu(null)}
            entries={[
              ...rangeEntries([hitMenu.pick], false),
              ...(picks.length > 1 ? [
                { kind: 'sep' } as MenuEntry,
                {
                  kind: 'item', label: `The ${picks.length} ticked hits, with their context`,
                  note: `±${options.contextLines}`,
                  icon: <DownloadIcon size={15} />, color: MENU.make,
                  description: 'One file per pod, the lines around each hit as the search shows them',
                  disabled: options.contextLines <= 0,
                  title: options.contextLines <= 0 ? 'The search kept no lines around its hits; pick a range above' : undefined,
                  onPick: () => download(picks, { kind: 'lines', before: options.contextLines, after: options.contextLines }),
                } as MenuEntry,
              ] : []),
              { kind: 'sep' },
              { kind: 'item', label: hitMenu.pick.group.source === 'archive' ? 'Open the file at this line' : 'Open this pod\u2019s log at this line',
                icon: <ExternalLinkIcon size={15} />, color: MENU.read,
                description: hitMenu.pick.group.source === 'archive' ? 'In the file viewer, the line marked' : 'In the log view, scrolled to the hit and marked',
                onPick: () => jumpToPod(hitMenu.pick.match) },
              { kind: 'item', label: 'Copy the line', icon: <CopyIcon size={15} />, color: MENU.copy,
                description: 'Just this line, as text', onPick: () => copyText(hitMenu.pick.match.text) },
            ]}
          />
        )}
        {hitMenu?.kind === 'sel' && picks.length > 0 && (
          <HitDownloadMenu
            x={hitMenu.x} y={hitMenu.y}
            title={`Download ${picks.length} ticked hit${picks.length === 1 ? '' : 's'}`}
            sub="One file per pod, overlapping windows merged"
            onClose={() => setHitMenu(null)}
            entries={[
              {
                kind: 'item', label: 'Just the hits, with their context', note: `±${options.contextLines}`,
                icon: <FileSearchIcon size={15} />, color: MENU.read,
                description: 'What you see here, one file per pod',
                disabled: options.contextLines <= 0,
                onPick: () => download(picks, { kind: 'lines', before: options.contextLines, after: options.contextLines }),
              },
              ...rangeEntries(picks, true),
            ]}
          />
        )}

        {/* The caps are stated where the counts are, so a truncated list is
            never mistaken for a complete one. */}
        {anyCapped && (
          <span className="text-[10.5px]" style={{ color: 'var(--color-warning)' }}>
            Some pods matched more than could be listed. The counts are the real totals;
            narrow the query to see the rest.
          </span>
        )}

        {/* ── Results ── */}
        {searchIn === 'files' ? (
          <div className="flex-1 flex flex-col rounded-md overflow-hidden relative"
               style={{
                 minHeight: 340, maxHeight: 520,
                 background: 'var(--color-surface)',
                 border: '1px solid var(--color-surface-border)',
               }}>
            {preview?.path && (
              <FileViewer
                context={preview.context}
                namespace={preview.namespace}
                pod={preview.pod}
                path={preview.path}
                name={preview.path.slice(preview.path.lastIndexOf('/') + 1)}
                onClose={() => setPreview(null)}
              />
            )}
            <FileSearchResults
              state={fileSearch}
              match={literalOf(options.query)}
              onOpenExplorer={r => {
                /*
                  A hit is a place, not just a pod. Handing the Explorer the
                  file's directory means it opens where the reader already is,
                  rather than making them navigate back to the folder they just
                  searched — which was the whole point of finding it.
                */
                const pod = pods.find(p => p.name === r.pod && p.namespace === r.namespace);
                if (!pod) return;
                openExplorerAt({
                  path: r.path ? dirOf(r.path) : undefined,
                  highlight: r.path,
                });
                // The same way back the log hits use: this records the scroll
                // so returning lands on the row you left.
                useDk8sSearchStore.getState().jumpedToPod(scrollRef.current?.scrollTop ?? 0);
                openDetail(pod, { from: { kind: 'search' } });
                // openDetail restores the tab last read on that pod, so the
                // Explorer has to be asked for after it, not instead.
                setDetailTab('explorer');
              }}
              onView={r => {
                /*
                  The eye opens the file. It does not go anywhere.

                  This was a copy of `onOpenExplorer` and behaved like one:
                  clicking it left the search, opened the pod, switched to the
                  Explorer and highlighted the row — every part of a journey
                  nobody asked for. Reading one file is the cheapest thing in
                  the panel and the most common reason to click a hit, and it
                  has no business costing you your place in 2,275 results.

                  The viewer is its own overlay over the results, so closing it
                  puts the list back exactly as it was.
                */
                if (!r.path) return;
                setPreview(r);
              }}
              onDownload={r => {
                // Straight to disk, without leaving the search — the common
                // case is grabbing the same file off several pods in a row.
                if (!r.path) return;
                postMsg({
                  type: 'files:download',
                  context: r.context, namespace: r.namespace, pod: r.pod,
                  path: r.path, name: r.path.slice(r.path.lastIndexOf('/') + 1),
                });
              }}
            />
          </div>
        ) : (
        <div
          ref={scrollRef}
          onScroll={() => setScrollTop(scrollRef.current?.scrollTop ?? 0)}
          className="flex-1 overflow-auto rounded-md font-mono"
          style={{
            minHeight: 340, maxHeight: 520,
            background: 'var(--color-surface)',
            border: '1px solid var(--color-surface-border)',
            fontSize: 11, lineHeight: `${ROW_H}px`,
          }}
        >
          {rows.length === 0 ? (
            /*
              Four states, and they are not the same message.

              "nothing selected", "nothing typed", "still scanning" and
              "searched and found nothing" were one grey sentence apiece in the
              middle of a large empty box, which made the panel read as broken
              in three of the four. The medallion gives each one a shape and
              room to say what to do next — and the last one room to say that
              nothing was transferred, which is the part people actually want
              to know about a search that reads their production logs.
            */
            <div className="flex-1 grid place-items-center px-8" style={{ minHeight: 280 }}>
              {running ? (
                <EmptyStateView
                  variant="medallion"
                  icon={<SpinnerIcon size={IconSize.medallion} />}
                  title="Scanning"
                  message={`Reading ${chosen.length} pod${chosen.length === 1 ? '' : 's'} on this machine, a line at a time.`}
                  accentColor={ACCENT}
                />
              ) : summary ? (
                <EmptyStateView
                  variant="medallion"
                  icon={<SearchIcon size={IconSize.medallion} />}
                  title="No pod matched"
                  /* Two different machines do the work now, and the claim
                     has to cover both: a pod's live log is matched here, an
                     archive is matched by `grep` inside the pod. Neither
                     sends anything anywhere — which is the part this line is
                     actually for. */
                  message={archiveSearched
                    ? 'Nothing was sent anywhere — live logs were matched here, archives by grep inside the pod, and only hits would have come back.'
                    : 'Nothing left this machine — the logs were read and matched here, and only hits would have come back.'}
                  accentColor={ACCENT}
                  hints={[
                    { key: <ClockIcon size={IconSize.action} />,
                      text: 'the time window is the commonest reason a search comes back empty' },
                    { key: <CodeIcon size={IconSize.action} />,
                      text: 'regex is off by default — a pattern typed as one is matched literally' },
                    { key: <RefreshIcon size={IconSize.action} />,
                      text: 'previous runs looks in the log a crash left behind' },
                  ]}
                />
              ) : chosen.length ? (
                <EmptyStateView
                  variant="medallion"
                  icon={<SearchIcon size={IconSize.medallion} />}
                  title="Search these pods' logs"
                  message={`${chosen.length} pod${chosen.length === 1 ? '' : 's'} selected. Type a string and search — the logs are read here and only the matching lines come back.`}
                  accentColor={ACCENT}
                />
              ) : (
                <EmptyStateView
                  variant="medallion"
                  icon={<SearchIcon size={IconSize.medallion} />}
                  title="Pick the pods to search"
                  message="Nothing is selected yet. Open the list above and choose, or take the lot."
                  accentColor={ACCENT}
                  hints={[
                    { key: <CheckSquareIcon size={IconSize.action} />,
                      text: 'the one at the head of the column selects every pod listed' },
                    { key: <FilterIcon size={IconSize.action} />,
                      text: 'filter first, then select all, to take a subset' },
                  ]}
                />
              )}
            </div>
          ) : (
            <div style={{ height: rows.length * ROW_H, position: 'relative' }}>
              <div style={{ position: 'absolute', top: first * ROW_H, left: 0, right: 0 }}>
                {slice.map((row, i) => {
                  if (row.kind === 'header') {
                    const r = row.group.result;
                    // Keyed by source as well as pod: the same pod's live and
                    // archived rows are two rows, and shared state made them
                    // behave as one.
                    const gk = groupKey(row.group);
                    const isCollapsed = collapsed.includes(gk);
                    return (
                      <div
                        key={`h${gk}${i}`}
                        onClick={() => toggleCollapsed(gk)}
                        className="flex items-center gap-2 px-2 cursor-pointer"
                        style={{
                          height: ROW_H,
                          background: 'var(--color-surface-hover)',
                          borderTop: '1px solid var(--color-surface-border)',
                        }}
                      >
                        {isCollapsed ? <ChevronRightIcon size={IconSize.inline} /> : <ChevronDownIcon size={IconSize.inline} />}
                        {/* Ticking a pod must not also collapse it — the row
                            behind this is the expand/collapse target. */}
                        {r.matched > 0 && !r.error && (
                          <span onClick={e => { e.stopPropagation(); toggleGroup(row.group); }}
                                title="Tick every hit in this pod"
                                className="flex items-center shrink-0">
                            <CheckboxView checked={groupTicked(row.group)} size="xs"
                                          accentColor={ACCENT} onChange={() => {}} />
                          </span>
                        )}
                        <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
                          {r.pod}
                        </span>
                        <span style={{ color: 'var(--color-text-muted)' }}>{r.namespace}</span>
                        {/* Live or archived. A hit in a rotated file from last
                            week means something different from one in a pod
                            that is running now. */}
                        {row.group.source === 'archive' && (
                          /* `xs` because it has to sit INSIDE the row rather
                             than set its height: the row is a 19px line of
                             monospace, and the 15px chip clears it where the
                             17px one would not. */
                          <BadgeChipView tone="var(--color-warning)" size="xs">
                            archive
                          </BadgeChipView>
                        )}
                        {r.error ? (
                          <span className="flex items-center gap-1" style={{ color: 'var(--color-error)' }}>
                            <WarningTriangleIcon size={IconSize.inline} color="var(--color-error)" />
                            {r.error}
                          </span>
                        ) : (
                          <>
                            <span style={{ color: ACCENT, fontVariantNumeric: 'tabular-nums' }}>
                              {r.matched.toLocaleString()} hit{r.matched === 1 ? '' : 's'}
                            </span>
                            {r.capped && (
                              <span style={{ color: 'var(--color-warning)' }}>
                                (showing first {row.group.matches.length})
                              </span>
                            )}
                            {/*
                              `grep` in the pod says what matched, never how
                              much it read — buying that number costs a second
                              pass over every byte, which is the whole saving.
                              So it says what it did instead of printing a 0
                              that reads as "scanned nothing".
                            */}
                            <span style={{ color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                              {(r as { inPod?: boolean }).inPod
                                ? 'grep in pod'
                                : `${r.scanned.toLocaleString()} lines`}
                            </span>
                            {row.group.source === 'archive' && (row.group.files?.length ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  /*
                                    Showing the files has to reveal them.

                                    On a collapsed row the list was toggled
                                    open underneath and nothing appeared —
                                    the control reported success and showed
                                    nothing, which reads as broken.
                                  */
                                  if (isCollapsed) toggleCollapsed(gk);
                                  toggleFiles(gk);
                                }}
                                className="cursor-pointer border-none bg-transparent px-1"
                                style={{ color: ACCENT, fontSize: 10.5, fontFamily: 'inherit' }}
                              >
                                {filesOpen.includes(gk) ? 'hide' : 'show'}{' '}
                                {row.group.files!.length} file{row.group.files!.length === 1 ? '' : 's'}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    );
                  }

                  if (row.kind === 'file') {
                    const f = row.file;
                    return (
                      <div key={row.key}
                           className="flex items-center gap-2 px-2"
                           style={{
                             height: ROW_H,
                             background: 'color-mix(in srgb, var(--color-warning) 5%, transparent)',
                           }}>
                        <span style={{ width: 14 }} />
                        <span className="truncate flex-1" style={{ color: 'var(--color-text-secondary)' }}>
                          {f.rel}
                        </span>
                        <span className="shrink-0" style={{ color: ACCENT, fontVariantNumeric: 'tabular-nums' }}>
                          {f.matched.toLocaleString()} hit{f.matched === 1 ? '' : 's'}
                        </span>
                        <span className="shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                          {fileSize(f.bytes)}
                        </span>
                        <span className="shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                          {new Date(f.mtime).toISOString().slice(0, 10)}
                        </span>
                      </div>
                    );
                  }

                  if (row.kind === 'gap') {
                    /* Between blocks of context that do not touch, as grep's `--`. */
                    return (
                      <div key={row.key} aria-hidden className="flex items-center" style={{ height: ROW_H, paddingLeft: 26, paddingRight: 8 }}>
                        <span className="flex-1" style={{ borderTop: '1px dashed var(--color-surface-border)' }} />
                      </div>
                    );
                  }

                  if (row.kind === 'context') {
                    return (
                      <div key={row.key} className="px-2 truncate"
                           style={{ height: ROW_H, color: 'var(--color-text-muted)', opacity: 0.6, paddingLeft: 26 }}>
                        {row.text}
                      </div>
                    );
                  }

                  const m = row.match;
                  const on = tickedHits.has(row.hit);
                  const menuOn = hitMenu?.kind === 'hit' && hitMenu.hit === row.hit;
                  return (
                    <div
                      key={row.key}
                      onClick={() => jumpToPod(m)}
                      onContextMenu={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        setHitMenu({ x: e.clientX, y: e.clientY, kind: 'hit', hit: row.hit, pick: { group: row.group, match: m } });
                      }}
                      className="flex items-center gap-2 px-2 cursor-pointer hover:bg-[var(--color-surface-hover)]"
                      style={{
                        height: ROW_H,
                        paddingLeft: 6,
                        borderLeft: `2px solid ${levelColor(m.level)}`,
                        background: menuOn
                          ? 'var(--color-surface-hover)'
                          : on ? `color-mix(in srgb, ${ACCENT} 8%, transparent)` : undefined,
                      }}
                      title="Open this pod's log. Right-click to download the lines around it."
                    >
                      <span onClick={e => { e.stopPropagation(); toggleHit(row.hit); }}
                            className="flex items-center shrink-0" style={{ width: 14 }}>
                        <CheckboxView checked={on} size="xs" accentColor={ACCENT} onChange={() => {}} />
                      </span>
                      <span className="shrink-0" style={{ color: 'var(--color-text-muted)', opacity: 0.7 }}>
                        {time(m.ts)}
                      </span>
                      <span className="truncate" style={{ color: 'var(--color-text-primary)' }}>
                        <Highlighted text={m.text} hits={m.hits} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        )}

        <span className="text-[10.5px]" style={{ color: 'var(--color-text-muted)' }}>
          {searchIn === 'files' ? (
            <>
              Each pod walks its own filesystem — there is no filesystem API to query, so this
              is one <code>find</code> per pod, capped by depth and result count. A pod with no
              shell says so and the rest still search. Click a hit to open that pod&rsquo;s
              Explorer.
            </>
          ) : (
            <>
              A pod&rsquo;s live log is read and matched here, a line at a time &mdash; nothing
              is buffered whole and nothing leaves. Click a live hit to open that
              pod&rsquo;s log
              {archiveSearched && ', or an archived one to open the file it came from'}.
              {archiveSearched && (
                <> Archived logs are searched with <code style={{
                  fontFamily: 'var(--font-mono, monospace)',
                }}>grep</code> inside the pod, so only the matching lines cross the
                wire &mdash; the paths it looked under are named above.</>
              )}
            </>
          )}
        </span>
      </div>
    </ModalView>
    </div>
    </div>
  );
}

/** Bytes for the archived-file rows. */
function fileSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** The directory a file lives in — where the Explorer should open. */
function dirOf(p: string): string {
  const cut = p.replace(/\/+$/, '').lastIndexOf('/');
  return cut <= 0 ? '/' : p.slice(0, cut);
}
