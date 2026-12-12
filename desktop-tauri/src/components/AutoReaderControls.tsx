import React, { useEffect, useRef } from "react";
import { LinDoIcons } from "./LinDoIcons";
import {
  AUTO_READER_SPEED_PRESETS,
  type AutoReaderSettings,
  type AutoReaderSnapshot,
  type AutoReaderSpeed,
} from "../lib/autoReader";
import { isImeComposingEvent } from "../lib/imeGuard";

interface AutoReaderControlsProps {
  snapshot: AutoReaderSnapshot;
  settings: AutoReaderSettings;
  panelOpen: boolean;
  disabled?: boolean;
  serverConfirmedFloor?: number;
  shortcutLabel: string;
  onTogglePanel: () => void;
  onClosePanel: () => void;
  onStartFromFirst: () => void;
  onStartFromCurrent: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onUpdateSettings: (patch: Partial<AutoReaderSettings>) => void;
}

const SPEED_ORDER: AutoReaderSpeed[] = ["slow", "normal", "fast"];

function statusDotColor(status: AutoReaderSnapshot["status"]): string {
  switch (status) {
    case "preparing":
    case "reading":
    case "scrolling":
    case "waiting_posts":
      return "var(--brand-gold)";
    case "completed":
      return "#22C55E";
    case "paused":
      return "var(--ink-tertiary)";
    default:
      return "var(--ink-tertiary)";
  }
}

