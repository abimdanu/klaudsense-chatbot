import {
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { Tooltip } from "../components/Tooltip";
import { useAuth } from "../components/auth/AuthProvider";
import { getDefaultHomePath, sanitizeNextPath } from "../components/auth/RouteGuards";
import { ApiError } from "../lib/api";

const GRID_MASK =
  "radial-gradient(ellipse 68% 62% at 50% 50%, black 0%, rgba(0, 0, 0, 0.55) 48%, transparent 100%)";

const SPOTLIGHT_GRID_MASK =
  "radial-gradient(280px circle at var(--mouse-x, -999px) var(--mouse-y, -999px), black 0%, transparent 75%)";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef(0);
  const pointerPosRef = useRef({ x: -999, y: -999 });
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = media.matches;
    const handleChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
      if (event.matches) {
        containerRef.current?.style.setProperty("--mouse-active", "0");
        cardRef.current?.style.setProperty("--card-mouse-active", "0");
      }
    };
    media.addEventListener("change", handleChange);
    return () => {
      media.removeEventListener("change", handleChange);
      if (rafRef.current !== 0) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  function flushPointerVars() {
    rafRef.current = 0;
    const containerEl = containerRef.current;
    if (!containerEl) return;

    const { x, y } = pointerPosRef.current;
    const containerRect = containerEl.getBoundingClientRect();
    containerEl.style.setProperty("--mouse-x", `${x - containerRect.left}px`);
    containerEl.style.setProperty("--mouse-y", `${y - containerRect.top}px`);
    containerEl.style.setProperty("--mouse-active", "1");

    const cardEl = cardRef.current;
    if (cardEl) {
      const cardRect = cardEl.getBoundingClientRect();
      cardEl.style.setProperty("--card-mouse-x", `${x - cardRect.left}px`);
      cardEl.style.setProperty("--card-mouse-y", `${y - cardRect.top}px`);
      cardEl.style.setProperty("--card-mouse-active", "1");
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || reducedMotionRef.current) return;
    pointerPosRef.current.x = event.clientX;
    pointerPosRef.current.y = event.clientY;
    if (rafRef.current === 0) {
      rafRef.current = window.requestAnimationFrame(flushPointerVars);
    }
  }

  function handlePointerLeave(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    if (rafRef.current !== 0) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    containerRef.current?.style.setProperty("--mouse-active", "0");
    cardRef.current?.style.setProperty("--card-mouse-active", "0");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Enter both your email and password.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const session = await login(trimmedEmail, password);
      const safeNext = sanitizeNextPath(searchParams.get("next"));
      navigate(safeNext ?? getDefaultHomePath(session.entitlements), {
        replace: true,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError("Invalid email or password.");
        } else if (err.status === 429) {
          setError("Too many sign-in attempts. Wait a few minutes and try again.");
        } else {
          setError(err.message || "Unable to sign in right now. Try again.");
        }
      } else {
        setError("Unable to reach the server. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const spotlightGridStyle: CSSProperties = {
    backgroundImage:
      "linear-gradient(to right, rgba(129, 140, 248, 0.24) 1px, transparent 1px), linear-gradient(to bottom, rgba(129, 140, 248, 0.24) 1px, transparent 1px)",
    backgroundSize: "36px 36px",
    maskImage: SPOTLIGHT_GRID_MASK,
    WebkitMaskImage: SPOTLIGHT_GRID_MASK,
    opacity: "var(--mouse-active, 0)" as unknown as number,
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#090a0f] px-4 py-20 text-ink"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="console-backlight-a absolute left-[18%] top-[12%] h-[520px] w-[520px] rounded-full opacity-[0.12] blur-[120px]"
          style={{
            background:
              "radial-gradient(circle, #3b5ccc 0%, #1e293b 55%, transparent 75%)",
          }}
        />
        <div
          className="console-backlight-b absolute bottom-[10%] right-[16%] h-[540px] w-[540px] rounded-full opacity-[0.11] blur-[130px]"
          style={{
            background:
              "radial-gradient(circle, #4f46e5 0%, #1e1b4b 55%, transparent 75%)",
          }}
        />

        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255, 255, 255, 0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255, 255, 255, 0.035) 1px, transparent 1px)",
            backgroundSize: "36px 36px",
            maskImage: GRID_MASK,
            WebkitMaskImage: GRID_MASK,
          }}
        />

        <div
          className="absolute inset-0 transition-opacity duration-200"
          style={spotlightGridStyle}
        />

        <div className="hidden sm:block">
          <div className="absolute inset-y-0 left-1/2 w-[320px] -translate-x-1/2 border-x border-white/[0.06]" />
          <div className="absolute inset-x-0 top-1/2 h-[280px] -translate-y-1/2 border-y border-white/[0.06]" />
        </div>
      </div>

      <header className="absolute inset-x-5 top-5 z-20 flex items-center justify-between sm:inset-x-8 sm:top-6">
        <div className="flex items-center gap-2.5">
          <img
            src="/kaio-logomark.svg"
            alt="Kaio"
            className="h-5 w-5 object-contain"
          />
          <span className="text-sm font-semibold tracking-[-0.02em] text-ink">
            Kaio
          </span>
          <span className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-white/40">
            AI STUDIO
          </span>
        </div>
      </header>

      <main className="relative z-10 flex w-full items-center justify-center">
        <section
          ref={cardRef}
          aria-labelledby="login-heading"
          className="relative z-10 w-full max-w-[448px] rounded-xl border border-white/[0.10] bg-[#0d1017] p-8 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.04)] sm:p-9"
        >
          <div
            aria-hidden="true"
            className="login-card-border-glow pointer-events-none absolute -inset-px rounded-xl p-px transition-opacity duration-200"
          />

          <div className="relative z-10">
            <div>
              <h1
                id="login-heading"
                className="text-xl font-semibold leading-7 tracking-tight text-white"
              >
                Sign in
              </h1>
              <p className="mt-1.5 text-[13px] leading-[19px] text-white/50">
                Use your Klaudsense AI Studio credentials to open your workspace.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs leading-4.5 text-red-200"
              >
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            <form
              onSubmit={(event) => void handleSubmit(event)}
              className="mt-6 space-y-4"
            >
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-[13px] font-medium leading-[18px] text-white/80"
                >
                  Email
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  required
                  disabled={submitting}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@domain.com"
                  className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-[#090b10] px-3 text-[13px] text-white placeholder:text-white/30 transition-[border-color,box-shadow] duration-100 hover:border-white/20 focus:border-indigo-500/70 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-[13px] font-medium leading-[18px] text-white/80"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    disabled={submitting}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    className="h-10 w-full rounded-lg border border-white/10 bg-[#090b10] pl-3 pr-10 text-[13px] text-white placeholder:text-white/30 transition-[border-color,box-shadow] duration-100 hover:border-white/20 focus:border-indigo-500/70 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 disabled:opacity-60"
                  />
                  <div className="absolute inset-y-0 right-1.5 flex items-center">
                    <Tooltip
                      content={showPassword ? "Hide password" : "Show password"}
                      side="top"
                    >
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-white/40 transition-colors duration-100 hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </button>
                    </Tooltip>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-indigo-400/35 bg-gradient-to-r from-[#216CFD] to-[#6F34FD] px-4 text-[13px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-[filter,opacity] duration-100 hover:brightness-110 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <span>Sign in</span>
                )}
              </button>
            </form>
          </div>
        </section>
      </main>

      <footer className="absolute inset-x-4 bottom-5 z-20 text-center font-mono text-[11px] tracking-[0.16em] uppercase text-white/30">
        PT. KLAUDSENSE ERA SOLUSI · INVITE-ONLY ACCESS
      </footer>
    </div>
  );
}
