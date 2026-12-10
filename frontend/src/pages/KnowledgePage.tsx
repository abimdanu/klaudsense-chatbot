import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { RichSelect } from "../components/RichSelect";
import { Tooltip } from "../components/Tooltip";
import { FolderTreePicker } from "../components/knowledge/FolderTreePicker";
import { DELETE_ICON_BTN_CLASS } from "../components/ui/ConfirmUnsavedModal";
import { DeleteConfirmModal } from "../components/ui/DeleteConfirmModal";
import { EmptyState } from "../components/ui/EmptyState";
import { SourceStatusDot } from "../components/ui/SourceStatusDot";
import { useToast } from "../components/ui/ToastProvider";
import { api } from "../lib/api";
import type { KnowledgeFolder, KnowledgeSource } from "../types/kaio";
import { formatDocCount, formatSourceMeta } from "../utils/format";
import {
  buildKnowledgeTree,
  getDescendantFolderIds,
  getFolderOptions,
  type FolderTreeNode,
} from "../utils/knowledgeTree";

type AddMode = "text" | "pdf" | "url";
type FolderModalMode = "create" | "rename" | "move";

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
  const toast = useToast();
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const hasLoadedOnce = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<AddMode>("text");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [crawlSubpages, setCrawlSubpages] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderModalMode, setFolderModalMode] = useState<FolderModalMode>("create");
  const [activeFolder, setActiveFolder] = useState<KnowledgeFolder | null>(null);
  const [folderNameInput, setFolderNameInput] = useState("");
  const [folderParentInput, setFolderParentInput] = useState<string>("");
  const [folderSubmitting, setFolderSubmitting] = useState(false);
  const [folderModalError, setFolderModalError] = useState<string | null>(null);

  const [moveDocTarget, setMoveDocTarget] = useState<KnowledgeSource | null>(null);
  const [moveDocFolderId, setMoveDocFolderId] = useState<string>("");
  const [moveDocSubmitting, setMoveDocSubmitting] = useState(false);
  const [moveDocError, setMoveDocError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: "source"; source: KnowledgeSource }
    | {
        kind: "folder";
        folder: KnowledgeFolder;
        childFolderCount: number;
        docCount: number;
      }
    | null
  >(null);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadKnowledge = useCallback(async (q?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [sourceList, folderList] = await Promise.all([
        api.getKnowledge(q),
        api.getKnowledgeFolders(),
      ]);
      setSources(sourceList);
      setFolders(folderList);
      hasLoadedOnce.current = true;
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

  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    if (!hasLoadedOnce.current) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const list = await api.getKnowledge(trimmedQuery);
        if (!cancelled) {
          setSources(list);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to search knowledge sources."
          );
        }
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery]);

  useEffect(() => {
    if (!modalOpen && !folderModalOpen && !moveDocTarget) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setModalOpen(false);
        setFolderModalOpen(false);
        setMoveDocTarget(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen, folderModalOpen, moveDocTarget]);

  const filteredSources = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.content_preview.toLowerCase().includes(q) ||
        Boolean(item.source_url?.toLowerCase().includes(q))
    );
  }, [sources, trimmedQuery]);

  const { roots, rootDocs } = useMemo(() => {
    const built = buildKnowledgeTree(folders, filteredSources);
    if (!trimmedQuery) return built;
    const pruneEmptyNodes = (nodes: FolderTreeNode[]): FolderTreeNode[] =>
      nodes
        .map((node) => ({
          ...node,
          children: pruneEmptyNodes(node.children),
        }))
        .filter((node) => node.docs.length > 0 || node.children.length > 0);
    return {
      ...built,
      roots: pruneEmptyNodes(built.roots),
    };
  }, [folders, filteredSources, trimmedQuery]);

  const folderOptions = useMemo(() => getFolderOptions(folders), [folders]);

  const blockedMoveParents = useMemo(() => {
    if (folderModalMode !== "move" || !activeFolder) {
      return new Set<string>();
    }
    return getDescendantFolderIds(folders, activeFolder.id);
  }, [folders, folderModalMode, activeFolder]);

  function toggleFolderExpand(folderId: string) {
    setCollapsedFolders((prev) => ({
      ...prev,
      [folderId]: !prev[folderId],
    }));
  }

  function openAddModal(presetFolderId = "") {
    setMode("text");
    setTitle("");
    setContent("");
    setSelectedFile(null);
    setUrlInput("");
    setCrawlSubpages(false);
    setTargetFolderId(presetFolderId);
    setModalError(null);
    setModalOpen(true);
  }

  function openCreateFolderModal(parentId = "") {
    setFolderModalMode("create");
    setActiveFolder(null);
    setFolderNameInput("");
    setFolderParentInput(parentId);
    setFolderModalError(null);
    setFolderModalOpen(true);
  }

  function openRenameFolderModal(folder: KnowledgeFolder) {
    setFolderModalMode("rename");
    setActiveFolder(folder);
    setFolderNameInput(folder.name);
    setFolderParentInput(folder.parent_id ?? "");
    setFolderModalError(null);
    setFolderModalOpen(true);
  }

  function openMoveFolderModal(folder: KnowledgeFolder) {
    setFolderModalMode("move");
    setActiveFolder(folder);
    setFolderNameInput(folder.name);
    setFolderParentInput(folder.parent_id ?? "");
    setFolderModalError(null);
    setFolderModalOpen(true);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setModalError(null);
    if (!file) return;

    const cleanName = file.name.replace(/\.(txt|md|pdf)$/i, "");
    if (!title.trim()) {
      setTitle(cleanName);
    }

    if (
      file.name.toLowerCase().endsWith(".txt") ||
      file.name.toLowerCase().endsWith(".md")
    ) {
      const text = await file.text();
      setContent(text);
    } else {
      setContent("");
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (mode === "text" && !title.trim()) {
      setModalError("Title is required.");
      return;
    }

    if (mode === "text" && !content.trim()) {
      setModalError("Paste text content to index.");
      return;
    }

    if (mode === "pdf" && !selectedFile) {
      setModalError("Select a .txt, .md, or .pdf file.");
      return;
    }

    if (mode === "url") {
      const cleanedUrl = urlInput.trim();
      if (!cleanedUrl) {
        setModalError("Website URL is required.");
        return;
      }
      if (!/^https?:\/\//i.test(cleanedUrl)) {
        setModalError("URL must start with https:// or http://");
        return;
      }
    }

    setSubmitting(true);
    setModalError(null);
    try {
      const folderId = targetFolderId || null;
      if (mode === "url") {
        const imported = await api.createKnowledgeFromUrl({
          url: urlInput.trim(),
          title: title.trim() || undefined,
          folder_id: folderId,
          crawl_subpages: crawlSubpages,
          max_pages: 15,
        });
        setSources((prev) => [...imported, ...prev]);
        toast.success(
          imported.length > 1
            ? `Imported ${imported.length} pages`
            : "URL source added",
          imported[0]?.title ?? urlInput.trim()
        );
      } else {
        const created =
          mode === "pdf" && selectedFile
            ? await api.createKnowledge({
                title: title.trim() || undefined,
                file: selectedFile,
                content: content.trim(),
                folder_id: folderId,
              })
            : await api.createKnowledge({
                title: title.trim(),
                source_type: "text",
                content: content.trim(),
                folder_id: folderId,
              });
        setSources((prev) => [created, ...prev]);
        toast.success("Knowledge source added", created.title);
      }
      if (folderId) {
        setCollapsedFolders((prev) => ({ ...prev, [folderId]: false }));
      }
      setModalOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to add knowledge source.";
      setModalError(msg);
      toast.error("Failed to add knowledge source", msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncSource(source: KnowledgeSource) {
    if (syncingId) return;
    setSyncingId(source.id);
    setError(null);
    try {
      const updated = await api.syncKnowledgeSource(source.id);
      setSources((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success("URL re-synced", updated.title);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to re-sync URL source.";
      setError(msg);
      toast.error("Failed to re-sync URL", msg);
      try {
        const refreshed = await api.getKnowledge(trimmedQuery);
        setSources(refreshed);
      } catch {
        // Keep the sync error visible if list reload also fails.
      }
    } finally {
      setSyncingId(null);
    }
  }

  async function handleFolderSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (folderSubmitting) return;

    if (folderModalMode !== "move" && !folderNameInput.trim()) {
      setFolderModalError("Folder name is required.");
      return;
    }

    setFolderSubmitting(true);
    setFolderModalError(null);
    try {
      if (folderModalMode === "create") {
        const created = await api.createKnowledgeFolder({
          name: folderNameInput.trim(),
          parent_id: folderParentInput || null,
        });
        setFolders((prev) => [...prev, created]);
        if (created.parent_id) {
          setCollapsedFolders((prev) => ({
            ...prev,
            [created.parent_id as string]: false,
          }));
        }
        toast.success("Folder created", created.name);
      } else if (folderModalMode === "rename" && activeFolder) {
        const updated = await api.updateKnowledgeFolder(activeFolder.id, {
          name: folderNameInput.trim(),
        });
        setFolders((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        toast.success("Folder renamed", updated.name);
      } else if (folderModalMode === "move" && activeFolder) {
        const updated = await api.updateKnowledgeFolder(activeFolder.id, {
          parent_id: folderParentInput || null,
        });
        setFolders((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        toast.success("Folder moved", updated.name);
      }
      setFolderModalOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save folder changes.";
      setFolderModalError(msg);
      toast.error("Failed to save folder", msg);
    } finally {
      setFolderSubmitting(false);
    }
  }

  function openDeleteFolderModal(node: FolderTreeNode) {
    const descendantIds = getDescendantFolderIds(folders, node.folder.id);
    setDeleteModalError(null);
    setDeleteTarget({
      kind: "folder",
      folder: node.folder,
      childFolderCount: Math.max(0, descendantIds.size - 1),
      docCount: node.totalDocCount,
    });
  }

  function openDeleteSourceModal(source: KnowledgeSource) {
    setDeleteModalError(null);
    setDeleteTarget({ kind: "source", source });
  }

  function openMoveSourceModal(source: KnowledgeSource) {
    setMoveDocTarget(source);
    setMoveDocFolderId(source.folder_id ?? "");
    setMoveDocError(null);
  }

  async function handleConfirmMoveSource(event: React.FormEvent) {
    event.preventDefault();
    if (!moveDocTarget || moveDocSubmitting) return;
    setMoveDocSubmitting(true);
    setMoveDocError(null);
    try {
      const updated = await api.moveKnowledgeSource(
        moveDocTarget.id,
        moveDocFolderId || null
      );
      setSources((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      if (moveDocFolderId) {
        setCollapsedFolders((prev) => ({ ...prev, [moveDocFolderId]: false }));
      }
      setMoveDocTarget(null);
      toast.success("Document moved", updated.title);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to move knowledge source.";
      setMoveDocError(msg);
      toast.error("Failed to move document", msg);
    } finally {
      setMoveDocSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setDeleteModalError(null);
    try {
      if (deleteTarget.kind === "folder") {
        await api.deleteKnowledgeFolder(deleteTarget.folder.id);
        setFolders((prev) =>
          prev.filter((item) => item.id !== deleteTarget.folder.id)
        );
        toast.success("Folder deleted", deleteTarget.folder.name);
      } else {
        await api.deleteKnowledge(deleteTarget.source.id);
        setSources((prev) =>
          prev.filter((item) => item.id !== deleteTarget.source.id)
        );
        toast.success("Document deleted", deleteTarget.source.title);
      }
      setDeleteTarget(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : deleteTarget.kind === "folder"
            ? "Failed to delete knowledge folder."
            : "Failed to delete knowledge source.";
      setDeleteModalError(msg);
      toast.error(
        deleteTarget.kind === "folder"
          ? "Failed to delete folder"
          : "Failed to delete document",
        msg
      );
    } finally {
      setIsDeleting(false);
    }
  }

  function renderSourceRow(source: KnowledgeSource, depth: number) {
    const isDeletingThis =
      isDeleting &&
      deleteTarget?.kind === "source" &&
      deleteTarget.source.id === source.id;
    const isSyncing = syncingId === source.id;
    const isBusy = isDeletingThis || isSyncing;
    const indentPx = 20 + depth * 20;
    const metaLabel = formatSourceMeta(source);

    return (
      <div
        key={source.id}
        style={{ paddingLeft: `${indentPx}px` }}
        className="flex items-center justify-between gap-4 pr-4 py-3.5 transition-colors duration-100 hover:bg-elevated"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
            {source.source_type === "url" ? (
              <Globe className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <FileText className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            )}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <SourceStatusDot
                status={source.status}
                errorMessage={source.error_message}
              />
              <Link
                to={`/knowledge/${source.id}`}
                className="min-w-0 truncate text-sm font-medium text-slate-100 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-primary"
              >
                {source.title}
              </Link>
            </div>
            {source.source_type === "url" && source.source_url ? (
              <a
                href={source.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 block truncate font-mono text-xs text-slate-400 hover:text-slate-200 hover:underline"
              >
                {source.source_url}
              </a>
            ) : (
              <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                {source.content_preview}
              </p>
            )}
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums md:hidden">
              {metaLabel}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-4">
          <span className="hidden font-mono text-xs text-slate-400 tabular-nums md:inline">
            {metaLabel}
          </span>

          <div className="flex items-center gap-1.5">
            {source.source_type === "url" && source.source_url && (
              <Tooltip content="Re-sync URL" side="top">
                <button
                  type="button"
                  onClick={() => void handleSyncSource(source)}
                  disabled={syncingId !== null || isDeletingThis}
                  aria-label={`Re-sync ${source.title}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : ""}`}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </button>
              </Tooltip>
            )}

            <Tooltip content="Move document" side="top">
              <button
                type="button"
                onClick={() => openMoveSourceModal(source)}
                disabled={isBusy}
                aria-label={`Move ${source.title}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink disabled:opacity-50"
              >
                <FolderInput className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tooltip>

            <Tooltip content="Delete document" side="top">
              <button
                type="button"
                onClick={() => openDeleteSourceModal(source)}
                disabled={isBusy}
                aria-label={`Delete ${source.title}`}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${DELETE_ICON_BTN_CLASS}`}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    );
  }

  function renderFolderNode(node: FolderTreeNode): React.ReactNode {
    const isCollapsed = Boolean(collapsedFolders[node.folder.id]);
    const isBusy =
      isDeleting &&
      deleteTarget?.kind === "folder" &&
      deleteTarget.folder.id === node.folder.id;
    const indentPx = 20 + node.depth * 20;

    return (
      <div key={node.folder.id}>
        <div
          style={{ paddingLeft: `${indentPx}px` }}
          className="flex flex-wrap items-center justify-between gap-3 bg-surface/40 pr-5 py-3.5 transition-colors duration-100 hover:bg-elevated"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip
              content={isCollapsed ? "Expand folder" : "Collapse folder"}
              side="top"
            >
              <button
                type="button"
                onClick={() => toggleFolderExpand(node.folder.id)}
                aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${node.folder.name}`}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-card hover:text-ink"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
              </button>
            </Tooltip>

            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-active-nav-border bg-active-nav text-primary">
              {isCollapsed ? (
                <Folder className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              )}
            </span>

            <span className="truncate text-[13px] font-semibold text-ink">
              {node.folder.name}
            </span>

            <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
              {formatDocCount(node.totalDocCount)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Tooltip content="New subfolder" side="top">
              <button
                type="button"
                onClick={() => openCreateFolderModal(node.folder.id)}
                aria-label={`New subfolder inside ${node.folder.name}`}
                className="inline-flex h-7 items-center gap-1 rounded border border-outline bg-card px-2 font-mono text-[11px] text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
              >
                <FolderPlus className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                Sub
              </button>
            </Tooltip>

            <Tooltip content="Add document to folder" side="top">
              <button
                type="button"
                onClick={() => openAddModal(node.folder.id)}
                aria-label={`Add document to ${node.folder.name}`}
                className="inline-flex h-7 items-center gap-1 rounded border border-outline bg-card px-2 font-mono text-[11px] text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
              >
                <Plus className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                Doc
              </button>
            </Tooltip>

            <Tooltip content="Rename folder" side="top">
              <button
                type="button"
                onClick={() => openRenameFolderModal(node.folder)}
                aria-label={`Rename ${node.folder.name}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
              >
                <Pencil className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tooltip>

            <Tooltip content="Move folder" side="top">
              <button
                type="button"
                onClick={() => openMoveFolderModal(node.folder)}
                aria-label={`Move ${node.folder.name}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-outline bg-card text-ink-muted transition-colors duration-100 hover:border-[#2E3650] hover:text-ink"
              >
                <FolderInput className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tooltip>

            <Tooltip content="Delete folder" side="top">
              <button
                type="button"
                onClick={() => openDeleteFolderModal(node)}
                disabled={isBusy}
                aria-label={`Delete folder ${node.folder.name}`}
                className={`inline-flex h-7 w-7 items-center justify-center rounded border ${DELETE_ICON_BTN_CLASS}`}
              >
                <Trash2 className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        </div>

        {!isCollapsed && (
          <>
            {node.children.map((child) => renderFolderNode(child))}
            {node.docs.map((doc) => renderSourceRow(doc, node.depth + 1))}
          </>
        )}
      </div>
    );
  }

  const hasContent =
    trimmedQuery.length > 0
      ? filteredSources.length > 0
      : folders.length > 0 || sources.length > 0;

  return (
    <div className="h-full w-full overflow-y-auto px-4 py-4 md:px-6 md:py-5">
      <div className="mx-auto w-full max-w-[1440px] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] font-medium leading-4 tracking-[0.08em] uppercase text-ink-muted">
              AI ENGINE
            </p>
            <h1 className="mt-0.5 text-2xl font-semibold leading-8 tracking-[-0.02em] text-ink">
              Knowledge
            </h1>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => openCreateFolderModal("")}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-outline bg-card px-3.5 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-[#2E3650] hover:bg-elevated"
            >
              <FolderPlus className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
              New folder
            </button>

            <button
              type="button"
              onClick={() => openAddModal("")}
              className="btn-brand inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-all duration-100"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Add knowledge
            </button>
          </div>
        </div>

        <section
          aria-label="Knowledge summary"
          className="grid grid-cols-1 divide-y divide-outline rounded-lg border border-outline bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <div className="px-5 py-4">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              FOLDERS
            </p>
            <p className="mt-1.5 text-[28px] font-semibold leading-8.5 tracking-[-0.02em] text-ink tabular-nums">
              {loading ? "--" : folders.length}
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              SOURCES
            </p>
            <p className="mt-1.5 text-[28px] font-semibold leading-8.5 tracking-[-0.02em] text-ink tabular-nums">
              {loading ? "--" : sources.length}
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
              TOTAL CHUNKS
            </p>
            <p className="mt-1.5 text-[28px] font-semibold leading-8.5 tracking-[-0.02em] text-ink tabular-nums">
              {loading
                ? "--"
                : sources.reduce((sum, item) => sum + (item.chunk_count ?? 0), 0)}
            </p>
          </div>
        </section>

        <div>
          <label htmlFor="knowledge-search" className="sr-only">
            Search knowledge documents by title or content
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              id="knowledge-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search knowledge by title or preview..."
              className="h-9 w-full rounded-md border border-outline bg-card pr-9 pl-10 text-[13px] text-ink placeholder-ink-muted transition-colors duration-100 focus:border-primary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-[13px] text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => void loadKnowledge(trimmedQuery)}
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
                className="h-14 animate-pulse rounded-lg border border-outline bg-card"
              />
            ))}
          </div>
        )}

        {!loading && !error && !hasContent && trimmedQuery.length > 0 && (
          <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-outline bg-card p-5 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                No documents matching "{trimmedQuery}"
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Clear your search filter to view all folders and documents.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="h-8 rounded-md border border-outline bg-elevated px-3 text-xs font-medium text-ink"
            >
              Reset search
            </button>
          </div>
        )}

        {!loading && !error && !hasContent && trimmedQuery.length === 0 && (
          <EmptyState
            illustration={<KnowledgeEmptyGraphic />}
            title="No knowledge sources"
            description="Organize documentation in nested folders or upload .txt, .md, and .pdf files for RAG grounding."
            action={
              <button
                type="button"
                onClick={() => openAddModal("")}
                className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium transition-all duration-100"
              >
                Add knowledge
              </button>
            }
          />
        )}

        {!loading && hasContent && (
          <div className="rounded-lg border border-outline bg-card divide-y divide-outline [&>*:first-child]:rounded-t-lg [&>*:last-child]:rounded-b-lg">
            <div className="flex items-center justify-between px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">
              <span>Library Tree</span>
              <span className="tabular-nums">
                {folders.length} FOLDERS · {filteredSources.length} SOURCES
              </span>
            </div>

            {roots.map((rootNode) => renderFolderNode(rootNode))}

            {rootDocs.length > 0 && roots.length > 0 && (
              <div className="bg-surface/30 px-4 py-2 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                Root Documents ({rootDocs.length})
              </div>
            )}

            {rootDocs.map((source) => renderSourceRow(source, 0))}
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
                onClick={() => {
                  setMode("text");
                  setModalError(null);
                }}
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
                onClick={() => {
                  setMode("pdf");
                  setModalError(null);
                }}
                className={`border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                  mode === "pdf"
                    ? "border-primary text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("url");
                  setModalError(null);
                }}
                className={`border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-100 ${
                  mode === "url"
                    ? "border-primary text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Website URL
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
              {mode === "url" && (
                <div>
                  <label
                    htmlFor="knowledge-url-input"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Website URL
                  </label>
                  <input
                    id="knowledge-url-input"
                    type="url"
                    value={urlInput}
                    onChange={(event) => setUrlInput(event.target.value)}
                    placeholder="https://klaudsense.co.id"
                    autoFocus
                    className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 font-mono text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="knowledge-title-input"
                  className="block text-[13px] font-medium text-ink"
                >
                  {mode === "url" ? "Title (optional)" : "Title"}
                </label>
                <input
                  id="knowledge-title-input"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={
                    mode === "url"
                      ? "Defaults to page title when left blank"
                      : "e.g., Security & VPC Architecture Notes"
                  }
                  autoFocus={mode !== "url"}
                  className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="knowledge-folder-select"
                  className="block text-[13px] font-medium text-ink"
                >
                  Folder
                </label>
                <RichSelect
                  id="knowledge-folder-select"
                  ariaLabel="Destination folder"
                  value={targetFolderId}
                  onChange={(next) => setTargetFolderId(next)}
                  options={[
                    {
                      value: "",
                      label: "Root (No folder)",
                      sublabel: "Top level",
                    },
                    ...folderOptions.map((opt) => ({
                      value: opt.id,
                      label: opt.name,
                      sublabel: `${opt.label} · ${opt.id}`,
                    })),
                  ]}
                  className="mt-1.5"
                />
              </div>

              {mode === "url" ? (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-outline bg-surface px-3.5 py-3 text-[13px] text-ink transition-colors hover:border-[#2E3650]">
                  <input
                    type="checkbox"
                    checked={crawlSubpages}
                    onChange={(event) => setCrawlSubpages(event.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-outline bg-card accent-primary"
                  />
                  <span>
                    Also import linked pages on the same domain (up to 15 pages)
                  </span>
                </label>
              ) : mode === "text" ? (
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
                    Document file (.txt, .md, or .pdf)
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
                        : "Choose a .txt, .md, or .pdf file"}
                    </span>
                    <span className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {selectedFile
                        ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                        : "Extracts, chunks, and embeds on upload"}
                    </span>
                  </label>
                  <input
                    id="knowledge-file-input"
                    type="file"
                    accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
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
                  className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium disabled:opacity-60"
                >
                  {mode === "url"
                    ? submitting
                      ? "Importing..."
                      : "Import URL"
                    : submitting
                      ? "Indexing..."
                      : "Add source"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {folderModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="folder-modal-title"
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setFolderModalOpen(false)}
            aria-hidden="true"
          />

          <div className="relative z-10 w-full max-w-md rounded-lg border border-outline bg-card">
            <div className="flex items-center justify-between border-b border-outline px-5 py-4">
              <div>
                <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                  KNOWLEDGE FOLDERS
                </p>
                <h2
                  id="folder-modal-title"
                  className="mt-0.5 text-base font-semibold tracking-[-0.015em] text-ink"
                >
                  {folderModalMode === "create"
                    ? "Create folder"
                    : folderModalMode === "rename"
                      ? "Rename folder"
                      : "Move folder"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                aria-label="Close folder modal"
                className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleFolderSubmit(e)}
              className="space-y-4 p-5"
            >
              {folderModalMode !== "move" && (
                <div>
                  <label
                    htmlFor="folder-name-input"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Folder name
                  </label>
                  <input
                    id="folder-name-input"
                    type="text"
                    value={folderNameInput}
                    onChange={(event) => setFolderNameInput(event.target.value)}
                    placeholder="e.g., Security Policies"
                    autoFocus
                    className="mt-1.5 h-9 w-full rounded-md border border-outline bg-surface px-3 text-[13px] text-ink placeholder-ink-muted focus:border-primary focus:outline-none"
                  />
                </div>
              )}

              {folderModalMode === "create" && (
                <div>
                  <label
                    htmlFor="folder-parent-select"
                    className="block text-[13px] font-medium text-ink"
                  >
                    Parent folder
                  </label>
                  <RichSelect
                    id="folder-parent-select"
                    ariaLabel="Parent folder"
                    value={folderParentInput}
                    onChange={(next) => setFolderParentInput(next)}
                    options={[
                      {
                        value: "",
                        label: "Root (No folder)",
                        sublabel: "Top level",
                      },
                      ...folderOptions.map((opt) => ({
                        value: opt.id,
                        label: opt.name,
                        sublabel: `${opt.label} · ${opt.id}`,
                      })),
                    ]}
                    className="mt-1.5"
                  />
                </div>
              )}

              {folderModalMode === "move" && activeFolder && (
                <div>
                  <p className="mb-2 text-[13px] font-medium text-ink">
                    Select destination folder
                  </p>
                  <FolderTreePicker
                    key={activeFolder.id}
                    folders={folders}
                    selectedFolderId={folderParentInput}
                    currentFolderId={activeFolder.parent_id}
                    blockedFolderIds={blockedMoveParents}
                    rootLabel="Root (No folder)"
                    ariaLabel="Destination parent folder"
                    onSelect={setFolderParentInput}
                  />
                </div>
              )}

              {folderModalError && (
                <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {folderModalError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-outline pt-4">
                <button
                  type="button"
                  onClick={() => setFolderModalOpen(false)}
                  className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    folderSubmitting ||
                    (folderModalMode === "move" &&
                      activeFolder !== null &&
                      folderParentInput === (activeFolder.parent_id ?? ""))
                  }
                  className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium disabled:opacity-60"
                >
                  {folderSubmitting
                    ? "Saving..."
                    : folderModalMode === "create"
                      ? "Create folder"
                      : folderModalMode === "rename"
                        ? "Rename"
                        : "Move"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {moveDocTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-doc-modal-title"
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMoveDocTarget(null)}
            aria-hidden="true"
          />

          <div className="relative z-10 w-full max-w-md rounded-lg border border-outline bg-card">
            <div className="flex items-center justify-between border-b border-outline px-5 py-4">
              <div className="min-w-0 pr-3">
                <p className="font-mono text-[11px] font-medium tracking-[0.08em] uppercase text-ink-muted">
                  MOVE DOCUMENT
                </p>
                <h2
                  id="move-doc-modal-title"
                  className="mt-0.5 truncate text-base font-semibold tracking-[-0.015em] text-ink"
                >
                  {moveDocTarget.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setMoveDocTarget(null)}
                aria-label="Close move document modal"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmMoveSource(e)}
              className="space-y-4 p-5"
            >
              <div>
                <p className="mb-2 text-[13px] font-medium text-ink">
                  Select destination folder
                </p>

                <FolderTreePicker
                  key={moveDocTarget.id}
                  folders={folders}
                  selectedFolderId={moveDocFolderId}
                  currentFolderId={moveDocTarget.folder_id}
                  rootLabel="Root (No folder)"
                  ariaLabel="Destination folder"
                  onSelect={setMoveDocFolderId}
                />
              </div>

              {moveDocError && (
                <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {moveDocError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-outline pt-4">
                <button
                  type="button"
                  onClick={() => setMoveDocTarget(null)}
                  className="h-9 rounded-md border border-outline bg-elevated px-3.5 text-[13px] font-medium text-ink hover:border-[#2E3650]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    moveDocSubmitting ||
                    moveDocFolderId === (moveDocTarget.folder_id ?? "")
                  }
                  className="btn-brand h-9 rounded-md px-4 text-[13px] font-medium disabled:opacity-60"
                >
                  {moveDocSubmitting ? "Moving..." : "Move"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <DeleteConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === "folder" ? "Delete folder" : "Delete document"
        }
        targetName={
          deleteTarget?.kind === "folder"
            ? deleteTarget.folder.name
            : (deleteTarget?.source.title ?? "")
        }
        description={
          deleteTarget?.kind === "folder"
            ? deleteTarget.childFolderCount > 0 || deleteTarget.docCount > 0
              ? `This folder currently contains ${deleteTarget.childFolderCount} ${deleteTarget.childFolderCount === 1 ? "nested subfolder" : "nested subfolders"} and ${deleteTarget.docCount} ${deleteTarget.docCount === 1 ? "document" : "documents"}. Empty it before deleting or confirm to check.`
              : "Deleting this empty folder removes it permanently from your workspace library."
            : "Deleting this knowledge source permanently removes its indexed chunks and detaches it from all agents."
        }
        confirmLabel={
          deleteTarget?.kind === "folder" ? "Delete folder" : "Delete document"
        }
        isDeleting={isDeleting}
        error={deleteModalError}
        onCancel={() => {
          if (!isDeleting) {
            setDeleteTarget(null);
            setDeleteModalError(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
