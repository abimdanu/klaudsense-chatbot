import { useEffect, useRef, useState } from "react";
import { RotateCcw, Send, X } from "lucide-react";
import { api } from "../../lib/api";
import type { Agent, SourceCitation } from "../../types/kaio";
import {
  formatDateTime,
  formatLocalTime,
  formatModelId,
  formatSourcesUsed,
} from "../../utils/format";
import { MarkdownMessage } from "../ui/MarkdownMessage";
import { Tooltip } from "../Tooltip";

interface SandboxMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  sourcesUsed?: (SourceCitation | string)[];
  modelUsed?: string;
  latencyMs?: number;
}

interface TestChatDrawerProps {
  open: boolean;
  agent: Agent;
  hasUnsavedChanges: boolean;
  onClose: () => void;
}

function createSessionId(): string {
  return `sandbox_${Date.now().toString(36)}`;
}

export function TestChatDrawer({
  open,
  agent,
  hasUnsavedChanges,
  onClose,
}: TestChatDrawerProps) {
  const [sessionId, setSessionId] = useState<string>(() => createSessionId());
  const [messages, setMessages] = useState<SandboxMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setSessionId(createSessionId());
    setError(null);
  }, [agent.id]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  if (!open) return null;

  function handleReset() {
    setMessages([]);
    setSessionId(createSessionId());
    setError(null);
  }

  async function handleSend(event?: React.FormEvent) {
    event?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg: SandboxMessage = {
      id: `u_${Date.now().toString(36)}`,
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);
    setError(null);

    try {
      const response = await api.sendChat({
        agent_id: agent.id,
        session_id: sessionId,
        message: trimmed,
        is_sandbox: true,
        history: messages.slice(-8).map((item) => ({
          role: item.role,
          content: item.content,
        })),
      });

      const assistantMsg: SandboxMessage = {
        id: `a_${Date.now().toString(36)}`,
        role: "assistant",
        content: response.reply,
        createdAt: response.created_at ?? new Date().toISOString(),
        sourcesUsed: response.sources_used,
        modelUsed: response.model_used,
        latencyMs: response.latency_ms,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to run sandbox chat request."
      );
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  return (
    <aside
      aria-label="Test Sandbox"
      className="fixed top-12 right-0 bottom-0 z-30 flex h-[calc(100vh-48px)] w-full shrink-0 flex-col border-l border-outline bg-sidebar sm:w-95 lg:static"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-outline px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-ink">Test Sandbox</h2>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#C4B5FD]">
            <span className="h-1.5 w-1.5 rounded-full bg-secondary" aria-hidden="true" />
            DRAFT
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Tooltip content="Reset conversation" side="bottom">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-outline bg-card px-2.5 text-xs font-medium text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              Reset
            </button>
          </Tooltip>
          <Tooltip content="Close test sandbox" side="left">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close test sandbox"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="shrink-0 space-y-1.5 border-b border-outline bg-card px-4 py-2.5 font-mono text-[11px] leading-4 text-ink-muted tabular-nums">
        <p className="truncate text-ink">{formatModelId(agent.default_model_id)}</p>
        <div className="flex items-center gap-3">
          <span>
            KNOWLEDGE <span className="text-[#4B5565]">·</span>{" "}
            <span className="text-ink">
              {agent.knowledge_count ?? agent.enabled_knowledge_ids.length} ON
            </span>
          </span>
          <span>
            SKILLS <span className="text-[#4B5565]">·</span>{" "}
            <span className="text-ink">{agent.enabled_skill_ids.length} ON</span>
          </span>
        </div>
        {hasUnsavedChanges && (
          <p className="font-sans text-[11px] text-[#FBBF24]">
            Unsaved edits pending. Click Save to apply Overview or Prompt changes.
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && !sending && (
          <div className="rounded-lg border border-outline bg-card p-4">
            <p className="text-[13px] font-medium text-ink">
              Sandbox ready for {agent.name}
            </p>
            <p className="mt-1 text-xs leading-4.5 text-ink-muted">
              Send a test prompt below to inspect grounded replies, active skill routing, cited knowledge titles, and latency.
            </p>
          </div>
        )}

        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <div
              key={message.id}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[90%] rounded-lg border px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  isUser
                    ? "border-active-nav-border bg-active-nav text-ink"
                    : "border-outline bg-card text-ink"
                }`}
              >
                {isUser ? (
                  <>
                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    <div className="mt-1.5 flex justify-end">
                      <Tooltip content={formatDateTime(message.createdAt)} side="top">
                        <time
                          dateTime={message.createdAt}
                          className="font-mono text-[10px] text-ink-muted tabular-nums"
                        >
                          {formatLocalTime(message.createdAt)}
                        </time>
                      </Tooltip>
                    </div>
                  </>
                ) : (
                  <>
                    <MarkdownMessage content={message.content} />

                    <div className="mt-2.5 space-y-1.5 border-t border-outline pt-2 font-mono text-[11px] leading-4 text-ink-muted tabular-nums">
                      <p>
                        <span className="text-ink-muted">Sources used: </span>
                        <span className="text-ink">
                          {formatSourcesUsed(message.sourcesUsed)}
                        </span>
                      </p>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                          <span className="whitespace-nowrap tabular-nums">
                            {message.latencyMs ?? 0} ms
                          </span>
                          <span className="text-[#4B5565]" aria-hidden="true">
                            ·
                          </span>
                          <Tooltip content={formatDateTime(message.createdAt)} side="top">
                            <time
                              dateTime={message.createdAt}
                              className="whitespace-nowrap tabular-nums"
                            >
                              {formatLocalTime(message.createdAt)}
                            </time>
                          </Tooltip>
                        </div>
                        {message.modelUsed && (
                          <span className="min-w-0 truncate text-right font-mono text-[11px] text-slate-400">
                            {formatModelId(message.modelUsed)}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-lg border border-outline bg-card px-3.5 py-2.5 font-mono text-xs text-ink-muted">
              Generating response...
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-card px-3.5 py-2.5 text-xs text-red-300"
          >
            {error}
          </div>
        )}

        <div ref={threadEndRef} />
      </div>

      <form
        onSubmit={(event) => void handleSend(event)}
        className="shrink-0 border-t border-outline bg-card p-3"
      >
        <label htmlFor="sandbox-chat-input" className="sr-only">
          Test message
        </label>
        <div className="flex w-full min-w-0 items-end gap-2">
          <textarea
            id="sandbox-chat-input"
            rows={2}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder="Message this agent..."
            className="min-w-0 flex-1 resize-none rounded-md border border-outline bg-surface px-3 py-2 text-[13px] leading-4.5 text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send test message"
            className="btn-brand inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-all duration-100 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}
