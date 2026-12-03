import { FileText } from "lucide-react";
import type { KnowledgeSource } from "../../types/kaio";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface KnowledgeTabProps {
  sources: KnowledgeSource[];
  enabledIds: string[];
  busyId: string | null;
  onToggle: (knowledgeId: string, enabled: boolean) => void;
}

export function KnowledgeTab({
  sources,
  enabledIds,
  busyId,
  onToggle,
}: KnowledgeTabProps) {
  if (sources.length === 0) {
    return (
      <div className="rounded-lg border border-outline bg-card p-6">
        <h2 className="text-sm font-semibold text-ink">No knowledge sources</h2>
        <p className="mt-1 text-[13px] text-ink-muted">
          Add documents or plain text in the Knowledge library to enable RAG grounding for this agent.
        </p>
      </div>
    );
  }

  return (
    <section className="rounded-lg border border-outline bg-card divide-y divide-outline">
      <div className="flex items-center justify-between px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Knowledge Grounding</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Toggle indexed workspace documents available to this agent. Changes apply immediately.
          </p>
        </div>
        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
          {enabledIds.length} / {sources.length} ACTIVE
        </span>
      </div>

      {sources.map((source) => {
        const enabled = enabledIds.includes(source.id);
        const isBusy = busyId === source.id;

        return (
          <div
            key={source.id}
            className="flex items-start justify-between gap-4 px-5 py-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
                <FileText className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </span>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-ink">
                    {source.title}
                  </span>
                  <span className="rounded-sm border border-outline bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-muted">
                    {source.source_type}
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {source.chunk_count} chunks
                  </span>
                  <span
                    className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                      source.status === "ready"
                        ? "border-outline bg-surface text-success"
                        : "border-outline bg-surface text-ink-muted"
                    }`}
                  >
                    {source.status}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-4.5 text-ink-muted">
                  {source.content_preview}
                </p>
              </div>
            </div>

            <div className="pt-0.5">
              <ToggleSwitch
                label={`Toggle ${source.title}`}
                checked={enabled}
                disabled={isBusy}
                onChange={(next) => onToggle(source.id, next)}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}
