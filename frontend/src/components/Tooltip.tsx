import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";

export type TooltipSide = "top" | "right" | "bottom" | "left";

interface TooltipProps {
  content?: string | null;
  side?: TooltipSide;
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

interface TooltipCoords {
  top: number;
  left: number;
  side: TooltipSide;
  caretOffset: number;
}

const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 8;

function resolveFlippedSide(
  preferred: TooltipSide,
  trigger: DOMRect,
  bubble: DOMRect
): TooltipSide {
  if (
    preferred === "top" &&
    trigger.top < bubble.height + TRIGGER_GAP + VIEWPORT_MARGIN &&
    window.innerHeight - trigger.bottom >= bubble.height + TRIGGER_GAP + VIEWPORT_MARGIN
  ) {
    return "bottom";
  }
  if (
    preferred === "bottom" &&
    window.innerHeight - trigger.bottom < bubble.height + TRIGGER_GAP + VIEWPORT_MARGIN &&
    trigger.top >= bubble.height + TRIGGER_GAP + VIEWPORT_MARGIN
  ) {
    return "top";
  }
  if (
    preferred === "left" &&
    trigger.left < bubble.width + TRIGGER_GAP + VIEWPORT_MARGIN &&
    window.innerWidth - trigger.right >= bubble.width + TRIGGER_GAP + VIEWPORT_MARGIN
  ) {
    return "right";
  }
  if (
    preferred === "right" &&
    window.innerWidth - trigger.right < bubble.width + TRIGGER_GAP + VIEWPORT_MARGIN &&
    trigger.left >= bubble.width + TRIGGER_GAP + VIEWPORT_MARGIN
  ) {
    return "left";
  }
  return preferred;
}

export function Tooltip({
  content,
  side = "top",
  children,
  disabled = false,
  className = "inline-flex shrink-0",
}: TooltipProps) {
  const tooltipId = useId();
  const { pathname, search } = useLocation();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const isEnabled = Boolean(content) && !disabled;

  const hide = useCallback(() => {
    setIsOpen(false);
    setCoords(null);
  }, []);

  useEffect(() => {
    hide();
  }, [pathname, search, hide]);

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const bubbleEl = bubbleRef.current;
    if (!triggerEl || !bubbleEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const bubbleRect = bubbleEl.getBoundingClientRect();
    const resolvedSide = resolveFlippedSide(side, triggerRect, bubbleRect);

    let top = 0;
    let left = 0;

    if (resolvedSide === "top") {
      top = triggerRect.top - bubbleRect.height - TRIGGER_GAP;
      left = triggerRect.left + triggerRect.width / 2 - bubbleRect.width / 2;
    } else if (resolvedSide === "bottom") {
      top = triggerRect.bottom + TRIGGER_GAP;
      left = triggerRect.left + triggerRect.width / 2 - bubbleRect.width / 2;
    } else if (resolvedSide === "left") {
      top = triggerRect.top + triggerRect.height / 2 - bubbleRect.height / 2;
      left = triggerRect.left - bubbleRect.width - TRIGGER_GAP;
    } else {
      top = triggerRect.top + triggerRect.height / 2 - bubbleRect.height / 2;
      left = triggerRect.right + TRIGGER_GAP;
    }

    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(left, window.innerWidth - bubbleRect.width - VIEWPORT_MARGIN)
    );
    const clampedTop = Math.max(
      VIEWPORT_MARGIN,
      Math.min(top, window.innerHeight - bubbleRect.height - VIEWPORT_MARGIN)
    );

    const caretOffset =
      resolvedSide === "top" || resolvedSide === "bottom"
        ? Math.max(
            10,
            Math.min(
              triggerRect.left + triggerRect.width / 2 - clampedLeft,
              bubbleRect.width - 10
            )
          )
        : Math.max(
            10,
            Math.min(
              triggerRect.top + triggerRect.height / 2 - clampedTop,
              bubbleRect.height - 10
            )
          );

    setCoords({
      top: clampedTop,
      left: clampedLeft,
      side: resolvedSide,
      caretOffset,
    });
  }, [side]);

  useLayoutEffect(() => {
    if (!isOpen || !isEnabled) return;
    updatePosition();
  }, [isOpen, isEnabled, content, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        hide();
      }
    }

    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, hide]);

  if (!isEnabled) {
    return <>{children}</>;
  }

  const effectiveSide = coords?.side ?? side;
  const caretPositionStyle: React.CSSProperties =
    effectiveSide === "top" || effectiveSide === "bottom"
      ? { left: `${(coords?.caretOffset ?? 12) - 4}px` }
      : { top: `${(coords?.caretOffset ?? 12) - 4}px` };

  const caretEdgeClass =
    effectiveSide === "top"
      ? "-bottom-[4.5px] border-r border-b"
      : effectiveSide === "bottom"
        ? "-top-[4.5px] border-l border-t"
        : effectiveSide === "left"
          ? "-right-[4.5px] border-t border-r"
          : "-left-[4.5px] border-b border-l";

  return (
    <>
      <span
        ref={triggerRef}
        aria-describedby={isOpen ? tooltipId : undefined}
        onMouseEnter={() => setIsOpen(true)}
        onMouseLeave={hide}
        onPointerDownCapture={hide}
        onClickCapture={hide}
        className={className}
      >
        {children}
      </span>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={bubbleRef}
            id={tooltipId}
            role="tooltip"
            style={{
              position: "fixed",
              top: coords ? `${coords.top}px` : "-9999px",
              left: coords ? `${coords.left}px` : "-9999px",
            }}
            className={`pointer-events-none z-[100] rounded-md border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] leading-none text-slate-100 whitespace-nowrap shadow-xl shadow-black/60 ${
              coords ? "opacity-100" : "opacity-0"
            }`}
          >
            <span>{content}</span>
            <span
              aria-hidden="true"
              style={caretPositionStyle}
              className={`absolute h-2 w-2 rotate-45 border-slate-700/80 bg-slate-950 ${caretEdgeClass}`}
            />
          </div>,
          document.body
        )}
    </>
  );
}
