import { useCallback, useEffect, useMemo, useState } from "react";
import { Info, Trash2, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { DELETE_ICON_BTN_CLASS } from "../components/ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../components/ui/DeleteConfirmModal";
import { EmptyState } from "../components/ui/EmptyState";
import { MarkdownMessage } from "../components/ui/MarkdownMessage";
import { useToast } from "../components/ui/ToastProvider";
import { SegmentedControl, type SegmentedOption } from "../components/ui/SegmentedControl";
import { Tooltip } from "../components/Tooltip";
import { api } from "../lib/api";
import type { Conversation, Message } from "../types/kaio";
import {
  formatDateTime,
  formatLocalTime,
  formatModelId,
  formatSourcesUsed,
} from "../utils/format";

type ChannelFilter = "all" | "web_widget" | "whatsapp" | "sandbox";

const FILTER_OPTIONS: SegmentedOption<ChannelFilter>[] = [
  { value: "all", label: "All" },
  { value: "web_widget", label: "Web Widget" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "sandbox", label: "Sandbox" },
];

function formatSessionDisplay(conv: Conversation): string {
  if (conv.channel === "whatsapp" && conv.session_id.startsWith("wa:")) {
    const raw = conv.session_id.slice(3).split("@", 1)[0].split(":", 1)[0];
    if (/^\d+$/.test(raw)) {
      return `+${raw}`;
    }
    return raw || conv.session_id;
  }
  return conv.session_id;
}

function TranscriptEmptyGraphic() {
  return (
    <svg
      width="72"
      height="48"
      viewBox="0 0 72 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="8"
        y="10"
        width="34"
        height="14"
        rx="4"
        stroke="#2A3142"
        strokeWidth="1.5"
      />
      <line x1="14" y1="17" x2="34" y2="17" stroke="#2A3142" strokeWidth="1.5" />
      <rect
        x="30"
        y="26"
        width="34"
        height="14"
        rx="4"
        stroke="#216CFD"
        strokeWidth="1.5"
      />
      <line x1="36" y1="33" x2="56" y2="33" stroke="#216CFD" strokeWidth="1.5" />
    </svg>
  );
}

function ChannelBadge({ channel }: { channel: Conversation["channel"] }) {
  if (channel === "whatsapp") {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
        WHATSAPP
      </span>
    );
  }
  const isSandbox = channel === "sandbox";
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider ${
        isSandbox ? "text-[#C4B5FD]" : "text-slate-300"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isSandbox ? "bg-secondary" : "bg-primary"
        }`}
        aria-hidden="true"
      />
      {isSandbox ? "SANDBOX" : "WEB WIDGET"}
    </span>
  );
}

function LeadBadge({ leadName }: { leadName: string }) {
  return (
    <span className="inline-flex max-w-[180px] items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-emerald-300">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" aria-hidden="true" />
      <span className="truncate">LEAD · {leadName}</span>
    </span>
  );
}

export function ConversationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const sessionParam = searchParams.get("session")?.trim() || null;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ChannelFilter>("all");
  const [hideShort, setHideShort] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionMissingNotice, setSessionMissingNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const clearSessionParam = useCallback(() => {
    setSearchParams(
      (prev) => {
        if (!prev.has("session")) return prev;
        const next = new URLSearchParams(prev);
        next.delete("session");
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const list = await api.getConversations();
      setConversations(list);
      setSelectedId((prev) => prev ?? list[0]?.id ?? null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load conversations."
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (loadingList || !sessionParam) return;
    const match = conversations.find((conv) => conv.session_id === sessionParam);
    if (match) {
      setFilter((prev) =>
        prev === "all" || prev === match.channel ? prev : "all"
      );
      setSelectedId(match.id);
      setSessionMissingNotice(null);
    } else {
      setSessionMissingNotice(
        `No chat transcript was found for session "${sessionParam}".`
      );
    }
  }, [loadingList, sessionParam, conversations]);

  const filteredConversations = useMemo(() => {
    return conversations.filter((conv) => {
      if (filter !== "all" && conv.channel !== filter) return false;
      if (
        hideShort &&
        conv.message_count <= 2 &&
        conv.session_id !== sessionParam
      ) {
        return false;
      }
      return true;
    });
  }, [conversations, filter, hideShort, sessionParam]);

  const hiddenShortCount = useMemo(() => {
    return conversations.filter((conv) => {
      if (filter !== "all" && conv.channel !== filter) return false;
      return conv.message_count <= 2 && conv.session_id !== sessionParam;
    }).length;
  }, [conversations, filter, sessionParam]);

  const selectedConversation = useMemo(
    () =>
      filteredConversations.find((conv) => conv.id === selectedId) ?? null,
    [filteredConversations, selectedId]
  );

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    setError(null);

    try {
      await api.deleteConversation(target.id);
      const currentIdx = filteredConversations.findIndex((c) => c.id === target.id);
      const remainingVisible = filteredConversations.filter((c) => c.id !== target.id);
      const nextSelected =
        remainingVisible.length > 0
          ? remainingVisible[Math.min(Math.max(currentIdx, 0), remainingVisible.length - 1)]
          : null;

      setConversations((prev) => prev.filter((c) => c.id !== target.id));
      if (selectedId === target.id) {
        setMessages([]);
        setSelectedId(nextSelected?.id ?? null);
      }
      if (sessionParam === target.session_id) {
        clearSessionParam();
      }
      setDeleteTarget(null);
      toast.success("Session deleted", target.session_id);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to delete conversation.";
      setError(msg);
      setDeleteTarget(null);
      toast.error("Failed to delete session", msg);
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function loadMessages() {
      if (!selectedConversation) {
        setMessages([]);
        return;
      }
      setLoadingMessages(true);
      try {
        const list = await api.getConversationMessages(selectedConversation.id);
        if (active) {
          setMessages(list);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load transcript."
          );
        }
      } finally {
        if (active) {
          setLoadingMessages(false);
        }
      }
    }
    void loadMessages();
    return () => {
      active = false;
    };
  }, [selectedConversation]);

  return (
    <div className="flex h-[calc(100vh-48px)] w-full flex-col overflow-hidden md:flex-row">
      <section
        aria-label="Conversation sessions"
        className="flex max-h-[42vh] w-full shrink-0 flex-col border-b border-outline bg-sidebar md:h-full md:max-h-none md:w-85 md:border-r md:border-b-0"
      >
        <div className="shrink-0 space-y-3 border-b border-outline px-4 py-3.5">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
                INBOX
              </p>
              <h1 className="mt-0.5 text-lg font-semibold tracking-[-0.015em] text-ink">
                Conversations
              </h1>
            </div>
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {filteredConversations.length} SESSIONS
            </span>
          </div>

          <SegmentedControl
            ariaLabel="Filter conversations by channel"
            value={filter}
            options={FILTER_OPTIONS}
            onChange={(next) => {
              clearSessionParam();
              setFilter(next);
              const firstMatch = conversations.find(
                (c) =>
                  (next === "all" || c.channel === next) &&
                  (!hideShort || c.message_count > 2)
              );
              setSelectedId(firstMatch?.id ?? null);
            }}
          />

          <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-ink-muted transition-colors hover:text-ink">
            <span className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={hideShort}
                onChange={(e) => {
                  const nextHide = e.target.checked;
                  setHideShort(nextHide);
                  const nextList = conversations.filter((c) => {
                    if (filter !== "all" && c.channel !== filter) return false;
                    if (nextHide && c.message_count <= 2 && c.session_id !== sessionParam) {
                      return false;
                    }
                    return true;
                  });
                  if (!nextList.some((c) => c.id === selectedId)) {
                    setSelectedId(nextList[0]?.id ?? null);
                  }
                }}
                className="h-3.5 w-3.5 rounded border-outline bg-card accent-[#216CFD]"
              />
              <span>Hide 1-turn chats</span>
            </span>
            {hiddenShortCount > 0 && (
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                {hiddenShortCount}
              </span>
            )}
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-outline">
          {loadingList && (
            <div className="space-y-2 p-4" aria-busy="true">
              {[0, 1, 2].map((slot) => (
                <div
                  key={slot}
                  className="h-20 animate-pulse rounded-md border border-outline bg-card"
                />
              ))}
            </div>
          )}

          {!loadingList && filteredConversations.length === 0 && (
            <div className="px-4 py-10 text-center">
              <p className="text-[13px] font-medium text-ink">
                No sessions found
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {filter === "all"
                  ? "Web widget, WhatsApp, and sandbox sessions will appear here."
                  : "No sessions match the selected channel filter."}
              </p>
            </div>
          )}

          {!loadingList &&
            filteredConversations.map((conv) => {
              const active = conv.id === selectedConversation?.id;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    clearSessionParam();
                    setSessionMissingNotice(null);
                    setSelectedId(conv.id);
                  }}
                  className={`block w-full px-4 py-3.5 text-left transition-colors duration-100 ${
                    active ? "bg-active-nav" : "hover:bg-elevated"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <ChannelBadge channel={conv.channel} />
                    <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                      {formatDateTime(conv.updated_at)}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate font-mono text-[11px] font-medium text-ink">
                      {formatSessionDisplay(conv)}
                    </p>
                    {conv.lead_name && <LeadBadge leadName={conv.lead_name} />}
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-xs font-medium text-ink-muted">
                      {conv.agent_name}
                    </p>
                    <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                      {conv.message_count} {conv.message_count === 1 ? "msg" : "msgs"}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-4.5 text-ink-muted">
                    {conv.last_message_preview}
                  </p>
                </button>
              );
            })}
        </div>
      </section>

      <section
        aria-label="Conversation transcript"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface"
      >
        {error && (
          <div
            role="alert"
            className="m-4 rounded-lg border border-red-500/30 bg-card px-4 py-3 text-[13px] text-red-300"
          >
            {error}
          </div>
        )}

        {sessionMissingNotice && (
          <div
            role="status"
            className="mx-4 mt-4 flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-card px-4 py-2.5 text-[13px] text-slate-200"
          >
            <div className="flex items-center gap-2">
              <Info
                className="h-4 w-4 shrink-0 text-primary"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{sessionMissingNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSessionMissingNotice(null);
                clearSessionParam();
              }}
              aria-label="Dismiss notice"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-elevated hover:text-ink"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        )}

        {!selectedConversation ? (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState
              illustration={<TranscriptEmptyGraphic />}
              title="No conversation selected"
              description="Choose a session from the left list to inspect user messages, grounded replies, cited sources, and latency."
            />
          </div>
        ) : (
          <>
            <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-outline bg-surface px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-[13px] font-semibold text-ink">
                    {formatSessionDisplay(selectedConversation)}
                  </span>
                  <ChannelBadge channel={selectedConversation.channel} />
                  {selectedConversation.lead_name && (
                    <LeadBadge leadName={selectedConversation.lead_name} />
                  )}
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Agent:{" "}
                  <span className="font-medium text-ink">
                    {selectedConversation.agent_name}
                  </span>
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <Tooltip content="Delete session" side="bottom">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(selectedConversation)}
                    disabled={deleting}
                    aria-label="Delete session"
                    className={`flex h-8 w-8 items-center justify-center rounded-md border ${DELETE_ICON_BTN_CLASS}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </Tooltip>

                <Tooltip content="Close transcript" side="left">
                  <button
                    type="button"
                    onClick={() => {
                      clearSessionParam();
                      setSelectedId(null);
                    }}
                    aria-label="Close transcript"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </Tooltip>
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              {loadingMessages ? (
                <div className="space-y-3" aria-busy="true">
                  {[0, 1].map((slot) => (
                    <div
                      key={slot}
                      className="h-20 max-w-xl animate-pulse rounded-lg border border-outline bg-card"
                    />
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <EmptyState
                  illustration={<TranscriptEmptyGraphic />}
                  title="No messages in session"
                  description="This session has not recorded any turns yet."
                />
              ) : (
                <div className="mx-auto w-full max-w-4xl space-y-4">
                  {messages.map((message) => {
                    const isUser = message.role === "user";
                    return (
                      <div
                        key={message.id}
                        className={`flex ${isUser ? "justify-start" : "justify-end"}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-lg border px-4 py-3 text-[13px] leading-5 text-ink ${
                            isUser
                              ? "border-outline bg-card"
                              : "border-active-nav-border bg-bubble-user"
                          }`}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                            <span>{isUser ? "VISITOR" : "ASSISTANT"}</span>
                            <Tooltip content={formatDateTime(message.created_at)} side="top">
                              <time
                                dateTime={message.created_at}
                                className="whitespace-nowrap tabular-nums"
                              >
                                {formatLocalTime(message.created_at)}
                              </time>
                            </Tooltip>
                          </div>

                          {isUser ? (
                            <p className="whitespace-pre-wrap break-words">
                              {message.content}
                            </p>
                          ) : (
                            <MarkdownMessage content={message.content} />
                          )}

                          {!isUser && (
                            <div className="mt-3 space-y-1 border-t border-outline pt-2.5 font-mono text-[11px] leading-4 text-ink-muted tabular-nums">
                              <p>
                                <span>Sources used: </span>
                                <span className="text-ink">
                                  {formatSourcesUsed(message.sources_used)}
                                </span>
                              </p>
                              <div className="flex items-center justify-between gap-3">
                                {message.model_used && (
                                  <span className="min-w-0 truncate font-mono text-[11px] text-slate-400">
                                    {formatModelId(message.model_used)}
                                  </span>
                                )}
                                {message.latency_ms !== undefined && (
                                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                                    {message.latency_ms} ms
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </section>
      <DeleteConfirmModal
        open={deleteTarget !== null}
        title="Delete session"
        targetName={deleteTarget?.session_id ?? ""}
        description="All messages in this session will be permanently deleted. Any captured leads remain untouched."
        confirmLabel="Delete session"
        isDeleting={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
