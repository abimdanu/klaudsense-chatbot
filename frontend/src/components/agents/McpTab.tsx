import { Plug } from "lucide-react";

export function McpTab() {
  return (
    <section className="rounded-lg border border-outline bg-card p-8">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
            <Plug className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </span>

          <div>
            <h2 className="text-sm font-semibold text-ink">
              Connect external MCP tool servers
            </h2>
            <p className="mt-1 text-[13px] text-ink-muted">
              Live Model Context Protocol server registration and external tool sandboxing are scheduled for Phase 2.
            </p>
          </div>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-outline bg-sidebar px-2.5 py-1 font-mono text-[11px] font-medium text-[#C4B5FD]">
          <span className="h-1.5 w-1.5 rounded-full bg-secondary" aria-hidden="true" />
          Coming in Phase 2
        </span>
      </div>
    </section>
  );
}
