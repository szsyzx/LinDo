import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PostItemModel, TopicDetailModel, TopicSummary } from "../lib/types";
import {
  AUTO_READER_SETTINGS_STORAGE_KEY,
  DEFAULT_AUTO_READER_SETTINGS,
  easeHumanScroll,
  estimateHumanDwellMs,
  getNextMissingStreamPostIds,
  hasRemainingTopicPosts,
  HumanAutoReaderSession,
  loadAutoReaderSettings,
  planHumanScrollStep,
  saveAutoReaderSettings,
  subscribeAutoReaderSettings,
  type AutoReaderSnapshot,
} from "../lib/autoReader";

const invokeMock = vi.fn();
const openUrlMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: any[]) => invokeMock(...args),
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
  }),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    startDragging: vi.fn(),
    toggleMaximize: vi.fn(),
  }),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: (...args: any[]) => openUrlMock(...args),
}));

import { TopicReaderPane } from "../components/TopicReaderPane";
import { desktopScreenTrack } from "../lib/api";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let activeRoot: Root | null = null;
let activeContainer: HTMLDivElement | null = null;

function unmountActive(): void {
  if (activeRoot) {
    act(() => {
      activeRoot!.unmount();
    });
    activeRoot = null;
  }
  if (activeContainer) {
    activeContainer.remove();
    activeContainer = null;
  }
}

function mountElement(node: React.ReactElement): HTMLDivElement {
  unmountActive();
  activeContainer = document.createElement("div");
  document.body.appendChild(activeContainer);
  activeRoot = createRoot(activeContainer);
  act(() => {
    activeRoot!.render(node);
  });
  return activeContainer;
}

function makeSummary(id = 7777, postsCount = 4): TopicSummary {
  return {
    id,
    title: `Windows Auto Reader Topic #${id}`,
    slug: `auto-reader-${id}`,
    postsCount,
    replyCount: Math.max(0, postsCount - 1),
    views: 320,
    likeCount: 5,
    highestPostNumber: postsCount,
    unreadPosts: postsCount,
    unseen: true,
    categoryId: 4,
    categoryName: "开发调优",
    categoryColorHex: "#3B82F6",
    tags: [],
    createdAt: "2026-12-10T00:00:00Z",
    lastPostedAt: "2026-12-12T00:00:00Z",
    pinned: false,
    closed: false,
    archived: false,
    bookmarked: false,
    originalPoster: {
      userId: 1,
      username: "opuser",
      name: "OP User",
      avatarTemplate: "",
    },
  };
}

function makePost(postNumber: number, id = 1000 + postNumber, cookedHtml?: string): PostItemModel {
  return {
    id,
    topicId: 7777,
    postNumber,
    username: postNumber === 1 ? "opuser" : `user${postNumber}`,
    displayName: postNumber === 1 ? "OP User" : `User ${postNumber}`,
    avatarTemplate: "",
    trustLevel: 2,
    isModerator: false,
    isAdmin: false,
    cookedHtml:
      cookedHtml ??
      `<p>第 ${postNumber} 楼正文内容：测试 Windows 客户端自动模拟真人阅读从 1 楼看到最后一楼。</p>`,
    createdAt: "2026-12-12T00:01:00Z",
    likeCount: 0,
    liked: false,
    bookmarked: false,
    replyCount: 0,
    reactions: [],
    boosts: [],
    polls: [],
    canEdit: false,
    canDelete: false,
    acceptedAnswer: false,
    canAcceptAnswer: false,
  };
}

function makeScrollableDom(
  floors: Array<{ floor: number; top: number; height: number; text: string }>,
  clientHeight = 600,
  scrollHeight = 2000
): HTMLDivElement {
  const container = document.createElement("div");
  Object.defineProperty(container, "clientHeight", {
    configurable: true,
    get: () => clientHeight,
  });
  Object.defineProperty(container, "scrollHeight", {
    configurable: true,
    get: () => scrollHeight,
  });
  container.scrollTop = 0;

  for (const item of floors) {
    const article = document.createElement("article");
    article.dataset.floor = String(item.floor);
    Object.defineProperty(article, "offsetTop", { configurable: true, get: () => item.top });
    Object.defineProperty(article, "offsetHeight", { configurable: true, get: () => item.height });
    const body = document.createElement("div");
    body.className = "lindo-cooked";
    body.textContent = item.text;
    article.appendChild(body);
    container.appendChild(article);
  }
  return container;
}

