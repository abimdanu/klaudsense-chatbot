import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Globe,
  Loader2,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { api, getWidgetScriptOrigin } from "../../lib/api";
import type { Agent } from "../../types/kaio";
import { Tooltip } from "../Tooltip";
import { useToast } from "../ui/ToastProvider";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface AgentEmbedTabProps {
  agent: Agent;
  onAgentUpdated: (agent: Agent) => void;
}

const DEFAULT_SUBTITLE = "AI, Cloud & Cybersecurity Advisory";

export function AgentEmbedTab({ agent, onAgentUpdated }: AgentEmbedTabProps) {
  const toast = useToast();
  const [widgetEnabled, setWidgetEnabled] = useState(Boolean(agent.widget_enabled));
  const [widgetTitle, setWidgetTitle] = useState(agent.widget_title ?? "");
  const [widgetSubtitle, setWidgetSubtitle] = useState(
    agent.widget_subtitle ?? ""
  );
  const [widgetAccentColor, setWidgetAccentColor] = useState(
    agent.widget_accent_color || "#216CFD"
  );
  const [widgetWelcomeMessage, setWidgetWelcomeMessage] = useState(
    agent.widget_welcome_message ?? ""
  );
  const [widgetAllowedDomains, setWidgetAllowedDomains] = useState(
    agent.widget_allowed_domains ?? ""
  );

  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWidgetEnabled(Boolean(agent.widget_enabled));
    setWidgetTitle(agent.widget_title ?? "");
    setWidgetSubtitle(agent.widget_subtitle ?? "");
    setWidgetAccentColor(agent.widget_accent_color || "#216CFD");
    setWidgetWelcomeMessage(agent.widget_welcome_message ?? "");
    setWidgetAllowedDomains(agent.widget_allowed_domains ?? "");
  }, [
    agent.id,
    agent.widget_enabled,
    agent.widget_title,
    agent.widget_subtitle,
    agent.widget_accent_color,
    agent.widget_welcome_message,
    agent.widget_allowed_domains,
  ]);

  const scriptOrigin = getWidgetScriptOrigin();
  const widgetKey = agent.widget_key ?? "pk_live_pending";
  const embedSnippet = `<script src="${scriptOrigin}/widget.js" data-key="${widgetKey}" async></script>`;

  const previewTitle = widgetTitle.trim() || agent.name || "Klaudsense Assistant";
  const previewSubtitle = widgetSubtitle.trim() || DEFAULT_SUBTITLE;
  const previewWelcome =
    widgetWelcomeMessage.trim() ||
    `Hi! Ask me anything about ${agent.name || "our services"} or request a discovery session.`;
  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(widgetAccentColor.trim())
    ? widgetAccentColor.trim()
    : "#216CFD";

  async function handleToggleEnabled(nextEnabled: boolean) {
    if (toggling || saving) return;
    setToggling(true);
    setError(null);
    setSavedNotice(false);
    try {
      const updated = await api.updateAgentWidget(agent.id, {
        widget_enabled: nextEnabled,
      });
      setWidgetEnabled(Boolean(updated.widget_enabled));
      onAgentUpdated(updated);
      toast.success(nextEnabled ? "Widget enabled" : "Widget disabled", previewTitle);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update widget status.";
      setError(msg);
      toast.error("Failed to update widget status", msg);
    } finally {
      setToggling(false);
    }
  }

  async function handleSaveSettings(event: React.FormEvent) {
    event.preventDefault();
    if (saving || toggling || regenerating) return;
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const updated = await api.updateAgentWidget(agent.id, {
        widget_enabled: widgetEnabled,
        widget_title: widgetTitle.trim() || null,
        widget_subtitle: widgetSubtitle.trim() || null,
        widget_accent_color: safeAccent,
        widget_welcome_message: widgetWelcomeMessage.trim() || null,
        widget_allowed_domains: widgetAllowedDomains.trim() || null,
      });
      onAgentUpdated(updated);
      setSavedNotice(true);
      toast.success("Widget settings saved", previewTitle);
      window.setTimeout(() => setSavedNotice(false), 2200);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save widget settings.";
      setError(msg);
      toast.error("Failed to save widget settings", msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerateKey() {
    if (regenerating || saving) return;
    setRegenerating(true);
    setError(null);
    try {
      const updated = await api.updateAgentWidget(agent.id, {
        regenerate_key: true,
      });
      onAgentUpdated(updated);
      toast.success("Widget key regenerated", updated.widget_key ?? undefined);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to regenerate widget key.";
      setError(msg);
      toast.error("Failed to regenerate key", msg);
    } finally {
      setRegenerating(false);
    }
  }

  async function handleCopySnippet() {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopied(true);
      toast.info("Embed snippet copied", "Ready to paste before </body>");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <form
        onSubmit={(e) => void handleSaveSettings(e)}
        className="space-y-4 lg:col-span-7"
      >
        <section className="rounded-lg border border-outline bg-card p-4 space-y-4">
          <div className="flex flex-col gap-3 border-b border-outline pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-active-nav-border bg-active-nav text-primary">
                <Globe className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink">
                    Public Website Widget
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider ${
                      widgetEnabled ? "text-success" : "text-slate-400"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        widgetEnabled ? "bg-success" : "bg-ink-muted"
                      }`}
                      aria-hidden="true"
                    />
                    {widgetEnabled ? "ENABLED" : "DISABLED"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Expose this agent via a floating shadow-DOM chat widget on external websites.
                </p>
              </div>
            </div>

            <ToggleSwitch
              id="agent-widget-enabled-toggle"
              checked={widgetEnabled}
              disabled={toggling || saving}
              label="Enable public website widget"
              onChange={(next) => void handleToggleEnabled(next)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="widget-title-input"
                className="block text-[13px] font-medium text-ink"
              >
                Widget Title
              </label>
              <input
                id="widget-title-input"
                type="text"
                maxLength={100}
                value={widgetTitle}
                onChange={(e) => setWidgetTitle(e.target.value)}
                placeholder="Klaudsense Assistant"
                className="mt-1.5 h-9 w-full rounded-md border border-outline bg-[#0B0E17] px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="widget-subtitle-input"
                className="block text-[13px] font-medium text-ink"
              >
                Subtitle
              </label>
              <input
                id="widget-subtitle-input"
                type="text"
                maxLength={160}
                value={widgetSubtitle}
                onChange={(e) => setWidgetSubtitle(e.target.value)}
                placeholder={DEFAULT_SUBTITLE}
                className="mt-1.5 h-9 w-full rounded-md border border-outline bg-[#0B0E17] px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="widget-accent-input"
                className="block text-[13px] font-medium text-ink"
              >
                Accent Color
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  aria-label="Pick accent color"
                  type="color"
                  value={safeAccent}
                  onChange={(e) => setWidgetAccentColor(e.target.value.toUpperCase())}
                  className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-outline bg-[#0B0E17] p-1"
                />
                <input
                  id="widget-accent-input"
                  type="text"
                  maxLength={20}
                  value={widgetAccentColor}
                  onChange={(e) => setWidgetAccentColor(e.target.value)}
                  placeholder="#216CFD"
                  className="h-9 w-full rounded-md border border-outline bg-[#0B0E17] px-3 font-mono text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="widget-domains-input"
                className="block text-[13px] font-medium text-ink"
              >
                Allowed Domains
              </label>
              <input
                id="widget-domains-input"
                type="text"
                value={widgetAllowedDomains}
                onChange={(e) => setWidgetAllowedDomains(e.target.value)}
                placeholder="klaudsense.co.id,www.klaudsense.co.id"
                className="mt-1.5 h-9 w-full rounded-md border border-outline bg-[#0B0E17] px-3 font-mono text-xs text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Comma-separated hostnames. Blank allows all domains; localhost is always allowed.
              </p>
            </div>
          </div>

          <div>
            <label
              htmlFor="widget-welcome-input"
              className="block text-[13px] font-medium text-ink"
            >
              Welcome Message
            </label>
            <textarea
              id="widget-welcome-input"
              rows={3}
              value={widgetWelcomeMessage}
              onChange={(e) => setWidgetWelcomeMessage(e.target.value)}
              placeholder="Hi! Ask me anything about Klaudsense cloud, AI, or cybersecurity solutions."
              className="mt-1.5 w-full resize-y rounded-md border border-outline bg-[#0B0E17] px-3 py-2 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 border-t border-outline pt-4">
            <span className="font-mono text-[11px] text-slate-400">
              {savedNotice ? "Widget configuration saved." : `KEY · ${widgetKey}`}
            </span>

            <button
              type="submit"
              disabled={saving}
              className="btn-brand inline-flex h-9 items-center gap-2 rounded-md px-4 text-[13px] font-medium disabled:opacity-60"
            >
              {saving && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              )}
              {saving ? "Saving..." : "Save Widget Settings"}
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-outline bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">Embed Snippet</h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                Paste before the closing{" "}
                <code className="font-mono text-slate-300">&lt;/body&gt;</code> tag on your website or Astro layout.
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <Tooltip content="Regenerate widget key" side="top">
                <button
                  type="button"
                  onClick={() => void handleRegenerateKey()}
                  disabled={regenerating}
                  aria-label="Regenerate widget key"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${regenerating ? "animate-spin text-primary" : ""}`}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </button>
              </Tooltip>

              <Tooltip content={copied ? "Copied!" : "Copy embed snippet"} side="top">
                <button
                  type="button"
                  onClick={() => void handleCopySnippet()}
                  aria-label={copied ? "Copied embed snippet" : "Copy embed snippet"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-white"
                >
                  {copied ? (
                    <Check
                      className="h-3.5 w-3.5 text-success"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy
                      className="h-3.5 w-3.5"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </Tooltip>
            </div>
          </div>

          <pre className="overflow-x-auto rounded-md border border-outline bg-[#0B0E17] p-3 font-mono text-xs leading-5 text-slate-200 select-all">
            {embedSnippet}
          </pre>
        </section>
      </form>

      <aside className="lg:col-span-5">
        <section className="rounded-lg border border-outline bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Widget Preview</h3>
            <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
              Shadow DOM
            </span>
          </div>

          <div className="flex flex-col items-end gap-3 rounded-lg border border-outline bg-[#090B11] p-4">
            <div className="w-full overflow-hidden rounded-xl border border-[#23293D] bg-[#0B0E17] shadow-lg">
              <div className="flex items-start justify-between gap-2 border-b border-[#23293D] bg-[#131826] px-3.5 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-success"
                      aria-hidden="true"
                    />
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {previewTitle}
                    </p>
                  </div>
                  <p className="mt-0.5 truncate pl-4 text-[11px] text-slate-400">
                    {previewSubtitle}
                  </p>
                </div>
                <span
                  style={{
                    borderColor: `${safeAccent}70`,
                    backgroundColor: `${safeAccent}22`,
                  }}
                  className="shrink-0 rounded-md border px-2 py-1 text-[10px] font-semibold text-slate-100"
                >
                  Request Discovery
                </span>
              </div>

              <div className="space-y-2.5 p-3.5">
                <div className="max-w-[85%] rounded-lg rounded-bl-sm border border-[#23293D] bg-[#131826] px-3 py-2 text-xs leading-5 text-slate-200">
                  {previewWelcome}
                </div>
                <div className="flex justify-end">
                  <div
                    style={{ backgroundColor: safeAccent }}
                    className="max-w-[78%] rounded-lg rounded-br-sm px-3 py-2 text-xs leading-5 text-white"
                  >
                    Tell me about Kaio for enterprise support.
                  </div>
                </div>
              </div>

              <div className="border-t border-[#23293D] bg-[#131826] px-3 py-2">
                <div className="flex items-center justify-between rounded-md border border-[#23293D] bg-[#0B0E17] px-2.5 py-1.5 text-[11px] text-slate-500">
                  <span>Ask a question...</span>
                  <span
                    style={{ backgroundColor: safeAccent }}
                    className="h-5 w-5 rounded"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            <div
              style={{
                background: `linear-gradient(135deg, ${safeAccent} 0%, #6F34FD 100%)`,
              }}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 text-white shadow-lg"
              aria-hidden="true"
            >
              <MessageSquare className="h-5 w-5" strokeWidth={1.75} />
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
}
