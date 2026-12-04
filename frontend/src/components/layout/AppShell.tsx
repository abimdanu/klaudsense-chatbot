import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { CollapsibleSidebar, NAV_SECTIONS } from "./CollapsibleSidebar";
import { TopBar } from "./TopBar";
import { UnsavedChangesProvider } from "./UnsavedChangesContext";

function resolveBreadcrumb(pathname: string): { section: string; item: string } {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (pathname === item.to || pathname.startsWith(`${item.to}/`)) {
        return {
          section: section.label,
          item: item.label.toUpperCase(),
        };
      }
    }
  }
  return { section: "AI ENGINE", item: "AI AGENTS" };
}

export function AppShell() {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  const { section, item } = resolveBreadcrumb(location.pathname);

  return (
    <UnsavedChangesProvider>
      <div className="flex h-screen w-screen overflow-hidden bg-surface text-ink">
        <CollapsibleSidebar
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          onToggleCollapse={() => setCollapsed((prev) => !prev)}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <div className="flex h-screen min-w-0 flex-1 flex-col">
          <TopBar
            sectionLabel={section}
            itemLabel={item}
            collapsed={collapsed}
            onExpandDesktopSidebar={() => setCollapsed(false)}
            onOpenMobileSidebar={() => setMobileOpen(true)}
          />

          <main className="flex flex-1 min-h-0 overflow-hidden">
            <Outlet />
          </main>
        </div>
      </div>
    </UnsavedChangesProvider>
  );
}
