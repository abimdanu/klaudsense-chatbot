import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export type ToastVariant = "success" | "error" | "info";

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  duration: number;
  exiting?: boolean;
}

export interface ToastApi {
  success: (title: string, description?: string, duration?: number) => void;
  error: (title: string, description?: string, duration?: number) => void;
  info: (title: string, description?: string, duration?: number) => void;
}

const DEFAULT_DURATION_MS = 4000;
const EXIT_ANIMATION_MS = 200;
const MAX_VISIBLE_TOASTS = 4;
const RING_RADIUS = 12;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const ToastContext = createContext<ToastApi | null>(null);

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    badgeClass: string;
    ringClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    ringClass: "stroke-emerald-400",
    Icon: CheckCircle2,
  },
  error: {
    badgeClass: "border-red-500/30 bg-red-500/10 text-red-400",
    ringClass: "stroke-red-400",
    Icon: AlertCircle,
  },
  info: {
    badgeClass: "border-primary/30 bg-primary/10 text-primary",
    ringClass: "stroke-primary",
    Icon: Info,
  },
};

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const [entered, setEntered] = useState(false);
  const [paused, setPaused] = useState(false);
  const remainingMsRef = useRef(item.duration);
  const lastTickRef = useRef<number | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);

  useEffect(() => {
    if (item.exiting || paused || item.duration <= 0) {
      lastTickRef.current = null;
      return;
    }

    lastTickRef.current = performance.now();
    let rafId = 0;

    function tick(now: number) {
      const prev = lastTickRef.current ?? now;
      lastTickRef.current = now;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - (now - prev));
      const fraction = item.duration > 0 ? remainingMsRef.current / item.duration : 0;

      if (ringRef.current) {
        ringRef.current.style.strokeDashoffset = String(
          RING_CIRCUMFERENCE * (1 - fraction)
        );
      }

      if (remainingMsRef.current <= 0) {
        onDismiss(item.id);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [item.id, item.duration, item.exiting, paused, onDismiss]);

  const { badgeClass, ringClass, Icon } = VARIANT_STYLES[item.variant];
  const visible = entered && !item.exiting;

  return (
    <div
      role={item.variant === "error" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto relative flex items-stretch overflow-hidden rounded-lg border border-outline bg-card shadow-xl transition-all duration-200 ease-out motion-reduce:transition-none ${visible ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0"
        }`}
    >
      <div
        className="relative flex w-13 shrink-0 items-center justify-center border-r border-outline bg-[#0B0E17]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(148, 163, 184, 0.22) 1px, transparent 1px)",
          backgroundSize: "7px 7px",
        }}
      >
        <span
          className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-md border backdrop-blur-[1px] ${badgeClass}`}
          aria-hidden="true"
        >
          <Icon className="h-4 w-4" strokeWidth={1.5} />
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-center px-3.5 py-3">
        <p className="text-[13px] font-semibold leading-snug text-ink">
          {item.title}
        </p>
        {item.description && (
          <p className="mt-0.5 text-xs leading-relaxed text-ink-muted break-words">
            {item.description}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center pr-3">
        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="Dismiss notification"
          className="group relative flex h-7 w-7 items-center justify-center rounded-full text-ink-muted transition-colors duration-100 hover:bg-elevated/60 hover:text-ink"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            className="pointer-events-none absolute inset-0 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="14"
              cy="14"
              r={RING_RADIUS}
              stroke="rgba(148, 163, 184, 0.18)"
              strokeWidth="2"
              fill="none"
            />
            <circle
              ref={ringRef}
              cx="14"
              cy="14"
              r={RING_RADIUS}
              className={ringClass}
              strokeWidth="2"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={0}
            />
          </svg>
          <X
            className="relative h-3.5 w-3.5 text-ink-muted transition-colors group-hover:text-ink"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const exitTimersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => {
      const target = prev.find((t) => t.id === id);
      if (!target || target.exiting) return prev;
      return prev.map((t) => (t.id === id ? { ...t, exiting: true } : t));
    });

    if (exitTimersRef.current.has(id)) return;
    const timer = window.setTimeout(() => {
      exitTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, EXIT_ANIMATION_MS);
    exitTimersRef.current.set(id, timer);
  }, []);

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const push = useCallback(
    (
      variant: ToastVariant,
      title: string,
      description?: string,
      duration = DEFAULT_DURATION_MS
    ) => {
      const id = `toast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const entry: ToastItem = {
        id,
        variant,
        title,
        description,
        duration,
      };
      setToasts((prev) => {
        const active = prev.filter((t) => !t.exiting);
        const trimmed =
          active.length >= MAX_VISIBLE_TOASTS
            ? prev.slice(prev.length - (MAX_VISIBLE_TOASTS - 1))
            : prev;
        return [...trimmed, entry];
      });
    },
    []
  );

  const toast = useMemo<ToastApi>(
    () => ({
      success: (title, description, duration) =>
        push("success", title, description, duration),
      error: (title, description, duration) =>
        push("error", title, description, duration),
      info: (title, description, duration) =>
        push("info", title, description, duration),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
      >
        {toasts.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
