import { type CSSProperties, useEffect, useRef, useState } from "react";
import { ChevronDown, Menu, PanelLeftOpen } from "lucide-react";
import { Tooltip } from "../Tooltip";

interface TopBarProps {
  sectionLabel: string;
  itemLabel: string;
  collapsed: boolean;
  onExpandDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
}

const DOT_GRID_SIZE = "14px 14px";
const DOT_GRID_POSITION = "0 0";
const SPOTLIGHT_MASK =
  "radial-gradient(110px circle at var(--spot-x, -200px) var(--spot-y, -200px), black 0%, rgba(0, 0, 0, 0.5) 45%, transparent 100%)";

export function TopBar({
  sectionLabel,
  itemLabel,
  collapsed,
  onExpandDesktopSidebar,
  onOpenMobileSidebar,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let latestX = -200;
    let latestY = -200;

    function updateSpotlight() {
      rafId = 0;
      const headerEl = headerRef.current;
      if (!headerEl) return;

      const rect = headerEl.getBoundingClientRect();
      headerEl.style.setProperty("--spot-x", `${latestX - rect.left}px`);
      headerEl.style.setProperty("--spot-y", `${latestY - rect.top}px`);

      let opacity = 0;
      if (latestY <= 110) {
        opacity =
          latestY <= 48 ? 1 : Math.max(0, 1 - (latestY - 48) / (110 - 48));
      }
      headerEl.style.setProperty("--spot-opacity", opacity.toFixed(3));
    }

    function handleMouseMove(event: MouseEvent) {
      latestX = event.clientX;
      latestY = event.clientY;
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(updateSpotlight);
      }
    }

    function handleMouseLeave() {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      headerRef.current?.style.setProperty("--spot-opacity", "0");
    }

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", handleMouseLeave);

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("mousemove", handleMouseMove);
      document.documentElement.removeEventListener(
        "mouseleave",
        handleMouseLeave
      );
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const spotlightStyle: CSSProperties = {
    backgroundImage:
      "radial-gradient(rgba(96, 165, 250, 0.72) 1px, transparent 1px)",
    backgroundSize: DOT_GRID_SIZE,
    backgroundPosition: DOT_GRID_POSITION,
    maskImage: SPOTLIGHT_MASK,
    WebkitMaskImage: SPOTLIGHT_MASK,
    opacity: "var(--spot-opacity, 0)" as unknown as number,
  };

  return (
    <header
      ref={headerRef}
      className="relative flex h-12 shrink-0 items-center justify-between border-b border-outline bg-topbar px-4 md:px-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(rgba(255, 255, 255, 0.13) 1px, transparent 1px)",
            backgroundSize: DOT_GRID_SIZE,
            backgroundPosition: DOT_GRID_POSITION,
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-150"
          style={spotlightStyle}
        />
      </div>

      <div className="relative z-10 flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open navigation menu"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:bg-elevated hover:text-ink md:hidden"
        >
          <Menu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>

        {collapsed && (
          <Tooltip content="Expand sidebar" side="bottom">
            <button
              type="button"
              onClick={onExpandDesktopSidebar}
              aria-label="Expand sidebar"
              className="hidden md:flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:bg-elevated hover:text-ink"
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Tooltip>
        )}

        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 truncate font-mono text-[11px] font-medium tracking-[0.06em] uppercase"
        >
          <span className="text-ink-muted">KAIO</span>
          <span className="text-[#4B5565]" aria-hidden="true">
            /
          </span>
          <span className="text-ink-muted truncate">{sectionLabel}</span>
          {itemLabel && (
            <>
              <span className="text-[#4B5565]" aria-hidden="true">
                /
              </span>
              <span className="text-ink truncate">{itemLabel}</span>
            </>
          )}
        </nav>
      </div>

      <div ref={menuRef} className="relative z-10">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="flex h-8 items-center gap-2 rounded-md border border-[#23293D] bg-[#11141E] px-2.5 text-slate-200 transition-colors duration-100 hover:border-[#2E3650] hover:bg-[#171B28]"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
          <span className="text-xs font-medium text-slate-200 whitespace-nowrap">
            Klaudsense Admin
          </span>
          <ChevronDown
            className="h-3.5 w-3.5 text-slate-400"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </button>

        {menuOpen && (
          <div
            role="menu"
            aria-label="Workspace menu"
            className="absolute right-0 mt-1.5 z-50 w-56 rounded-md border border-outline bg-card py-1"
          >
            <div className="border-b border-outline px-3 py-2">
              <p className="text-xs font-semibold text-ink">Klaudsense Admin</p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                PT. KLAUDSENSE ERA SOLUSI
              </p>
            </div>
            <div className="px-3 py-2 font-mono text-[11px] text-ink-muted">
              Account controls arrive in Phase 2
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
