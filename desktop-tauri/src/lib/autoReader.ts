import type { TopicDetailModel } from "./types";

export type AutoReaderSpeed = "slow" | "normal" | "fast";

export type AutoReaderStatus =
  | "idle"
  | "preparing"
  | "reading"
  | "scrolling"
  | "waiting_posts"
  | "paused"
  | "completed";

export type AutoReaderPauseReason =
  | "manual_pause"
  | "manual_scroll"
  | "window_hidden"
  | "overlay_active"
  | "cf_attention"
  | "load_error"
  | null;

export interface AutoReaderSettings {
  speed: AutoReaderSpeed;
  autoStartOnOpen: boolean;
  startFromFirstFloor: boolean;
  humanizeBacktrack: boolean;
  pauseOnManualScroll: boolean;
}

export interface AutoReaderSpeedPreset {
  id: AutoReaderSpeed;
  label: string;
  description: string;
  dwellMultiplier: number;
  minDwellMs: number;
  maxDwellMs: number;
  scrollRatioMin: number;
  scrollRatioMax: number;
  scrollDurationMinMs: number;
  scrollDurationMaxMs: number;
  backtrackChance: number;
  thoughtPauseChance: number;
}

export const AUTO_READER_SPEED_PRESETS: Record<AutoReaderSpeed, AutoReaderSpeedPreset> = {
  slow: {
    id: "slow",
    label: "精读",
    description: "停留更充裕，适合长文与技术教程",
    dwellMultiplier: 1.38,
    minDwellMs: 1600,
    maxDwellMs: 12500,
    scrollRatioMin: 0.28,
    scrollRatioMax: 0.5,
    scrollDurationMinMs: 520,
    scrollDurationMaxMs: 920,
    backtrackChance: 0.13,
    thoughtPauseChance: 0.16,
  },
  normal: {
    id: "normal",
    label: "拟人",
    description: "按正文长度自然变速，贴近真实浏览",
    dwellMultiplier: 1.0,
    minDwellMs: 1200,
    maxDwellMs: 9500,
    scrollRatioMin: 0.35,
    scrollRatioMax: 0.62,
    scrollDurationMinMs: 380,
    scrollDurationMaxMs: 760,
    backtrackChance: 0.1,
    thoughtPauseChance: 0.12,
  },
  fast: {
    id: "fast",
    label: "速览",
    description: "较快浏览并保证每楼有效计读",
    dwellMultiplier: 0.64,
    minDwellMs: 1080,
    maxDwellMs: 5600,
    scrollRatioMin: 0.48,
    scrollRatioMax: 0.76,
    scrollDurationMinMs: 260,
    scrollDurationMaxMs: 520,
    backtrackChance: 0.05,
    thoughtPauseChance: 0.06,
  },
};

export const DEFAULT_AUTO_READER_SETTINGS: AutoReaderSettings = {
  speed: "normal",
  autoStartOnOpen: false,
  startFromFirstFloor: true,
  humanizeBacktrack: true,
  pauseOnManualScroll: true,
};

export const AUTO_READER_SETTINGS_STORAGE_KEY = "lindo.desktop.autoReader.v1";
const AUTO_READER_SETTINGS_EVENT = "lindo:auto-reader-settings";

function isValidSpeed(value: unknown): value is AutoReaderSpeed {
  return value === "slow" || value === "normal" || value === "fast";
}

export function normalizeAutoReaderSettings(
  raw: Partial<AutoReaderSettings> | null | undefined
): AutoReaderSettings {
  return {
    speed: isValidSpeed(raw?.speed) ? raw.speed : DEFAULT_AUTO_READER_SETTINGS.speed,
    autoStartOnOpen:
      typeof raw?.autoStartOnOpen === "boolean"
        ? raw.autoStartOnOpen
        : DEFAULT_AUTO_READER_SETTINGS.autoStartOnOpen,
    startFromFirstFloor:
      typeof raw?.startFromFirstFloor === "boolean"
        ? raw.startFromFirstFloor
        : DEFAULT_AUTO_READER_SETTINGS.startFromFirstFloor,
    humanizeBacktrack:
      typeof raw?.humanizeBacktrack === "boolean"
        ? raw.humanizeBacktrack
        : DEFAULT_AUTO_READER_SETTINGS.humanizeBacktrack,
    pauseOnManualScroll:
      typeof raw?.pauseOnManualScroll === "boolean"
        ? raw.pauseOnManualScroll
        : DEFAULT_AUTO_READER_SETTINGS.pauseOnManualScroll,
  };
}

export function loadAutoReaderSettings(): AutoReaderSettings {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_AUTO_READER_SETTINGS };
  }
  try {
    const raw = localStorage.getItem(AUTO_READER_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUTO_READER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AutoReaderSettings>;
    return normalizeAutoReaderSettings(parsed);
  } catch {
    return { ...DEFAULT_AUTO_READER_SETTINGS };
  }
}