describe("Windows Auto-Reader Engine & Reader Integration", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    openUrlMock.mockReset();
    localStorage.removeItem(AUTO_READER_SETTINGS_STORAGE_KEY);
    document.documentElement.dataset.platform = "windows";
  });

  afterEach(() => {
    unmountActive();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.removeItem(AUTO_READER_SETTINGS_STORAGE_KEY);
  });

  it("estimates longer human dwell for rich/long posts and keeps all presets above Discourse 1s threshold", () => {
    const fixedRng = () => 0.5;
    const shortReply = estimateHumanDwellMs(
      { textChars: 12, imageCount: 0, codeBlockCount: 0, richBlockCount: 0 },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "normal", humanizeBacktrack: false },
      fixedRng
    );
    const longTechPost = estimateHumanDwellMs(
      { textChars: 380, imageCount: 2, codeBlockCount: 1, richBlockCount: 1 },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "normal", humanizeBacktrack: false },
      fixedRng
    );
    const fastShort = estimateHumanDwellMs(
      { textChars: 5, imageCount: 0, codeBlockCount: 0, richBlockCount: 0 },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "fast", humanizeBacktrack: false },
      () => 0.0
    );
    const slowLong = estimateHumanDwellMs(
      { textChars: 380, imageCount: 2, codeBlockCount: 1, richBlockCount: 1 },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "slow", humanizeBacktrack: false },
      fixedRng
    );

    expect(longTechPost.dwellMs).toBeGreaterThan(shortReply.dwellMs * 2);
    expect(slowLong.dwellMs).toBeGreaterThan(longTechPost.dwellMs);
    expect(fastShort.dwellMs).toBeGreaterThanOrEqual(1050);
  });

  it("produces monotonic human easing and plans both downward steps and occasional upward glance-backs", () => {
    expect(easeHumanScroll(0)).toBe(0);
    expect(easeHumanScroll(1)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
      const v = easeHumanScroll(i / 20);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }

    const down = planHumanScrollStep(
      {
        scrollTop: 0,
        clientHeight: 600,
        scrollHeight: 2400,
        headerHeight: 52,
        stepsSinceBacktrack: 0,
      },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "normal" },
      () => 0.5
    );
    expect(down.kind).toBe("scroll_down");
    expect(down.targetScrollTop).toBeGreaterThan(150);
    expect(down.targetScrollTop).toBeLessThan(600);
    expect(down.durationMs).toBeGreaterThanOrEqual(300);

    const backtrack = planHumanScrollStep(
      {
        scrollTop: 800,
        clientHeight: 600,
        scrollHeight: 2400,
        headerHeight: 52,
        stepsSinceBacktrack: 4,
      },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "normal", humanizeBacktrack: true },
      () => 0.01
    );
    expect(backtrack.kind).toBe("backtrack");
    expect(backtrack.targetScrollTop).toBeLessThan(800);

    const atEnd = planHumanScrollStep(
      {
        scrollTop: 1798,
        clientHeight: 600,
        scrollHeight: 2400,
        headerHeight: 52,
        stepsSinceBacktrack: 2,
      },
      DEFAULT_AUTO_READER_SETTINGS,
      () => 0.5
    );
    expect(atEnd.kind).toBe("at_loaded_bottom");
  });

  it("prioritizes filling middle gaps before trailing posts and skips unavailable tombstones", () => {
    const detail = {
      streamIds: [101, 102, 103, 104, 105, 106],
      posts: [makePost(1, 101), makePost(4, 104)],
    };
    const unavailable = new Set<number>([102]);

    expect(getNextMissingStreamPostIds(detail, unavailable, false, false, 20)).toEqual([103]);
    expect(hasRemainingTopicPosts(detail, unavailable, false, false)).toBe(true);

    const middleFilled = {
      streamIds: [101, 102, 103, 104, 105, 106],
      posts: [makePost(1, 101), makePost(3, 103), makePost(4, 104)],
    };
    expect(getNextMissingStreamPostIds(middleFilled, unavailable, false, false, 20)).toEqual([
      105, 106,
    ]);

    const allLoaded = {
      streamIds: [101, 102, 103, 104, 105, 106],
      posts: [makePost(1, 101), makePost(3, 103), makePost(4, 104), makePost(5, 105), makePost(6, 106)],
    };
    expect(getNextMissingStreamPostIds(allLoaded, unavailable, false, false, 20)).toEqual([]);
    expect(hasRemainingTopicPosts(allLoaded, unavailable, false, false)).toBe(false);
  });

  it("persists settings to localStorage and broadcasts cross-component updates", () => {
    const received: string[] = [];
    const unsub = subscribeAutoReaderSettings((next) => {
      received.push(`${next.speed}:${next.autoStartOnOpen}`);
    });
    expect(loadAutoReaderSettings()).toEqual(DEFAULT_AUTO_READER_SETTINGS);

    const saved = saveAutoReaderSettings({ speed: "slow", autoStartOnOpen: true });
    expect(saved.speed).toBe("slow");
    expect(saved.autoStartOnOpen).toBe(true);
    expect(loadAutoReaderSettings().speed).toBe("slow");
    expect(loadAutoReaderSettings().autoStartOnOpen).toBe(true);
    expect(received).toEqual(["slow:true"]);
    unsub();
  });

  it("jumps back to floor #1, reads through pagination to the final floor, and flushes timings", async () => {
    vi.useFakeTimers();
    let virtualNow = 10_000;
    const streamIds = [1001, 1002, 1003, 1004];
    let currentPosts: PostItemModel[] = [makePost(3, 1003), makePost(4, 1004)];
    let container = makeScrollableDom(
      [
        { floor: 3, top: 80, height: 420, text: "第三楼内容" },
        { floor: 4, top: 520, height: 420, text: "第四楼内容" },
      ],
      500,
      1000
    );
    container.scrollTop = 450;

    const snapshots: AutoReaderSnapshot[] = [];
    const seenActivityFloors = new Set<number>();
    const flushedFloors: number[] = [];
    let jumpedToFirst = false;
    let loadedSecondBatch = false;

    const session = new HumanAutoReaderSession(
      {
        getContainer: () => container,
        getHeaderHeight: () => 52,
        getDetail: () =>
          ({
            id: 7777,
            title: "Multi-page Topic",
            tags: [],
            postsCount: 4,
            highestPostNumber: 4,
            views: 100,
            likeCount: 0,
            bookmarked: false,
            closed: false,
            archived: false,
            notificationLevel: 1,
            opUsername: "opuser",
            hasSummary: false,
            streamIds,
            posts: currentPosts,
          }) as TopicDetailModel,
        getLastFloor: () => 4,
        getUnavailableGapPosts: () => new Set<number>(),
        isFiltered: () => ({ onlyOp: false, summary: false }),
        isLoadingMoreBottom: () => false,
        isBlocked: () => ({ hidden: false, overlayActive: false, cfAttention: false }),
        jumpToFirstFloor: async () => {
          jumpedToFirst = true;
          currentPosts = [makePost(1, 1001), makePost(2, 1002)];
          container = makeScrollableDom(
            [
              { floor: 1, top: 60, height: 480, text: "第一楼详细教程正文" },
              { floor: 2, top: 560, height: 460, text: "第二楼回复" },
            ],
            500,
            1050
          );
          container.scrollTop = 200;
          return true;
        },
        loadNextPostsBatch: async () => {
          if (loadedSecondBatch) return "none";
          loadedSecondBatch = true;
          currentPosts = [
            makePost(1, 1001),
            makePost(2, 1002),
            makePost(3, 1003),
            makePost(4, 1004),
          ];
          const prevScrollTop = container.scrollTop;
          container = makeScrollableDom(
            [
              { floor: 1, top: 60, height: 480, text: "第一楼详细教程正文" },
              { floor: 2, top: 560, height: 460, text: "第二楼回复" },
              { floor: 3, top: 1040, height: 420, text: "第三楼回复" },
              { floor: 4, top: 1480, height: 420, text: "最后一楼收尾" },
            ],
            500,
            1940
          );
          container.scrollTop = prevScrollTop;
          return "loaded";
        },
        notifyReadingActivity: (visibleFloors) => {
          visibleFloors.forEach((f) => seenActivityFloors.add(f));
        },
        flushReadingProgress: (finalFloor) => {
          flushedFloors.push(finalFloor);
        },
        onSnapshot: (snap) => snapshots.push(snap),
        rng: () => 0.5,
        now: () => virtualNow,
      },
      {
        ...DEFAULT_AUTO_READER_SETTINGS,
        speed: "fast",
        startFromFirstFloor: true,
        humanizeBacktrack: false,
      }
    );

    session.start({ fromFirstFloor: true });

    for (let i = 0; i < 120 && session.getSnapshot().status !== "completed"; i++) {
      virtualNow += 500;
      await vi.advanceTimersByTimeAsync(500);
    }

    expect(jumpedToFirst).toBe(true);
    expect(loadedSecondBatch).toBe(true);
    expect(session.getSnapshot().status).toBe("completed");
    expect(session.getSnapshot().currentFloor).toBe(4);
    expect(seenActivityFloors.has(1)).toBe(true);
    expect(seenActivityFloors.has(4)).toBe(true);
    expect(flushedFloors).toEqual([4]);
    expect(snapshots.some((s) => s.status === "preparing")).toBe(true);
    expect(snapshots.some((s) => s.status === "reading")).toBe(true);
    expect(snapshots.some((s) => s.status === "scrolling")).toBe(true);
    session.dispose();
  });

  it("pauses on manual scroll interaction and auto-pauses/resumes across window hide/show", async () => {
    vi.useFakeTimers();
    let virtualNow = 20_000;
    let hidden = false;
    const container = makeScrollableDom(
      [
        { floor: 1, top: 60, height: 600, text: "主楼长文" },
        { floor: 2, top: 680, height: 600, text: "二楼回复" },
      ],
      500,
      1320
    );

    const session = new HumanAutoReaderSession(
      {
        getContainer: () => container,
        getHeaderHeight: () => 52,
        getDetail: () =>
          ({
            id: 7778,
            title: "Pause Resume Topic",
            tags: [],
            postsCount: 2,
            highestPostNumber: 2,
            views: 20,
            likeCount: 0,
            bookmarked: false,
            closed: false,
            archived: false,
            notificationLevel: 1,
            opUsername: "opuser",
            hasSummary: false,
            streamIds: [2001, 2002],
            posts: [makePost(1, 2001), makePost(2, 2002)],
          }) as TopicDetailModel,
        getLastFloor: () => 2,
        getUnavailableGapPosts: () => new Set<number>(),
        isFiltered: () => ({ onlyOp: false, summary: false }),
        isLoadingMoreBottom: () => false,
        isBlocked: () => ({ hidden, overlayActive: false, cfAttention: false }),
        jumpToFirstFloor: async () => true,
        loadNextPostsBatch: async () => "none",
        notifyReadingActivity: () => {},
        flushReadingProgress: () => {},
        onSnapshot: () => {},
        rng: () => 0.5,
        now: () => virtualNow,
      },
      {
        ...DEFAULT_AUTO_READER_SETTINGS,
        speed: "fast",
        humanizeBacktrack: false,
        pauseOnManualScroll: true,
      }
    );

    session.start({ fromFirstFloor: true });
    virtualNow += 400;
    await vi.advanceTimersByTimeAsync(400);
    expect(session.getSnapshot().status).toBe("reading");

    // 1. User manual wheel/scroll immediately pauses auto-reading.
    session.notifyManualInteraction();
    expect(session.getSnapshot().status).toBe("paused");
    expect(session.getSnapshot().pauseReason).toBe("manual_scroll");
    const frozenTop = container.scrollTop;
    virtualNow += 4000;
    await vi.advanceTimersByTimeAsync(4000);
    expect(container.scrollTop).toBe(frozenTop);

    // 2. Resume reading, then hide window -> auto pause -> show window -> auto resume to completion.
    session.resume();
    expect(session.getSnapshot().status).toBe("reading");
    hidden = true;
    session.notifyEnvironmentChange();
    expect(session.getSnapshot().status).toBe("paused");
    expect(session.getSnapshot().pauseReason).toBe("window_hidden");

    hidden = false;
    session.notifyEnvironmentChange();
    expect(session.getSnapshot().status).toBe("reading");

    for (let i = 0; i < 60 && session.getSnapshot().status !== "completed"; i++) {
      virtualNow += 500;
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(session.getSnapshot().status).toBe("completed");
    session.dispose();
  });

  it("renders AutoReader controls in TopicReaderPane, supports Alt+R, wheel pause, and autoStartOnOpen", async () => {
    vi.useFakeTimers();
    const summary = makeSummary(8801, 2);
    const detail: TopicDetailModel = {
      id: 8801,
      title: summary.title,
      categoryId: 4,
      categoryName: "开发调优",
      categoryColorHex: "#3B82F6",
      tags: [],
      postsCount: 2,
      highestPostNumber: 2,
      views: 120,
      likeCount: 0,
      bookmarked: false,
      closed: false,
      archived: false,
      notificationLevel: 1,
      streamIds: [3001, 3002],
      opUsername: "opuser",
      hasSummary: false,
      posts: [makePost(1, 3001), makePost(2, 3002)],
    };

    const props = {
      summary,
      detail,
      isLoading: false,
      errorMessage: null,
      targetFloor: null,
      targetJumpNonce: 0,
      onlyOpFilter: false,
      isAuthorized: false,
      currentUser: null,
      showBackButton: false,
      onBack: vi.fn(),
      onRefresh: vi.fn().mockResolvedValue(undefined),
      onToggleOnlyOp: vi.fn(),
      onAppendPosts: vi.fn(),
      onOpenComposer: vi.fn(),
      onInspectUser: vi.fn(),
      onOpenImageLightbox: vi.fn(),
      onNavigateTopicLink: vi.fn(),
      onRequestGuestLogin: vi.fn(),
      onTriggerVerify: vi.fn(),
      onFloorSeen: vi.fn(),
    };

    const el = mountElement(React.createElement(TopicReaderPane, props));

    const primaryBtn = el.querySelector<HTMLButtonElement>('[data-testid="auto-reader-primary-btn"]');
    const settingsBtn = el.querySelector<HTMLButtonElement>('[data-testid="auto-reader-settings-btn"]');
    expect(primaryBtn).not.toBeNull();
    expect(settingsBtn).not.toBeNull();
    expect(primaryBtn?.textContent).toContain("自动阅读");

    // Open settings panel: must NOT use .lindo-reader-glass on multi-row popover.
    act(() => settingsBtn!.click());
    const panel = el.querySelector<HTMLElement>('[data-auto-reader-panel="1"]');
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains("lindo-reader-glass")).toBe(false);

    // Toggle "打开帖子自动从 1 楼开始阅读" inside panel and verify persistence.
    const autoOpenLabel = Array.from(panel!.querySelectorAll("label")).find((l) =>
      l.textContent?.includes("打开帖子自动从 1 楼开始阅读")
    );
    const checkbox = autoOpenLabel?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    act(() => checkbox!.click());
    expect(loadAutoReaderSettings().autoStartOnOpen).toBe(true);

    // Press Escape to close settings panel.
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(el.querySelector('[data-auto-reader-panel="1"]')).toBeNull();

    // Start via Alt+R on Windows, then pause via wheel on scroll container.
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", altKey: true, bubbles: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(primaryBtn?.getAttribute("aria-pressed")).toBe("true");

    const scrollPane = el.querySelector<HTMLElement>(".lindo-reader-scroll")!;
    act(() => {
      scrollPane.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true }));
    });
    expect(primaryBtn?.textContent).toContain("已暂停");
  });

  it("dwells realistically on a short single-floor topic before flushing and completing", async () => {
    vi.useFakeTimers();
    let virtualNow = 30_000;
    const flushed: number[] = [];
    const container = makeScrollableDom(
      [{ floor: 1, top: 40, height: 220, text: "一条简短的公告帖，整帖一屏内可见。" }],
      600,
      360
    );

    const session = new HumanAutoReaderSession(
      {
        getContainer: () => container,
        getHeaderHeight: () => 52,
        getDetail: () =>
          ({
            id: 7779,
            title: "Short Single Floor Topic",
            tags: [],
            postsCount: 1,
            highestPostNumber: 1,
            views: 15,
            likeCount: 0,
            bookmarked: false,
            closed: false,
            archived: false,
            notificationLevel: 1,
            opUsername: "opuser",
            hasSummary: false,
            streamIds: [4001],
            posts: [makePost(1, 4001)],
          }) as TopicDetailModel,
        getLastFloor: () => 1,
        getUnavailableGapPosts: () => new Set<number>(),
        isFiltered: () => ({ onlyOp: false, summary: false }),
        isLoadingMoreBottom: () => false,
        isBlocked: () => ({ hidden: false, overlayActive: false, cfAttention: false }),
        jumpToFirstFloor: async () => true,
        loadNextPostsBatch: async () => "none",
        notifyReadingActivity: () => {},
        flushReadingProgress: (floor) => {
          flushed.push(floor);
        },
        onSnapshot: () => {},
        rng: () => 0.5,
        now: () => virtualNow,
      },
      { ...DEFAULT_AUTO_READER_SETTINGS, speed: "normal", humanizeBacktrack: false }
    );

    session.start({ fromFirstFloor: true });
    virtualNow += 600;
    await vi.advanceTimersByTimeAsync(600);
    // Must still be dwelling on floor #1 rather than completing instantaneously.
    expect(session.getSnapshot().status).toBe("reading");
    expect(flushed).toEqual([]);

    for (let i = 0; i < 20 && session.getSnapshot().status !== "completed"; i++) {
      virtualNow += 500;
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(session.getSnapshot().status).toBe("completed");
    expect(flushed).toEqual([1]);
    session.dispose();
  });

  it("auto-starts from floor #1 when opening a topic with autoStartOnOpen enabled and resets cleanly on topic switch", async () => {
    vi.useFakeTimers();
    saveAutoReaderSettings({ autoStartOnOpen: true, speed: "fast", humanizeBacktrack: false });

    const makeTopicProps = (id: number) => {
      const summary = makeSummary(id, 2);
      const detail: TopicDetailModel = {
        id,
        title: summary.title,
        categoryId: 4,
        categoryName: "开发调优",
        categoryColorHex: "#3B82F6",
        tags: [],
        postsCount: 2,
        highestPostNumber: 2,
        views: 50,
        likeCount: 0,
        bookmarked: false,
        closed: false,
        archived: false,
        notificationLevel: 1,
        streamIds: [id * 10 + 1, id * 10 + 2],
        opUsername: "opuser",
        hasSummary: false,
        posts: [makePost(1, id * 10 + 1), makePost(2, id * 10 + 2)],
      };
      return {
        summary,
        detail,
        isLoading: false,
        errorMessage: null,
        targetFloor: null,
        targetJumpNonce: 0,
        onlyOpFilter: false,
        isAuthorized: false,
        currentUser: null,
        showBackButton: false,
        onBack: vi.fn(),
        onRefresh: vi.fn().mockResolvedValue(undefined),
        onToggleOnlyOp: vi.fn(),
        onAppendPosts: vi.fn(),
        onOpenComposer: vi.fn(),
        onInspectUser: vi.fn(),
        onOpenImageLightbox: vi.fn(),
        onNavigateTopicLink: vi.fn(),
        onRequestGuestLogin: vi.fn(),
        onTriggerVerify: vi.fn(),
        onFloorSeen: vi.fn(),
      };
    };

    const el = mountElement(React.createElement(TopicReaderPane, makeTopicProps(9001)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });
    const btn1 = el.querySelector<HTMLButtonElement>('[data-testid="auto-reader-primary-btn"]');
    expect(btn1?.getAttribute("aria-pressed")).toBe("true");

    // Switching to another topic resets previous session and auto-starts for the new topic.
    act(() => {
      activeRoot!.render(React.createElement(TopicReaderPane, makeTopicProps(9002)));
    });
    const btnDuringReset = el.querySelector<HTMLButtonElement>('[data-testid="auto-reader-primary-btn"]');
    expect(btnDuringReset?.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });
    const btn2 = el.querySelector<HTMLButtonElement>('[data-testid="auto-reader-primary-btn"]');
    expect(btn2?.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows blue unread dot after floor date (including floor #1) and fades it only after /topics/timings 200 OK", async () => {
    vi.useFakeTimers();
    // Advance past desktopScreenTrack's v1.1.64 15s startup quiet window before entering the topic.
    vi.setSystemTime(Date.now() + 20_000);
    desktopScreenTrack.resetAll();
    const timingCalls: Array<{ url: string; body: Record<string, string> }> = [];
    invokeMock.mockImplementation(async (cmd: string, args: any) => {
      if (cmd === "site_request" && String(args?.url ?? "").includes("/topics/timings")) {
        timingCalls.push({ url: String(args.url), body: args.form ?? args.body ?? {} });
        return { status: 200, body: "", isChallenge: false, isUnauthenticated: false };
      }
      return { status: 200, body: "{}", isChallenge: false, isUnauthenticated: false };
    });

    const summary = makeSummary(9101, 2);
    const detail: TopicDetailModel = {
      id: 9101,
      title: "Unread Blue Dot Sync Topic",
      categoryId: 4,
      categoryName: "开发调优",
      categoryColorHex: "#3B82F6",
      tags: [],
      postsCount: 2,
      highestPostNumber: 2,
      lastReadPostNumber: null,
      views: 88,
      likeCount: 0,
      bookmarked: false,
      closed: false,
      archived: false,
      notificationLevel: 1,
      streamIds: [91011, 91012],
      opUsername: "opuser",
      hasSummary: false,
      posts: [
        { ...makePost(1, 91011), isRead: false },
        { ...makePost(2, 91012), isRead: false },
      ],
    };

    const el = mountElement(
      React.createElement(TopicReaderPane, {
        summary,
        detail,
        isLoading: false,
        errorMessage: null,
        targetFloor: null,
        targetJumpNonce: 0,
        onlyOpFilter: false,
        isAuthorized: true,
        confirmedReadFloor: 1, // Even if local cache already bumped to 1, server-unread floor #1 still shows & rushes timings.
        currentUser: {
          userId: 99,
          username: "viewer",
          displayName: "Viewer",
          avatarTemplate: "",
          trustLevel: 2,
        },
        showBackButton: false,
        onBack: vi.fn(),
        onRefresh: vi.fn().mockResolvedValue(undefined),
        onToggleOnlyOp: vi.fn(),
        onAppendPosts: vi.fn(),
        onOpenComposer: vi.fn(),
        onInspectUser: vi.fn(),
        onOpenImageLightbox: vi.fn(),
        onNavigateTopicLink: vi.fn(),
        onRequestGuestLogin: vi.fn(),
        onTriggerVerify: vi.fn(),
        onFloorSeen: vi.fn(),
      })
    );

    const dot1 = el.querySelector<HTMLElement>('[data-unread-dot="1"]');
    const dot2 = el.querySelector<HTMLElement>('[data-unread-dot="2"]');
    expect(dot1).not.toBeNull();
    expect(dot2).not.toBeNull();
    expect(dot1!.dataset.readConfirmed).toBe("false");
    expect(dot1!.style.opacity).toBe("1");

    // Advance past 1s dwell tick so desktopScreenTrack rushes POST /topics/timings and receives 200 OK.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });

    expect(timingCalls.length).toBeGreaterThanOrEqual(1);
    expect(timingCalls[0].url).toBe("https://linux.do/topics/timings");
    expect(el.querySelector<HTMLElement>('[data-unread-dot="1"]')?.dataset.readConfirmed).toBe("true");
    expect(el.querySelector<HTMLElement>('[data-unread-dot="1"]')?.style.opacity).toBe("0");

    // Open auto-reader panel and verify server-confirmed progress line is displayed.
    const settingsBtn = el.querySelector<HTMLButtonElement>('[data-testid="auto-reader-settings-btn"]')!;
    act(() => settingsBtn.click());
    expect(el.querySelector('[data-testid="auto-reader-server-sync"]')?.textContent).toContain("#1 楼");
    desktopScreenTrack.resetAll();
  });
});
