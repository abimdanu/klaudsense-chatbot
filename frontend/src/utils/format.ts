import type { KnowledgeSource, SourceCitation, TemperaturePreset } from "../types/kaio";

export function resolvePresetTemperature(
  preset: TemperaturePreset,
  value?: number | null
): number | null {
  switch (preset) {
    case "precise":
      return 0.1;
    case "balance":
      return 0.5;
    case "creative":
      return 0.8;
    case "custom":
      return value ?? 0.5;
    case "default":
      return null;
  }
}

export function formatModelId(modelId: string): string {
  return modelId.replace("/", " · ").toUpperCase();
}

export function formatSourceCitation(item: SourceCitation | string): string {
  if (typeof item === "string") return item;
  const pct = Number.isFinite(item.score) ? Math.round(item.score * 100) : null;
  return pct !== null ? `${item.source_title} (${pct}%)` : item.source_title;
}

export function formatSourcesUsed(
  sources?: (SourceCitation | string)[] | null
): string {
  if (!sources || sources.length === 0) return "None";
  return sources.map(formatSourceCitation).join(", ");
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatLocalTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const dayMonthYear = date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${dayMonthYear} · ${time}`;
}

export function toKebabSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

export function formatWordCharCount(text: string): string {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return `${words} ${words === 1 ? "word" : "words"} · ${text.length} ${text.length === 1 ? "character" : "characters"}`;
}

export function formatDocCount(count: number): string {
  return `${count} ${count === 1 ? "doc" : "docs"}`;
}

export function formatSourceMeta(
  source: Pick<KnowledgeSource, "source_type" | "chunk_count" | "created_at" | "last_synced_at">
): string {
  const kind = source.source_type.toUpperCase();
  const chunks = `${source.chunk_count} ${source.chunk_count === 1 ? "chunk" : "chunks"}`;
  return `${kind} · ${chunks} · ${formatShortDate(source.last_synced_at || source.created_at)}`;
}