export function saveAutoReaderSettings(next: Partial<AutoReaderSettings>): AutoReaderSettings {
  const normalized = normalizeAutoReaderSettings({
    ...loadAutoReaderSettings(),
    ...next,
  });
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(AUTO_READER_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota / privacy mode storage failures.
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent<AutoReaderSettings>(AUTO_READER_SETTINGS_EVENT, {
          detail: normalized,
        })
      );
    } catch {
      // Ignore environments without CustomEvent dispatch support.
    }
  }
  return normalized;
}

export function subscribeAutoReaderSettings(
  listener: (settings: AutoReaderSettings) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const onCustom = (ev: Event) => {
    const detail = (ev as CustomEvent<AutoReaderSettings>).detail;
    listener(normalizeAutoReaderSettings(detail));
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === AUTO_READER_SETTINGS_STORAGE_KEY) {
      listener(loadAutoReaderSettings());
    }
  };
  window.addEventListener(AUTO_READER_SETTINGS_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTO_READER_SETTINGS_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}

export interface ViewportReadingMetrics {
  visibleFloors: number[];
  primaryFloor: number;
  textChars: number;
  imageCount: number;
  codeBlockCount: number;
  richBlockCount: number;
  nextFloorOffsetTop: number | null;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Triangular/bell-shaped pseudo-normal sample in [-1, 1] using average of 3 uniform draws.
 * Produces human-like clustering around the mean with occasional organic tails.
 */
export function sampleGaussianUnit(rng: () => number = Math.random): number {
  const sum = rng() + rng() + rng(); // [0, 3], mean 1.5
  return clampNumber((sum - 1.5) / 1.5, -1, 1);
}

/**
 * Smooth human wheel / trackpad deceleration curve: subtle ease-in start + natural damped tail.
 */
export function easeHumanScroll(t: number): number {
  const x = clampNumber(t, 0, 1);
  // Blend cubic ease-out (natural scroll inertia) with slight S-curve start so it never jerks.
  const easeOut = 1 - Math.pow(1 - x, 3);
  const smoothStep = x * x * (3 - 2 * x);
  return easeOut * 0.72 + smoothStep * 0.28;
}

export function measureViewportReadingContent(
  container: HTMLElement,
  headerHeight: number
): ViewportReadingMetrics {
  const inset = Math.max(0, headerHeight);
  const viewTop = container.scrollTop + inset;
  const viewHeight = Math.max(120, container.clientHeight - inset);
  const viewBottom = viewTop + viewHeight;

  const floorNodes = Array.from(container.querySelectorAll<HTMLElement>("[data-floor]"));
  const visibleFloors: number[] = [];
  let primaryFloor = 1;
  let textChars = 0;
  let imageCount = 0;
  let codeBlockCount = 0;
  let richBlockCount = 0;
  let nextFloorOffsetTop: number | null = null;

  for (const node of floorNodes) {
    const floorNum = Number(node.dataset.floor || 0);
    if (!Number.isFinite(floorNum) || floorNum <= 0) continue;

    const top = node.offsetTop;
    const height = Math.max(node.offsetHeight, 1);
    const bottom = top + height;

    if (top <= viewTop + 28) {
      primaryFloor = floorNum;
    }

    if (top > viewTop + 40 && nextFloorOffsetTop === null) {
      nextFloorOffsetTop = top;
    }

    const overlapTop = Math.max(top, viewTop);
    const overlapBottom = Math.min(bottom, viewBottom);
    if (overlapBottom - overlapTop > 16) {
      visibleFloors.push(floorNum);
      const visibleRatio = clampNumber((overlapBottom - overlapTop) / height, 0.15, 1);
      const cooked = node.querySelector<HTMLElement>(".lindo-cooked") ?? node;
      const rawText = (cooked.textContent || "").replace(/\s+/g, " ").trim();
      textChars += Math.round(rawText.length * visibleRatio);

      const imgs = cooked.querySelectorAll("img:not(.emoji):not(.avatar)").length;
      const codes = cooked.querySelectorAll("pre").length;
      const rich = cooked.querySelectorAll("aside.quote, details, .poll, table").length;
      imageCount += Math.round(imgs * Math.max(visibleRatio, 0.35));
      codeBlockCount += Math.round(codes * Math.max(visibleRatio, 0.4));
      richBlockCount += Math.round(rich * Math.max(visibleRatio, 0.4));
    }
  }

  if (visibleFloors.length > 0 && container.scrollTop > 0 && container.scrollHeight - viewBottom <= 4) {
    primaryFloor = visibleFloors[visibleFloors.length - 1];
  } else if (visibleFloors.length > 0 && !visibleFloors.includes(primaryFloor)) {
    primaryFloor = visibleFloors[0];
  }

  return {
    visibleFloors,
    primaryFloor,
    textChars,
    imageCount,
    codeBlockCount,
    richBlockCount,
    nextFloorOffsetTop,
  };
}

/**
 * Estimates a realistic human reading dwell time for the current viewport slice.
 * Always stays >= 1050ms so Discourse ScreenTrack (`UNREAD_RUSH_MIN_MS = 1000ms`) registers real dwell.
 */
export function estimateHumanDwellMs(
  metrics: Pick<
    ViewportReadingMetrics,
    "textChars" | "imageCount" | "codeBlockCount" | "richBlockCount"
  >,
  settings: AutoReaderSettings,
  rng: () => number = Math.random
): { dwellMs: number; isThoughtPause: boolean } {
  const preset = AUTO_READER_SPEED_PRESETS[settings.speed] ?? AUTO_READER_SPEED_PRESETS.normal;
  // Base eye-fixation + proportional reading time (~11.5 ms/char capped per viewport slice).
  const clampedChars = Math.min(metrics.textChars, 480);
  const textMs = clampedChars * 11.2;
  const mediaMs =
    Math.min(metrics.imageCount, 3) * 780 +
    Math.min(metrics.codeBlockCount, 2) * 920 +
    Math.min(metrics.richBlockCount, 2) * 420;

  const baseRaw = (1180 + textMs + mediaMs) * preset.dwellMultiplier;
  // Organic bell-curve jitter in [0.80, 1.24]
  const jitterFactor = 1.02 + sampleGaussianUnit(rng) * 0.22;
  let dwellMs = baseRaw * jitterFactor;

  let isThoughtPause = false;
  if (settings.humanizeBacktrack && rng() < preset.thoughtPauseChance) {
    isThoughtPause = true;
    dwellMs += (900 + rng() * 1600) * preset.dwellMultiplier;
  }

  return {
    dwellMs: Math.round(clampNumber(dwellMs, preset.minDwellMs, preset.maxDwellMs)),
    isThoughtPause,
  };
}

export interface PlannedScrollStep {
  kind: "scroll_down" | "backtrack" | "at_loaded_bottom";
  targetScrollTop: number;
  deltaPx: number;
  durationMs: number;
}

export function planHumanScrollStep(
  params: {
    scrollTop: number;
    clientHeight: number;
    scrollHeight: number;
    headerHeight: number;
    nextFloorOffsetTop?: number | null;
    stepsSinceBacktrack: number;
    hasScrollableContent?: boolean;
  },
  settings: AutoReaderSettings,
  rng: () => number = Math.random
): PlannedScrollStep {
  const preset = AUTO_READER_SPEED_PRESETS[settings.speed] ?? AUTO_READER_SPEED_PRESETS.normal;
  const maxScrollTop = Math.max(0, params.scrollHeight - params.clientHeight);
  const remaining = maxScrollTop - params.scrollTop;

  if (remaining <= 4) {
    return {
      kind: "at_loaded_bottom",
      targetScrollTop: maxScrollTop,
      deltaPx: 0,
      durationMs: 0,
    };
  }

  const effectiveViewport = Math.max(180, params.clientHeight - Math.max(0, params.headerHeight));

  // Occasional brief upward glance-back like a real reader re-checking a paragraph or image.
  const canBacktrack =
    settings.humanizeBacktrack &&
    params.scrollTop > 220 &&
    remaining > 140 &&
    params.stepsSinceBacktrack >= 3;
  if (canBacktrack && rng() < preset.backtrackChance) {
    const backDist = Math.round(
      clampNumber(64 + rng() * Math.min(140, effectiveViewport * 0.24), 56, 190)
    );
    const targetScrollTop = Math.max(0, Math.round(params.scrollTop - backDist));
    const deltaPx = targetScrollTop - params.scrollTop;
    const durationMs = Math.round(clampNumber(260 + Math.abs(deltaPx) * 1.35, 280, 560));
    return {
      kind: "backtrack",
      targetScrollTop,
      deltaPx,
      durationMs,
    };
  }

  const ratioSpan = preset.scrollRatioMax - preset.scrollRatioMin;
  const bell = (sampleGaussianUnit(rng) + 1) / 2; // [0, 1] clustered around 0.5
  const ratio = preset.scrollRatioMin + ratioSpan * bell;
  let stepPx = effectiveViewport * ratio;

  // Gently nudge toward next floor start when it falls naturally near our planned landing zone.
  if (params.nextFloorOffsetTop != null && params.nextFloorOffsetTop > params.scrollTop + 60) {
    const desiredTop = Math.max(0, params.nextFloorOffsetTop - Math.max(0, params.headerHeight) - 14);
    const distToNextFloor = desiredTop - params.scrollTop;
    if (distToNextFloor > 70 && Math.abs(distToNextFloor - stepPx) <= 84) {
      const microOffset = Math.round((rng() - 0.5) * 32);
      stepPx = Math.max(64, distToNextFloor + microOffset);
    }
  }

  const targetScrollTop = Math.min(maxScrollTop, Math.round(params.scrollTop + stepPx));
  const deltaPx = targetScrollTop - params.scrollTop;
  const rawDuration =
    preset.scrollDurationMinMs +
    Math.min(1, Math.abs(deltaPx) / Math.max(260, effectiveViewport * 0.72)) *
      (preset.scrollDurationMaxMs - preset.scrollDurationMinMs);
  const durationJitter = 0.88 + rng() * 0.24;
  const durationMs = Math.round(
    clampNumber(rawDuration * durationJitter, preset.scrollDurationMinMs * 0.85, preset.scrollDurationMaxMs * 1.18)
  );

  return {
    kind: "scroll_down",
    targetScrollTop,
    deltaPx,
    durationMs,
  };
}

/**
 * Finds the next batch of missing post IDs in reading order:
 * 1) First fills any contiguous middle gap ahead of (or starting near) the reader's current position,
 *    which happens if the user opened a deep floor (e.g. #120) and then jumped back to #1 to auto-read.
 * 2) Otherwise fetches the next chunk from the trailing end of `detail.streamIds`.
 */
export function getNextMissingStreamPostIds(
  detail: Pick<TopicDetailModel, "posts" | "streamIds"> | null | undefined,
  unavailableGapPosts: ReadonlySet<number>,
  onlyOpFilter: boolean,
  summaryFilter: boolean,
  batchSize = 20
): number[] {
  if (!detail || onlyOpFilter || detail.posts.length === 0 || detail.streamIds.length === 0) {
    return [];
  }

  const loadedIds = new Set(detail.posts.map((p) => p.id));
  const stream = detail.streamIds;

  // 1. Check for middle gaps between loaded posts (only in full-topic reading mode).
  if (!summaryFilter && detail.posts.length >= 2) {
    const positions = new Map<number, number>();
    for (let i = 0; i < stream.length; i++) {
      positions.set(stream[i], i);
    }
    for (let i = 1; i < detail.posts.length; i++) {
      const prevIdx = positions.get(detail.posts[i - 1].id);
      const nextIdx = positions.get(detail.posts[i].id);
      if (prevIdx !== undefined && nextIdx !== undefined && nextIdx > prevIdx + 1) {
        const gapIds = stream
          .slice(prevIdx + 1, nextIdx)
          .filter((id) => !loadedIds.has(id) && !unavailableGapPosts.has(id));
        if (gapIds.length > 0) {
          return gapIds.slice(0, batchSize);
        }
      }
    }
  }

  // 2. Check trailing posts after the last loaded post.
  const lastLoaded = detail.posts[detail.posts.length - 1];
  const lastIdx = stream.indexOf(lastLoaded.id);
  if (lastIdx >= 0 && lastIdx < stream.length - 1) {
    const tailIds = stream
      .slice(lastIdx + 1)
      .filter((id) => !loadedIds.has(id) && !unavailableGapPosts.has(id));
    if (tailIds.length > 0) {
      return tailIds.slice(0, batchSize);
    }
  }

  return [];
}

export function hasRemainingTopicPosts(
  detail: Pick<TopicDetailModel, "posts" | "streamIds"> | null | undefined,
  unavailableGapPosts: ReadonlySet<number>,
  onlyOpFilter: boolean,
  summaryFilter: boolean
): boolean {
  return (
    getNextMissingStreamPostIds(detail, unavailableGapPosts, onlyOpFilter, summaryFilter, 1).length >
    0
  );
}

export interface AutoReaderSnapshot {
  status: AutoReaderStatus;
  pauseReason: AutoReaderPauseReason;
  actionLabel: string;
  currentFloor: number;
  targetLastFloor: number;
  stepCount: number;
  backtrackCount: number;
  startedAtMs: number | null;
}

export interface AutoReaderHost {
  getContainer: () => HTMLElement | null;
  getHeaderHeight: () => number;
  getDetail: () => TopicDetailModel | null;
  getLastFloor: () => number;
  getUnavailableGapPosts: () => ReadonlySet<number>;
  isFiltered: () => { onlyOp: boolean; summary: boolean };
  isLoadingMoreBottom: () => boolean;
  isBlocked: () => { hidden: boolean; overlayActive: boolean; cfAttention: boolean };
  jumpToFirstFloor: () => Promise<boolean>;
  loadNextPostsBatch: () => Promise<"loaded" | "none" | "busy" | "error">;
  notifyReadingActivity: (visibleFloors: number[], primaryFloor: number) => void;
  flushReadingProgress: (finalFloor: number) => Promise<void> | void;
  onSnapshot: (snapshot: AutoReaderSnapshot) => void;
  onCompleted?: (finalFloor: number) => void;
  onToast?: (message: string) => void;
  rng?: () => number;
  now?: () => number;
}

export function createIdleAutoReaderSnapshot(
  currentFloor = 1,
  targetLastFloor = 1
): AutoReaderSnapshot {
  return {
    status: "idle",
    pauseReason: null,
    actionLabel: "未开始",
    currentFloor: Math.max(1, currentFloor),
    targetLastFloor: Math.max(1, targetLastFloor),
    stepCount: 0,
    backtrackCount: 0,
    startedAtMs: null,
  };
}

export function describePauseReason(reason: AutoReaderPauseReason): string {
  switch (reason) {
    case "manual_scroll":
      return "检测到手动滚动，已暂停";
    case "window_hidden":
      return "窗口隐藏中，恢复后自动继续";
    case "overlay_active":
      return "弹窗打开中，关闭后自动继续";
    case "cf_attention":
      return "等待站点安全验证后继续";
    case "load_error":
      return "后续楼层加载失败，可点击继续重试";
    case "manual_pause":
      return "已暂停自动阅读";
    default:
      return "已暂停";
  }
}

export function isAutoResumablePauseReason(reason: AutoReaderPauseReason): boolean {
  return reason === "window_hidden" || reason === "overlay_active" || reason === "cf_attention";
}

export class HumanAutoReaderSession {
  private readonly host: AutoReaderHost;
  private readonly rng: () => number;
  private readonly now: () => number;
  private settings: AutoReaderSettings;
  private snapshot: AutoReaderSnapshot;

