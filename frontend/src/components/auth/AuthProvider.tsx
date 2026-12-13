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
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { api, setUnauthorizedHandler } from "../../lib/api";
import type {
  AuthSession,
  AuthUser,
  EntitlementsMap,
  Workspace,
  WorkspaceRole,
} from "../../types/kaio";

const EMPTY_ENTITLEMENTS: EntitlementsMap = {};

export interface AuthContextValue {
  user: AuthUser | null;
  workspace: Workspace | null;
  role: WorkspaceRole | null;
  entitlements: EntitlementsMap;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthSession>;
  logout: () => Promise<void>;
  hasEntitlement: (key: string | string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function isEntitlementEnabled(
  entitlements: EntitlementsMap,
  key: string | string[]
): boolean {
  const keys = Array.isArray(key) ? key : [key];
  return keys.some((item) => Boolean(entitlements[item]));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const current = await api.getCurrentSession();
        if (active) {
          setSession(current);
        }
      } catch {
        if (active) {
          setSession(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void loadSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      const current = locationRef.current;
      if (current.pathname === "/login") {
        return;
      }
      const nextPath = `${current.pathname}${current.search}${current.hash}`;
      navigate(`/login?next=${encodeURIComponent(nextPath)}`, { replace: true });
    });

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [navigate]);

  const login = useCallback(async (email: string, password: string) => {
    const nextSession = await api.login(email, password);
    setSession(nextSession);
    return nextSession;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session state even if the server session was already revoked.
    } finally {
      setSession(null);
      navigate("/login", { replace: true });
    }
  }, [navigate]);

  const entitlements = session?.entitlements ?? EMPTY_ENTITLEMENTS;

  const hasEntitlement = useCallback(
    (key: string | string[]) => isEntitlementEnabled(entitlements, key),
    [entitlements]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      workspace: session?.workspace ?? null,
      role: session?.role ?? null,
      entitlements,
      isAuthenticated: session !== null,
      isLoading,
      login,
      logout,
      hasEntitlement,
    }),
    [session, entitlements, isLoading, login, logout, hasEntitlement]
  );

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-screen w-screen flex-col items-center justify-center bg-surface text-ink"
      >
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center gap-2.5">
            <img
              src="/kaio-logomark.svg"
              alt="Kaio"
              className="h-6 w-6 object-contain"
            />
            <span className="text-base font-semibold tracking-[-0.02em] text-ink">
              Kaio
            </span>
            <span className="font-mono text-[11px] font-medium text-ink-muted">
              AI Studio
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.06em] uppercase text-ink-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
            <span>Checking session</span>
          </div>
        </div>
      </div>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
