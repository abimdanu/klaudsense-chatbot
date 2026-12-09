import type { KnowledgeFolder, KnowledgeSource } from "../types/kaio";

export interface FolderTreeNode {
  folder: KnowledgeFolder;
  depth: number;
  children: FolderTreeNode[];
  docs: KnowledgeSource[];
  totalDocCount: number;
}

export interface FolderOption {
  id: string;
  name: string;
  label: string;
  depth: number;
}

export interface EffectiveSourceState {
  enabled: boolean;
  mode:
    | "override_on"
    | "override_off"
    | "inherited_on"
    | "inherited_off"
    | "default_off";
  originFolderName?: string;
}

export interface FolderRuleState {
  enabled: boolean;
  isExplicit: boolean;
  inheritedFromName?: string;
}

export function buildKnowledgeTree(
  folders: KnowledgeFolder[],
  sources: KnowledgeSource[]
): { roots: FolderTreeNode[]; rootDocs: KnowledgeSource[]; folderById: Map<string, KnowledgeFolder> } {
  const folderById = new Map<string, KnowledgeFolder>();
  for (const folder of folders) {
    folderById.set(folder.id, folder);
  }

  const childrenByParent = new Map<string | null, KnowledgeFolder[]>();
  for (const folder of folders) {
    const parentKey =
      folder.parent_id && folderById.has(folder.parent_id) ? folder.parent_id : null;
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(folder);
    childrenByParent.set(parentKey, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  const docsByFolder = new Map<string | null, KnowledgeSource[]>();
  for (const source of sources) {
    const folderKey =
      source.folder_id && folderById.has(source.folder_id) ? source.folder_id : null;
    const list = docsByFolder.get(folderKey) ?? [];
    list.push(source);
    docsByFolder.set(folderKey, list);
  }

  function buildNode(folder: KnowledgeFolder, depth: number): FolderTreeNode {
    const childFolders = childrenByParent.get(folder.id) ?? [];
    const childNodes = childFolders.map((child) => buildNode(child, depth + 1));
    const docs = docsByFolder.get(folder.id) ?? [];
    const childDocsTotal = childNodes.reduce(
      (sum, node) => sum + node.totalDocCount,
      0
    );
    return {
      folder,
      depth,
      children: childNodes,
      docs,
      totalDocCount: docs.length + childDocsTotal,
    };
  }

  const rootFolders = childrenByParent.get(null) ?? [];
  return {
    roots: rootFolders.map((folder) => buildNode(folder, 0)),
    rootDocs: docsByFolder.get(null) ?? [],
    folderById,
  };
}

export function getFolderOptions(folders: KnowledgeFolder[]): FolderOption[] {
  const { roots } = buildKnowledgeTree(folders, []);
  const options: FolderOption[] = [];

  function walk(node: FolderTreeNode, prefix: string[]) {
    const path = [...prefix, node.folder.name];
    options.push({
      id: node.folder.id,
      name: node.folder.name,
      label: path.join(" / "),
      depth: node.depth,
    });
    for (const child of node.children) {
      walk(child, path);
    }
  }

  for (const root of roots) {
    walk(root, []);
  }
  return options;
}

export function getDescendantFolderIds(
  folders: KnowledgeFolder[],
  rootFolderId: string
): Set<string> {
  const blocked = new Set<string>([rootFolderId]);
  let added = true;
  while (added) {
    added = false;
    for (const folder of folders) {
      if (folder.parent_id && blocked.has(folder.parent_id) && !blocked.has(folder.id)) {
        blocked.add(folder.id);
        added = true;
      }
    }
  }
  return blocked;
}

export function resolveFolderRuleState(
  folder: KnowledgeFolder,
  folderRules: Record<string, boolean>,
  folderById: Map<string, KnowledgeFolder>
): FolderRuleState {
  if (Object.prototype.hasOwnProperty.call(folderRules, folder.id)) {
    return {
      enabled: folderRules[folder.id],
      isExplicit: true,
    };
  }

  const seen = new Set<string>([folder.id]);
  let currParentId = folder.parent_id;
  while (currParentId && !seen.has(currParentId) && seen.size < 32) {
    seen.add(currParentId);
    const parent = folderById.get(currParentId);
    if (!parent) break;
    if (Object.prototype.hasOwnProperty.call(folderRules, parent.id)) {
      return {
        enabled: folderRules[parent.id],
        isExplicit: false,
        inheritedFromName: parent.name,
      };
    }
    currParentId = parent.parent_id;
  }

  return {
    enabled: false,
    isExplicit: false,
  };
}

export function resolveEffectiveSourceState(
  source: KnowledgeSource,
  docOverrides: Record<string, boolean>,
  folderRules: Record<string, boolean>,
  folderById: Map<string, KnowledgeFolder>
): EffectiveSourceState {
  if (Object.prototype.hasOwnProperty.call(docOverrides, source.id)) {
    const explicit = docOverrides[source.id];
    return {
      enabled: explicit,
      mode: explicit ? "override_on" : "override_off",
    };
  }

  const seen = new Set<string>();
  let currFolderId = source.folder_id ?? null;
  while (currFolderId && !seen.has(currFolderId) && seen.size < 32) {
    seen.add(currFolderId);
    const folder = folderById.get(currFolderId);
    if (!folder) break;
    if (Object.prototype.hasOwnProperty.call(folderRules, folder.id)) {
      const inherited = folderRules[folder.id];
      return {
        enabled: inherited,
        mode: inherited ? "inherited_on" : "inherited_off",
        originFolderName: folder.name,
      };
    }
    currFolderId = folder.parent_id;
  }

  return {
    enabled: false,
    mode: "default_off",
  };
}

export function computeEffectiveKnowledgeIds(
  sources: KnowledgeSource[],
  folders: KnowledgeFolder[],
  docOverrides: Record<string, boolean>,
  folderRules: Record<string, boolean>
): string[] {
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  return sources
    .filter(
      (source) =>
        resolveEffectiveSourceState(source, docOverrides, folderRules, folderById)
          .enabled
    )
    .map((source) => source.id);
}

export function collectEnabledCountsByFolder(
  roots: FolderTreeNode[],
  docOverrides: Record<string, boolean>,
  folderRules: Record<string, boolean>,
  folderById: Map<string, KnowledgeFolder>
): Map<string, number> {
  const counts = new Map<string, number>();

  function walk(node: FolderTreeNode): number {
    let enabledHere = 0;
    for (const doc of node.docs) {
      if (resolveEffectiveSourceState(doc, docOverrides, folderRules, folderById).enabled) {
        enabledHere += 1;
      }
    }
    for (const child of node.children) {
      enabledHere += walk(child);
    }
    counts.set(node.folder.id, enabledHere);
    return enabledHere;
  }

  for (const root of roots) {
    walk(root);
  }
  return counts;
}
