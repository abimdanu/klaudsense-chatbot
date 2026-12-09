import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
} from "lucide-react";
import type { KnowledgeFolder, KnowledgeSource } from "../../types/kaio";
import { formatDocCount, formatSourceMeta } from "../../utils/format";
import {
  buildKnowledgeTree,
  collectEnabledCountsByFolder,
  resolveEffectiveSourceState,
  type FolderTreeNode,
} from "../../utils/knowledgeTree";
import { SourceStatusDot } from "../ui/SourceStatusDot";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface KnowledgeTabProps {
  sources: KnowledgeSource[];
  folders: KnowledgeFolder[];
  folderRules: Record<string, boolean>;
  docOverrides: Record<string, boolean>;
  busyId: string | null;
  onToggleSource: (knowledgeId: string, enabled: boolean) => void;
  onToggleFolder: (folderId: string, enabled: boolean) => void;
}

export function KnowledgeTab({
  sources,
  folders,
  folderRules,
  docOverrides,
  busyId,
  onToggleSource,
  onToggleFolder,
}: KnowledgeTabProps) {
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  const { roots, rootDocs, folderById } = useMemo(
    () => buildKnowledgeTree(folders, sources),
    [folders, sources]
  );

  const effectiveCount = useMemo(
    () =>
      sources.filter(
        (src) =>
          resolveEffectiveSourceState(src, docOverrides, folderRules, folderById)
            .enabled
      ).length,
    [sources, docOverrides, folderRules, folderById]
  );

  const enabledCountByFolder = useMemo(
    () =>
      collectEnabledCountsByFolder(roots, docOverrides, folderRules, folderById),
    [roots, docOverrides, folderRules, folderById]
  );

  if (sources.length === 0 && folders.length === 0) {
    return (
      <div className="rounded-lg border border-outline bg-card p-6">
        <h2 className="text-sm font-semibold text-ink">No knowledge sources</h2>
        <p className="mt-1 text-[13px] text-ink-muted">
          Add documents or folders in the Knowledge library to enable RAG grounding for this agent.
        </p>
      </div>
    );
  }

  function toggleExpand(folderId: string) {
    setCollapsedFolders((prev) => ({
      ...prev,
      [folderId]: !prev[folderId],
    }));
  }

  function renderSourceRow(source: KnowledgeSource, depth: number) {
    const state = resolveEffectiveSourceState(
      source,
      docOverrides,
      folderRules,
      folderById
    );
    const isBusy = busyId === source.id;
    const indentPx = 20 + depth * 20;
    const metaLabel = formatSourceMeta(source);

    return (
      <div
        key={source.id}
        style={{ paddingLeft: `${indentPx}px` }}
        className="flex items-center justify-between gap-4 pr-5 py-3.5"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
            <FileText className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <SourceStatusDot
                status={source.status}
                errorMessage={source.error_message}
              />
              <span className="truncate text-sm font-medium text-slate-100">
                {source.title}
              </span>
            </div>
            <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
              {source.content_preview}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums md:hidden">
              {metaLabel}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-4">
          <span className="hidden font-mono text-xs text-slate-400 tabular-nums md:inline">
            {metaLabel}
          </span>
          <ToggleSwitch
            label={`Toggle ${source.title}`}
            checked={state.enabled}
            disabled={isBusy || busyId !== null}
            onChange={(next) => onToggleSource(source.id, next)}
          />
        </div>
      </div>
    );
  }

  function renderFolderNode(node: FolderTreeNode): React.ReactNode {
    const isCollapsed = Boolean(collapsedFolders[node.folder.id]);
    const isEmptyFolder = node.totalDocCount === 0;
    const enabledInNode = enabledCountByFolder.get(node.folder.id) ?? 0;
    const isFolderActive = !isEmptyFolder && enabledInNode === node.totalDocCount;
    const isBusy = busyId === node.folder.id;
    const indentPx = 20 + node.depth * 20;

    return (
      <div key={node.folder.id}>
        <div
          style={{ paddingLeft: `${indentPx}px` }}
          className="flex items-center justify-between gap-4 bg-surface/40 pr-5 py-3.5"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => toggleExpand(node.folder.id)}
              aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${node.folder.name}`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-elevated hover:text-ink"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
            </button>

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

          <ToggleSwitch
            label={`Toggle folder ${node.folder.name}`}
            checked={isFolderActive}
            disabled={isBusy || busyId !== null || isEmptyFolder}
            disabledTooltip={isEmptyFolder ? "Folder is empty" : undefined}
            onChange={(next) => onToggleFolder(node.folder.id, next)}
          />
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

  return (
    <section className="rounded-lg border border-outline bg-card divide-y divide-outline">
      <div className="flex items-center justify-between px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Knowledge Grounding</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Toggle folders or individual documents available to this agent.
          </p>
        </div>
        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
          {effectiveCount} / {sources.length} ACTIVE
        </span>
      </div>

      {roots.map((rootNode) => renderFolderNode(rootNode))}

      {rootDocs.map((source) => renderSourceRow(source, 0))}
    </section>
  );
}
