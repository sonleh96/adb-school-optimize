"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Link2, List as ListIcon, Map as MapIcon, MousePointerClick } from "lucide-react";
import {
  Component,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { AdbLogo } from "@/components/AdbLogo";
import { type BoundCopy, type CopyRuleId, copyFor } from "@/lib/screening/copy";
import { noFigureNote } from "@/lib/screening/copy/readings";
import { type Filters, NO_FILTERS, admits, filterOptions, filtering, finding } from "@/lib/screening/filters";
import { screeningKeys, useAfterPaint } from "@/lib/screening/hooks";
import { neighbour, reconcileSelection, splitRows, tabOf } from "@/lib/screening/list";
import { type MarkPaint, NO_PAINT } from "@/lib/screening/method/paint";
import { PRIMARY_RULE, SENSITIVITY_RULE } from "@/lib/screening/rule-pair";
import { type MapSchool, bandsOf, markCounts, toMapSchools } from "@/lib/screening/marks";
import type { SchoolKey } from "@/lib/screening/types";
import { layoutOf, mapPadding } from "@/lib/screening/workspace/layout";
import { type PlainList, listHead, plainRows, queueHead } from "@/lib/screening/workspace/plain-list";
import type { ListView, QueueGrouping } from "@/lib/screening/workspace/state";

import { FindPanel, type FindPatch, FindStatus, FindToggle } from "./Find";
import { PrintView } from "./PrintView";
import { scrollPanelTo } from "./guide/dom";
import { ActionsMenu, GuidanceLayer, HelpMenu } from "./guide/GuidanceLayer";
import { GuidanceProvider, RailBoot, useGuidanceFrame, useLayerStore } from "./guide/GuidanceProvider";
import type { GuideData } from "./guide/types";
import { type KeyScope, Legend } from "./Legend";
import type { TipContent } from "./MapTooltip";
import { RuleArea, focusRuleControl } from "./RuleArea";
import { SchoolCard } from "./SchoolCard";
import { useMethodMounts } from "./method/mounts";
import { IncompleteList, OrderedList, arrowKeyHandler, incompleteGroups } from "./SchoolList";
import { ScreeningMap } from "./ScreeningMap";
import { SignOut, useSignedIn } from "./SignOut";
import { useScreeningData } from "./useScreeningData";
import { WhatChanged } from "./WhatChanged";
import { WorkspaceProvider, useWorkspaceState, useWorkspaceStore } from "./WorkspaceProvider";
import styles from "./screening.module.css";

const NO_SCHOOLS: readonly MapSchool[] = [];

export function ScreeningWorkspace() {
  return (
    <WorkspaceProvider>
      <GuidanceProvider>
        <RailBoot />
        <UnreadableData>
          <Workspace />
        </UnreadableData>
      </GuidanceProvider>
    </WorkspaceProvider>
  );
}

/**
 * Data that parses but cannot be worded, such as a comparison that makes binding the copy throw, would otherwise blank
 * the page. This shows the failed state instead. Retry drops what was read and starts the workspace again; the state
 * and the URL stay.
 */
class UnreadableData extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    return this.state.failed ? (
      <FailedWorkspace onRetry={() => this.setState({ failed: false })} />
    ) : (
      this.props.children
    );
  }
}

/** The failed state on its own: the column with one sentence and Retry, over a map with no marks. */
function FailedWorkspace({ onRetry }: { onRetry: () => void }) {
  const store = useWorkspaceStore();
  const queries = useQueryClient();
  const copy = useMemo(() => copyFor({}), []);
  const loadMap = useAfterPaint(true);
  const viewport = useViewport();
  const layout = layoutOf({ width: viewport.width, height: viewport.height, cardOpen: false });
  const padding = useMemo(() => mapPadding(layout, false), [layout]);
  return (
    <div
      className={styles.root}
      data-testid="screening-workspace"
      data-layout={layout.mode}
      aria-label={copy.LAYOUT.workspaceAria}
      style={layout.band ? ({ "--band": `${layout.band}px` } as React.CSSProperties) : undefined}
    >
      <div className={styles.stage}>
        <ScreeningMap
          load={loadMap}
          schools={NO_SCHOOLS}
          selectedKey={null}
          onSelect={() => {}}
          padding={padding}
          stale={false}
          onDrawn={store.markReady}
          hoverKey={null}
          onHoverChange={() => {}}
          tipFor={() => null}
          emphasis="all"
          frame={0}
          instant={false}
          label={copy.LAYOUT.mapAria}
          attribution={copy.LAYOUT.attribution}
        />
        <Masthead copy={copy} className={styles.topBar} />
        <section className={`${styles.panel} ${styles.column}`} aria-label={copy.LAYOUT.productName}>
          <Masthead copy={copy} />
          <div className={styles.listScroll}>
            <FullPanelState
              copy={copy}
              failure="malformed"
              retrying={false}
              retry={() => {
                // Nothing reads the screening data while this shows, so it can all be dropped and read afresh.
                queries.removeQueries({ queryKey: screeningKeys.all });
                onRetry();
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

/**
 * What the guides can point at beside the list and the card: the incomplete records' Group by (`queue-missing`) and
 * "Download the top list" (`export-button`).
 */
const GUIDE_FEATURES = { export: true, grouping: true } as const;

/** The window's size. The server renders for the design's reference size; the browser corrects it before paint. */
const SERVER_VIEWPORT = "1600x1000";
function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
function useViewport(): { width: number; height: number } {
  const size = useSyncExternalStore(
    subscribeResize,
    () => `${window.innerWidth}x${window.innerHeight}`,
    () => SERVER_VIEWPORT
  );
  const [width, height] = size.split("x").map(Number);
  return { width, height };
}

/**
 * How far the map's foot reaches up from the bottom of the stage: the caveat, and the key that hangs above it. The map
 * keeps its marks above this line. It is measured, because the key's height follows its title, its bands and how its
 * lines stack, and the caveat wraps with the width left to it; it is measured again whenever either changes size.
 */
function useFootHeight(foot: React.RefObject<HTMLElement | null>, deps: readonly unknown[]): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = foot.current;
    const stage = element?.parentElement;
    if (!element || !stage) return;
    const measure = () => {
      const parts = [element, ...element.children].map((part) => part.getBoundingClientRect());
      const top = Math.min(...parts.filter((r) => r.height > 0).map((r) => r.top));
      const next = Number.isFinite(top) ? Math.ceil(stage.getBoundingClientRect().bottom - top) : null;
      setHeight((previous) => (previous === next ? previous : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const part of element.children) observer.observe(part);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names what changes the foot's parts.
  }, deps);
  return height;
}

/** How long the first load runs before the screen says it is still loading. */
const SLOW_LOAD_MS = 5000;

/** What a click can choose to work with: a control, or anything Tab reaches. */
const CONTROL = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** True once `active` has held for `ms`; false whenever it does not hold. */
function useSlow(active: boolean, ms: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return active && slow;
}

/**
 * Whether the last action came from the keyboard. Keyboard actions never animate: the column, the card and the map
 * move at once after a key, and with motion after a click.
 */
function useKeyboardLast(root: React.RefObject<HTMLElement | null>): boolean {
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const key = (event: KeyboardEvent) => {
      if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) setKeyboard(true);
    };
    const point = () => setKeyboard(false);
    element.addEventListener("keydown", key, true);
    element.addEventListener("pointerdown", point, true);
    return () => {
      element.removeEventListener("keydown", key, true);
      element.removeEventListener("pointerdown", point, true);
    };
  }, [root]);
  return keyboard;
}

