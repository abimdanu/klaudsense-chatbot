import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useUnsavedNavigationGuard } from "./UnsavedChangesContext";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cpu,
  Layers,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  SlidersHorizontal,
  X,
} from "lucide-react";

export interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "inbox",
    label: "INBOX",
    items: [
      { label: "Conversations", to: "/conversations", icon: MessageSquare },
    ],
  },
  {
    id: "platform",
    label: "PLATFORM",
    items: [{ label: "Channels", to: "/channels", icon: Radio }],
  },
  {
    id: "ai-engine",
    label: "AI ENGINE",
    items: [
      { label: "AI Agents", to: "/agents", icon: Cpu },
      { label: "Knowledge", to: "/knowledge", icon: BookOpen },
      { label: "Skills", to: "/skills", icon: SlidersHorizontal },
      { label: "Models", to: "/models", icon: Layers },
    ],
  },
];

interface CollapsibleSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export function CollapsibleSidebar({
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
}: CollapsibleSidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { guardNavigation } = useUnsavedNavigationGuard();
  const [isHovering, setIsHovering] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    inbox: true,
    platform: true,
    "ai-engine": true,
  });

  const isExpanded = !collapsed || isHovering;

  function toggleSection(sectionId: string) {
    setOpenSections((prev) => ({
      ...prev,
      [sectionId]: !prev[sectionId],
    }));
  }

  function isItemActive(path: string): boolean {
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  }

  function handleHeaderToggle() {
    setIsHovering(false);
    onToggleCollapse();
  }

  function handleSidebarLinkClick(
    event: React.MouseEvent<HTMLAnchorElement>,
    to: string,
    isMobileDrawer: boolean
  ) {
    event.preventDefault();
    guardNavigation(() => {
      if (isMobileDrawer) {
        onCloseMobile();
      }
      navigate(to);
    });
  }

  const sidebarContent = (isMobileDrawer: boolean) => {
    const isCompact = !isMobileDrawer && !isExpanded;

    return (
      <div className="flex h-full flex-col bg-sidebar text-ink select-none">
        <div className="flex h-12 shrink-0 items-center border-b border-outline">
          <Link
            to="/agents"
            onClick={(event) => handleSidebarLinkClick(event, "/agents", isMobileDrawer)}
            title={isCompact ? "Kaio AI Studio" : undefined}
            className="flex h-12 min-w-0 flex-1 items-center gap-3 pl-5.5 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center">
              <img
                src="/kaio-logomark.svg"
                alt="Kaio"
                className="h-5 w-5 shrink-0 object-contain"
              />
            </span>
            {!isCompact && (
              <span className="flex min-w-0 items-baseline gap-1.5 truncate pr-2">
                <span className="text-sm font-semibold tracking-[-0.02em] text-ink">
                  Kaio
                </span>
                <span className="font-mono text-[10px] font-medium text-ink-muted">
                  AI Studio
                </span>
              </span>
            )}
          </Link>

          {!isMobileDrawer && !isCompact && (
            <button
              type="button"
              onClick={handleHeaderToggle}
              aria-label={collapsed ? "Pin sidebar open" : "Collapse sidebar"}
              title={collapsed ? "Pin sidebar open" : "Collapse sidebar"}
              className="mr-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors duration-100 hover:bg-elevated hover:text-ink"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          )}

          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="mr-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
            >
              <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-3"
        >
          <div className="space-y-4">
            {NAV_SECTIONS.map((section) => {
              const isOpen = openSections[section.id] ?? true;

              return (
                <div key={section.id}>
                  <div className="flex h-8 shrink-0 items-center">
                    {!isCompact ? (
                      <button
                        type="button"
                        onClick={() => toggleSection(section.id)}
                        aria-expanded={isOpen}
                        className="flex h-8 w-full items-center justify-between pl-5.5 pr-4 text-left font-mono text-[11px] font-medium tracking-[0.08em] text-ink-muted transition-colors duration-100 hover:text-ink"
                      >
                        <span>{section.label}</span>
                        {isOpen ? (
                          <ChevronDown
                            className="h-3.5 w-3.5 text-ink-muted"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronRight
                            className="h-3.5 w-3.5 text-ink-muted"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    ) : (
                      <div className="flex h-8 w-full items-center justify-center">
                        <div className="h-px w-5 bg-outline" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  {(isOpen || isCompact) && (
                    <ul className="mt-0.5 space-y-0.5">
                      {section.items.map((item) => {
                        const Icon = item.icon;
                        const active = isItemActive(item.to);

                        return (
                          <li key={item.to}>
                            <Link
                              to={item.to}
                              title={isCompact ? item.label : undefined}
                              aria-label={isCompact ? item.label : undefined}
                              onClick={(event) =>
                                handleSidebarLinkClick(event, item.to, isMobileDrawer)
                              }
                              aria-current={active ? "page" : undefined}
                              className="group flex h-10 w-full items-center overflow-hidden"
                            >
                              {active ? (
                                <span className="flex h-9 w-full items-center gap-2.5 pl-5.5 pr-0">
                                  <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                                    {isCompact && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute left-1/2 top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-md border border-active-nav-border bg-active-nav"
                                      />
                                    )}
                                    <Icon
                                      className="relative z-10 h-4 w-4 shrink-0 text-primary"
                                      strokeWidth={1.5}
                                      aria-hidden="true"
                                    />
                                  </span>

                                  {!isCompact && (
                                    <span className="flex h-9 flex-1 min-w-0 items-center truncate rounded-l-md rounded-r-none border-y border-l border-r-0 border-outline bg-active-nav px-4 text-[13px] font-medium text-white">
                                      {item.label}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="flex h-9 w-full items-center gap-3 pl-5.5 pr-4 text-[#8A94A6] transition-colors duration-100 group-hover:bg-elevated group-hover:text-white">
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                                    <Icon
                                      className="h-4 w-4 shrink-0"
                                      strokeWidth={1.5}
                                      aria-hidden="true"
                                    />
                                  </span>

                                  {!isCompact && (
                                    <span className="flex-1 min-w-0 truncate text-[13px] font-normal">
                                      {item.label}
                                    </span>
                                  )}
                                </span>
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        <div className="flex h-10 shrink-0 items-center border-t border-outline">
          {!isCompact ? (
            <div className="flex w-full items-center justify-between pl-5.5 pr-4 font-mono text-[11px] text-ink-muted">
              <span>MVP_V0.1</span>
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                {import.meta.env.VITE_USE_MOCKS === "true" ? "MOCK" : "LIVE"}
              </span>
            </div>
          ) : (
            <div
              className="flex w-full justify-center"
              title={
                import.meta.env.VITE_USE_MOCKS === "true"
                  ? "Mock mode active"
                  : "Live API connected"
              }
            >
              <span className="h-2 w-2 rounded-full bg-success" />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <div
        className={`hidden md:block relative h-screen shrink-0 ${collapsed ? "w-16" : "w-52"
          }`}
      >
        <aside
          onMouseEnter={() => {
            if (collapsed) setIsHovering(true);
          }}
          onMouseLeave={() => {
            if (collapsed) setIsHovering(false);
          }}
          className={`flex h-screen flex-col border-r border-outline bg-sidebar transition-[width] duration-150 ease-out overflow-hidden ${collapsed ? "absolute top-0 left-0 z-30" : "relative"
            } ${isExpanded ? "w-52" : "w-16"}`}
        >
          {sidebarContent(false)}
        </aside>
      </div>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation sidebar"
        >
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex h-screen w-52 flex-col border-r border-outline bg-sidebar">
            {sidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
