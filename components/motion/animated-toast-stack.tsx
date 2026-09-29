"use client";
// beui.dev/components/motion/animated-toast-stack

import {
  AlertCircle,
  Bell,
  Check,
  Info,
  LoaderCircle,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Transition,
} from "motion/react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { EASE_OUT } from "@/lib/ease";
import { cn } from "@/lib/utils";

export type ToastStatus = "neutral" | "info" | "loading" | "success" | "error";
export type ToastPosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export type AnimatedToastAction = {
  label: ReactNode;
  onClick: (toast: AnimatedToast) => void;
};

export type AnimatedToast = {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  status?: ToastStatus;
  icon?: ReactNode;
  action?: AnimatedToastAction;
  duration?: number;
  dismissible?: boolean;
  createdAt?: number;
  /** 自动消失倒计时是否处于暂停态（暂停时冻结剩余时长） */
  paused?: boolean;
  /** 暂停瞬间冻结的进度条宽度百分比（内部瞬态字段，暂停态渲染用） */
  progressPct?: number;
};

export type ToastInput = Omit<AnimatedToast, "id" | "createdAt"> & {
  id?: string;
};

export type ToastClassNames = {
  root?: string;
  item?: string;
  surface?: string;
  iconWrap?: string;
  content?: string;
  title?: string;
  description?: string;
  action?: string;
  close?: string;
  progress?: string;
};

export interface AnimatedToastStackProps {
  toasts: AnimatedToast[];
  onDismiss?: (id: string) => void;
  /** 倒计时暂停 / 继续（配合底部「点击暂停」） */
  onUpdate?: (id: string, patch: Partial<ToastInput>) => void;
  position?: ToastPosition;
  placement?: "static" | "fixed" | "absolute";
  fixed?: boolean;
  portal?: boolean;
  portalRoot?: Element | null;
  maxVisible?: number;
  className?: string;
  classNames?: ToastClassNames;
  icons?: Partial<Record<ToastStatus, ReactNode>>;
  renderToast?: (toast: AnimatedToast) => ReactNode;
}

export interface UseAnimatedToastStackOptions {
  initialToasts?: ToastInput[];
  defaultDuration?: number;
  limit?: number;
}

const STACK_SPRING: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.75,
};

const CONTENT_TRANSITION = {
  duration: 0.28,
  ease: EASE_OUT,
} as const;

const STATUS_ICON: Record<ToastStatus, LucideIcon> = {
  neutral: Bell,
  info: Info,
  loading: LoaderCircle,
  success: Check,
  error: AlertCircle,
};

// 状态色全部走 globals.css 的语义令牌（随主题切换）。图标参考描边圆圈设计：
// 无底色、2px 状态色圆环 + 同系深色图标，比浅色 tint 底更轻盈醒目。
const STATUS_CLASS: Record<ToastStatus, string> = {
  neutral: "border-[var(--border-strong)] text-[var(--muted-foreground)]",
  info: "border-[var(--brand-accent)] text-[var(--brand-accent)]",
  loading: "border-[var(--brand-accent)] text-[var(--brand-accent)]",
  success: "border-[var(--status-good)] text-[var(--status-good-text)]",
  error: "border-[var(--status-critical)] text-[var(--status-critical-text)]",
};

// 自动消失倒计时条：底边 2px，随剩余时间线性收缩。
const STATUS_BAR_CLASS: Record<ToastStatus, string> = {
  neutral: "bg-[var(--border-strong)]",
  info: "bg-[var(--brand-accent)]",
  loading: "bg-[var(--brand-accent)]",
  success: "bg-[var(--status-good)]",
  error: "bg-[var(--status-critical)]",
};

const POSITION_CLASS: Record<ToastPosition, string> = {
  // 顶部三档统一落在顶栏（h-12 = 48px）之下 16px，避免遮住面包屑/头像
  "top-left": "left-4 top-16",
  "top-center": "left-1/2 top-16 -translate-x-1/2",
  "top-right": "right-4 top-16",
  "bottom-left": "bottom-6 left-4",
  "bottom-center": "bottom-6 left-1/2 -translate-x-1/2",
  "bottom-right": "bottom-6 right-4",
};

let idSeed = 0;

function createToast(
  input: ToastInput,
  defaultDuration: number,
): AnimatedToast {
  return {
    duration: defaultDuration,
    dismissible: true,
    ...input,
    id: input.id ?? `toast-${Date.now()}-${idSeed++}`,
    createdAt: Date.now(),
  };
}