// The row of home, the charts page and the guides comes in its own chunk, asked for as the workspace mounts: the
// first load has no room for it. Kept once loaded, so a remount shows it at once.
type NavComponent = (typeof import("./WorkspaceNav"))["WorkspaceNav"];
let navLoaded: NavComponent | null = null;
let navLoad: Promise<NavComponent> | null = null;
function loadNav(): Promise<NavComponent> {
  return (navLoad ??= import("./WorkspaceNav").then(
    (mod) => (navLoaded = mod.WorkspaceNav),
    (error: unknown) => {
      navLoad = null;
      throw error;
    }
  ));
}

function LazyWorkspaceNav({
  copy,
  ready,
  guidesShown,
  className,
}: {
  copy: BoundCopy;
  ready: boolean;
  guidesShown: boolean;
  className: string;
}) {
  const store = useLayerStore();
  const [Nav, setNav] = useState<NavComponent | null>(() => navLoaded);
  useEffect(() => {
    if (Nav) return;
    let live = true;
    loadNav().then(
      (component) => live && setNav(() => component),
      (error: unknown) => console.error(error)
    );
    return () => {
      live = false;
    };
  }, [Nav]);
  return Nav ? (
    <Nav
      copy={copy}
      ready={ready}
      guidesShown={guidesShown}
      onToggleGuides={() => store.dispatch({ type: "toggleGuides" })}
      className={`${styles.workspaceNav} ${className}`}
    />
  ) : (
    // Holds the row's room while it loads, so the list does not shift when it arrives.
    <div className={`${styles.workspaceNav} ${className} ${styles.navPending}`} aria-hidden="true" />
  );
}

/**
 * The product's name. It heads the column; in the narrow layout the same masthead is the top bar, with the actions.
 * The stylesheet shows one of the two, so the page always has one visible heading.
 */
function Masthead({
  copy,
  nav,
  actions,
  className = styles.masthead,
}: {
  copy: BoundCopy;
  nav?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  const { LAYOUT } = copy;
  return (
    <header className={className}>
      <AdbLogo className={styles.logo} label={LAYOUT.logoAria} />
      <h1 className={styles.mastName}>{LAYOUT.productName}</h1>
      <p className={styles.mastSub}>{LAYOUT.productSub}</p>
      {nav}
      {actions ? <div className={styles.mastActions}>{actions}</div> : null}
    </header>
  );
}

function CopyLink({
  copy,
  disabled,
  onCopied,
  compact,
}: {
  copy: BoundCopy;
  disabled: boolean;
  onCopied: (message: string) => void;
  compact?: boolean;
}) {
  const { LAYOUT } = copy;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      onCopied(LAYOUT.linkCopied);
    } catch {
      onCopied(LAYOUT.linkNotCopied);
    }
  };
  return (
    <button
      type="button"
      className={compact ? styles.barButton : styles.actionButton}
      disabled={disabled}
      title={disabled ? LAYOUT.availableAfterLoad : undefined}
      onClick={() => void copyLink()}
    >
      {compact ? <Link2 size={14} aria-hidden /> : null}
      {LAYOUT.copyLink}
    </button>
  );
}

