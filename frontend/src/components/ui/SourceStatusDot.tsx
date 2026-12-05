import type { KnowledgeStatus } from "../../types/kaio";
import { Tooltip } from "../Tooltip";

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
    <Tooltip content={tooltip} side="top">
      <span
        role="img"
        aria-label={`Status: ${tooltip}`}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
      </span>
    </Tooltip>
  );
}