export function useAnimatedToastStack({
  initialToasts = [],
  defaultDuration = 4200,
  limit,
}: UseAnimatedToastStackOptions = {}) {
  const toastTimers = useRef<Map<string, { timer: number; signature: string }>>(
    new Map(),
  );
  const [toasts, setToasts] = useState<AnimatedToast[]>(() =>
    initialToasts.map((toast) => createToast(toast, defaultDuration)),
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const showToast = useCallback(
    (input: ToastInput) => {
      const toast = createToast(input, defaultDuration);
      setToasts((current) => {
        const next = [...current, toast];
        return typeof limit === "number" ? next.slice(-limit) : next;
      });
      return toast.id;
    },
    [defaultDuration, limit],
  );

  const updateToast = useCallback((id: string, patch: Partial<ToastInput>) => {
    setToasts((current) =>
      current.map((toast) =>
        toast.id === id
          ? {
              ...toast,
              ...patch,
              id,
              createdAt:
                patch.duration === undefined ? toast.createdAt : Date.now(),
            }
          : toast,
      ),
    );
  }, []);

  useEffect(() => {
    const activeIds = new Set(toasts.map((toast) => toast.id));

    toastTimers.current.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        window.clearTimeout(entry.timer);
        toastTimers.current.delete(id);
      }
    });

    toasts.forEach((toast) => {
      const duration = toast.duration ?? defaultDuration;
      const existing = toastTimers.current.get(toast.id);

      // 暂停态冻结倒计时：清掉现有定时器，恢复时由 updateToast 重置 createdAt 重新计时
      if (toast.paused) {
        if (existing) {
          window.clearTimeout(existing.timer);
          toastTimers.current.delete(toast.id);
        }
        return;
      }

      if (duration <= 0) {
        if (existing) {
          window.clearTimeout(existing.timer);
          toastTimers.current.delete(toast.id);
        }
        return;
      }

      const createdAt = toast.createdAt ?? Date.now();
      const signature = `${createdAt}:${duration}`;

      if (existing?.signature === signature) {
        return;
      }

      if (existing) {
        window.clearTimeout(existing.timer);
      }

      const elapsed = Date.now() - createdAt;
      const remaining = Math.max(duration - elapsed, 0);
      const timer = window.setTimeout(() => {
        toastTimers.current.delete(toast.id);
        dismissToast(toast.id);
      }, remaining);

      toastTimers.current.set(toast.id, { timer, signature });
    });
  }, [defaultDuration, dismissToast, toasts]);

  useEffect(() => {
    const timers = toastTimers.current;

    return () => {
      timers.forEach((entry) => {
        window.clearTimeout(entry.timer);
      });
      timers.clear();
    };
  }, []);

  return useMemo(
    () => ({
      toasts,
      showToast,
      updateToast,
      dismissToast,
      clearToasts,
      setToasts,
    }),
    [clearToasts, dismissToast, showToast, toasts, updateToast],
  );
}

export function AnimatedToastStack({
  toasts,
  onDismiss,
  onUpdate,
  position = "bottom-right",
  placement,
  fixed = false,
  portal,
  portalRoot,
  maxVisible = 4,
  className,
  classNames,
  icons,
  renderToast,
}: AnimatedToastStackProps) {
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const visibleToasts = toasts.slice(-maxVisible);
  const isBottom = position.startsWith("bottom");
  const resolvedPlacement = placement ?? (fixed ? "fixed" : "static");
  const shouldPortal = portal ?? resolvedPlacement === "fixed";

  useEffect(() => {
    setPortalTarget(shouldPortal ? (portalRoot ?? document.body) : null);
  }, [portalRoot, shouldPortal]);

  const stack = (
    <ol
      aria-live="polite"
      aria-atomic="false"
      className={cn(
        "pointer-events-none flex w-[calc(100vw-2rem)] max-w-sm gap-2",
        // 最新的通知始终最靠近贴边一侧：底部出现时新 toast 在最下方，顶部出现时在最上方
        isBottom ? "flex-col" : "flex-col-reverse",
        resolvedPlacement === "fixed" && "fixed z-[90]",
        resolvedPlacement === "absolute" && "absolute z-20",
        resolvedPlacement !== "static" && POSITION_CLASS[position],
        classNames?.root,
        className,
      )}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {visibleToasts.map((toast, index) => (
          <ToastItem
            key={toast.id}
            toast={toast}
            index={index}
            enterFrom={isBottom ? "bottom" : "top"}
            onDismiss={onDismiss}
            onUpdate={onUpdate}
            classNames={classNames}
            icons={icons}
            renderToast={renderToast}
          />
        ))}
      </AnimatePresence>
    </ol>
  );

  if (shouldPortal && !portalTarget) {
    return null;
  }

  if (shouldPortal && portalTarget) {
    return createPortal(stack, portalTarget);
  }

  return stack;
}

