import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { api } from "../../lib/api";
import type { Skill } from "../../types/kaio";
import { toKebabSlug } from "../../utils/format";
import {
  parseSkillMarkdown,
  type ParsedSkillMarkdown,
} from "../../utils/skillMarkdown";
import { Tooltip } from "../Tooltip";
import { useToast } from "../ui/ToastProvider";

interface ImportSkillsModalProps {
  open: boolean;
  existingSkills: Skill[];
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

interface ImportSkillItem extends ParsedSkillMarkdown {
  id: string;
  parseError?: string;
}

type ItemStatus = "new" | "exists" | "invalid";

const MAX_FILES_PER_BATCH = 20;
const MAX_FILE_BYTES = 512 * 1024;
const ACCEPTED_EXTENSIONS = /\.(md|markdown|txt)$/i;

export function ImportSkillsModal({
  open,
  existingSkills,
  onClose,
  onImported,
}: ImportSkillsModalProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<ImportSkillItem[]>([]);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setItems([]);
    setOverwriteExisting(false);
    setDragActive(false);
    setImporting(false);
    setBatchNotice(null);
    setItemErrors({});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !importing) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, importing, onClose]);

  const existingBySlug = useMemo(() => {
    const map = new Map<string, Skill>();
    for (const skill of existingSkills) {
      map.set(skill.slug.toLowerCase(), skill);
    }
    return map;
  }, [existingSkills]);

  const evaluatedItems = useMemo(() => {
    const seenSlugs = new Set<string>();
    return items.map((item) => {
      const normalizedSlug = toKebabSlug(item.slug);
      let status: ItemStatus = "new";
      let reason: string | undefined;
      let existingMatch: Skill | undefined;

      if (item.parseError) {
        status = "invalid";
        reason = item.parseError;
      } else if (!item.instructions.trim()) {
        status = "invalid";
        reason = "Instructions body is empty.";
      } else if (!item.name.trim()) {
        status = "invalid";
        reason = "Name is required.";
      } else if (!normalizedSlug) {
        status = "invalid";
        reason = "Slug must contain lowercase letters or digits.";
      } else if (seenSlugs.has(normalizedSlug.toLowerCase())) {
        status = "invalid";
        reason = "Duplicate slug in this batch.";
      } else {
        seenSlugs.add(normalizedSlug.toLowerCase());
        existingMatch = existingBySlug.get(normalizedSlug.toLowerCase());
        if (existingMatch) {
          status = "exists";
        }
      }

      return {
        item,
        normalizedSlug,
        status,
        reason,
        existingMatch,
      };
    });
  }, [items, existingBySlug]);

  const actionableCount = useMemo(
    () =>
      evaluatedItems.filter(
        (entry) =>
          entry.status === "new" ||
          (entry.status === "exists" && overwriteExisting)
      ).length,
    [evaluatedItems, overwriteExisting]
  );

  async function ingestFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = MAX_FILES_PER_BATCH - items.length;
    if (remainingSlots <= 0) {
      setBatchNotice(`Batch limit reached (${MAX_FILES_PER_BATCH} files max).`);
      return;
    }

    const accepted: File[] = [];
    const notices: string[] = [];

    for (const file of incoming) {
      if (!ACCEPTED_EXTENSIONS.test(file.name)) {
        notices.push(`Ignored ${file.name} (unsupported extension).`);
        continue;
      }
      if (accepted.length >= remainingSlots) {
        notices.push(
          `Batch limit is ${MAX_FILES_PER_BATCH} files; extra files were ignored.`
        );
        break;
      }
      accepted.push(file);
    }

    const nextItems: ImportSkillItem[] = [];
    for (const file of accepted) {
      const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      if (file.size > MAX_FILE_BYTES) {
        nextItems.push({
          id,
          filename: file.name,
          name: "",
          slug: "",
          description: "",
          instructions: "",
          parseError: "File exceeds 512 KB limit.",
        });
        continue;
      }
      try {
        const text = await file.text();
        const parsed = parseSkillMarkdown(text, file.name);
        nextItems.push({
          ...parsed,
          id,
          parseError: parsed.error,
        });
      } catch {
        nextItems.push({
          id,
          filename: file.name,
          name: "",
          slug: "",
          description: "",
          instructions: "",
          parseError: "Failed to read file contents.",
        });
      }
    }

    if (nextItems.length > 0) {
      setItems((prev) => [...prev, ...nextItems]);
    }
    setBatchNotice(notices.length > 0 ? notices.join(" ") : null);
  }

  function updateItem(
    id: string,
    patch: Partial<Pick<ImportSkillItem, "name" | "slug" | "description">>
  ) {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
    setItemErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setItemErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function handleImport() {
    if (importing || actionableCount === 0) return;

    setImporting(true);
    setBatchNotice(null);

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const failedIds = new Set<string>();
    const nextErrors: Record<string, string> = {};

    for (const entry of evaluatedItems) {
      const { item, normalizedSlug, status, existingMatch } = entry;
      if (status === "invalid") {
        skippedCount += 1;
        continue;
      }
      if (status === "exists" && !overwriteExisting) {
        skippedCount += 1;
        continue;
      }

      try {
        if (status === "exists" && existingMatch) {
          await api.updateSkill(existingMatch.id, {
            name: item.name.trim(),
            description: item.description.trim(),
            instructions: item.instructions.trim(),
          });
          updatedCount += 1;
        } else {
          await api.createSkill({
            name: item.name.trim(),
            slug: normalizedSlug,
            description: item.description.trim(),
            instructions: item.instructions.trim(),
          });
          createdCount += 1;
        }
      } catch (err) {
        failedIds.add(item.id);
        nextErrors[item.id] =
          err instanceof Error ? err.message : "Failed to save skill.";
      }
    }

    const totalApplied = createdCount + updatedCount;
    if (totalApplied > 0) {
      await onImported();
    }

    const details: string[] = [];
    if (updatedCount > 0) details.push(`${updatedCount} updated`);
    if (skippedCount > 0) details.push(`${skippedCount} skipped`);
    if (failedIds.size > 0) details.push(`${failedIds.size} failed`);
    const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
    const summary = `Imported ${totalApplied} ${totalApplied === 1 ? "skill" : "skills"}${suffix}`;

    if (failedIds.size === 0) {
      toast.success(summary);
      setImporting(false);
      onClose();
      return;
    }

    setItems((prev) => prev.filter((item) => failedIds.has(item.id)));
    setItemErrors(nextErrors);
    setImporting(false);
    if (totalApplied > 0) {
      toast.info(summary, "Review failed items and retry.");
    } else {
      toast.error("Import failed", `${failedIds.size} failed`);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-skills-title"
    >
      <div
        className="fixed inset-0 bg-black/75"
        onClick={() => {
          if (!importing) onClose();
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col rounded-lg border border-outline bg-card">
        <div className="flex items-center justify-between border-b border-outline px-4 py-3.5">
          <div>
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              SKILL PLAYBOOK
            </p>
            <h2
              id="import-skills-title"
              className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
            >
              Import Markdown skills
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            aria-label="Close modal"
            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              if (!dragActive) setDragActive(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setDragActive(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              if (!importing) {
                void ingestFiles(event.dataTransfer.files);
              }
            }}
            className={`flex w-full cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 py-6 text-center transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-50 ${
              dragActive
                ? "border-primary bg-primary/10"
                : "border-outline bg-surface hover:border-[#2E3650] hover:bg-elevated"
            }`}
          >
            <Upload
              className="h-5 w-5 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="mt-2 text-[13px] font-medium text-ink">
              Drop .md files here or click to browse
            </p>
            <p className="mt-1 font-mono text-[11px] text-ink-muted">
              .md · .markdown · .txt · max {MAX_FILES_PER_BATCH} files · 512 KB each
            </p>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt"
            multiple
            className="hidden"
            onChange={(event) => {
              if (event.target.files) {
                void ingestFiles(event.target.files);
              }
              event.target.value = "";
            }}
          />

          {batchNotice && (
            <p
              role="alert"
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              {batchNotice}
            </p>
          )}

          {evaluatedItems.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                  <input
                    type="checkbox"
                    checked={overwriteExisting}
                    disabled={importing}
                    onChange={(event) => setOverwriteExisting(event.target.checked)}
                    className="h-4 w-4 rounded border-outline bg-surface accent-primary"
                  />
                  Overwrite existing skills with matching slug
                </label>
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {evaluatedItems.length} {evaluatedItems.length === 1 ? "file" : "files"}
                </span>
              </div>

              <div className="divide-y divide-outline rounded-md border border-outline bg-surface">
                {evaluatedItems.map(({ item, status, reason }) => {
                  const apiError = itemErrors[item.id];
                  const lockSlug = status === "exists" && overwriteExisting;
                  const statusClass =
                    status === "new"
                      ? "text-emerald-400"
                      : status === "exists"
                        ? "text-amber-400"
                        : "text-red-400";
                  const statusLabel =
                    status === "new"
                      ? "NEW"
                      : status === "exists"
                        ? "EXISTS"
                        : "INVALID";

                  return (
                    <div key={item.id} className="space-y-2.5 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-400">
                            <span className="truncate text-ink">{item.filename}</span>
                            <span aria-hidden="true">·</span>
                            <span className={statusClass}>● {statusLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {item.instructions.length} chars
                            </span>
                          </div>
                          {(reason || apiError) && (
                            <p role="alert" className="mt-1 text-xs text-red-300">
                              {apiError || reason}
                            </p>
                          )}
                        </div>

                        <Tooltip content="Remove file" side="left">
                          <button
                            type="button"
                            disabled={importing}
                            onClick={() => removeItem(item.id)}
                            aria-label={`Remove ${item.filename}`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink disabled:opacity-50"
                          >
                            <X
                              className="h-3.5 w-3.5"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          </button>
                        </Tooltip>
                      </div>

                      {!item.parseError && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor={`import-name-${item.id}`}
                              className="block text-[11px] font-medium text-ink-muted"
                            >
                              Name
                            </label>
                            <input
                              id={`import-name-${item.id}`}
                              type="text"
                              value={item.name}
                              disabled={importing}
                              onChange={(event) =>
                                updateItem(item.id, { name: event.target.value })
                              }
                              className="mt-1 h-8 w-full rounded-md border border-outline bg-card px-2.5 text-xs text-ink focus:border-primary focus:outline-none disabled:opacity-60"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`import-slug-${item.id}`}
                              className="block text-[11px] font-medium text-ink-muted"
                            >
                              Slug
                            </label>
                            <input
                              id={`import-slug-${item.id}`}
                              type="text"
                              value={item.slug}
                              readOnly={lockSlug}
                              disabled={importing || lockSlug}
                              onChange={(event) =>
                                updateItem(item.id, {
                                  slug: event.target.value
                                    .toLowerCase()
                                    .replace(/[^a-z0-9-]+/g, "-")
                                    .replace(/^-+/, ""),
                                })
                              }
                              onBlur={() =>
                                updateItem(item.id, { slug: toKebabSlug(item.slug) })
                              }
                              className="mt-1 h-8 w-full rounded-md border border-outline bg-card px-2.5 font-mono text-xs text-ink focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label
                              htmlFor={`import-desc-${item.id}`}
                              className="block text-[11px] font-medium text-ink-muted"
                            >
                              Description
                            </label>
                            <input
                              id={`import-desc-${item.id}`}
                              type="text"
                              value={item.description}
                              disabled={importing}
                              onChange={(event) =>
                                updateItem(item.id, { description: event.target.value })
                              }
                              placeholder="Optional short summary."
                              className="mt-1 h-8 w-full rounded-md border border-outline bg-card px-2.5 text-xs text-ink placeholder-ink-muted focus:border-primary focus:outline-none disabled:opacity-60"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-outline px-4 py-3.5">
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={importing || actionableCount === 0}
            onClick={() => void handleImport()}
            className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium disabled:opacity-50"
          >
            {importing
              ? "Importing..."
              : `Import ${actionableCount} ${actionableCount === 1 ? "skill" : "skills"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
