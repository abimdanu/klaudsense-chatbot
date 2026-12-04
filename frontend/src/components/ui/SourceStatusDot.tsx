import type { KnowledgeStatus } from "../../types/kaio";

interface SourceStatusDotProps {
  status: KnowledgeStatus;
  errorMessage?: string | null;
}

function resolveStatusConfig(
  status: KnowledgeStatus,
  errorMessage?: string | null
): { dotClass: string; tooltip: string } {
  if (status === "ready") {
    return {
      dotClass: "bg-emerald-400",
      tooltip: "Ready",
    };
  }
  if (status === "failed" || status === "error") {
    return {
      dotClass: "bg-red-400",
      tooltip: errorMessage ? `Failed: ${errorMessage}` : "Failed",
    };
  }
  return {
    dotClass: "bg-amber-400 animate-pulse",
    tooltip: "Processing",
  };
}

export function SourceStatusDot({ status, errorMessage }: SourceStatusDotProps) {
  const { dotClass, tooltip } = resolveStatusConfig(status, errorMessage);

  return (
    <span
      role="img"
      aria-label={`Status: ${tooltip}`}
      className="relative group/status inline-flex shrink-0 items-center"
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200 opacity-0 shadow-lg transition-opacity duration-150 group-hover/status:opacity-100"
      >
        {tooltip}
      </span>
    </span>
  );
}