// 底部倒计时条：参考设计的「满色、随剩余时间线性收缩」进度条。
// 暂停态用冻结的 progressPct 静态渲染，恢复后重新走动画。
function ToastProgress({
  toast,
  status,
  reduce,
  className,
}: {
  toast: AnimatedToast;
  status: ToastStatus;
  reduce: boolean | null;
  className?: string;
}) {
  const duration = toast.duration ?? 4200;
  if (reduce || status === "loading" || duration <= 0) return null;

  if (toast.paused && toast.progressPct !== undefined) {
    return (
      <div
        aria-hidden
        className={cn(
          "absolute bottom-0 left-0 h-0.5",
          STATUS_BAR_CLASS[status],
          className,
        )}
        style={{ width: `${toast.progressPct}%` }}
      />
    );
  }

  return (
    <motion.div
      key={`${toast.id}-${toast.createdAt ?? 0}`}
      aria-hidden
      initial={{ width: "100%" }}
      animate={{ width: "0%" }}
      transition={{ duration: duration / 1000, ease: "linear" }}
      className={cn(
        "absolute bottom-0 left-0 h-0.5",
        STATUS_BAR_CLASS[status],
        className,
      )}
    />
  );
}

// 底部倒计时文字条：「此通知将在 N 秒后自动关闭 · 点击暂停/继续」，参考设计的 footer 分区。
function ToastCountdownFooter({
  toast,
  status,
  onUpdate,
}: {
  toast: AnimatedToast;
  status: ToastStatus;
  onUpdate?: (id: string, patch: Partial<ToastInput>) => void;
}) {
  const duration = toast.duration ?? 4200;
  const paused = Boolean(toast.paused);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [paused, toast.createdAt, duration]);

  if (status === "loading" || duration <= 0 || !onUpdate) return null;

  const createdAt = toast.createdAt ?? now;
  // 暂停时 duration 已被改写为「冻结的剩余时长」，直接展示；运行时按 elapsed 实时计算
  const remainingMs = Math.max(
    0,
    paused ? duration : duration - (now - createdAt),
  );
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));

  function togglePause() {
    const currentDuration = toast.duration ?? 4200;
    const currentCreated = toast.createdAt ?? Date.now();
    if (paused) {
      // 继续：updateToast 传入 duration 会重置 createdAt，定时器从当前剩余时长重新起跑
      onUpdate?.(toast.id, {
        duration: Math.max(currentDuration, 1000),
        paused: false,
      });
    } else {
      const elapsed = Math.max(0, Date.now() - currentCreated);
      const remaining = Math.max(currentDuration - elapsed, 0);
      const originalTotal = currentDuration + elapsed;
      onUpdate?.(toast.id, {
        duration: remaining,
        paused: true,
        progressPct: originalTotal > 0 ? (remaining / originalTotal) * 100 : 0,
      });
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--border-faint)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs text-[var(--muted-foreground)]">
      <span>
        此通知将在{" "}
        <span className="font-semibold tabular-nums text-[var(--foreground)]">
          {seconds}
        </span>{" "}
        秒后自动关闭
      </span>
      <button
        type="button"
        onClick={togglePause}
        className="shrink-0 font-medium text-[var(--foreground)] transition-colors hover:text-[var(--brand-accent)]"
      >
        {paused ? "继续" : "暂停"}
      </button>
    </div>
  );
}

