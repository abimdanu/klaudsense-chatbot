import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Globe, MessageCircle, Share2 } from "lucide-react";
import { RichSelect } from "../components/RichSelect";
import { Tooltip } from "../components/Tooltip";
import { useAuth } from "../components/auth/AuthProvider";
import { useToast } from "../components/ui/ToastProvider";
import { api } from "../lib/api";
import type { Agent } from "../types/kaio";

export function ChannelsPage() {
  const { hasEntitlement } = useAuth();
  const toast = useToast();
  const showWebChannel = hasEntitlement("channels_web");
  const showWhatsappChannel = hasEntitlement("channels_whatsapp");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [assignedAgentId, setAssignedAgentId] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingAgent, setSavingAgent] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadChannelData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [agentList, widgetConfig] = await Promise.all([
        api.listAgents(),
        api.getChannelConfig(),
      ]);
      setAgents(agentList);
      const fallbackId = agentList[0]?.id ?? "";
      const hasAssigned = agentList.some(
        (item) => item.id === widgetConfig.assigned_agent_id
      );
      setAssignedAgentId(hasAssigned ? widgetConfig.assigned_agent_id : fallbackId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load channel settings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChannelData();
  }, [loadChannelData]);

  const embedSnippet = `<script\n  src="https://cdn.klaudsense.com/kaio-widget.js"\n  data-agent-id="${assignedAgentId || "ag_klaudsense_sales"}"\n  data-api-base="https://api.klaudsense.com"\n  defer\n></script>`;

  async function handleAgentChange(nextAgentId: string) {
    setAssignedAgentId(nextAgentId);
    setSavingAgent(true);
    setSavedNotice(false);
    setError(null);
    try {
      await api.updateChannelConfig({ assigned_agent_id: nextAgentId });
      setSavedNotice(true);
      toast.success("Channel agent updated");
      window.setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save widget agent.";
      setError(msg);
      toast.error("Failed to update channel", msg);
    } finally {
      setSavingAgent(false);
    }
  }

  async function handleCopySnippet() {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-[1440px] space-y-4">
        <div>
          <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
            PLATFORM
          </p>
          <h1 className="mt-1 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
            Channels
          </h1>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-card px-4 py-3 text-[13px] text-red-300"
          >
            {error}
          </div>
        )}

        {showWebChannel &&
          (loading ? (
            <div className="h-72 animate-pulse rounded-lg border border-outline bg-card" />
          ) : (
            <section className="rounded-lg border border-outline bg-card">
            <div className="flex flex-col gap-3 border-b border-outline px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-active-nav-border bg-active-nav text-primary">
                  <Globe className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Website Widget
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Floating chat widget embedded on Klaudsense web properties and logged into Conversations.
                  </p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 self-start font-mono text-[11px] font-medium uppercase tracking-wider text-success sm:self-auto">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                ACTIVE
              </span>
            </div>

            <div className="space-y-4 p-4">
              <div className="max-w-md">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="channel-assigned-agent"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Assigned Agent
                  </label>
                  {savedNotice && (
                    <span className="font-mono text-[11px] text-success">
                      Saved
                    </span>
                  )}
                </div>
                <RichSelect
                  id="channel-assigned-agent"
                  ariaLabel="Assigned Agent"
                  value={assignedAgentId}
                  disabled={savingAgent || agents.length === 0}
                  onChange={(next) => void handleAgentChange(next)}
                  options={agents.map((agent) => ({
                    value: agent.id,
                    label: agent.name,
                    sublabel: `${agent.default_model_id} · ${agent.temperature_preset}`,
                  }))}
                  placeholder={
                    agents.length === 0 ? "No agents available" : "Select agent..."
                  }
                  className="mt-1.5"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                    EMBED SNIPPET
                  </span>
                  <Tooltip
                    content={copied ? "Copied to clipboard" : "Copy embed snippet"}
                    side="top"
                  >
                    <button
                      type="button"
                      onClick={() => void handleCopySnippet()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline bg-surface px-3 text-xs font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
                    >
                      {copied ? (
                        <>
                          <Check
                            className="h-3.5 w-3.5 text-success"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy
                            className="h-3.5 w-3.5 text-ink-muted"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          Copy snippet
                        </>
                      )}
                    </button>
                  </Tooltip>
                </div>

                <pre className="mt-2 overflow-x-auto rounded-md border border-outline bg-surface p-4 font-mono text-xs leading-5 text-ink">
                  <code>{embedSnippet}</code>
                </pre>
              </div>
            </div>
          </section>
          ))}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {showWhatsappChannel && (
            <section className="flex items-start justify-between gap-4 rounded-lg border border-outline bg-card/70 p-5">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
                  <MessageCircle
                    className="h-4 w-4"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    WhatsApp Business
                  </h2>
                  <p className="mt-0.5 text-xs leading-4.5 text-ink-muted">
                    Official WhatsApp Cloud API webhook routing and template replies.
                  </p>
                </div>
              </div>

              <span className="shrink-0 font-mono text-[11px] font-medium uppercase tracking-wider text-slate-400">
                PHASE 2
              </span>
            </section>
          )}

          <section className="flex items-start justify-between gap-4 rounded-lg border border-outline bg-card/70 p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
                <Share2
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Instagram DM
                </h2>
                <p className="mt-0.5 text-xs leading-4.5 text-ink-muted">
                  Automated direct-message triage and product advisor handoff.
                </p>
              </div>
            </div>

            <span className="shrink-0 font-mono text-[11px] font-medium uppercase tracking-wider text-slate-400">
              PHASE 2
            </span>
          </section>
        </div>
      </div>
    </div>
  );
}
