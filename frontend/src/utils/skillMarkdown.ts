import { toKebabSlug } from "./format";

export interface ParsedSkillMarkdown {
  filename: string;
  name: string;
  slug: string;
  description: string;
  instructions: string;
  error?: string;
}

export interface SerializableSkill {
  name: string;
  slug: string;
  description: string;
  instructions: string;
}

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const ATX_H1_RE = /^#\s+(.+?)\s*#*\s*$/m;
const YAML_PLAIN_SPECIAL_RE =
  /(: |:$|^\s|\s$|#|["'\\[\]{}>|*&!%@`,])/;
const YAML_NON_STRING_LITERAL_RE =
  /^(?:true|false|yes|no|on|off|null|~|[-+]?\d+(?:\.\d+)?)$/i;

function stripExtension(filename: string): string {
  return filename.replace(/\.(md|markdown|txt)$/i, "");
}

function humanizeFilename(base: string): string {
  return base
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
}

function formatYamlScalar(value: string): string {
  const normalized = value.replace(/\r?\n/g, " ").trim();
  if (!normalized) return '""';
  if (
    YAML_PLAIN_SPECIAL_RE.test(normalized) ||
    YAML_NON_STRING_LITERAL_RE.test(normalized)
  ) {
    return JSON.stringify(normalized);
  }
  return normalized;
}

function parseFrontmatterFields(block: string): Partial<Record<"name" | "slug" | "description", string>> {
  const fields: Partial<Record<"name" | "slug" | "description", string>> = {};
  for (const line of block.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    // Only parse top-level single-line keys matching name, slug, or description.
    const match = /^(name|slug|description)\s*:\s*(.*)$/i.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase() as "name" | "slug" | "description";
    fields[key] = unquoteYamlScalar(match[2]);
  }
  return fields;
}

export function parseSkillMarkdown(
  rawContent: string,
  filename: string
): ParsedSkillMarkdown {
  const normalized = rawContent
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  let body = normalized;
  let frontmatter: Partial<Record<"name" | "slug" | "description", string>> = {};

  const fmMatch = FRONTMATTER_RE.exec(normalized);
  if (fmMatch) {
    frontmatter = parseFrontmatterFields(fmMatch[1]);
    body = normalized.slice(fmMatch[0].length);
  }

  const instructions = body.trim();
  const baseName = stripExtension(filename);
  const headingMatch = ATX_H1_RE.exec(instructions);
  const headingName = headingMatch ? headingMatch[1].trim() : "";

  const name = (frontmatter.name?.trim() || headingName || humanizeFilename(baseName)).trim();
  const slug = toKebabSlug(frontmatter.slug?.trim() || baseName || name);
  const description = (frontmatter.description ?? "").trim();

  let error: string | undefined;
  if (!instructions) {
    error = "Instructions body is empty.";
  } else if (!slug) {
    error = "Slug could not be derived from filename or frontmatter.";
  }

  return {
    filename,
    name,
    slug,
    description,
    instructions,
    error,
  };
}

export function serializeSkillMarkdown(skill: SerializableSkill): string {
  const frontmatter = [
    "---",
    `name: ${formatYamlScalar(skill.name)}`,
    `slug: ${formatYamlScalar(skill.slug)}`,
    `description: ${formatYamlScalar(skill.description)}`,
    "---",
  ].join("\n");

  const body = skill.instructions.replace(/\r\n/g, "\n").trim();
  return `${frontmatter}\n\n${body}\n`;
}

export function downloadSkillMarkdown(skill: SerializableSkill): void {
  const content = serializeSkillMarkdown(skill);
  const fileSlug = toKebabSlug(skill.slug || skill.name) || "skill";
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${fileSlug}.md`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
