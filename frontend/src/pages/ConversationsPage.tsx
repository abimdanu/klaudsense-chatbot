import { useCallback, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { MarkdownMessage } from "../components/ui/MarkdownMessage";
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

type ChannelFilter = "all" | "web_widget" | "sandbox";

const FILTER_OPTIONS: SegmentedOption<ChannelFilter>[] = [
  { value: "all", label: "All" },
  { value: "web_widget", label: "Web Widget" },
  { value: "sandbox", label: "Sandbox" },
];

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

export function ConversationsPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ChannelFilter>("all");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const filteredConversations = useMemo(() => {
    if (filter === "all") return conversations;
    return conversations.filter((conv) => conv.channel === filter);
  }, [conversations, filter]);

  const selectedConversation = useMemo(
    () =>
      filteredConversations.find((conv) => conv.id === selectedId) ?? null,
    [filteredConversations, selectedId]
  );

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
              setFilter(next);
              const firstMatch =
                next === "all"
                  ? conversations[0]
                  : conversations.find((c) => c.channel === next);
              setSelectedId(firstMatch?.id ?? null);
            }}
          />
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
                  ? "Widget and sandbox sessions will appear here."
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
                  onClick={() => setSelectedId(conv.id)}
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

                  <p className="mt-2 truncate font-mono text-[11px] font-medium text-ink">
                    {conv.session_id}
                  </p>
                  <p className="mt-0.5 truncate text-xs font-medium text-ink-muted">
                    {conv.agent_name}
                  </p>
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
                    {selectedConversation.session_id}
                  </span>
                  <ChannelBadge channel={selectedConversation.channel} />
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Agent:{" "}
                  <span className="font-medium text-ink">
                    {selectedConversation.agent_name}
                  </span>
                </p>
              </div>

              <Tooltip content="Close transcript" side="left">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="Close transcript"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </Tooltip>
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
                        className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-lg border px-4 py-3 text-[13px] leading-5 text-ink ${
                            isUser
                              ? "border-active-nav-border bg-bubble-user"
                              : "border-outline bg-card"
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
    </div>
  );
}
