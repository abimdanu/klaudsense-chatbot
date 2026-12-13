import { Navigate, Outlet, useLocation, useSearchParams } from "react-router-dom";
import type { EntitlementsMap } from "../../types/kaio";
import { isEntitlementEnabled, useAuth } from "./AuthProvider";

const DEFAULT_HOME_CANDIDATES: Array<{ path: string; entitlements: string[] }> = [
  { path: "/agents", entitlements: ["agents"] },
  { path: "/conversations", entitlements: ["conversations"] },
  { path: "/knowledge", entitlements: ["knowledge"] },
  { path: "/skills", entitlements: ["skills"] },
  { path: "/models", entitlements: ["models"] },
  { path: "/channels", entitlements: ["channels_web", "channels_whatsapp"] },
];

export function sanitizeNextPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }
  if (trimmed.includes("\\") || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }
  if (trimmed === "/login" || trimmed.startsWith("/login?") || trimmed.startsWith("/login/")) {
    return null;
  }
  return trimmed;
}

export function getDefaultHomePath(entitlements: EntitlementsMap): string {
  for (const candidate of DEFAULT_HOME_CANDIDATES) {
    if (isEntitlementEnabled(entitlements, candidate.entitlements)) {
      return candidate.path;
    }
  }
  return "/agents";
}

export function ProtectedRoute() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    const intended = `${location.pathname}${location.search}${location.hash}`;
    const safeNext = sanitizeNextPath(intended);
    const target = safeNext
      ? `/login?next=${encodeURIComponent(safeNext)}`
      : "/login";
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}

export function PublicOnlyRoute() {
  const { isAuthenticated, entitlements } = useAuth();
  const [searchParams] = useSearchParams();

  if (isAuthenticated) {
    const safeNext = sanitizeNextPath(searchParams.get("next"));
    return <Navigate to={safeNext ?? getDefaultHomePath(entitlements)} replace />;
  }

  return <Outlet />;
}

export function EntitledRoute({
  entitlements: requiredKeys,
}: {
  entitlements: string | string[];
}) {
  const { entitlements, hasEntitlement } = useAuth();
  const location = useLocation();

  if (!hasEntitlement(requiredKeys)) {
    const fallback = getDefaultHomePath(entitlements);
    if (fallback !== location.pathname) {
      return <Navigate to={fallback} replace />;
    }
    return (
      <div className="flex h-full w-full items-center justify-center p-6 text-center">
        <div className="max-w-sm rounded-lg border border-outline bg-card p-6">
          <p className="text-sm font-semibold text-ink">No modules enabled</p>
          <p className="mt-1 text-xs text-ink-muted">
            Contact your workspace administrator to enable Studio features for this workspace.
          </p>
        </div>
      </div>
    );
  }

  return <Outlet />;
}

export function StudioHomeRedirect() {
  const { entitlements } = useAuth();
  return <Navigate to={getDefaultHomePath(entitlements)} replace />;
}