const ToastItem = memo(function ToastItem({
  toast,
  index,
  enterFrom,
  onDismiss,
  onUpdate,
  classNames,
  icons,
  renderToast,
}: {
  toast: AnimatedToast;
  index: number;
  enterFrom: "top" | "bottom";
  onDismiss?: (id: string) => void;
  onUpdate?: (id: string, patch: Partial<ToastInput>) => void;
  classNames?: ToastClassNames;
  icons?: Partial<Record<ToastStatus, ReactNode>>;
  renderToast?: (toast: AnimatedToast) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const status = toast.status ?? "neutral";
  const Icon = STATUS_ICON[status];
  const iconNode = icons?.[status] ?? toast.icon ?? (
    <Icon className="h-3.5 w-3.5" />
  );
  const canDismiss = toast.dismissible !== false && Boolean(onDismiss);
  const hasDetails = Boolean(toast.description || toast.action);
  // 入场方向跟随贴边侧：底部出现时自下而上，顶部出现时自上而下
  const enterOffsetY = enterFrom === "bottom" ? 22 : -22;

  return (
    <motion.li
      layout
      initial={
        reduce
          ? { opacity: 0 }
          : { opacity: 0, y: enterOffsetY, scale: 0.96, filter: "blur(10px)" }
      }
      animate={
        reduce
          ? { opacity: 1 }
          : { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }
      }
      exit={
        reduce
          ? { opacity: 0 }
          : {
              opacity: 0,
              x: 32,
              scale: 0.96,
              filter: "blur(8px)",
              transition: { duration: 0.18, ease: EASE_OUT },
            }
      }
      transition={STACK_SPRING}
      drag={canDismiss && !reduce ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.18}
      onDragEnd={(_, info) => {
        if (!canDismiss || !onDismiss) return;
        if (Math.abs(info.offset.x) > 72 || Math.abs(info.velocity.x) > 520) {
          onDismiss(toast.id);
        }
      }}
      className={cn(
        "pointer-events-auto relative will-change-transform",
        classNames?.item,
      )}
      style={{ zIndex: 20 - index }}
    >
      <div
        className={cn(
          // 表面与站内卡片同一套语言：卡片底 + 弱边框 + 主题化浮起阴影（含描边环），磨砂玻璃兜底
          "relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]/95 shadow-[var(--surface-card-shadow-active)] backdrop-blur-xl",
          classNames?.surface,
        )}
      >
        {renderToast ? (
          renderToast(toast)
        ) : (
          <div
            className={cn(
              "flex gap-3 p-3.5",
              hasDetails ? "items-start" : "items-center",
            )}
          >
            <motion.span
              layout
              className={cn(
                // 描边圆圈图标：无底色、2px 状态色圆环（参考设计），比浅色 tint 底更轻盈
                "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                hasDetails && "mt-0.5",
                STATUS_CLASS[status],
                classNames?.iconWrap,
              )}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={status}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
                  transition={CONTENT_TRANSITION}
                  className="inline-flex"
                >
                  {status === "loading" ? (
                    <span className="inline-flex animate-spin">{iconNode}</span>
                  ) : (
                    iconNode
                  )}
                </motion.span>
              </AnimatePresence>
            </motion.span>

            <div className={cn("min-w-0 flex-1", classNames?.content)}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={`${toast.id}-${status}-${String(toast.title)}`}
                  initial={
                    reduce
                      ? { opacity: 0 }
                      : { opacity: 0, y: 8, filter: "blur(6px)" }
                  }
                  animate={
                    reduce
                      ? { opacity: 1 }
                      : { opacity: 1, y: 0, filter: "blur(0px)" }
                  }
                  exit={
                    reduce
                      ? { opacity: 0 }
                      : { opacity: 0, y: -8, filter: "blur(6px)" }
                  }
                  transition={CONTENT_TRANSITION}
                >
                  <p
                    className={cn(
                      "truncate text-[15px] font-semibold leading-5 text-foreground",
                      classNames?.title,
                    )}
                  >
                    {toast.title}
                  </p>
                  {toast.description ? (
                    <p
                      className={cn(
                        "mt-0.5 line-clamp-2 text-xs leading-4 text-muted-foreground",
                        classNames?.description,
                      )}
                    >
                      {toast.description}
                    </p>
                  ) : null}
                </motion.div>
              </AnimatePresence>

              {toast.action ? (
                <button
                  type="button"
                  onClick={() => toast.action?.onClick(toast)}
                  className={cn(
                    "mt-2 inline-flex h-7 items-center rounded-lg bg-[var(--surface-inset)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--border-faint)] hover:text-[var(--foreground)]",
                    classNames?.action,
                  )}
                >
                  {toast.action.label}
                </button>
              ) : null}
            </div>

            {canDismiss ? (
              <button
                type="button"
                onClick={() => onDismiss?.(toast.id)}
                aria-label="关闭通知"
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-faint)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--foreground)]",
                  classNames?.close,
                )}
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        )}

        {/* 底部倒计时文字条 + 满色进度条（暂停时冻结），参考设计的 footer 分区 */}
        <ToastCountdownFooter
          toast={toast}
          status={status}
          onUpdate={onUpdate}
        />
        <ToastProgress
          toast={toast}
          status={status}
          reduce={reduce}
          className={classNames?.progress}
        />
      </div>
    </motion.li>
  );
});
