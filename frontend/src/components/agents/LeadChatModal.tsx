import { useEffect, useState } from "react";
import { ArrowUpRight, MessageSquare, X } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import type { Message, WidgetLead } from "../../types/kaio";
import {
  formatDateTime,
  formatLocalTime,
  formatModelId,
  formatSourcesUsed,
} from "../../utils/format";
import { Tooltip } from "../Tooltip";
import { EmptyState } from "../ui/EmptyState";
import { MarkdownMessage } from "../ui/MarkdownMessage";

interface LeadChatModalProps {
  lead: WidgetLead | null;
  onClose: () => void;
}

const TRANSITION_MS = 220;

export function LeadChatModal({ lead, onClose }: LeadChatModalProps) {
  const [renderedLead, setRenderedLead] = useState<WidgetLead | null>(lead);
  const [isVisible, setIsVisible] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingConversation, setMissingConversation] = useState(false);

  useEffect(() => {
    if (lead) {
      setRenderedLead(lead);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setIsVisible(false);
    const timer = window.setTimeout(() => {
      setRenderedLead(null);
      setMessages([]);
      setError(null);
      setMissingConversation(false);
    }, TRANSITION_MS);
    return () => window.clearTimeout(timer);
  }, [lead]);

  useEffect(() => {
    if (!lead) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lead, onClose]);

  useEffect(() => {
    let active = true;

    async function loadTranscript() {
      if (!lead) return;
      if (!lead.session_id) {
        setMessages([]);
        setError(null);
        setMissingConversation(true);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      setMissingConversation(false);
      setMessages([]);

      try {
        const conversations = await api.getConversations();
        const match =
          conversations.find(
            (conv) =>
              conv.session_id === lead.session_id &&
              conv.agent_id === lead.agent_id
          ) ??
          conversations.find((conv) => conv.session_id === lead.session_id);

        if (!active) return;
        if (!match) {
          setMissingConversation(true);
          return;
        }

        const list = await api.getConversationMessages(match.id);
        if (!active) return;
        setMessages(list);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load conversation transcript."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadTranscript();
    return () => {
      active = false;
    };
  }, [lead]);

  if (!renderedLead) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-chat-modal-title"
    >
      <div
        className={`fixed inset-0 bg-black/60 transition-opacity duration-200 ease-out motion-reduce:transition-none ${isVisible ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className={`relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#23293D] bg-[#0B0E17] shadow-2xl transition-transform duration-200 ease-out motion-reduce:transition-none ${isVisible ? "translate-x-0" : "translate-x-full"
          }`}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#23293D] bg-[#11141E] px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2
                id="lead-chat-modal-title"
                className="truncate text-base font-semibold tracking-[-0.015em] text-ink"
              >
                {renderedLead.name}
              </h2>
              {renderedLead.company && (
                <>
                  <span className="text-[#4B5565]" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate text-xs text-slate-300">
                    {renderedLead.company}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
              <span className="text-slate-200 select-all">
                {renderedLead.contact_info}
              </span>
              {renderedLead.session_id && (
                <>
                  <span className="text-[#4B5565]" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate select-all">
                    {renderedLead.session_id}
                  </span>
                </>
              )}
            </div>
          </div>

          <Tooltip content="Close transcript" side="left">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close transcript"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#23293D] bg-[#0B0E17] text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Tooltip>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-500/30 bg-[#11141E] px-4 py-3 text-[13px] text-red-300"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[0, 1, 2].map((slot) => (
                <div
                  key={slot}
                  className="h-20 max-w-lg animate-pulse rounded-lg border border-[#23293D] bg-[#11141E]"
                />
              ))}
            </div>
          ) : missingConversation || messages.length === 0 ? (
            <EmptyState
              illustration={
                <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#23293D] bg-[#11141E] text-ink-muted">
                  <MessageSquare
                    className="h-5 w-5"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </span>
              }
              title="No chat transcript recorded"
              description="No chat messages were recorded for this lead session (the visitor may have submitted the discovery form before sending a message)."
            />
          ) : (
            <div className="space-y-4">
              {messages.map((message) => {
                const isUser = message.role === "user";
                return (
                  <div
                    key={message.id}
                    className={`flex ${isUser ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg border px-4 py-3 text-[13px] leading-5 text-ink ${isUser
                        ? "border-[#23293D] bg-[#11141E]"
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
                        <div className="mt-3 space-y-1 border-t border-[#23293D] pt-2.5 font-mono text-[11px] leading-4 text-ink-muted tabular-nums">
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

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[#23293D] bg-[#11141E] px-5 py-3.5">
          {renderedLead.session_id ? (
            <Link
              to={`/conversations?session=${encodeURIComponent(renderedLead.session_id)}`}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-ink"
            >
              Open in Conversations
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-md border border-[#23293D] bg-[#171B28] px-3 text-xs font-medium text-ink transition-colors hover:border-[#2E3650]"
          >
            Close
          </button>
        </footer>
      </aside>
    </div>
  );
}
