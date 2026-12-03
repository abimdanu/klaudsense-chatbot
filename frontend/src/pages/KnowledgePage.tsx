import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Upload, X } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { api } from "../lib/api";
import type { KnowledgeSource } from "../types/kaio";
import { formatDateTime } from "../utils/format";

type AddMode = "text" | "pdf";

function KnowledgeEmptyGraphic() {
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
        x="10"
        y="8"
        width="26"
        height="32"
        rx="4"
        stroke="#2A3142"
        strokeWidth="1.5"
      />
      <line x1="16" y1="16" x2="30" y2="16" stroke="#2A3142" strokeWidth="1.5" />
      <line x1="16" y1="22" x2="28" y2="22" stroke="#2A3142" strokeWidth="1.5" />
      <line x1="16" y1="28" x2="24" y2="28" stroke="#2A3142" strokeWidth="1.5" />
      <rect
        x="38"
        y="14"
        width="24"
        height="22"
        rx="4"
        stroke="#216CFD"
        strokeWidth="1.5"
      />
      <path d="M46 25H54M50 21V29" stroke="#216CFD" strokeWidth="1.5" />
    </svg>
  );
}

export function KnowledgePage() {
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<AddMode>("text");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadKnowledge = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getKnowledge();
      setSources(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load knowledge sources."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKnowledge();
  }, [loadKnowledge]);

  useEffect(() => {
    if (!modalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setModalOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen]);

  function openAddModal() {
    setMode("text");
    setTitle("");
    setContent("");
    setSelectedFile(null);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setModalError(null);
    if (!file) return;

    const cleanName = file.name.replace(/\.(txt|pdf)$/i, "");
    if (!title.trim()) {
      setTitle(cleanName);
    }

    if (file.name.toLowerCase().endsWith(".txt")) {
      const text = await file.text();
      setContent(text);
    } else {
      const kb = Math.max(1, Math.round(file.size / 1024));
      setContent(
        `Indexed PDF document "${file.name}" (${kb} KB). Ready for retrieval chunks across attached agents.`
      );
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (!title.trim()) {
      setModalError("Title is required.");
      return;
    }

    if (mode === "text" && !content.trim()) {
      setModalError("Paste text content to index.");
      return;
    }

    if (mode === "pdf" && !selectedFile) {
      setModalError("Select a .txt or .pdf file.");
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      const sourceType: "text" | "pdf" =
        mode === "pdf" && selectedFile?.name.toLowerCase().endsWith(".pdf")
          ? "pdf"
          : "text";

      const created = await api.createKnowledge({
        title: title.trim(),
        source_type: sourceType,
        content: content.trim(),
      });
      setSources((prev) => [created, ...prev]);
      setModalOpen(false);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Failed to add knowledge source."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteKnowledge(id);
      setSources((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete knowledge source."
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-5 py-6 md:px-8 md:py-7">
      <div className="mx-auto w-full max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
              AI ENGINE
            </p>
            <h1 className="mt-1 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
              Knowledge
            </h1>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-md bg-primary px-3.5 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover sm:self-auto"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Add knowledge
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-card p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-[13px] text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => void loadKnowledge()}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !error && (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="h-16 animate-pulse rounded-lg border border-outline bg-card"
              />
            ))}
          </div>
        )}

        {!loading && !error && sources.length === 0 && (
          <EmptyState
            illustration={<KnowledgeEmptyGraphic />}
            title="No knowledge sources"
            description="Paste documentation or upload .txt and .pdf files to make grounded context available across agents."
            action={
              <button
                type="button"
                onClick={openAddModal}
                className="h-9 rounded-md bg-primary px-4 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover"
              >
                Add knowledge
              </button>
            }
          />
        )}

        {!loading && !error && sources.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-outline bg-card">
            <table className="w-full min-w-170 border-collapse text-left">
              <thead>
                <tr className="border-b border-outline font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                  <th className="px-5 py-3">Source</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Chunks</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {sources.map((source) => (
                  <tr
                    key={source.id}
                    className="transition-colors duration-100 hover:bg-elevated"
                  >
                    <td className="px-5 py-3.5 max-w-md">
                      <p className="text-[13px] font-medium text-ink">
                        {source.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-ink-muted">
                        {source.content_preview}
                      </p>
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="rounded-sm border border-outline bg-surface px-2 py-0.5 font-mono text-[11px] uppercase text-ink-muted">
                        {source.source_type}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 font-mono text-xs text-ink tabular-nums">
                      {source.chunk_count}
                    </td>

                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-sm border border-outline bg-surface px-2 py-0.5 font-mono text-[11px] uppercase ${
                          source.status === "ready"
                            ? "text-success"
                            : "text-ink-muted"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            source.status === "ready"
                              ? "bg-success"
                              : "bg-ink-muted"
                          }`}
                          aria-hidden="true"
                        />
                        {source.status}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                      {formatDateTime(source.created_at)}
                    </td>

                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDelete(source.id)}
                        disabled={deletingId === source.id}
                        aria-label={`Delete ${source.title}`}
                        title="Delete knowledge source"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                      >
                        <Trash2
                          className="h-3.5 w-3.5"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-knowledge-title"
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setModalOpen(false)}
            aria-hidden="true"
          />

          <div className="relative z-10 w-full max-w-lg rounded-lg border border-outline bg-card">
            <div className="flex items-center justify-between border-b border-outline px-5 py-4">
              <div>
                <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                  KNOWLEDGE BASE
                </p>
                <h2
                  id="add-knowledge-title"
                  className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
                >
                  Add knowledge source
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            <div className="flex border-b border-outline px-5">
              <button
                type="button"
                onClick={() => setMode("text")}
                className={`border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                  mode === "text"
                    ? "border-primary text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Paste Text
              </button>
              <button
                type="button"
                onClick={() => setMode("pdf")}
                className={`border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                  mode === "pdf"
                    ? "border-primary text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Upload File
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
              <div>
                <label
                  htmlFor="knowledge-title-input"
                  className="block text-[13px] font-medium text-ink"
                >
                  Title
                </label>
                <input
                  id="knowledge-title-input"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="e.g., Security & VPC Architecture Notes"
                  autoFocus
                  className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>

              {mode === "text" ? (
                <div>
                  <label
                    htmlFor="knowledge-content-input"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Content
                  </label>
                  <textarea
                    id="knowledge-content-input"
                    rows={6}
                    value={content}
                    onChange={(event) => setContent(event.target.value)}
                    placeholder="Paste technical specs, onboarding procedures, or FAQ copy..."
                    className="mt-1.5 w-full resize-y rounded-md border border-outline bg-surface px-3 py-2 font-mono text-xs leading-5 text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="knowledge-file-input"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Document file (.txt or .pdf)
                  </label>
                  <label
                    htmlFor="knowledge-file-input"
                    className="mt-1.5 flex flex-col items-center justify-center rounded-md border border-dashed border-outline bg-surface px-4 py-6 text-center transition-colors duration-100 hover:border-primary"
                  >
                    <Upload
                      className="h-5 w-5 text-ink-muted"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span className="mt-2 text-[13px] font-medium text-ink">
                      {selectedFile
                        ? selectedFile.name
                        : "Choose a .txt or .pdf file"}
                    </span>
                    <span className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {selectedFile
                        ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                        : "Simulated local chunking for MVP"}
                    </span>
                  </label>
                  <input
                    id="knowledge-file-input"
                    type="file"
                    accept=".txt,.pdf,text/plain,application/pdf"
                    onChange={(event) => void handleFileChange(event)}
                    className="sr-only"
                  />
                </div>
              )}

              {modalError && (
                <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {modalError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-outline pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3648]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 rounded-md bg-primary px-4 text-[13px] font-medium text-white hover:bg-primary-hover disabled:opacity-60"
                >
                  {submitting ? "Indexing..." : "Add source"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