function Workspace() {
  const root = useRef<HTMLDivElement>(null);
  // The guidance layers read regions under the root, so they need the element itself, not a ref.
  const [rootElement, setRootElement] = useState<HTMLDivElement | null>(null);
  const rootRef = useCallback((element: HTMLDivElement | null) => {
    root.current = element;
    setRootElement(element);
  }, []);
  const list = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<{ message: string; at: number } | null>(null);
  const [pointerHover, setPointerHover] = useState<SchoolKey | null>(null);
  const store = useWorkspaceStore();
  const state = useWorkspaceState();
  const data = useScreeningData();
  const { view, stale, shown } = data;
  const copy = shown?.copy ?? data.idleCopy;
  // Ready once the list and the comparison the statement reads have both settled. Until then the column shows only
  // its masthead and one loading line, so nothing on screen moves when the rule area, tabs and rows arrive together.
  const ready = view.kind === "ready" && shown !== null && !data.empty && data.statementReady;
  const firstLoad = !ready && !data.empty && view.kind !== "failed";
  // A load that takes more than a few seconds says so, in the same status line, so a slow connection does not read
  // as a page that has stopped.
  const slowLoad = useSlow(firstLoad, SLOW_LOAD_MS);
  const loadingLine = (
    <p className={styles.state} role="status">
      {copy.LAYOUT.loading}
      {slowLoad ? (
        <span className={styles.stillLoading} data-region="still-loading">
          {copy.LAYOUT.stillLoading}
        </span>
      ) : null}
    </p>
  );
  const keyboard = useKeyboardLast(root);

  const rows = useMemo(() => shown?.response.rows ?? [], [shown]);
  // Which data the list comes from, beside the caveat: the run's data version, the day that version was loaded, in
  // the reader's time zone, and the release its location data came from, which the line gives as its year. It shows
  // once the rules have named the version's day.
  const release = shown?.sources?.release ?? null;
  const versionLine =
    shown && shown.loaded
      ? copy.LAYOUT.dataVersion(
          shown.response.run.input_version,
          copy.formatDay(new Date(shown.loaded)),
          release
        )
      : null;
  const { ordered, incomplete } = useMemo(() => splitRows(rows), [rows]);
  const schools = useMemo(() => new Map((shown?.schools ?? []).map((s) => [s.id, s])), [shown]);
  const bands = useMemo(() => bandsOf(rows), [rows]);
  const mapSchools = useMemo(() => toMapSchools(rows, bands), [rows, bands]);

  // The find control's choices are the provinces and districts the list holds; the store drops any other value. A
  // link read before the data came in may name one the data does not hold, and the screen says so, as a saved view's
  // does, until the reader chooses a place.
  const options = useMemo(() => filterOptions(rows), [rows]);
  const [linkLost, setLinkLost] = useState<readonly ("prov" | "dist")[]>([]);
  useEffect(() => {
    if (rows.length === 0) return;
    const before = store.snapshot();
    store.setKnown({ places: options.places });
    const after = store.snapshot();
    const lost = (["prov", "dist"] as const).filter((key) => before[key] !== null && after[key] === null);
    if (lost.length > 0) setLinkLost(lost);
  }, [store, options, rows.length]);
  // Every filter in force, the find control's and the method details' (which are null on a plain screen). They hide
  // rows and fade marks; a row keeps the rank it has in the whole list.
  const filters = useMemo(
    (): Filters => ({ prov: state.prov, dist: state.dist, q: state.q, loc: state.loc, miss: state.miss }),
    [state.prov, state.dist, state.q, state.loc, state.miss]
  );
  const found = finding(filters);
  const listed = useMemo(
    () => (filtering(filters) ? ordered.filter((row) => admits(row, filters)) : ordered),
    [ordered, filters]
  );
  const [findOpen, setFindOpen] = useState(false);
  const [findFocus, setFindFocus] = useState(false);
  const findPaint = useMemo(
    (): MarkPaint =>
      found
        ? {
            ...NO_PAINT,
            faint: new Set(rows.filter((row) => !admits(row, filters)).map((row) => row.school.school_key)),
          }
        : NO_PAINT,
    [found, rows, filters]
  );
  // What the find control holds, in the words its sentence uses.
  const findWords = {
    province: state.prov === null ? null : copy.cleanName(state.prov),
    district: state.dist === null ? null : copy.cleanName(state.dist),
    name: state.q === null || state.q.trim() === "" ? null : state.q.trim().replace(/\s+/g, " "),
  };
  // The full key's counts. The whole list's decide which marks it names; the find control's choice, the same one that
  // fades the other marks on the map, scopes the numbers.
  const wholeCounts = useMemo(() => markCounts(rows, bands), [rows, bands]);
  const keyCounts = useMemo(
    () =>
      found
        ? markCounts(
            rows.filter((row) => admits(row, filters)),
            bands
          )
        : wholeCounts,
    [found, rows, filters, bands, wholeCounts]
  );
  const keyPlace = findWords.district ? `${findWords.district}, ${findWords.province}` : findWords.province;
  const keyScope: KeyScope = !found
    ? { kind: "all" }
    : keyPlace !== null && findWords.name === null
      ? { kind: "place", where: keyPlace }
      : { kind: "search" };
  const listStatus =
    found && shown ? copy.LAYOUT.findShowing(listed.length, ordered.length, "list", findWords) : null;

  // The list on screen as the plain download and the printout write it, filter and all.
  const plainListRows = useMemo(
    () => (shown ? plainRows(listed, schools, shown.copy, shown.rule) : []),
    [shown, listed, schools]
  );
  const plainList = useMemo(
    (): PlainList => ({
      rows: plainListRows,
      version: shown?.response.run.input_version ?? "",
      release,
      status: listStatus,
      where: findWords.district ?? findWords.province,
    }),
    [plainListRows, shown, release, listStatus, findWords.district, findWords.province]
  );

  // One selection serves the list, the map and the card. A school the current rows do not hold is no selection.
  const selectedKey = reconcileSelection(state.school, rows);
  const selectedRow = useMemo(
    () => (selectedKey ? (rows.find((row) => row.school.school_key === selectedKey) ?? null) : null),
    [rows, selectedKey]
  );
  const selectedSchool = selectedKey ? (schools.get(selectedKey) ?? null) : null;

  // `view` names the part of the one list the reader is at: the schools in order, or the records to verify below
  // them. It follows the selection, so a school picked on the map, or one that another rule moves between the two
  // parts, names the part that holds it, and a copied link or a saved view opens there.
  const selectedPart: ListView | null = selectedRow
    ? tabOf(selectedRow) === "incomplete"
      ? "queue"
      : "ranked"
    : null;
  useEffect(() => {
    if (selectedPart && selectedPart !== store.snapshot().view) store.setState({ view: selectedPart });
  }, [store, selectedPart, selectedKey]);

  const viewport = useViewport();
  const cardOpen = selectedSchool !== null;
  const guidance = useGuidanceFrame(viewport.width);
  const layout = layoutOf({
    width: viewport.width,
    height: viewport.height,
    cardOpen,
    rail: guidance.rail ?? 0,
  });
  // The map's script is fetched once the list (or its failure) has been painted, and on a phone only once the map is
  // on screen: Map chosen, or a guide step that takes the band. The List alone never shows it, and its roughly
  // 600 KB of script and tiles would hold up a slow connection the reader is using to read the list. Once fetched,
  // the map stays, so List and Map switch without drawing it again.
  const listSettled = view.kind !== "loading" || data.empty;
  const mapHeldBack = layout.mode === "narrow" && state.pane === "list" && !guidance.stepping;
  const loadMap = useAfterPaint(listSettled && !mapHeldBack);
  // The controller's `ready` waits for the map's first draw; a map held back has nothing to draw yet.
  useEffect(() => {
    if (listSettled && mapHeldBack) store.markReady();
  }, [store, listSettled, mapHeldBack]);
  // The same object while its values hold, so the map does not re-run its framing on unrelated renders.
  const { mode, docked, column, card } = layout;
  const foot = useRef<HTMLDivElement>(null);
  // The full key's open state lives here, above the foot, which moves in the page between the narrow List and Map.
  const [keyOpen, setKeyOpen] = useState(false);
  // The narrow Map view puts the map's foot before the list in the page, so the keyboard meets the key first.
  const footFirst = layout.mode === "narrow" && state.pane === "map";
  const footHeight = useFootHeight(foot, [
    ready,
    layout.keyCollapsed,
    layout.keyStacked,
    mode,
    cardOpen,
    footFirst,
  ]);
  const padding = useMemo(
    () => mapPadding(layout, cardOpen, footHeight),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `layout` is rebuilt each render; its fields are the key.
    [mode, docked, column, card, cardOpen, footHeight]
  );
  // Each time the clear part of the map changes shape, the map frames the country in it again: the layout, the list
  // stepping aside, and the guide rail, which narrows the map from the left as it opens. A province or district chosen
  // frames its schools instead, and clearing it frames the country; a name typed moves nothing, so the map holds still
  // while a reader types.
  const [frame, setFrame] = useState(0);
  const placeKey = `${state.prov ?? ""}|${state.dist ?? ""}`;
  const shape = `${layout.mode}:${layout.docked}:${guidance.rail ?? 0}:${placeKey}`;
  const focus = useMemo(() => {
    if (state.prov === null) return null;
    const place = { ...NO_FILTERS, prov: state.prov, dist: state.dist };
    const keys = new Set(rows.filter((row) => admits(row, place)).map((row) => row.school.school_key));
    return mapSchools.filter((school) => keys.has(school.key));
  }, [rows, mapSchools, state.prov, state.dist]);
  const lastShape = useRef(shape);
  useEffect(() => {
    if (lastShape.current === shape) return;
    lastShape.current = shape;
    setFrame((n) => n + 1);
  }, [shape]);

  const select = useCallback((key: SchoolKey | null) => store.setState({ school: key }), [store]);

  // Closing the card or pressing Escape hands focus back to the school's row, so a keyboard user is not dropped.
  const clearSelection = useCallback(() => {
    const key = selectedKey;
    store.setState({ school: null });
    if (!key) return;
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>(`[data-school-key="${CSS.escape(key)}"]`)?.focus();
    });
  }, [store, selectedKey]);

  // A link, a saved view or a guide that names the records to verify (`view=queue`, as the homepage's link does) opens
  // the list at their heading. A school named with it is brought into view by its own row instead.
  const scrollToQueue = useCallback(() => {
    const head = list.current?.querySelector('[data-region="queue-head"]');
    if (head) scrollPanelTo(head);
  }, []);
  const changeRule = (rule: CopyRuleId) => {
    if (rule === data.requested) return;
    // What changed compares with the list the user last saw. A rule pressed and left before its list came in was
    // never on screen, so it is not the one compared with.
    store.setState({ rule, compare: shown?.rule ?? data.requested });
  };
  // What changed for the main rule, against the rule that puts the urgency rating back: the list stays on the main
  // rule, as guide 5 and the saved view "With and without urgency" show it.
  const seeWithUrgency = () => {
    store.setState({ rule: PRIMARY_RULE, compare: SENSITIVITY_RULE, view: "ranked" });
    list.current?.scrollTo({ top: 0 });
  };
  const backToMain = () => store.setState({ rule: null, compare: null });
  // What changed's own controls remove it, so focus goes to the rule's control in the switch.
  const hideComparison = () => {
    store.setState({ compare: null });
    focusRuleControl(root.current);
  };
  const backFromComparison = () => {
    backToMain();
    focusRuleControl(root.current);
  };

  const notify = useCallback((message: string) => setToast({ message, at: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.message === copy.LAYOUT.linkCopied ? 1800 : 5000);
    return () => clearTimeout(timer);
  }, [toast, copy.LAYOUT.linkCopied]);

  // What the map's tooltip says, in the copy's words (R17): the one display name, the location, the place.
  const tipFor = useCallback(
    (key: SchoolKey): TipContent | null => {
      const school = schools.get(key);
      if (!shown || !school) return null;
      const sentence = shown.copy.rankSentence(school, shown.rule);
      const first = sentence.split(/(?<=\.) /)[0];
      return {
        name: shown.copy.distinctName(school),
        where: shown.copy.locationLine(school),
        place: school.cohort === "complete" ? sentence : first,
        note: school.cohort === "interval" ? noFigureNote(school) : null,
        hint: shown.copy.LAYOUT.tooltipHint,
      };
    },
    [schools, shown]
  );

  const comparing = data.comparison !== null;
  const scopeOpen = state.scope;
  const groupBy = (qgroup: QueueGrouping) => {
    if (qgroup === state.qgroup) return;
    store.setState({ qgroup });
    scrollToQueue();
  };
  const counts = shown?.copy.counts;
  const hovered = pointerHover ?? state.hover;
  // The method details ("Show method details"): null pieces while they are off, and the plain ones show.
  const method = useMethodMounts({
    store,
    state,
    copy,
    rule: shown?.rule ?? null,
    requested: data.requested,
    rules: data.rules,
    ready,
    version: shown?.response.run.input_version ?? "",
    stale,
    rows,
    ordered,
    schools,
    selectedKey,
    hovered,
    layer,
    layout,
    bands,
    keyOpen,
    onKeyToggle: () => setKeyOpen((value) => !value),
    keyboard,
    onSelect: select,
    onPointerHover: setPointerHover,
    onRule: changeRule,
    onNotify: notify,
    plainList,
  });
  // Again once the method details' own list of the schools in order has come in above them.
  const methodList = method.rankedList != null;
  useEffect(() => {
    if (ready && state.view === "queue" && store.snapshot().school === null) scrollToQueue();
  }, [ready, state.view, store, scrollToQueue, methodList]);
  // The records to verify on screen: the ones the filters leave, the method details' included.
  const queued = method.queueRows
    ? method.queueRows(incomplete)
    : found
      ? incomplete.filter((row) => admits(row, filters))
      : incomplete;
  // The printout: the list on screen, whole and filtered, under the lines that say what it is: the schools in order,
  // then the records to verify, as the screen shows them. It waits until the list has painted, so it never delays the
  // first school.
  const printReady = useAfterPaint(ready);
  const queueStatus =
    found && shown ? copy.LAYOUT.findShowing(queued.length, incomplete.length, "queue", findWords) : null;
  // The sheet's Print the list prints the list the sheet shows: the schools in order.
  const printQueue = state.panel !== "export" && incomplete.length > 0;
  const print = useMemo(() => {
    if (!shown || !printReady) return [];
    const P = shown.copy;
    const now = new Date();
    const ordered = {
      kind: "list" as const,
      title: `${P.LAYOUT.productName}: ${P.LAYOUT.productSub}`,
      lines: listHead(P, shown.rule, plainList, now),
      columns: [
        P.LAYOUT.rankHead,
        P.LAYOUT.schoolHead,
        P.LAYOUT.byProvince,
        P.LAYOUT.district,
        P.LAYOUT.whyKey,
      ],
      rows: plainList.rows.map((r) => ({
        key: r.key,
        cells: [r.rank, r.school, r.province, r.district, r.why],
      })),
    };
    if (!printQueue) return [ordered];
    const queue = {
      kind: "queue" as const,
      title: `${P.LAYOUT.productName}: ${P.LAYOUT.incompleteTab}`,
      lines: queueHead(
        P,
        shown.rule,
        { version: plainList.version, release: plainList.release, status: queueStatus },
        now
      ),
      columns: [P.LAYOUT.schoolHead, P.LAYOUT.byProvince, P.LAYOUT.district, P.LAYOUT.whatMissing],
      rows: queued.flatMap((row) => {
        const school = schools.get(row.school.school_key);
        if (!school) return [];
        const place = (value: string | null) => (value?.trim() ? P.cleanName(value) : "");
        return [
          {
            key: row.school.school_key,
            cells: [
              P.distinctName(school),
              place(school.province),
              place(school.district),
              P.missingLabels(school).join("; "),
            ],
          },
        ];
      }),
    };
    return [ordered, queue];
  }, [shown, printReady, printQueue, plainList, queueStatus, queued, schools]);

  // The card and the arrow keys step through the list on screen, in its order: the schools in order, then the records
  // to verify as they are grouped.
  const onScreen = [
    ...listed,
    ...(shown
      ? incompleteGroups(queued, schools, shown.copy, state.qgroup).flatMap((group) => group.rows)
      : queued),
  ];
  const position = {
    index: selectedKey ? onScreen.findIndex((row) => row.school.school_key === selectedKey) : -1,
    total: onScreen.length,
  };
  const step = (delta: 1 | -1) => {
    const next = neighbour(onScreen, selectedKey, delta);
    if (next) select(next);
  };
  // The find control, in plain words: the button on the line above the list, its panel, and the line that says what
  // it leaves. The method details keep their own filter in the list's head.
  const changeFind = (patch: FindPatch) => {
    store.setState(patch);
    setLinkLost([]);
    list.current?.scrollTo({ top: 0 });
  };
  const toggleFind = () => {
    const opening = !findOpen;
    // Opening from the button hands the keyboard to the panel's first field as the panel appears.
    setFindFocus(opening);
    setFindOpen(opening);
  };
  const closeFind = () => {
    setFindOpen(false);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[data-region=find]")?.focus());
  };
  // A click outside the panel folds it. A control the click chose keeps the focus; a click on words, which leaves it on
  // the page or on a region that only scripts focus (the list), hands it back to the button, as Escape does.
  const dismissFind = () => {
    setFindOpen(false);
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.matches(CONTROL)) return;
      root.current?.querySelector<HTMLElement>("[data-region=find]")?.focus();
    });
  };
  const clearFind = () => {
    changeFind({ prov: null, dist: null, q: null });
    // The status line and its Clear leave the page, so focus goes to the button.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[data-region=find]")?.focus());
  };
  const findToggle = (
    <FindToggle
      copy={copy}
      open={findOpen}
      active={found && !findOpen}
      onToggle={toggleFind}
      onClose={closeFind}
    />
  );
  const findPanel = findOpen ? (
    <FindPanel
      copy={copy}
      options={options}
      value={{ prov: state.prov, dist: state.dist, q: state.q }}
      focusFirst={findFocus}
      onFocused={() => setFindFocus(false)}
      onChange={changeFind}
      onClose={closeFind}
      onDismiss={dismissFind}
    />
  ) : null;
  const findStatus = (shownCount: number, total: number, of: "list" | "queue") =>
    found ? (
      <FindStatus
        text={copy.LAYOUT.findShowing(shownCount, total, of, findWords)}
        clear={copy.LAYOUT.clearFind}
        onClear={clearFind}
      />
    ) : null;
  // A province or district the link named that the data does not hold.
  const linkLostLine =
    linkLost.length > 0 ? (
      <p className={styles.scopeDetail} role="status" data-region="link-lost">
        {copy.LAYOUT.linkPartMissing(linkLost)}
      </p>
    ) : null;

  const copyLink = (compact: boolean) => (
    <CopyLink copy={copy} disabled={!ready} onCopied={notify} compact={compact} />
  );
  const signedIn = useSignedIn();
  const signOut = (compact: boolean) =>
    signedIn ? (
      <SignOut label={copy.LAYOUT.signOut} className={compact ? undefined : styles.quietAction} />
    ) : null;

  const guideData = useMemo(
    (): GuideData => ({
      copy,
      shown,
      ordered: ordered.map((row) => row.school.school_key),
      ready,
      urgencyRule: data.rules ? data.rules.some((r) => r.id === SENSITIVITY_RULE) : null,
      // Set each to true when the workspace shows the region the guide step points at.
      features: GUIDE_FEATURES,
      mode: layout.mode,
      width: viewport.width,
    }),
    [copy, shown, ordered, ready, data.rules, layout.mode, viewport.width]
  );

  const mapFoot = (
    <div ref={foot} className={styles.foot} data-stale={stale || undefined}>
      {ready && method.legend ? (
        method.legend
      ) : ready ? (
        <Legend
          copy={copy}
          rule={shown?.rule ?? null}
          bands={bands}
          ranged={ordered.length - (bands.length ? bands[bands.length - 1].hi : 0)}
          counts={keyCounts}
          carried={wholeCounts}
          all={counts?.all ?? rows.length}
          scope={keyScope}
          stacked={layout.keyStacked}
          stale={stale}
          open={keyOpen}
          onToggle={() => setKeyOpen((value) => !value)}
        />
      ) : null}
      <p className={styles.caveat} data-region="caveat">
        {method.on ? copy.STRINGS.caveat : copy.STRINGS.caveatPlain}
      </p>
      {versionLine ? (
        <p className={styles.dataVersion} data-region="data-version">
          {versionLine}
        </p>
      ) : null}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`${styles.root} ${method.rootClassName}`}
      data-testid="screening-workspace"
      data-layout={layout.mode}
      data-has-insp={cardOpen || undefined}
      data-card-docked={layout.docked || undefined}
      data-pane={state.pane}
      // The guide rail holds the narrow layout's band: a step, or Start here while a card covers the list region.
      data-rail-band={
        guidance.stepping ? "step" : guidance.railOpen && state.school !== null ? "start" : undefined
      }
      data-instant={keyboard || undefined}
      data-gloss={guidance.glossary || undefined}
      data-rail={(guidance.rail ?? 0) > 0 || undefined}
      aria-label={copy.LAYOUT.workspaceAria}
      style={
        {
          // Until the guidance store has read the URL, the boot script's width (in the stylesheet) stands.
          ...(guidance.rail === null ? {} : { "--rail-w": `${guidance.rail}px` }),
          ...(layout.band ? { "--band": `${layout.band}px` } : {}),
        } as React.CSSProperties
      }
      onKeyDown={(event) => {
        if (event.key === "Escape" && state.school !== null) clearSelection();
      }}
    >
      {/* The keyboard's first stop: past the map, its zoom buttons, its credits and the guides, to the first school. */}
      {ready && !layout.docked && !guidance.page ? (
        <a
          href="#screening-list"
          className={styles.skipLink}
          data-region="skip"
          onClick={(event) => {
            event.preventDefault();
            const panel = root.current?.querySelector<HTMLElement>("#screening-list");
            (panel?.querySelector<HTMLElement>("[data-school-key]") ?? panel)?.focus();
          }}
        >
          {copy.LAYOUT.skipToList}
        </a>
      ) : null}
      <div className={styles.stage} data-slot="stage" inert={guidance.page}>
        <ScreeningMap
          load={loadMap}
          schools={mapSchools}
          selectedKey={selectedKey}
          onSelect={select}
          padding={padding}
          stale={stale}
          onDrawn={store.markReady}
          hoverKey={state.hover}
          onHoverChange={setPointerHover}
          tipFor={tipFor}
          // Schools outside the filter fade, so the map shows the same schools as the list.
          paint={method.on ? method.paint : findPaint}
          focus={focus}
          // The schools in order fade only while a record to verify is chosen: the list shows both parts at once.
          emphasis={selectedPart === "queue" ? "incomplete" : "all"}
          frame={frame}
          instant={keyboard}
          label={copy.LAYOUT.mapAria}
          attribution={copy.LAYOUT.attribution}
        />

        <Masthead
          copy={copy}
          className={styles.topBar}
          nav={
            <LazyWorkspaceNav
              copy={copy}
              ready={ready}
              guidesShown={guidance.railOpen}
              className={styles.inTopBar}
            />
          }
          actions={
            <>
              <HelpMenu copy={copy} ready={ready} />
              <ActionsMenu copy={copy}>
                {(act) => (
                  <>
                    {method.methodMenuItem(act)}
                    {copyLink(true)}
                    {method.exportMenuItem(act)}
                    {signOut(true)}
                  </>
                )}
              </ActionsMenu>
            </>
          }
        />
        {/* The narrow layout's choice under the top bar: the list (first), or the map band over it. A school chosen
            in one is still chosen in the other; a guide step takes the band whichever is chosen. */}
        <div
          className={styles.paneSwitch}
          role="group"
          aria-label={copy.LAYOUT.paneAria}
          data-region="pane-switch"
        >
          <button
            type="button"
            aria-pressed={state.pane === "list"}
            onClick={() => store.setState({ pane: "list" })}
          >
            <ListIcon size={15} aria-hidden />
            {copy.LAYOUT.paneList}
          </button>
          <button
            type="button"
            aria-pressed={state.pane === "map"}
            onClick={() => store.setState({ pane: "map" })}
          >
            <MapIcon size={15} aria-hidden />
            {copy.LAYOUT.paneMap}
          </button>
        </div>
        {/* Help first among the actions, at the top right of the map: always on screen, whatever the list does. The
            narrow layout keeps its own in the top bar. */}
        <div className={styles.actions} data-region="actions">
          <HelpMenu copy={copy} ready={ready} />
          {method.methodSwitch}
          {copyLink(false)}
          {method.exportButton}
          {signOut(false)}
        </div>

        {!cardOpen && ready && !guidance.glossary && !guidance.page && !method.on ? (
          <p className={`${styles.panel} ${styles.slotHint}`} id="slot-hint" data-region="slot-hint">
            <MousePointerClick size={14} aria-hidden />
            <span>{copy.LAYOUT.workspaceHint}</span>
          </p>
        ) : null}

        {/* The narrow Map view shows the band over the list, so its key comes before the list for the keyboard too. */}
        {footFirst ? mapFoot : null}
        <section
          data-slot="column"
          className={`${styles.panel} ${styles.column}`}
          aria-label={copy.LAYOUT.productName}
          inert={layout.docked}
          data-aside={layout.docked || undefined}
        >
          <Masthead copy={copy} />
          <LazyWorkspaceNav
            copy={copy}
            ready={ready}
            guidesShown={guidance.railOpen}
            className={styles.inList}
          />
          {/* The narrow layout's head of the list: what the tool is for, and the caveat, once, where the list shows it
              whether or not the map band is open. Wide layouts keep both in the masthead and the map's foot. */}
          <div className={styles.narrowHead} data-region="list-head">
            <p className={styles.narrowHeadTitle}>{copy.LAYOUT.productSub}</p>
            <p className={styles.narrowHeadCaveat} data-region="list-caveat">
              {method.on ? copy.STRINGS.caveat : copy.STRINGS.caveatPlain}
            </p>
            {versionLine ? (
              <p className={styles.dataVersion} data-region="data-version">
                {versionLine}
              </p>
            ) : null}
          </div>
          {/* A phone's Start here, which scrolls with the list (GuidanceLayer). */}
          <div data-slot="start-slot" />

          {firstLoad ? (
            loadingLine
          ) : method.compareColumn ? (
            method.compareColumn
          ) : (
            <>
              {method.ruleArea ? (
                method.ruleArea
              ) : data.rules ? (
                <RuleArea
                  copy={copy}
                  rules={data.rules}
                  requested={data.requested}
                  shown={shown?.rule ?? null}
                  statement={comparing ? null : data.statement}
                  comparing={comparing}
                  open={state.rules}
                  disabled={!ready}
                  layer={layer}
                  onRule={changeRule}
                  onToggle={() => store.setState({ rules: !state.rules })}
                  onSeeWithUrgency={seeWithUrgency}
                  onBack={backToMain}
                />
              ) : (
                <div className={styles.ruleSkeleton} aria-hidden />
              )}

              {/* One list of every school: the schools in order, then the records to verify under their own heading. */}
              <h2 className={styles.listCount} data-region="list-count">
                {ready && counts?.all !== undefined && counts.ranked !== undefined
                  ? copy.LAYOUT.listCount(counts.all, counts.ranked)
                  : null}
              </h2>

              <div
                ref={list}
                id="screening-list"
                className={`${styles.listScroll} ${stale ? styles.stale : ""}`}
                // Skip to the list lands here when no school is on screen to land on.
                tabIndex={-1}
                // The arrow keys cross from the last school in order to the first record to verify, and back. Only a
                // row's keys: the find panel's fields above the rows keep their own.
                onKeyDown={(event) => {
                  if ((event.target as HTMLElement).closest("[data-school-key]"))
                    arrowKeyHandler(onScreen, selectedKey, select, "hold")(event);
                }}
              >
                {data.empty || view.kind === "failed" ? (
                  <FullPanelState
                    copy={copy}
                    failure={data.empty ? null : view.kind === "failed" ? view.failure : null}
                    retrying={data.retrying}
                    retry={data.retry}
                  />
                ) : !ready || !shown ? (
                  loadingLine
                ) : (
                  <>
                    {view.kind === "ready" && view.refreshFailed ? (
                      <p className={styles.refreshFailed} role="status" data-testid="refresh-failed">
                        {view.refreshFailed === "stale"
                          ? shown.copy.LAYOUT.refreshStale
                          : shown.copy.LAYOUT.refreshFailed}{" "}
                        <button type="button" className={styles.linkButton} onClick={data.retry}>
                          {view.refreshFailed === "stale" ? copy.LAYOUT.checkAgain : copy.LAYOUT.retry}
                        </button>
                      </p>
                    ) : null}
                    <>
                      {comparing && data.comparison && data.comparison.status !== "loading" ? (
                        <WhatChanged
                          copy={shown.copy}
                          from={data.comparison.from}
                          to={data.comparison.to}
                          schools={shown.schools}
                          failed={
                            data.comparison.status === "failed" || data.comparison.status === "retrying"
                          }
                          retrying={data.comparison.status === "retrying"}
                          onRetry={data.comparison.retry}
                          onHide={hideComparison}
                          onBack={backFromComparison}
                        />
                      ) : null}
                      {method.rankedList ?? (
                        <>
                          <header className={styles.listHead} data-region="scope">
                            {/* The find button shares the scope line, so the first school stays where it was. */}
                            <div className={styles.findRow}>
                              {found ? (
                                findStatus(listed.length, ordered.length, "list")
                              ) : (
                                <p className={styles.scopeLine} data-region="scope-line">
                                  {shown.copy.scope(shown.rule).scopeShort}{" "}
                                  <button
                                    type="button"
                                    className={styles.moreLink}
                                    aria-expanded={scopeOpen}
                                    aria-controls="screening-scope-detail"
                                    onClick={() => store.setState({ scope: !state.scope })}
                                  >
                                    {scopeOpen ? shown.copy.HELP.readLess : shown.copy.HELP.readMore}
                                  </button>
                                </p>
                              )}
                              {/* In the narrow layout, where the actions hide in Menu, the way to download or
                                    print the list sits beside Find, and both move under the line on a phone. */}
                              <span className={styles.findActions}>
                                {findToggle}
                                {method.listExportButton}
                              </span>
                            </div>
                            {linkLostLine}
                            {scopeOpen && !found ? (
                              <p className={styles.scopeDetail} id="screening-scope-detail">
                                {shown.copy.scope(shown.rule).scopeDetail}
                              </p>
                            ) : null}
                            {findPanel}
                            {/* Not when the search found a record to verify below: the spelling was right. */}
                            {found && listed.length === 0 && queued.length === 0 ? (
                              <p className={styles.scopeDetail}>{shown.copy.LAYOUT.findNoneHint}</p>
                            ) : null}
                          </header>
                          <OrderedList
                            rows={listed}
                            schools={schools}
                            copy={shown.copy}
                            rule={shown.rule}
                            upper={state.place === "upper"}
                            selected={selectedKey}
                            hovered={hovered}
                            onSelect={select}
                            busy={stale}
                            label={shown.copy.LAYOUT.orderedTab}
                          />
                        </>
                      )}
                    </>
                    {/* The records to verify follow the schools in order, under a heading that says why they have no
                        place yet. A link, a saved view or a guide that names them opens the list here. */}
                    {incomplete.length > 0 ? (
                      <>
                        <header
                          className={`${styles.listHead} ${styles.queueHead}`}
                          id="screening-queue"
                          data-region="queue-head"
                        >
                          <h3 className={styles.queueTitle}>{shown.copy.termsFor(shown.rule).queue.label}</h3>
                          {/* The find control above the list holds for both parts; this line says what it leaves here. */}
                          {found && !method.on ? (
                            <p className={styles.scopeLine} data-region="queue-find">
                              {copy.LAYOUT.findShowing(queued.length, incomplete.length, "queue", findWords)}
                            </p>
                          ) : null}
                          <p className={styles.queueLead} data-term="queue">
                            {shown.copy.IDEAS.queue.short}
                          </p>
                          <>
                            {/* The paper's two groups, counted from the list on screen. */}
                            <p className={styles.queueGroups} data-region="queue-groups">
                              {shown.copy.STRINGS.queueGroups}
                            </p>
                            <div data-region="queue-missing">
                              {method.queueFilter}
                              <div className={styles.groupBy}>
                                <span id="screening-group-by">{shown.copy.LAYOUT.groupBy}</span>
                                <div
                                  className={styles.segmented}
                                  role="group"
                                  aria-labelledby="screening-group-by"
                                >
                                  <button
                                    type="button"
                                    aria-pressed={state.qgroup === "province"}
                                    onClick={() => groupBy("province")}
                                  >
                                    {shown.copy.LAYOUT.byProvince}
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={state.qgroup === "evidence"}
                                    onClick={() => groupBy("evidence")}
                                  >
                                    {shown.copy.LAYOUT.missingFilters}
                                  </button>
                                </div>
                              </div>
                            </div>
                            {/* Each grouping has its own order sentence. */}
                            <p className={styles.scopeLine} data-region="queue-order">
                              {method.queueShowing}
                              {state.qgroup === "province"
                                ? shown.copy.STRINGS.queueOrder
                                : shown.copy.STRINGS.queueOrderMissing}
                            </p>
                          </>
                        </header>
                        {/* The plain screen's line above already says none is left, and by what. */}
                        {queued.length === 0 && method.on ? (
                          <p className={styles.state}>{shown.copy.LAYOUT.emptyIncompleteFiltered}</p>
                        ) : null}
                        <IncompleteList
                          rows={queued}
                          schools={schools}
                          copy={shown.copy}
                          grouping={state.qgroup}
                          selected={selectedKey}
                          hovered={hovered}
                          onSelect={select}
                          busy={stale}
                          label={shown.copy.LAYOUT.incompleteTab}
                        />
                      </>
                    ) : null}
                  </>
                )}
              </div>
            </>
          )}
        </section>

        {footFirst ? null : mapFoot}

        {selectedSchool && shown ? (
          <SchoolCard
            key={shown.rule}
            copy={shown.copy}
            rule={shown.rule}
            version={shown.response.run.input_version}
            onRetryList={data.retry}
            listed={selectedSchool}
            schools={shown.schools}
            position={position}
            docked={layout.docked}
            stale={stale}
            onStep={step}
            onClose={clearSelection}
            methodLayer={method.cardLayer}
            bands={bands}
            data={
              shown.response.run.input_version
                ? { version: shown.response.run.input_version, line: versionLine }
                : null
            }
            root={rootElement}
            layer={layer}
          />
        ) : null}
      </div>
      <GuidanceLayer root={rootElement} data={guideData} mapBarItems={method.mapBar} />
      {method.exportSheet}
      <div ref={setLayer} className={styles.layer} />
      <p className={styles.toast} role="status" aria-live="polite" data-on={toast ? "" : undefined}>
        {toast?.message}
      </p>
      {print.map((part) => (
        <PrintView key={part.kind} {...part} />
      ))}
    </div>
  );
}