export const AutoReaderControls: React.FC<AutoReaderControlsProps> = ({
  snapshot,
  settings,
  panelOpen,
  disabled = false,
  serverConfirmedFloor = 0,
  shortcutLabel,
  onTogglePanel,
  onClosePanel,
  onStartFromFirst,
  onStartFromCurrent,
  onPause,
  onResume,
  onStop,
  onUpdateSettings,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  const isRunning =
    snapshot.status === "preparing" ||
    snapshot.status === "reading" ||
    snapshot.status === "scrolling" ||
    snapshot.status === "waiting_posts";
  const isPaused = snapshot.status === "paused";
  const isCompleted = snapshot.status === "completed";
  const isActive = isRunning || isPaused || isCompleted;

  useEffect(() => {
    if (!panelOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClosePanel();
        toggleBtnRef.current?.focus({ preventScroll: true });
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        onClosePanel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [panelOpen, onClosePanel]);

  const progressRatio =
    snapshot.targetLastFloor > 0
      ? Math.min(1, Math.max(0, snapshot.currentFloor / snapshot.targetLastFloor))
      : 0;
  const progressPercent = Math.round(progressRatio * 100);

  const primaryPillLabel = (() => {
    if (snapshot.status === "preparing") return "回到 1 楼…";
    if (snapshot.status === "waiting_posts") return "加载楼层…";
    if (isRunning) return `自动读 ${snapshot.currentFloor}/${snapshot.targetLastFloor}`;
    if (isPaused) return `已暂停 ${snapshot.currentFloor}/${snapshot.targetLastFloor}`;
    if (isCompleted) return `已读完 ${snapshot.targetLastFloor} 楼`;
    return "自动阅读";
  })();

  const primaryActionTitle = (() => {
    if (isRunning) return `暂停自动阅读 (${shortcutLabel})`;
    if (isPaused) return `继续自动阅读 (${shortcutLabel})`;
    if (isCompleted) return `重新从 1 楼模拟真人阅读 (${shortcutLabel})`;
    return `从 1 楼开始模拟真人自动阅读 (${shortcutLabel})`;
  })();

  const handlePrimaryClick = () => {
    if (disabled) return;
    if (isRunning) {
      onPause();
    } else if (isPaused) {
      onResume();
    } else if (isCompleted || settings.startFromFirstFloor) {
      onStartFromFirst();
    } else {
      onStartFromCurrent();
    }
  };

  return (
    <div ref={rootRef} className="pointer-events-auto relative flex items-center" data-auto-reader="1">
      <div
        className="lindo-reader-glass w-max whitespace-nowrap gap-0 overflow-hidden px-0 text-[12px] font-medium tabular-nums"
        style={{
          borderColor: isRunning
            ? "color-mix(in srgb, var(--brand-gold) 58%, transparent)"
            : undefined,
        }}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={handlePrimaryClick}
          title={primaryActionTitle}
          aria-label={primaryActionTitle}
          aria-pressed={isRunning}
          data-testid="auto-reader-primary-btn"
          className="flex h-full items-center gap-1.5 pl-3 pr-2 text-[12px] font-medium whitespace-nowrap cursor-pointer disabled:cursor-default disabled:opacity-50"
          style={{
            color: isRunning ? "var(--brand-gold)" : "var(--ink-primary)",
          }}
        >
          {isActive ? (
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: statusDotColor(snapshot.status) }}
            />
          ) : (
            <LinDoIcons.BookOpen size={13.5} className="shrink-0" />
          )}
          <span className="whitespace-nowrap">{primaryPillLabel}</span>
        </button>

        <span
          aria-hidden="true"
          className="h-4 w-[0.5px] shrink-0"
          style={{ backgroundColor: "var(--hairline)" }}
        />

        <button
          ref={toggleBtnRef}
          type="button"
          disabled={disabled}
          onClick={onTogglePanel}
          title="自动阅读设置"
          aria-label="自动阅读设置"
          aria-expanded={panelOpen}
          data-testid="auto-reader-settings-btn"
          className="flex h-full w-7 items-center justify-center cursor-pointer disabled:cursor-default disabled:opacity-50"
          style={{
            color: panelOpen ? "var(--brand-gold)" : "var(--ink-secondary)",
          }}
        >
          <LinDoIcons.ChevronUp size={12} className={panelOpen ? "rotate-180" : undefined} />
        </button>
      </div>

      {panelOpen && (
        <div
          data-auto-reader-panel="1"
          className="pointer-events-auto absolute bottom-[calc(100%+8px)] right-0 z-30 w-[308px] max-w-[min(320px,calc(100vw-32px))] rounded-2xl p-3.5 shadow-2xl"
          style={{
            backgroundColor: "var(--subtle-surface)",
            border: "0.5px solid var(--hairline)",
            height: "auto",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <LinDoIcons.BookOpen size={14} style={{ color: "var(--brand-gold)" }} />
              <span className="text-[12.5px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                模拟真人自动阅读
              </span>
            </div>
            <span
              className="rounded-md px-1.5 py-0.5 text-[10.8px] font-medium tabular-nums"
              style={{
                backgroundColor: "var(--tonal-pill)",
                color: "var(--ink-tertiary)",
              }}
            >
              {shortcutLabel}
            </span>
          </div>

          <div
            className="mt-2.5 rounded-xl px-3 py-2"
            style={{
              backgroundColor: "var(--card-surface)",
              border: "0.5px solid var(--hairline-soft)",
            }}
          >
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span className="truncate font-medium" style={{ color: "var(--ink-primary)" }}>
                {snapshot.actionLabel}
              </span>
              <span className="shrink-0 tabular-nums" style={{ color: "var(--brand-gold)" }}>
                {snapshot.currentFloor} / {snapshot.targetLastFloor} 楼
              </span>
            </div>
            <div
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--tonal-pill)" }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-out"
                style={{
                  width: `${isCompleted ? 100 : progressPercent}%`,
                  backgroundColor: isCompleted ? "#22C55E" : "var(--brand-gold)",
                }}
              />
            </div>
            {serverConfirmedFloor > 0 && (
              <div
                data-testid="auto-reader-server-sync"
                className="mt-1.5 flex items-center gap-1.5 text-[10.8px] tabular-nums"
                style={{ color: "var(--ink-tertiary)" }}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: "#29B6F6" }}
                />
                <span>服务端已同步已读至 #{serverConfirmedFloor} 楼</span>
              </div>
            )}
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            {isRunning ? (
              <button
                type="button"
                onClick={onPause}
                className="flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--publish-btn-bg)",
                  color: "var(--publish-btn-fg)",
                }}
              >
                暂停阅读
              </button>
            ) : isPaused ? (
              <button
                type="button"
                onClick={onResume}
                className="flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--publish-btn-bg)",
                  color: "var(--publish-btn-fg)",
                }}
              >
                继续阅读
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartFromFirst}
                className="flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: "var(--publish-btn-bg)",
                  color: "var(--publish-btn-fg)",
                }}
              >
                {isCompleted ? "重新从 1 楼阅读" : "从 1 楼开始阅读"}
              </button>
            )}

            {isActive ? (
              <>
                {!isCompleted && (
                  <button
                    type="button"
                    onClick={onStartFromFirst}
                    title="回到 1 楼重新开始"
                    className="lindo-interactive rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium"
                    style={{
                      backgroundColor: "var(--tonal-pill)",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    从1楼读
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStop}
                  className="lindo-interactive rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium"
                  style={{
                    backgroundColor: "var(--tonal-pill)",
                    color: "var(--ink-secondary)",
                  }}
                >
                  停止
                </button>
              </>
            ) : (
              !settings.startFromFirstFloor && (
                <button
                  type="button"
                  onClick={onStartFromCurrent}
                  className="lindo-interactive rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium"
                  style={{
                    backgroundColor: "var(--tonal-pill)",
                    color: "var(--ink-secondary)",
                  }}
                >
                  从当前楼读
                </button>
              )
            )}
          </div>

          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
              <span className="font-medium" style={{ color: "var(--ink-secondary)" }}>
                阅读节奏
              </span>
              <span style={{ color: "var(--ink-tertiary)" }}>
                {AUTO_READER_SPEED_PRESETS[settings.speed].description}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {SPEED_ORDER.map((speedId) => {
                const preset = AUTO_READER_SPEED_PRESETS[speedId];
                const selected = settings.speed === speedId;
                return (
                  <button
                    key={speedId}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onUpdateSettings({ speed: speedId })}
                    className="lindo-interactive rounded-lg px-2 py-1.5 text-[12px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: selected ? "var(--active-chip-bg)" : "var(--card-surface)",
                      color: selected ? "var(--active-chip-text)" : "var(--ink-secondary)",
                      border: selected
                        ? "0.5px solid var(--brand-gold)"
                        : "0.5px solid var(--hairline)",
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="mt-3 space-y-2 pt-2.5"
            style={{ borderTop: "0.5px solid var(--hairline-soft)" }}
          >
            {(
              [
                {
                  key: "autoStartOnOpen",
                  label: "打开帖子自动从 1 楼开始阅读",
                  hint: "进入任意帖子后自动模拟真人读到末楼",
                },
                {
                  key: "startFromFirstFloor",
                  label: "手动启动时始终回到 1 楼",
                  hint: "关闭则从当前所在楼层继续向下读",
                },
                {
                  key: "humanizeBacktrack",
                  label: "拟人微回看与随机停顿",
                  hint: "偶发小幅回看上文、按字数与图片调速",
                },
                {
                  key: "pauseOnManualScroll",
                  label: "手动滚动时自动暂停",
                  hint: "滚轮或方向键操作时立刻交还控制权",
                },
              ] as const
            ).map((opt) => {
              const checked = settings[opt.key];
              return (
                <label
                  key={opt.key}
                  className="flex cursor-pointer items-start justify-between gap-2.5 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span
                      className="block text-[12px] font-medium leading-tight"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {opt.label}
                    </span>
                    <span
                      className="mt-0.5 block text-[10.8px] leading-snug"
                      style={{ color: "var(--ink-tertiary)" }}
                    >
                      {opt.hint}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => onUpdateSettings({ [opt.key]: e.target.checked })}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-amber-400 cursor-pointer"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