  private runId = 0;
  private disposed = false;
  private programmaticScrolling = false;
  private stepsSinceBacktrack = 2;
  private activeTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeRaf: number | null = null;
  private cancelActiveWait: (() => void) | null = null;

  constructor(host: AutoReaderHost, initialSettings: AutoReaderSettings) {
    this.host = host;
    this.rng = host.rng ?? Math.random;
    this.now = host.now ?? (() => Date.now());
    this.settings = normalizeAutoReaderSettings(initialSettings);
    this.snapshot = createIdleAutoReaderSnapshot(1, Math.max(1, host.getLastFloor()));
  }

  getSnapshot(): AutoReaderSnapshot {
    return this.snapshot;
  }

  isProgrammaticScrolling(): boolean {
    return this.programmaticScrolling;
  }

  updateSettings(next: AutoReaderSettings): void {
    this.settings = normalizeAutoReaderSettings(next);
  }

  start(opts?: { fromFirstFloor?: boolean; silent?: boolean }): void {
    if (this.disposed) return;
    const detail = this.host.getDetail();
    if (!detail || detail.posts.length === 0) return;

    this.cancelPendingAsync();
    const myRunId = ++this.runId;
    this.stepsSinceBacktrack = 2;

    const fromFirstFloor = opts?.fromFirstFloor ?? this.settings.startFromFirstFloor;
    const lastFloor = Math.max(1, this.host.getLastFloor());

    this.emit({
      status: fromFirstFloor ? "preparing" : "reading",
      pauseReason: null,
      actionLabel: fromFirstFloor ? "准备从 1 楼开始…" : "正在阅读当前楼层…",
      currentFloor: fromFirstFloor ? 1 : Math.max(1, this.snapshot.currentFloor),
      targetLastFloor: lastFloor,
      stepCount: 0,
      backtrackCount: 0,
      startedAtMs: this.now(),
    });

    void this.runLoop(myRunId, fromFirstFloor);
  }