/** No schools, or a read that failed: one sentence and one way forward, in the list's place (R14). */
function FullPanelState({
  copy,
  failure,
  retrying,
  retry,
}: {
  copy: BoundCopy;
  failure: import("@/lib/screening/errors").Failure | null;
  retrying: boolean;
  retry: () => void;
}) {
  const { LAYOUT } = copy;
  if (failure === "session") {
    return (
      <div className={styles.fullState} role="alert" data-failure={failure}>
        <p>{LAYOUT.sessionEnded}</p>
        <a className={styles.linkButton} href="/sign-in?next=%2Fscreening">
          {LAYOUT.signIn}
        </a>
      </div>
    );
  }
  // No data loaded yet, and results an earlier engine stored: neither is fixed by asking again until someone loads
  // the data again, so each says what is wrong and its button checks without promising.
  const waiting = failure === null || failure === "stale";
  return (
    <div
      className={styles.fullState}
      role={failure ? "alert" : "status"}
      data-failure={failure ?? undefined}
      data-empty={failure ? undefined : ""}
    >
      <p>{failure === "stale" ? LAYOUT.staleRun : failure ? LAYOUT.loadFailed : LAYOUT.emptyData}</p>
      <button type="button" className={styles.retryButton} onClick={retry} disabled={retrying}>
        {waiting
          ? retrying
            ? LAYOUT.checkingAgain
            : LAYOUT.checkAgain
          : retrying
            ? LAYOUT.retrying
            : LAYOUT.retry}
      </button>
    </div>
  );
}
