import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Globe,
  Loader2,
  MessageCircle,
  RefreshCw,
  Share2,
  Unplug,
} from "lucide-react";
import { RichSelect } from "../components/RichSelect";
import { Tooltip } from "../components/Tooltip";
import { useAuth } from "../components/auth/AuthProvider";
import { DELETE_ICON_BTN_CLASS } from "../components/ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../components/ui/DeleteConfirmModal";
import { useToast } from "../components/ui/ToastProvider";
import { ToggleSwitch } from "../components/ui/ToggleSwitch";
import { api } from "../lib/api";
import type {
  Agent,
  WhatsAppChannel,
  WhatsAppQrResponse,
} from "../types/kaio";

function formatPhoneNumber(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? `+${trimmed}` : trimmed;
}

function getWhatsAppStatusDisplay(channel: WhatsAppChannel): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  if (channel.status === "WORKING") {
    return channel.is_enabled
      ? { label: "CONNECTED", dotClass: "bg-success", textClass: "text-success" }
      : { label: "PAUSED", dotClass: "bg-amber-400", textClass: "text-amber-300" };
  }
  if (channel.status === "SCAN_QR_CODE") {
    return {
      label: "AWAITING QR SCAN",
      dotClass: "bg-amber-400",
      textClass: "text-amber-300",
    };
  }
  if (channel.status === "STARTING") {
    return {
      label: "STARTING",
      dotClass: "bg-primary",
      textClass: "text-blue-300",
    };
  }
  if (channel.status === "FAILED") {
    return { label: "FAILED", dotClass: "bg-red-400", textClass: "text-red-300" };
  }
  return {
    label: "DISCONNECTED",
    dotClass: "bg-slate-400",
    textClass: "text-slate-400",
  };
}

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

  const [waChannel, setWaChannel] = useState<WhatsAppChannel | null>(null);
  const [waLoading, setWaLoading] = useState(false);
  const [waSavingAgent, setWaSavingAgent] = useState(false);
  const [waSavedNotice, setWaSavedNotice] = useState(false);
  const [waConnecting, setWaConnecting] = useState(false);
  const [waTogglingReply, setWaTogglingReply] = useState(false);
  const [waDisconnecting, setWaDisconnecting] = useState(false);
  const [waConfirmDisconnect, setWaConfirmDisconnect] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);
  const [waQr, setWaQr] = useState<WhatsAppQrResponse | null>(null);
  const [waQrRefreshing, setWaQrRefreshing] = useState(false);

  const waPrevStatusRef = useRef<WhatsAppChannel["status"] | null>(null);

  const loadChannelData = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (showWhatsappChannel) {
      setWaLoading(true);
      setWaError(null);
    }

    try {
      const [agentList, widgetConfig, waData] = await Promise.all([
        api.listAgents(),
        api.getChannelConfig(),
        showWhatsappChannel ? api.getWhatsAppChannel() : Promise.resolve(null),
      ]);
      setAgents(agentList);
      const fallbackId = agentList[0]?.id ?? "";
      const hasAssigned = agentList.some(
        (item) => item.id === widgetConfig.assigned_agent_id
      );
      setAssignedAgentId(hasAssigned ? widgetConfig.assigned_agent_id : fallbackId);
      if (waData) {
        setWaChannel(waData);
        waPrevStatusRef.current = waData.status;
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to load channel settings.";
      setError(msg);
      if (showWhatsappChannel) {
        setWaError(msg);
      }
    } finally {
      setLoading(false);
      setWaLoading(false);
    }
  }, [showWhatsappChannel]);

  useEffect(() => {
    void loadChannelData();
  }, [loadChannelData]);

  const refreshWhatsAppChannel = useCallback(
    async (notifyConnected = false) => {
      try {
        const next = await api.getWhatsAppChannel();
        const prevStatus = waPrevStatusRef.current;
        waPrevStatusRef.current = next.status;
        setWaChannel(next);
        setWaError(null);
        if (next.status !== "SCAN_QR_CODE" && next.status !== "STARTING") {
          setWaQr(null);
        }
        if (notifyConnected && prevStatus !== "WORKING" && next.status === "WORKING") {
          toast.success(
            "WhatsApp connected",
            formatPhoneNumber(next.phone_number) ?? undefined
          );
        }
      } catch (err) {
        setWaError(
          err instanceof Error ? err.message : "Failed to refresh WhatsApp status."
        );
      }
    },
    [toast]
  );

  const pollWhatsAppQr = useCallback(
    async (manual = false) => {
      if (manual) setWaQrRefreshing(true);
      try {
        const qr = await api.getWhatsAppQr();
        setWaQr(qr);
        setWaError(null);
        if (qr.status === "WORKING" || qr.status === "STOPPED" || qr.status === "FAILED") {
          await refreshWhatsAppChannel(qr.status === "WORKING");
          return;
        }
        setWaChannel((prev) =>
          prev && prev.status !== qr.status
            ? { ...prev, status: qr.status, waha_reachable: true }
            : prev
        );
      } catch (err) {
        setWaError(
          err instanceof Error ? err.message : "Failed to fetch WhatsApp QR code."
        );
      } finally {
        if (manual) setWaQrRefreshing(false);
      }
    },
    [refreshWhatsAppChannel]
  );

  const waStatus = waChannel?.status ?? null;
  const shouldPollQr =
    showWhatsappChannel &&
    (waStatus === "STARTING" || waStatus === "SCAN_QR_CODE") &&
    Boolean(waChannel?.waha_reachable);

  useEffect(() => {
    if (!shouldPollQr) return;
    void pollWhatsAppQr(false);
    const intervalId = window.setInterval(() => {
      void pollWhatsAppQr(false);
    }, 3000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [shouldPollQr, pollWhatsAppQr]);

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

  async function handleWaAgentChange(nextAgentId: string) {
    if (!waChannel) return;
    setWaSavingAgent(true);
    setWaSavedNotice(false);
    setWaError(null);
    try {
      const updated = await api.updateWhatsAppChannel({ agent_id: nextAgentId });
      setWaChannel(updated);
      setWaSavedNotice(true);
      toast.success("WhatsApp agent updated");
      window.setTimeout(() => setWaSavedNotice(false), 2000);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to assign WhatsApp agent.";
      setWaError(msg);
      toast.error("Failed to update WhatsApp", msg);
    } finally {
      setWaSavingAgent(false);
    }
  }

  async function handleWaConnect() {
    if (!waChannel?.agent_id || waConnecting) return;
    setWaConnecting(true);
    setWaError(null);
    setWaQr(null);
    try {
      const updated = await api.connectWhatsAppChannel(waChannel.agent_id);
      waPrevStatusRef.current = updated.status;
      setWaChannel(updated);
      if (updated.status === "WORKING") {
        toast.success(
          "WhatsApp connected",
          formatPhoneNumber(updated.phone_number) ?? undefined
        );
      } else {
        toast.info("Starting WhatsApp session", "Scan the QR code to link your device.");
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to connect WhatsApp.";
      setWaError(msg);
      toast.error("Connection failed", msg);
      await refreshWhatsAppChannel(false);
    } finally {
      setWaConnecting(false);
    }
  }

  async function handleWaToggleAutoReply(nextEnabled: boolean) {
    if (!waChannel || waTogglingReply) return;
    setWaTogglingReply(true);
    setWaError(null);
    try {
      const updated = await api.updateWhatsAppChannel({ is_enabled: nextEnabled });
      setWaChannel(updated);
      toast.success(
        nextEnabled ? "Auto-reply resumed" : "Auto-reply paused",
        nextEnabled
          ? "Inbound WhatsApp messages will be answered by the assigned agent."
          : "WhatsApp stays connected without sending automatic replies."
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update auto-reply setting.";
      setWaError(msg);
      toast.error("Update failed", msg);
    } finally {
      setWaTogglingReply(false);
    }
  }

  async function handleWaDisconnect() {
    if (waDisconnecting) return;
    setWaDisconnecting(true);
    setWaError(null);
    try {
      const updated = await api.disconnectWhatsAppChannel();
      waPrevStatusRef.current = updated.status;
      setWaChannel(updated);
      setWaQr(null);
      setWaConfirmDisconnect(false);
      toast.success("WhatsApp disconnected");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to disconnect WhatsApp.";
      setWaError(msg);
      toast.error("Disconnect failed", msg);
    } finally {
      setWaDisconnecting(false);
    }
  }

  const waStatusDisplay = waChannel ? getWhatsAppStatusDisplay(waChannel) : null;
  const waFormattedPhone = formatPhoneNumber(waChannel?.phone_number ?? null);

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

        {showWhatsappChannel &&
          (waLoading || !waChannel ? (
            <div className="h-56 animate-pulse rounded-lg border border-outline bg-card" />
          ) : (
            <section className="rounded-lg border border-outline bg-card">
              <div className="flex flex-col gap-3 border-b border-outline px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-active-nav-border bg-active-nav text-emerald-400">
                    <MessageCircle
                      className="h-4 w-4"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-ink">WhatsApp</h2>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Connect a WhatsApp number via WAHA to answer inbound text messages with an AI agent.
                    </p>
                  </div>
                </div>

                {waStatusDisplay && (
                  <div className="flex flex-wrap items-center gap-2 self-start font-mono text-[11px] font-medium uppercase tracking-wider sm:self-auto">
                    <span
                      className={`inline-flex items-center gap-1.5 ${waStatusDisplay.textClass}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${waStatusDisplay.dotClass}`}
                        aria-hidden="true"
                      />
                      {waStatusDisplay.label}
                    </span>
                    {!waChannel.waha_reachable && (
                      <>
                        <span className="text-ink-muted" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-amber-300">WAHA OFFLINE</span>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-4 p-4">
                {!waChannel.waha_reachable && (
                  <div
                    role="status"
                    className="flex flex-col gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-200 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>
                        WAHA service is offline. Start the local container or check server connectivity.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshWhatsAppChannel(false)}
                      className="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-outline bg-surface px-2.5 text-xs font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
                    >
                      <RefreshCw className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                )}

                {waError && (
                  <div
                    role="alert"
                    className="rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
                  >
                    {waError}
                  </div>
                )}

                <div className="max-w-md">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="whatsapp-assigned-agent"
                      className="block text-[13px] font-medium text-ink"
                    >
                      Assigned Agent
                    </label>
                    {waSavedNotice && (
                      <span className="font-mono text-[11px] text-success">
                        Saved
                      </span>
                    )}
                  </div>
                  <RichSelect
                    id="whatsapp-assigned-agent"
                    ariaLabel="WhatsApp assigned agent"
                    value={waChannel.agent_id ?? ""}
                    disabled={waSavingAgent || agents.length === 0}
                    onChange={(next) => void handleWaAgentChange(next)}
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

                {(waChannel.status === "STOPPED" || waChannel.status === "FAILED") && (
                  <div className="space-y-3 border-t border-outline pt-4">
                    {waChannel.last_error && (
                      <div
                        role="alert"
                        className="rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 font-mono text-xs text-red-300"
                      >
                        {waChannel.last_error}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={
                          !waChannel.agent_id ||
                          waConnecting ||
                          !waChannel.waha_reachable
                        }
                        onClick={() => void handleWaConnect()}
                        className="btn-brand inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-xs font-medium disabled:opacity-50"
                      >
                        {waConnecting ? (
                          <>
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                            Connecting...
                          </>
                        ) : (
                          "Connect WhatsApp"
                        )}
                      </button>

                      {!waChannel.agent_id && (
                        <span className="text-xs text-ink-muted">
                          Select an agent before connecting.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {(waChannel.status === "STARTING" ||
                  waChannel.status === "SCAN_QR_CODE") && (
                  <div className="border-t border-outline pt-4">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                      <div className="flex h-52 w-52 shrink-0 items-center justify-center rounded-md border border-outline bg-white p-3">
                        {waQr?.status === "SCAN_QR_CODE" &&
                        waQr.mimetype &&
                        waQr.data ? (
                          <img
                            src={`data:${waQr.mimetype};base64,${waQr.data}`}
                            alt="WhatsApp QR code"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-sm bg-surface px-4 text-center text-ink-muted">
                            <Loader2
                              className="h-5 w-5 animate-spin text-primary"
                              aria-hidden="true"
                            />
                            <span className="font-mono text-[11px]">
                              Generating QR code...
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-4">
                        <div>
                          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                            LINK DEVICE
                          </p>
                          <ol className="mt-2 space-y-1.5 text-[13px] leading-5 text-slate-200">
                            <li>1. Open WhatsApp on your phone</li>
                            <li>2. Go to Linked Devices -&gt; Link a Device</li>
                            <li>3. Scan this code</li>
                          </ol>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Tooltip content="Refresh QR code" side="top">
                            <button
                              type="button"
                              disabled={waQrRefreshing || !waChannel.waha_reachable}
                              onClick={() => void pollWhatsAppQr(true)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline bg-surface px-3 text-xs font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 text-ink-muted ${
                                  waQrRefreshing ? "animate-spin" : ""
                                }`}
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              Refresh
                            </button>
                          </Tooltip>

                          <button
                            type="button"
                            disabled={waDisconnecting}
                            onClick={() => void handleWaDisconnect()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink disabled:opacity-50"
                          >
                            {waDisconnecting ? "Cancelling..." : "Cancel"}
                          </button>
                        </div>

                        <p className="font-mono text-[11px] text-ink-muted">
                          session: {waChannel.session_name} · polling every 3s
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {waChannel.status === "WORKING" && (
                  <div className="space-y-4 border-t border-outline pt-4">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-300 tabular-nums">
                      {waFormattedPhone && <span>{waFormattedPhone}</span>}
                      {waFormattedPhone && waChannel.push_name && (
                        <span className="text-ink-muted" aria-hidden="true">
                          ·
                        </span>
                      )}
                      {waChannel.push_name && <span>{waChannel.push_name}</span>}
                      {(waFormattedPhone || waChannel.push_name) && (
                        <span className="text-ink-muted" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <span className="text-ink-muted">
                        session: {waChannel.session_name}
                      </span>
                    </div>

                    <div className="flex flex-col gap-3 rounded-md border border-outline bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-[13px] font-medium text-ink">
                          Auto-reply
                        </p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Pause automatic AI replies while keeping WhatsApp linked.
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                          {waChannel.is_enabled ? "ON" : "PAUSED"}
                        </span>
                        <ToggleSwitch
                          id="whatsapp-auto-reply-toggle"
                          checked={waChannel.is_enabled}
                          disabled={waTogglingReply}
                          label="Toggle WhatsApp auto-reply"
                          onChange={(next) => void handleWaToggleAutoReply(next)}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        disabled={waDisconnecting}
                        onClick={() => setWaConfirmDisconnect(true)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${DELETE_ICON_BTN_CLASS}`}
                      >
                        <Unplug
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        Disconnect
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          ))}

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
              <h2 className="text-sm font-semibold text-ink">Instagram DM</h2>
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

      <DeleteConfirmModal
        open={waConfirmDisconnect}
        title="Disconnect WhatsApp"
        targetName={
          waFormattedPhone
            ? `WhatsApp (${waFormattedPhone})`
            : `WhatsApp session ${waChannel?.session_name ?? "default"}`
        }
        description="The WhatsApp session will be logged out and auto-replies will stop."
        confirmLabel="Disconnect"
        busyLabel="Disconnecting..."
        isDeleting={waDisconnecting}
        onCancel={() => {
          if (!waDisconnecting) setWaConfirmDisconnect(false);
        }}
        onConfirm={() => void handleWaDisconnect()}
      />
    </div>
  );
}