  pause(reason: AutoReaderPauseReason = "manual_pause", silent = false): void {
    if (this.disposed) return;
    if (
      this.snapshot.status === "idle" ||
      this.snapshot.status === "completed" ||
      (this.snapshot.status === "paused" && this.snapshot.pauseReason === reason)
    ) {
      return;
    }
    this.runId++;
    this.cancelPendingAsync();
    this.emit({
      ...this.snapshot,
      status: "paused",
      pauseReason: reason,
      actionLabel: describePauseReason(reason),
      targetLastFloor: Math.max(1, this.host.getLastFloor()),
    });
    if (!silent && reason === "manual_scroll") {
      this.host.onToast?.("检测到手动滚动，已暂停自动阅读");
    }
  }

  resume(): void {
    if (this.disposed) return;
    if (this.snapshot.status !== "paused") return;
    const detail = this.host.getDetail();
    if (!detail || detail.posts.length === 0) return;

    const blocker = this.resolveBlockerReason();
    if (blocker) {
      this.emit({
        ...this.snapshot,
        status: "paused",
        pauseReason: blocker,
        actionLabel: describePauseReason(blocker),
      });
      return;
    }

    this.cancelPendingAsync();
    const myRunId = ++this.runId;
    this.emit({
      ...this.snapshot,
      status: "reading",
      pauseReason: null,
      actionLabel: "恢复拟人阅读…",
      targetLastFloor: Math.max(1, this.host.getLastFloor()),
    });
    void this.runLoop(myRunId, false);
  }

