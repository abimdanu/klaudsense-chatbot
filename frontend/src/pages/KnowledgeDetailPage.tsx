import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  FileText,
  Folder,
  Layers,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DELETE_ICON_BTN_CLASS } from "../components/ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../components/ui/DeleteConfirmModal";
import { api } from "../lib/api";
import type { KnowledgeFolder, KnowledgeSourceDetail } from "../types/kaio";
import { formatDateTime } from "../utils/format";
import { getFolderOptions } from "../utils/knowledgeTree";

type KnowledgeDetailTab = "overview" | "metadata" | "chunks";

const VALID_TABS: KnowledgeDetailTab[] = ["overview", "metadata", "chunks"];

const TABS: {
  id: KnowledgeDetailTab;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: "overview", label: "Overview", icon: BookOpen },
  { id: "metadata", label: "Metadata", icon: FileText },
  { id: "chunks", label: "Chunks", icon: Layers },
];

export function KnowledgeDetailPage() {
  const { sourceId } = useParams<{ sourceId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get("tab") as KnowledgeDetailTab | null;
  const activeTab: KnowledgeDetailTab =
    rawTab && VALID_TABS.includes(rawTab) ? rawTab : "overview";

  const [detail, setDetail] = useState<KnowledgeSourceDetail | null>(null);
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!sourceId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sourceDetail, folderList] = await Promise.all([
        api.getKnowledgeDetail(sourceId),
        api.getKnowledgeFolders(),
      ]);
      setDetail(sourceDetail);
      setFolders(folderList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load knowledge source."
      );
    } finally {
      setLoading(false);
    }
  }, [sourceId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const folderLabel = useMemo(() => {
    if (!detail?.folder_id) return "Root (No folder)";
    const match = getFolderOptions(folders).find(
      (opt) => opt.id === detail.folder_id
    );
    return match ? match.label : detail.folder_id;
  }, [detail?.folder_id, folders]);

  async function handleSync() {
    if (!detail || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      await api.syncKnowledgeSource(detail.id);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to re-sync URL source."
      );
      await loadDetail();
    } finally {
      setSyncing(false);
    }
  }

  async function handleConfirmDelete() {
    if (!detail || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteKnowledge(detail.id);
      setDeleteModalOpen(false);
      navigate("/knowledge");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete knowledge source."
      );
      setDeleting(false);
      setDeleteModalOpen(false);
    }
  }

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <div>
          <Link
            to="/knowledge"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors duration-100 hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Back to Knowledge
          </Link>
        </div>

        {loading && (
          <div className="space-y-3" aria-busy="true">
            <div className="h-14 animate-pulse rounded-lg border border-outline bg-card" />
            <div className="h-64 animate-pulse rounded-lg border border-outline bg-card" />
          </div>
        )}

        {!loading && !detail && (
          <div className="rounded-lg border border-outline bg-card p-5">
            <h1 className="text-lg font-semibold text-ink">
              {error ? "Failed to load document" : "Document not found"}
            </h1>
            <p className="mt-1 text-[13px] text-ink-muted">
              {error || `No knowledge source matched ID ${sourceId ?? ""}.`}
            </p>
          </div>
        )}

        {!loading && detail && (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
                  KNOWLEDGE SOURCE
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
                  <h1 className="truncate text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
                    {detail.title}
                  </h1>
                  <span className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-slate-400">
                    <span>{detail.source_type}</span>
                    <span className="text-[#4B5565]" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 ${
                        detail.status === "ready"
                          ? "text-success"
                          : detail.status === "error" || detail.status === "failed"
                            ? "text-red-300"
                            : "text-amber-300"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          detail.status === "ready"
                            ? "bg-success"
                            : detail.status === "error" || detail.status === "failed"
                              ? "bg-red-400"
                              : "bg-amber-400"
                        }`}
                        aria-hidden="true"
                      />
                      {detail.status}
                    </span>
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
                {detail.source_type === "url" && detail.source_url && (
                  <button
                    type="button"
                    onClick={() => void handleSync()}
                    disabled={syncing || deleting}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-outline bg-card px-3 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncing ? "animate-spin text-primary" : "text-ink-muted"}`}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    {syncing ? "Syncing..." : "Re-sync"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(true)}
                  disabled={deleting || syncing}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium ${DELETE_ICON_BTN_CLASS}`}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  {deleting ? "Deleting..." : "Delete"}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-card px-4 py-3 text-[13px] text-red-300"
              >
                {error}
              </div>
            )}

            <div
              role="tablist"
              aria-label="Knowledge source sections"
              className="flex overflow-x-auto border-b border-outline"
            >
              {TABS.map((tab) => {
                const active = activeTab === tab.id;
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() =>
                      setSearchParams({ tab: tab.id }, { replace: true })
                    }
                    className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                      active
                        ? "border-primary text-ink"
                        : "border-transparent text-ink-muted hover:text-ink"
                    }`}
                  >
                    <TabIcon
                      className={`h-4 w-4 shrink-0 ${
                        active ? "text-primary" : "text-ink-muted"
                      }`}
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    {tab.label}
                    {tab.id === "chunks" && (
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {detail.chunks.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeTab === "overview" && (
              <div className="space-y-4">
                <section className="rounded-lg border border-outline bg-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
                    <div className="flex items-center gap-2 text-xs text-ink-muted">
                      <Folder className="h-3.5 w-3.5 text-primary" strokeWidth={1.5} />
                      <span className="font-mono uppercase tracking-[0.06em]">
                        Location:
                      </span>
                      <span className="font-medium text-ink">{folderLabel}</span>
                    </div>
                    <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {detail.chunk_count} indexed chunks
                    </span>
                  </div>

                  <div>
                    <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                      Content Preview
                    </p>
                    <p className="mt-2 whitespace-pre-wrap rounded-md border border-outline bg-surface p-3.5 font-mono text-xs leading-5 text-ink">
                      {detail.content_preview || "No content preview recorded."}
                    </p>
                  </div>
                </section>
              </div>
            )}

            {activeTab === "metadata" && (
              <section className="rounded-lg border border-outline bg-card p-4">
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {[
                    { label: "Source ID", value: detail.id, mono: true },
                    { label: "Source Type", value: detail.source_type, mono: true },
                    ...(detail.source_url
                      ? [
                          {
                            label: "Source URL",
                            value: detail.source_url,
                            mono: true,
                          },
                        ]
                      : []),
                    { label: "Status", value: detail.status, mono: true },
                    ...(detail.last_synced_at
                      ? [
                          {
                            label: "Last Synced",
                            value: formatDateTime(detail.last_synced_at),
                            mono: true,
                          },
                        ]
                      : []),
                    {
                      label: "Folder ID",
                      value: detail.folder_id ?? "None (Root)",
                      mono: true,
                    },
                    {
                      label: "Chunk Count",
                      value: String(detail.chunk_count),
                      mono: true,
                    },
                    {
                      label: "Embedding Model",
                      value: detail.embedding_model ?? "None",
                      mono: true,
                    },
                    {
                      label: "Content Hash",
                      value: detail.content_hash ?? "None",
                      mono: true,
                    },
                    {
                      label: "Created At",
                      value: formatDateTime(detail.created_at),
                      mono: true,
                    },
                    {
                      label: "Updated At",
                      value: formatDateTime(detail.updated_at),
                      mono: true,
                    },
                    ...(detail.error_message
                      ? [
                          {
                            label: "Error Message",
                            value: detail.error_message,
                            mono: true,
                          },
                        ]
                      : []),
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-md border border-outline bg-surface px-3.5 py-2.5"
                    >
                      <dt className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                        {item.label}
                      </dt>
                      <dd
                        className={`mt-1 break-all text-xs text-ink ${
                          item.mono ? "font-mono tabular-nums" : ""
                        }`}
                      >
                        {item.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {activeTab === "chunks" && (
              <section className="space-y-3">
                {detail.chunks.length === 0 ? (
                  <div className="rounded-lg border border-outline bg-card p-5 text-[13px] text-ink-muted">
                    No chunks found for this document.
                  </div>
                ) : (
                  detail.chunks.map((chunk) => (
                    <article
                      key={chunk.id}
                      className="rounded-lg border border-outline bg-card p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                          <span className="font-medium text-primary">
                            #{chunk.chunk_index}
                          </span>
                          <span className="text-[#4B5565]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {chunk.id}
                          </span>
                        </div>
                        {chunk.token_count !== null &&
                          chunk.token_count !== undefined && (
                            <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400 tabular-nums">
                              {chunk.token_count} tokens
                            </span>
                          )}
                      </div>

                      <p className="whitespace-pre-wrap rounded-md border border-outline bg-surface p-3 font-mono text-xs leading-5 text-ink">
                        {chunk.content}
                      </p>
                    </article>
                  ))
                )}
              </section>
            )}
          </>
        )}
      </div>

      {detail && (
        <DeleteConfirmModal
          open={deleteModalOpen}
          title="Delete document"
          targetName={detail.title}
          description="Deleting this knowledge source permanently removes its indexed chunks and detaches it from all agents."
          confirmLabel="Delete document"
          isDeleting={deleting}
          onCancel={() => {
            if (!deleting) setDeleteModalOpen(false);
          }}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
}
