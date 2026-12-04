import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
} from "lucide-react";
import type { KnowledgeFolder, KnowledgeSource } from "../../types/kaio";
import {
  buildKnowledgeTree,
  resolveEffectiveSourceState,
  resolveFolderRuleState,
  type FolderTreeNode,
} from "../../utils/knowledgeTree";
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

    return (
      <div
        key={source.id}
        style={{ paddingLeft: `${indentPx}px` }}
        className="flex items-start justify-between gap-4 pr-5 py-3.5"
      >
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline bg-surface text-ink-muted">
            <FileText className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-ink">
                {source.title}
              </span>
              <span className="rounded-sm border border-outline bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-muted">
                {source.source_type}
              </span>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {source.chunk_count} chunks
              </span>
              <span
                className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                  source.status === "ready"
                    ? "border-outline bg-surface text-success"
                    : "border-outline bg-surface text-ink-muted"
                }`}
              >
                {source.status}
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-4.5 text-ink-muted">
              {source.content_preview}
            </p>
          </div>
        </div>

        <div className="pt-0.5">
          <ToggleSwitch
            label={`Toggle ${source.title}`}
            checked={state.enabled}
            disabled={isBusy}
            onChange={(next) => onToggleSource(source.id, next)}
          />
        </div>
      </div>
    );
  }

  function renderFolderNode(node: FolderTreeNode): React.ReactNode {
    const rule = resolveFolderRuleState(node.folder, folderRules, folderById);
    const isCollapsed = Boolean(collapsedFolders[node.folder.id]);
    const isBusy = busyId === node.folder.id;
    const indentPx = 20 + node.depth * 20;

    return (
      <div key={node.folder.id}>
        <div
          style={{ paddingLeft: `${indentPx}px` }}
          className="flex items-center justify-between gap-4 bg-surface/40 pr-5 py-3"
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

            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              ({node.totalDocCount})
            </span>
          </div>

          <ToggleSwitch
            label={`Toggle folder ${node.folder.name}`}
            checked={rule.enabled}
            disabled={isBusy}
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