  stop(): void {
    if (this.disposed) return;
    this.runId++;
    this.cancelPendingAsync();
    if (this.snapshot.status === "idle") return;
    this.emit(
      createIdleAutoReaderSnapshot(
        this.snapshot.currentFloor,
        Math.max(1, this.host.getLastFloor())
      )
    );
  }

  notifyManualInteraction(): void {
    if (this.disposed) return;
    if (!this.settings.pauseOnManualScroll) return;
    if (
      this.snapshot.status === "preparing" ||
      this.snapshot.status === "reading" ||
      this.snapshot.status === "scrolling" ||
      this.snapshot.status === "waiting_posts"
    ) {
      this.pause("manual_scroll");
    }
  }

  notifyEnvironmentChange(): void {
    if (this.disposed) return;
    const blocker = this.resolveBlockerReason();
    const isRunning =
      this.snapshot.status === "preparing" ||
      this.snapshot.status === "reading" ||
      this.snapshot.status === "scrolling" ||
      this.snapshot.status === "waiting_posts";

    if (blocker && isRunning) {
      this.pause(blocker, true);
      return;
    }
    if (
      !blocker &&
      this.snapshot.status === "paused" &&
      isAutoResumablePauseReason(this.snapshot.pauseReason)
    ) {
      this.resume();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.runId++;
    this.cancelPendingAsync();
  }

  private resolveBlockerReason(): AutoReaderPauseReason {
    const blocked = this.host.isBlocked();
    if (blocked.hidden) return "window_hidden";
    if (blocked.cfAttention) return "cf_attention";
    if (blocked.overlayActive) return "overlay_active";
    return null;
  }

  private isRunActive(myRunId: number): boolean {
    return !this.disposed && this.runId === myRunId;
  }

  private emit(next: AutoReaderSnapshot): void {
    this.snapshot = next;
    this.host.onSnapshot(next);
  }

  private cancelPendingAsync(): void {
    this.programmaticScrolling = false;
    if (this.activeTimeout !== null) {
      clearTimeout(this.activeTimeout);
      this.activeTimeout = null;
    }
    if (this.activeRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.activeRaf);
      this.activeRaf = null;
    }
    const cancel = this.cancelActiveWait;
    this.cancelActiveWait = null;
    if (cancel) cancel();
  }

  private sleep(ms: number, myRunId: number): Promise<boolean> {
    if (!this.isRunActive(myRunId)) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        this.activeTimeout = null;
        this.cancelActiveWait = null;
        resolve(ok);
      };
      this.cancelActiveWait = () => done(false);
      this.activeTimeout = setTimeout(() => done(this.isRunActive(myRunId)), Math.max(0, ms));
    });
  }

  private async waitDwellWithHeartbeat(totalMs: number, myRunId: number): Promise<boolean> {
    let remaining = Math.max(0, totalMs);
    const slice = 2000;
    while (remaining > 0 && this.isRunActive(myRunId)) {
      const blocker = this.resolveBlockerReason();
      if (blocker) {
        this.pause(blocker, true);
        return false;
      }
      const chunk = Math.min(remaining, slice);
      const ok = await this.sleep(chunk, myRunId);
      if (!ok || !this.isRunActive(myRunId)) return false;
      remaining -= chunk;
      const container = this.host.getContainer();
      if (container) {
        const metrics = measureViewportReadingContent(container, this.host.getHeaderHeight());
        this.host.notifyReadingActivity(metrics.visibleFloors, metrics.primaryFloor);
      }
    }
    return this.isRunActive(myRunId);
  }

  private animateScrollTo(
    container: HTMLElement,
    targetScrollTop: number,
    durationMs: number,
    myRunId: number
  ): Promise<boolean> {
    if (!this.isRunActive(myRunId)) return Promise.resolve(false);
    const startTop = container.scrollTop;
    const distance = targetScrollTop - startTop;
    if (Math.abs(distance) < 1 || durationMs <= 16) {
      this.programmaticScrolling = true;
      container.scrollTop = targetScrollTop;
      this.programmaticScrolling = false;
      return Promise.resolve(true);
    }

    const startTime = this.now();
    this.programmaticScrolling = true;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        this.programmaticScrolling = false;
        this.activeRaf = null;
        this.activeTimeout = null;
        this.cancelActiveWait = null;
        resolve(ok);
      };
      this.cancelActiveWait = () => finish(false);

      const step = () => {
        if (!this.isRunActive(myRunId)) {
          finish(false);
          return;
        }
        const blocker = this.resolveBlockerReason();
        if (blocker) {
          finish(false);
          this.pause(blocker, true);
          return;
        }
        const elapsed = this.now() - startTime;
        const progress = clampNumber(elapsed / durationMs, 0, 1);
        const eased = easeHumanScroll(progress);
        container.scrollTop = startTop + distance * eased;

        if (progress >= 1) {
          container.scrollTop = targetScrollTop;
          finish(true);
          return;
        }

        if (typeof requestAnimationFrame === "function" && typeof document !== "undefined" && !document.hidden) {
          this.activeRaf = requestAnimationFrame(step);
        } else {
          this.activeTimeout = setTimeout(step, 16);
        }
      };

      if (typeof requestAnimationFrame === "function" && typeof document !== "undefined" && !document.hidden) {
        this.activeRaf = requestAnimationFrame(step);
      } else {
        this.activeTimeout = setTimeout(step, 16);
      }
    });
  }

  private async ensurePositionedAtFirstFloor(myRunId: number): Promise<boolean> {
    const container = this.host.getContainer();
    const detail = this.host.getDetail();
    if (!container || !detail) return false;

    const firstFloorLoaded =
      detail.posts[0]?.postNumber === 1 &&
      Boolean(container.querySelector<HTMLElement>('[data-floor="1"]'));

    if (!firstFloorLoaded) {
      this.emit({
        ...this.snapshot,
        status: "preparing",
        actionLabel: "正在加载并回到 1 楼…",
        currentFloor: 1,
        targetLastFloor: Math.max(1, this.host.getLastFloor()),
      });

      const okJump = await this.host.jumpToFirstFloor();
      if (!this.isRunActive(myRunId)) return false;
      if (!okJump) {
        this.pause("load_error");
        return false;
      }

      // Wait for floor #1 to appear in DOM after posts merge.
      const deadline = this.now() + 8000;
      while (this.isRunActive(myRunId) && this.now() < deadline) {
        const curContainer = this.host.getContainer();
        const curDetail = this.host.getDetail();
        if (
          curContainer &&
          curDetail?.posts[0]?.postNumber === 1 &&
          curContainer.querySelector<HTMLElement>('[data-floor="1"]')
        ) {
          break;
        }
        const slept = await this.sleep(120, myRunId);
        if (!slept) return false;
      }
    }

    if (!this.isRunActive(myRunId)) return false;
    const latestContainer = this.host.getContainer();
    if (!latestContainer) return false;

    if (latestContainer.scrollTop > 12) {
      this.emit({
        ...this.snapshot,
        status: "preparing",
        actionLabel: "正在回到 1 楼顶部…",
        currentFloor: 1,
      });
      const quickDur = clampNumber(220 + latestContainer.scrollTop * 0.08, 240, 560);
      const scrolled = await this.animateScrollTo(latestContainer, 0, quickDur, myRunId);
      if (!scrolled) return false;
    } else {
      latestContainer.scrollTop = 0;
    }

    // Brief human orientation pause on topic title & floor #1 before starting dwell timer.
    return this.sleep(260, myRunId);
  }

  private async waitForMorePosts(myRunId: number): Promise<"loaded" | "done" | "paused"> {
    const backoffMs = [1200, 2400, 3800];
    for (let attempt = 0; attempt < backoffMs.length; attempt++) {
      if (!this.isRunActive(myRunId)) return "paused";
      const blocker = this.resolveBlockerReason();
      if (blocker) {
        this.pause(blocker, true);
        return "paused";
      }

      const detail = this.host.getDetail();
      const filtered = this.host.isFiltered();
      const unavailable = this.host.getUnavailableGapPosts();
      const hasMore = hasRemainingTopicPosts(
        detail,
        unavailable,
        filtered.onlyOp,
        filtered.summary
      );
      const loadingBottom = this.host.isLoadingMoreBottom();

      if (!hasMore && !loadingBottom) {
        return "done";
      }

      const beforeCount = detail?.posts.length ?? 0;
      const beforeScrollHeight = this.host.getContainer()?.scrollHeight ?? 0;

      this.emit({
        ...this.snapshot,
        status: "waiting_posts",
        actionLabel: `正在加载后续楼层…`,
        targetLastFloor: Math.max(1, this.host.getLastFloor()),
      });

      const outcome = await this.host.loadNextPostsBatch();
      if (!this.isRunActive(myRunId)) return "paused";

      if (outcome === "none" && !this.host.isLoadingMoreBottom()) {
        return "done";
      }

      if (outcome === "error") {
        if (attempt === backoffMs.length - 1) {
          this.pause("load_error");
          return "paused";
        }
        const slept = await this.sleep(backoffMs[attempt], myRunId);
        if (!slept) return "paused";
        continue;
      }

      // Wait briefly for React to render newly appended posts and expand scrollHeight.
      const waitDeadline = this.now() + 4500;
      while (this.isRunActive(myRunId) && this.now() < waitDeadline) {
        const curDetail = this.host.getDetail();
        const curHeight = this.host.getContainer()?.scrollHeight ?? 0;
        if ((curDetail?.posts.length ?? 0) > beforeCount || curHeight > beforeScrollHeight + 8) {
          const settled = await this.sleep(220, myRunId);
          return settled ? "loaded" : "paused";
        }
        if (!this.host.isLoadingMoreBottom() && outcome === "loaded") {
          // Appended posts may already be rendered with same count (dedup/replaced).
          break;
        }
        const slept = await this.sleep(150, myRunId);
        if (!slept) return "paused";
      }

      // Check once more if remaining posts vanished (e.g. deleted tombstones marked unavailable).
      const afterDetail = this.host.getDetail();
      const afterFiltered = this.host.isFiltered();
      if (
        !this.host.isLoadingMoreBottom() &&
        !hasRemainingTopicPosts(
          afterDetail,
          this.host.getUnavailableGapPosts(),
          afterFiltered.onlyOp,
          afterFiltered.summary
        )
      ) {
        return "done";
      }
    }

    this.pause("load_error");
    return "paused";
  }

  private async runLoop(myRunId: number, fromFirstFloor: boolean): Promise<void> {
    const initialBlocker = this.resolveBlockerReason();
    if (initialBlocker) {
      this.pause(initialBlocker, true);
      return;
    }

    if (fromFirstFloor) {
      const positioned = await this.ensurePositionedAtFirstFloor(myRunId);
      if (!positioned || !this.isRunActive(myRunId)) return;
    }

    let stepCount = this.snapshot.stepCount;
    let backtrackCount = this.snapshot.backtrackCount;

    while (this.isRunActive(myRunId)) {
      const blocker = this.resolveBlockerReason();
      if (blocker) {
        this.pause(blocker, true);
        return;
      }

      const container = this.host.getContainer();
      const detail = this.host.getDetail();
      if (!container || !detail || detail.posts.length === 0) {
        this.stop();
        return;
      }

      const headerHeight = this.host.getHeaderHeight();
      const lastFloor = Math.max(1, this.host.getLastFloor());
      const metrics = measureViewportReadingContent(container, headerHeight);
      const currentFloor = clampNumber(metrics.primaryFloor, 1, lastFloor);
      this.host.notifyReadingActivity(metrics.visibleFloors, currentFloor);

      // 1. Human-like dwell on current viewport slice.
      const { dwellMs, isThoughtPause } = estimateHumanDwellMs(metrics, this.settings, this.rng);
      this.emit({
        ...this.snapshot,
        status: "reading",
        pauseReason: null,
        actionLabel: isThoughtPause
          ? `细读 #${currentFloor} 楼内容…`
          : `正在阅读 #${currentFloor} 楼`,
        currentFloor,
        targetLastFloor: lastFloor,
        stepCount,
        backtrackCount,
      });

      const dwelt = await this.waitDwellWithHeartbeat(dwellMs, myRunId);
      if (!dwelt || !this.isRunActive(myRunId)) return;

      // 2. Plan next natural scroll step.
      const freshContainer = this.host.getContainer();
      if (!freshContainer) {
        this.stop();
        return;
      }
      const freshMetrics = measureViewportReadingContent(
        freshContainer,
        this.host.getHeaderHeight()
      );
      const step = planHumanScrollStep(
        {
          scrollTop: freshContainer.scrollTop,
          clientHeight: freshContainer.clientHeight,
          scrollHeight: freshContainer.scrollHeight,
          headerHeight: this.host.getHeaderHeight(),
          nextFloorOffsetTop: freshMetrics.nextFloorOffsetTop,
          stepsSinceBacktrack: this.stepsSinceBacktrack,
        },
        this.settings,
        this.rng
      );

      if (step.kind === "at_loaded_bottom") {
        const moreStatus = await this.waitForMorePosts(myRunId);
        if (!this.isRunActive(myRunId) || moreStatus === "paused") return;
        if (moreStatus === "loaded") {
          continue;
        }

        // All posts loaded and final viewport dwell already completed -> finalize & flush timings!
        const finalLastFloor = Math.max(1, this.host.getLastFloor());
        const endMetrics = measureViewportReadingContent(
          freshContainer,
          this.host.getHeaderHeight()
        );
        const finalFloor = Math.max(
          finalLastFloor,
          endMetrics.primaryFloor,
          endMetrics.visibleFloors.at(-1) ?? finalLastFloor
        );
        this.host.notifyReadingActivity(
          endMetrics.visibleFloors.length > 0 ? endMetrics.visibleFloors : [finalLastFloor],
          finalLastFloor
        );
        await this.host.flushReadingProgress(finalFloor);
        if (!this.isRunActive(myRunId)) return;

        this.emit({
          ...this.snapshot,
          status: "completed",
          pauseReason: null,
          actionLabel: `已读完全部 ${finalLastFloor} 楼`,
          currentFloor: finalLastFloor,
          targetLastFloor: finalLastFloor,
          stepCount,
          backtrackCount,
        });
        this.host.onCompleted?.(finalLastFloor);
        this.host.onToast?.(`自动阅读完成，已从 1 楼读至第 ${finalLastFloor} 楼`);
        return;
      }

      // 3. Execute smooth human-like scroll step (downward or occasional brief glance-back).
      if (step.kind === "backtrack") {
        this.stepsSinceBacktrack = 0;
        backtrackCount += 1;
      } else {
        this.stepsSinceBacktrack += 1;
        stepCount += 1;
      }

      this.emit({
        ...this.snapshot,
        status: "scrolling",
        pauseReason: null,
        actionLabel:
          step.kind === "backtrack"
            ? `回看 #${currentFloor} 楼附近`
            : `浏览至后续楼层…`,
        currentFloor,
        targetLastFloor: Math.max(1, this.host.getLastFloor()),
        stepCount,
        backtrackCount,
      });

      const scrolled = await this.animateScrollTo(
        freshContainer,
        step.targetScrollTop,
        step.durationMs,
        myRunId
      );
      if (!scrolled || !this.isRunActive(myRunId)) return;

      const afterMetrics = measureViewportReadingContent(
        freshContainer,
        this.host.getHeaderHeight()
      );
      const afterFloor = clampNumber(
        afterMetrics.primaryFloor,
        1,
        Math.max(1, this.host.getLastFloor())
      );
      this.host.notifyReadingActivity(afterMetrics.visibleFloors, afterFloor);

      // Proactively prefetch next chunk while nearing the bottom so long threads feel seamless.
      const distToBottom =
        freshContainer.scrollHeight - (freshContainer.scrollTop + freshContainer.clientHeight);
      const filteredNow = this.host.isFiltered();
      if (
        step.kind === "scroll_down" &&
        distToBottom < 560 &&
        !this.host.isLoadingMoreBottom() &&
        hasRemainingTopicPosts(
          this.host.getDetail(),
          this.host.getUnavailableGapPosts(),
          filteredNow.onlyOp,
          filteredNow.summary
        )
      ) {
        void this.host.loadNextPostsBatch();
      }

      // Brief pause after a glance-back before resuming downward reading.
      if (step.kind === "backtrack") {
        const backDwell = Math.round(780 + this.rng() * 880);
        const okBack = await this.waitDwellWithHeartbeat(backDwell, myRunId);
        if (!okBack || !this.isRunActive(myRunId)) return;
      }
    }
  }
}
