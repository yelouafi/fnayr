import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  Image,
  Box,
  Film,
  Music,
  FileIcon,
  RefreshCw,
  FolderOpen,
  Plus,
  Palette,
  Trash2,
  AlertTriangle,
  Pencil,
  Replace,
  Unlink2,
  Link2,
  X,
} from "lucide-react";
import {
  createDefaultMaterialAsset,
  stringifyMaterialAsset,
} from "@fnayr/three-engine";
import {
  useEditorCommandStack,
  useAssetManifestStore,
  useAllAssetDiagnostics,
  useEntities,
  useEditorDragIntent,
  useEditorWorld,
  useEditorStore,
  useInspectedAsset,
  useProjectFolder,
  useProjectFolderActions,
  useReloadAsset,
  useThumbnailCache,
} from "./EditorReactContext";
import type { ProjectFolder, TreeNode } from "@fnayr/editor-assets";
import type { ThumbnailCache } from "@fnayr/editor-assets";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import {
  assetTypeForFile,
  clearProjectAssetReferences,
  deleteProjectAsset,
  getAssetUrisForFile,
  getStableUriForFile,
  inferAssetType,
  isTypeCompatible,
  moveProjectAsset,
  replaceProjectAssetReferences,
  type AssetType,
} from "@fnayr/editor-assets";
import { upsertImportedFileAsset } from "@fnayr/editor-assets";
import { uniqueMaterialPath } from "@fnayr/editor-assets";
import { FNAYR_ASSET_MIME, assetTypeDragMime } from "@fnayr/editor-assets";
import type { GltfSubAsset, GltfSubAssetKind } from "@fnayr/editor-assets";
import {
  findAssetUsages,
  type AssetUsage,
  type EditorDragIntentValue,
} from "@fnayr/editor-core";
import {
  assetPathInFolder,
  resolveEditorDropAction,
} from "./editorDropActions";
import {
  AssetDiagnosticIcon,
  assetDiagnosticStatusClass,
  assetDiagnosticsTitle,
  getDiagnosticsForAssetUris,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import { useAssetInspectionActions } from "./AssetInspectorContext";
import type { AssetDiagnostic } from "@fnayr/editor-assets";

export { getDiagnosticsForAssetUris } from "./AssetDiagnosticsBadge";

function openProjectFolderLabel(projectFolder: ProjectFolder): string {
  switch (projectFolder.status) {
    case "opening":
      return "Opening Project Folder...";
    case "unsupported":
      return "Unsupported Browser";
    case "permission-denied":
      return "Reconnect Project Folder...";
    case "invalid":
      return "Invalid Project Folder";
    default:
      return "Open Project Folder...";
  }
}

export type FolderOption = {
  path: string;
  name: string;
  depth: number;
  children: FolderContentNode[];
  fileCount: number;
  parentPath?: string;
  sourcePath?: string;
  sourceName?: string;
  virtualKind?: "glb";
};

export type GltfSubAssetItem = {
  kind: "gltf-subasset";
  path: string;
  name: string;
  parentPath: string;
  parentName: string;
  stableUri: string;
  subAsset: GltfSubAsset;
};

export type FolderContentNode = TreeNode | GltfSubAssetItem;

const ASSET_BROWSER_FILE_DRAG_MIME =
  "application/x-fnayr-asset-browser-file";

type AssetActionKind = "replace" | "clear" | "delete";

type AssetActionState = {
  kind: AssetActionKind;
  path: string;
  input: string;
  busy: boolean;
  error: string | null;
};

type AssetActionContext = {
  path: string;
  assetType: AssetType | null;
  uris: string[];
  rawUsages: AssetUsage[];
  stableUsages: AssetUsage[];
  usages: AssetUsage[];
  catalogEntries: { id: string; label: string; stableUri: string }[];
  manifestEntries: string[];
  manifestDependencies: string[];
};

type AssetActionPreview = {
  canConfirm: boolean;
  replacementUri?: string;
  replacementPath?: string;
  replacementType?: AssetType | null;
  typeWarning?: string | null;
};

type AssetActionStatus = {
  tone: "success" | "error";
  message: string;
};

type CreateMaterialActionState = {
  name: string;
  busy: boolean;
  error: string | null;
};

type AssetMoveConflictState = {
  sourcePath: string;
  targetPath: string;
  busy: boolean;
  error: string | null;
};

export type AssetBrowserDropIndicatorState = {
  importDropActive: boolean;
  moveDropTargetPath: string | null;
};

export function getAssetBrowserDropIndicatorState(
  dragIntent: EditorDragIntentValue | null
): AssetBrowserDropIndicatorState {
  const action = resolveEditorDropAction(dragIntent);
  if (action.kind === "import-assets") {
    return { importDropActive: true, moveDropTargetPath: null };
  }
  if (action.kind === "move-asset") {
    return {
      importDropActive: false,
      moveDropTargetPath: action.targetFolderPath,
    };
  }
  return { importDropActive: false, moveDropTargetPath: null };
}

const gltfSubAssetKindOrder: GltfSubAssetKind[] = [
  "scene",
  "node",
  "mesh",
  "material",
  "animation",
  "camera",
  "skin",
  "texture",
  "image",
];

function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAssetType(value: unknown): value is AssetType {
  return (
    value === "texture" ||
    value === "glb" ||
    value === "material" ||
    value === "videoClip" ||
    value === "audioClip"
  );
}

function isGltfSubAssetKind(value: unknown): value is GltfSubAssetKind {
  return gltfSubAssetKindOrder.includes(value as GltfSubAssetKind);
}

function countFiles(nodes: TreeNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === "file") {
      count++;
    } else {
      count += countFiles(node.children);
    }
  }
  return count;
}

export function virtualGltfFolderPath(path: string): string {
  return `${path}::contents`;
}

function fileNameForPath(path: string): string {
  return path.split("/").pop() ?? path;
}

function folderPathForFile(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

export function normalizeAssetMovePath(
  currentPath: string,
  input: string
): string | null {
  const nextPath = normalizeAssetMovePathCandidate(currentPath, input);
  return nextPath && nextPath !== currentPath ? nextPath : null;
}

export function normalizeAssetRenamePath(
  currentPath: string,
  input: string
): string | null {
  const trimmed = input.trim().replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("/") || trimmed.includes("\\")) {
    return null;
  }

  return normalizeAssetMovePath(currentPath, trimmed);
}

function normalizeAssetMovePathCandidate(
  currentPath: string,
  input: string
): string | null {
  const trimmed = input.trim().replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("..")) {
    return null;
  }

  return trimmed.includes("/")
    ? trimmed
    : [folderPathForFile(currentPath), trimmed].filter(Boolean).join("/");
}

function hasAssetFileDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(
    ASSET_BROWSER_FILE_DRAG_MIME
  );
}

function getAssetFileDragPath(dataTransfer: DataTransfer): string | null {
  const path = dataTransfer.getData(ASSET_BROWSER_FILE_DRAG_MIME).trim();
  return path && !path.includes("..") ? path : null;
}

function treeContainsFile(nodes: readonly TreeNode[], path: string): boolean {
  for (const node of nodes) {
    if (node.kind === "file" && node.path === path) {
      return true;
    }
    if (node.kind === "directory" && treeContainsFile(node.children, path)) {
      return true;
    }
  }
  return false;
}

function stableUriForPathIfCataloged(
  assetManifestStore: AssetManifestStore,
  pathOrUri: string
): string {
  if (pathOrUri.startsWith("asset:")) {
    return pathOrUri;
  }
  const resolvedUri = assetManifestStore.resolveCatalogUri(pathOrUri);
  const entry =
    assetManifestStore.getEntryByUri(resolvedUri) ??
    assetManifestStore.getEntryByUri(pathOrUri);
  return entry ? assetManifestStore.stableUriForEntry(entry) : pathOrUri;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function actionLabel(kind: AssetActionKind): string {
  switch (kind) {
    case "replace":
      return "Replace Scene References";
    case "clear":
      return "Clear Scene References";
    case "delete":
      return "Delete Asset";
  }
}

function actionConfirmLabel(kind: AssetActionKind): string {
  switch (kind) {
    case "replace":
      return "Replace";
    case "clear":
      return "Clear";
    case "delete":
      return "Delete";
  }
}

function actionIcon(kind: AssetActionKind, size = 14) {
  const props = { size, strokeWidth: 1.75 };
  switch (kind) {
    case "replace":
      return <Replace {...props} />;
    case "clear":
      return <Unlink2 {...props} />;
    case "delete":
      return <Trash2 {...props} />;
  }
}

function createGltfSubAssetItems(
  source: TreeNode & { kind: "file" },
  assetManifestStore: AssetManifestStore
): GltfSubAssetItem[] {
  const stableUri = getStableUriForFile(assetManifestStore, source.path);
  return getGltfSubAssets(assetManifestStore, source.path).map((subAsset) => ({
    kind: "gltf-subasset",
    path: `${source.path}#${subAsset.id}`,
    name: subAsset.label,
    parentPath: source.path,
    parentName: source.name,
    stableUri,
    subAsset,
  }));
}

function createVirtualGltfFolder(
  source: TreeNode & { kind: "file" },
  assetManifestStore: AssetManifestStore,
  depth: number
): FolderOption | null {
  const children = createGltfSubAssetItems(source, assetManifestStore);
  if (children.length === 0) {
    return null;
  }

  return {
    path: virtualGltfFolderPath(source.path),
    name: source.name,
    depth,
    children,
    fileCount: children.length,
    parentPath: folderPathForFile(source.path),
    sourcePath: source.path,
    sourceName: source.name,
    virtualKind: "glb",
  };
}

export type BreadcrumbItem = {
  path: string;
  label: string;
};

export function createFolderBreadcrumbs(
  option: FolderOption,
  assetRootName: string | null
): BreadcrumbItem[] {
  const rootLabel = assetRootName ?? "Project";
  const breadcrumbs: BreadcrumbItem[] = [{ path: "", label: rootLabel }];
  const path =
    option.virtualKind === "glb"
      ? folderPathForFile(option.sourcePath ?? "")
      : option.path;

  if (path) {
    let current = "";
    for (const segment of path.split("/")) {
      current = current ? `${current}/${segment}` : segment;
      breadcrumbs.push({ path: current, label: segment });
    }
  }

  if (option.virtualKind === "glb") {
    breadcrumbs.push({
      path: option.path,
      label: option.sourceName ?? option.name,
    });
  }

  return breadcrumbs;
}

export function buildFolderOptions(
  nodes: TreeNode[],
  assetManifestStore: AssetManifestStore,
  depth = 0
): FolderOption[] {
  const folders: FolderOption[] = [];
  for (const node of nodes) {
    if (node.kind === "directory") {
      folders.push({
        path: node.path,
        name: node.name,
        depth,
        children: node.children,
        fileCount: countFiles(node.children),
        parentPath: folderPathForFile(node.path),
      });
      folders.push(
        ...buildFolderOptions(node.children, assetManifestStore, depth + 1)
      );
    } else if (inferAssetType(node.name) === "glb") {
      const virtualFolder = createVirtualGltfFolder(
        node,
        assetManifestStore,
        depth
      );
      if (virtualFolder) {
        folders.push(virtualFolder);
      }
    }
  }
  return folders;
}

function getGltfSubAssets(
  assetManifestStore: AssetManifestStore,
  path: string
): GltfSubAsset[] {
  const entry = assetManifestStore.getEntryByUri(path);
  const gltf = isRecord(entry?.meta?.gltf) ? entry.meta.gltf : undefined;
  const subAssets = Array.isArray(gltf?.subAssets) ? gltf.subAssets : [];
  return subAssets.filter((subAsset): subAsset is GltfSubAsset => {
    if (!isRecord(subAsset)) {
      return false;
    }
    return (
      isGltfSubAssetKind(subAsset.kind) &&
      typeof subAsset.id === "string" &&
      typeof subAsset.label === "string"
    );
  });
}

function canDragGltfSubAsset(subAsset: GltfSubAsset): boolean {
  return subAsset.kind === "node" || subAsset.kind === "mesh";
}

function gltfSubAssetDetail(subAsset: GltfSubAsset): string {
  switch (subAsset.kind) {
    case "scene":
      return subAsset.nodes ? `${subAsset.nodes.length} nodes` : "scene";
    case "node":
      return subAsset.mesh !== undefined ? `mesh ${subAsset.mesh}` : "node";
    case "mesh":
      return subAsset.primitiveCount !== undefined
        ? `${subAsset.primitiveCount} primitives`
        : "mesh";
    case "material":
      return "material";
    case "animation":
      return subAsset.channelCount !== undefined
        ? `${subAsset.channelCount} channels`
        : "animation";
    case "camera":
      return subAsset.cameraType ?? "camera";
    case "skin":
      return subAsset.jointCount !== undefined
        ? `${subAsset.jointCount} joints`
        : "skin";
    case "texture":
      return subAsset.source !== undefined
        ? `image ${subAsset.source}`
        : "texture";
    case "image":
      return subAsset.mimeType ?? subAsset.uri ?? "image";
  }
}

function iconForFile(name: string, size = 14) {
  const type = inferAssetType(name);
  const props = { size, strokeWidth: 1.75 };
  switch (type) {
    case "texture":
      return <Image {...props} />;
    case "glb":
      return <Box {...props} />;
    case "videoClip":
      return <Film {...props} />;
    case "audioClip":
      return <Music {...props} />;
    case "material":
      return <Palette {...props} />;
    default:
      return <FileIcon {...props} />;
  }
}

function AssetCardChip({
  children,
  className,
  testId,
  title,
}: {
  children: React.ReactNode;
  className?: string;
  testId?: string;
  title?: string;
}) {
  return (
    <span
      data-testid={testId}
      title={title}
      className={`inline-flex h-4 min-w-4 items-center justify-center gap-0.5 rounded border px-1 text-[10px] font-medium leading-none shadow-sm ${
        className ?? ""
      }`}
    >
      {children}
    </span>
  );
}

type FileEntryProps = {
  node: TreeNode & { kind: "file" };
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  diagnostics: AssetDiagnostic[];
  usageCount: number;
  onDelete: (path: string) => void;
  onRename: (path: string, nextName: string) => Promise<void>;
  onClearReferences: (path: string) => void;
  onReplaceReferences: (path: string) => void;
  onInspectFile: (path: string, assetType: AssetType | null) => void;
  onOpenContainer: (path: string) => void;
  selected: boolean;
};

function FileEntry({
  node,
  thumbnailCache,
  assetManifestStore,
  diagnostics,
  usageCount,
  onDelete,
  onRename,
  onClearReferences,
  onReplaceReferences,
  onInspectFile,
  onOpenContainer,
  selected,
}: FileEntryProps) {
  const store = useEditorStore();
  const thumb = thumbnailCache.getThumbnail(node.path);
  const catalogEntry = assetManifestStore.getEntryByUri(node.path);
  const subAssets = getGltfSubAssets(assetManifestStore, node.path);
  const inferredAssetType = inferAssetType(node.name);
  const assetType = isAssetType(catalogEntry?.type)
    ? catalogEntry.type
    : inferredAssetType;
  const stableUri = catalogEntry
    ? assetManifestStore.stableUriForEntry(catalogEntry)
    : node.path;
  const isGltfContainer = assetType === "glb" && subAssets.length > 0;
  const diagnosticStatus = getWorstDiagnosticStatus(diagnostics);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(node.name);
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!renaming) {
      setRenameDraft(node.name);
      setRenameError(null);
    }
  }, [node.name, renaming]);

  useEffect(() => {
    if (!renaming) {
      return;
    }
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renaming]);

  const beginRename = () => {
    setRenameDraft(node.name);
    setRenameError(null);
    setRenaming(true);
  };

  const cancelRename = () => {
    setRenameDraft(node.name);
    setRenameError(null);
    setRenaming(false);
  };

  const commitRename = async () => {
    const nextName = renameDraft.trim();
    if (nextName === node.name) {
      cancelRename();
      return;
    }
    if (!normalizeAssetRenamePath(node.path, nextName)) {
      setRenameError("Use a file name, not a path");
      return;
    }

    try {
      await onRename(node.path, nextName);
      setRenaming(false);
      setRenameError(null);
    } catch (error) {
      setRenameError(errorMessage(error, "Rename failed"));
    }
  };

  const setFileDragPayload = (e: React.DragEvent, subAsset?: GltfSubAsset) => {
    const inferredType = inferAssetType(node.name);
    const type = catalogEntry?.type ?? inferredType;
    const data = JSON.stringify({
      id: catalogEntry?.id,
      path: node.path,
      uri: stableUri,
      type,
      sub: subAsset?.id,
      label: subAsset?.label,
    });
    e.dataTransfer.setData(FNAYR_ASSET_MIME, data);
    const typeMime = assetTypeDragMime(type);
    if (typeMime) {
      e.dataTransfer.setData(typeMime, "1");
    }
    if (!subAsset) {
      e.dataTransfer.setData(ASSET_BROWSER_FILE_DRAG_MIME, node.path);
    }
    e.dataTransfer.effectAllowed = subAsset ? "copy" : "copyMove";
    store.beginDragIntent({
      kind: "asset",
      source: "asset-browser",
      path: node.path,
      uri: stableUri,
      assetType: type,
      ...(subAsset
        ? { sub: subAsset.id, label: subAsset.label }
        : { label: node.name }),
      effect: "copy",
    });
  };

  return (
    <div className="w-[132px] shrink-0">
      <div
        data-testid={`asset-entry-${testIdPart(node.path)}`}
        draggable={!renaming}
        onDragStart={(e) => setFileDragPayload(e)}
        onDragEnd={() => store.clearDragIntent()}
        onClick={() => {
          if (!renaming) {
            onInspectFile(node.path, assetType);
          }
        }}
        onDoubleClick={() => {
          if (!renaming && isGltfContainer) {
            onOpenContainer(virtualGltfFolderPath(node.path));
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "F2" && !renaming) {
            event.preventDefault();
            event.stopPropagation();
            beginRename();
          }
        }}
        tabIndex={0}
        title={isGltfContainer ? `${node.name} contents` : node.name}
        className={`group relative flex h-[74px] flex-col items-center justify-center gap-1 rounded border px-2 py-2 text-secondary hover:text-primary hover:bg-surface/60 hover:border-subtle text-label outline-none focus-visible:border-focus ${
          renaming ? "cursor-default" : "cursor-grab"
        } ${
          selected
            ? "border-accent/50 bg-accent-dim text-primary"
            : "border-transparent"
        }`}
      >
        {thumb ? (
          <img
            src={thumb}
            alt=""
            className="h-9 w-9 object-contain shrink-0 rounded bg-surface border border-subtle"
          />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded bg-surface border border-subtle text-muted">
            {iconForFile(node.name, 18)}
          </span>
        )}
        {renaming ? (
          <input
            ref={renameInputRef}
            data-testid={`asset-rename-input-${testIdPart(node.path)}`}
            value={renameDraft}
            onChange={(event) => {
              setRenameDraft(event.target.value);
              setRenameError(null);
            }}
            onBlur={() => {
              void commitRename();
            }}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                event.preventDefault();
                void commitRename();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancelRename();
              }
            }}
            className="h-5 w-full rounded border border-focus bg-input px-1 text-center text-label text-primary outline-none"
          />
        ) : (
          <span className="w-full truncate text-center" title={node.name}>
            {node.name}
          </span>
        )}
        {renameError && renaming && (
          <span
            className="absolute bottom-0.5 left-1 right-1 truncate rounded bg-danger-dim px-1 text-center text-[10px] leading-4 text-danger"
            title={renameError}
          >
            {renameError}
          </span>
        )}
        {((diagnosticStatus && diagnosticStatus !== "ready") ||
          usageCount > 0 ||
          isGltfContainer) && (
          <div className="absolute left-1 top-1 flex max-w-[calc(100%-2rem)] items-center gap-0.5 overflow-hidden opacity-100 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0">
            {diagnosticStatus && diagnosticStatus !== "ready" && (
              <AssetCardChip
                testId={`asset-health-${testIdPart(node.path)}`}
                title={assetDiagnosticsTitle(diagnostics)}
                className={assetDiagnosticStatusClass(diagnosticStatus)}
              >
                <AssetDiagnosticIcon status={diagnosticStatus} size={10} />
              </AssetCardChip>
            )}
            {usageCount > 0 && (
              <AssetCardChip
                testId={`asset-usage-count-${testIdPart(node.path)}`}
                title={`${usageCount} scene reference${
                  usageCount === 1 ? "" : "s"
                }`}
                className="border-subtle bg-panel/95 text-secondary"
              >
                <Link2 size={9} strokeWidth={2} />
                <span className="font-mono">{usageCount}</span>
              </AssetCardChip>
            )}
            {isGltfContainer && (
              <AssetCardChip
                testId={`asset-container-count-${testIdPart(node.path)}`}
                title={`${subAssets.length} virtual assets`}
                className="border-subtle bg-panel/95 text-muted"
              >
                <Box size={9} strokeWidth={2} />
                <span className="font-mono">{subAssets.length}</span>
              </AssetCardChip>
            )}
          </div>
        )}
        {!renaming && (
          <div className="absolute right-1 top-1 flex items-center gap-0.5 rounded border border-subtle bg-panel/95 p-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                beginRename();
              }}
              className="flex h-5 w-5 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
              title="Rename asset"
            >
              <Pencil size={10} strokeWidth={2} />
            </button>
            {usageCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReplaceReferences(node.path);
                }}
                className="flex h-5 w-5 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
                title="Replace scene references"
              >
                <Replace size={10} strokeWidth={2} />
              </button>
            )}
            {usageCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearReferences(node.path);
                }}
                className="flex h-5 w-5 items-center justify-center rounded text-muted hover:text-danger hover:bg-danger-dim cursor-pointer"
                title="Clear scene references"
              >
                <Unlink2 size={10} strokeWidth={2} />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(node.path);
              }}
              className="flex h-5 w-5 items-center justify-center rounded text-muted hover:text-danger hover:bg-danger-dim cursor-pointer"
              title="Remove asset"
            >
              <Trash2 size={10} strokeWidth={2} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

type GltfSubAssetEntryProps = {
  item: GltfSubAssetItem;
  diagnostics: AssetDiagnostic[];
  onInspectSubAsset: (asset: {
    path: string;
    name: string;
    parentPath: string;
    parentName: string;
    stableUri: string;
    subId: string;
    subKind: GltfSubAssetKind;
    detail: string;
  }) => void;
  selected: boolean;
};

function GltfSubAssetEntry({
  item,
  diagnostics,
  onInspectSubAsset,
  selected,
}: GltfSubAssetEntryProps) {
  const store = useEditorStore();
  const draggable = canDragGltfSubAsset(item.subAsset);
  const detail = gltfSubAssetDetail(item.subAsset);
  const diagnosticStatus = getWorstDiagnosticStatus(diagnostics);

  const setDragPayload = (e: React.DragEvent) => {
    const data = JSON.stringify({
      path: item.parentPath,
      uri: item.stableUri,
      type: "glb",
      sub: item.subAsset.id,
      label: item.subAsset.label,
    });
    e.dataTransfer.setData(FNAYR_ASSET_MIME, data);
    const typeMime = assetTypeDragMime("glb");
    if (typeMime) {
      e.dataTransfer.setData(typeMime, "1");
    }
    e.dataTransfer.effectAllowed = "copy";
    store.beginDragIntent({
      kind: "asset",
      source: "asset-browser",
      path: item.parentPath,
      uri: item.stableUri,
      assetType: "glb",
      sub: item.subAsset.id,
      label: item.subAsset.label,
      effect: "copy",
    });
  };

  return (
    <div
      data-testid={`asset-subasset-${testIdPart(item.parentPath)}-${testIdPart(item.subAsset.id)}`}
      draggable={draggable}
      onDragStart={draggable ? setDragPayload : undefined}
      onDragEnd={draggable ? () => store.clearDragIntent() : undefined}
      onClick={() =>
        onInspectSubAsset({
          path: item.path,
          name: item.name,
          parentPath: item.parentPath,
          parentName: item.parentName,
          stableUri: item.stableUri,
          subId: item.subAsset.id,
          subKind: item.subAsset.kind,
          detail,
        })
      }
      className={`group relative flex h-[74px] w-[132px] shrink-0 flex-col items-center justify-center gap-1 rounded border px-2 py-2 text-label text-secondary hover:text-primary hover:bg-surface/60 hover:border-subtle ${
        draggable ? "cursor-grab" : "cursor-pointer"
      } ${
        selected
          ? "border-accent/50 bg-accent-dim text-primary"
          : "border-transparent"
      }`}
      title={`${item.subAsset.label} (${item.subAsset.kind})`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded bg-surface border border-subtle text-muted">
        <Box size={18} strokeWidth={1.75} />
      </span>
      <span className="w-full truncate text-center" title={item.name}>
        {item.name}
      </span>
      {diagnosticStatus && diagnosticStatus !== "ready" && (
        <div className="absolute left-1 top-1">
          <AssetCardChip
            testId={`asset-health-${testIdPart(item.path)}`}
            title={assetDiagnosticsTitle(diagnostics)}
            className={assetDiagnosticStatusClass(diagnosticStatus)}
          >
            <AssetDiagnosticIcon status={diagnosticStatus} size={10} />
          </AssetCardChip>
        </div>
      )}
      <span className="absolute bottom-1 right-1 rounded bg-surface px-1 text-[10px] leading-4 text-muted/80">
        {item.subAsset.kind}
      </span>
    </div>
  );
}

function AssetUsageList({
  title,
  usages,
  emptyLabel,
}: {
  title: string;
  usages: readonly AssetUsage[];
  emptyLabel: string;
}) {
  const visibleUsages = usages.slice(0, 8);
  return (
    <div className="rounded border border-subtle bg-surface/40 px-2 py-1.5">
      <div className="mb-1 flex items-center justify-between gap-2 text-label font-medium text-muted">
        <span>{title}</span>
        <span className="font-mono text-muted/70">{usages.length}</span>
      </div>
      {usages.length === 0 ? (
        <div className="text-label text-muted/70">{emptyLabel}</div>
      ) : (
        <div className="grid gap-1">
          {visibleUsages.map((usage) => (
            <div
              key={`${usage.entity}:${String(usage.componentType)}:${usage.pathKey}:${usage.uri}:${usage.sub ?? ""}`}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-2 text-label"
            >
              <span
                className="truncate text-secondary"
                title={`${usage.entityName} / ${String(usage.componentType)} / ${usage.pathKey}`}
              >
                {usage.entityName} / {String(usage.componentType)}
              </span>
              <span
                className="truncate font-mono text-muted"
                title={`${usage.pathKey}: ${usage.uri}${usage.sub ? `#${usage.sub}` : ""}`}
              >
                {usage.pathKey}: {usage.uri}
                {usage.sub ? `#${usage.sub}` : ""}
              </span>
            </div>
          ))}
          {usages.length > visibleUsages.length && (
            <div className="text-label text-muted/70">
              +{usages.length - visibleUsages.length} more
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AssetActionDialog({
  action,
  context,
  preview,
  onInputChange,
  onCancel,
  onConfirm,
}: {
  action: AssetActionState;
  context: AssetActionContext;
  preview: AssetActionPreview;
  onInputChange: (input: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const showInput = action.kind === "replace";
  const confirmClass =
    action.kind === "delete" || action.kind === "clear"
      ? "border-danger/40 bg-danger-dim text-danger hover:bg-danger-dim/70"
      : "border-accent/40 bg-accent-dim text-accent hover:bg-accent-dim/70";
  const confirmDisabled = !preview.canConfirm || action.busy;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div
        data-testid="asset-action-dialog"
        className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded border border-subtle bg-panel shadow-xl"
      >
        <div className="flex items-center gap-2 border-b border-subtle px-3 py-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-subtle bg-surface text-muted">
            {actionIcon(action.kind)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-body font-medium text-primary">
              {actionLabel(action.kind)}
            </div>
            <div className="truncate text-label text-muted" title={context.path}>
              {context.path}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={action.busy}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-50"
            title="Close"
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-3 py-3">
          {showInput && (
            <label className="mb-3 block">
              <span className="mb-1 block text-label font-medium text-muted">
                replacement uri or path
              </span>
              <input
                data-testid="asset-action-input"
                value={action.input}
                disabled={action.busy}
                onChange={(event) => onInputChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !confirmDisabled) {
                    onConfirm();
                  }
                }}
                className="w-full rounded border border-subtle bg-input px-2 py-1.5 text-body text-primary outline-none hover:border-border focus:border-focus disabled:opacity-60"
              />
            </label>
          )}

          <div className="grid gap-2">
            {action.kind === "replace" && (
              <div className="rounded border border-subtle bg-surface/40 px-2 py-1.5 text-label text-muted">
                <div>
                  Replacement:{" "}
                  <span className="font-mono text-secondary">
                    {preview.replacementUri || "-"}
                  </span>
                </div>
                {preview.replacementPath &&
                  preview.replacementPath !== preview.replacementUri && (
                    <div className="mt-1">
                      Resolved:{" "}
                      <span className="font-mono text-secondary">
                        {preview.replacementPath}
                      </span>
                    </div>
                  )}
                {preview.typeWarning && (
                  <div className="mt-1 text-amber-300">
                    {preview.typeWarning}
                  </div>
                )}
              </div>
            )}

            {action.kind === "delete" && (
              <div className="rounded border border-danger/30 bg-danger-dim px-2 py-1.5 text-label text-danger">
                Deleting the file does not clear scene refs. Use clear or replace
                first if you want the scene to stop pointing at this asset.
              </div>
            )}

            <AssetUsageList
              title={
                action.kind === "delete"
                  ? "Scene refs left unresolved"
                  : "Scene refs affected"
              }
              usages={context.usages}
              emptyLabel="No scene refs found."
            />

            {action.kind === "delete" && (
              <div className="rounded border border-subtle bg-surface/40 px-2 py-1.5 text-label text-muted">
                <div className="mb-1 font-medium">Manifest references</div>
                {context.manifestEntries.length === 0 &&
                context.manifestDependencies.length === 0 ? (
                  <div className="text-muted/70">No manifest refs found.</div>
                ) : (
                  <div className="grid gap-1">
                    {context.manifestEntries.length > 0 && (
                      <div>
                        Entries:{" "}
                        <span className="text-secondary">
                          {context.manifestEntries.join(", ")}
                        </span>
                      </div>
                    )}
                    {context.manifestDependencies.length > 0 && (
                      <div>
                        Dependencies:{" "}
                        <span className="text-secondary">
                          {context.manifestDependencies.join(", ")}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {action.error && (
              <div
                data-testid="asset-action-error"
                className="rounded border border-danger/30 bg-danger-dim px-2 py-1.5 text-label text-danger"
              >
                {action.error}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-subtle px-3 py-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={action.busy}
            className="cursor-pointer rounded border border-subtle px-2.5 py-1 text-label text-muted hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="asset-action-confirm"
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={`cursor-pointer rounded border px-2.5 py-1 text-label font-medium disabled:cursor-default disabled:opacity-50 ${confirmClass}`}
          >
            {action.busy ? "Working..." : actionConfirmLabel(action.kind)}
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateMaterialDialog({
  action,
  previewPath,
  onNameChange,
  onCancel,
  onConfirm,
}: {
  action: CreateMaterialActionState;
  previewPath: string;
  onNameChange: (name: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const confirmDisabled = action.busy || action.name.trim().length === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div
        data-testid="create-material-dialog"
        className="flex w-full max-w-sm flex-col overflow-hidden rounded border border-subtle bg-panel shadow-xl"
      >
        <div className="flex items-center gap-2 border-b border-subtle px-3 py-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-subtle bg-surface text-muted">
            <Palette size={14} strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-body font-medium text-primary">
              Create Material
            </div>
            <div className="truncate text-label text-muted" title={previewPath}>
              {previewPath}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={action.busy}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-50"
            title="Close"
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>

        <div className="px-3 py-3">
          <label className="block">
            <span className="mb-1 block text-label font-medium text-muted">
              material name
            </span>
            <input
              data-testid="create-material-name-input"
              value={action.name}
              disabled={action.busy}
              onChange={(event) => onNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !confirmDisabled) {
                  onConfirm();
                }
              }}
              className="w-full rounded border border-subtle bg-input px-2 py-1.5 text-body text-primary outline-none hover:border-border focus:border-focus disabled:opacity-60"
            />
          </label>
          {action.error && (
            <div
              data-testid="create-material-error"
              className="mt-2 rounded border border-danger/30 bg-danger-dim px-2 py-1.5 text-label text-danger"
            >
              {action.error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-subtle px-3 py-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={action.busy}
            className="cursor-pointer rounded border border-subtle px-2.5 py-1 text-label text-muted hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="create-material-confirm"
            onClick={onConfirm}
            disabled={confirmDisabled}
            className="cursor-pointer rounded border border-accent/40 bg-accent-dim px-2.5 py-1 text-label font-medium text-accent hover:bg-accent-dim/70 disabled:cursor-default disabled:opacity-50"
          >
            {action.busy ? "Working..." : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AssetMoveConflictDialog({
  action,
  onCancel,
  onConfirm,
}: {
  action: AssetMoveConflictState;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div
        data-testid="asset-move-conflict-dialog"
        className="flex w-full max-w-md flex-col overflow-hidden rounded border border-subtle bg-panel shadow-xl"
      >
        <div className="flex items-center gap-2 border-b border-subtle px-3 py-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-subtle bg-surface text-muted">
            <Replace size={14} strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-body font-medium text-primary">
              Replace Existing Asset
            </div>
            <div className="truncate text-label text-muted">
              {fileNameForPath(action.targetPath)}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={action.busy}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-50"
            title="Close"
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>

        <div className="grid gap-2 px-3 py-3 text-label text-muted">
          <div className="rounded border border-danger/30 bg-danger-dim px-2 py-1.5 text-danger">
            An asset already exists at the destination. Replacing it will remove
            that manifest entry and move this asset into its place.
          </div>
          <div className="rounded border border-subtle bg-surface/40 px-2 py-1.5">
            <div>
              From:{" "}
              <span className="font-mono text-secondary">
                {action.sourcePath}
              </span>
            </div>
            <div className="mt-1">
              To:{" "}
              <span className="font-mono text-secondary">
                {action.targetPath}
              </span>
            </div>
          </div>
          {action.error && (
            <div
              data-testid="asset-move-conflict-error"
              className="rounded border border-danger/30 bg-danger-dim px-2 py-1.5 text-danger"
            >
              {action.error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-subtle px-3 py-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={action.busy}
            className="cursor-pointer rounded border border-subtle px-2.5 py-1 text-label text-muted hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="asset-move-conflict-confirm"
            onClick={onConfirm}
            disabled={action.busy}
            className="cursor-pointer rounded border border-danger/40 bg-danger-dim px-2.5 py-1 text-label font-medium text-danger hover:bg-danger-dim/70 disabled:cursor-default disabled:opacity-50"
          >
            {action.busy ? "Working..." : "Replace"}
          </button>
        </div>
      </div>
    </div>
  );
}

type FolderButtonProps = {
  option: FolderOption;
  selected: boolean;
  onSelect: (path: string) => void;
  moveDropTargetPath: string | null;
  onMoveDragOver: (
    folder: FolderOption,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
  onMoveDragLeave: (
    folder: FolderOption,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
  onMoveDrop: (
    folder: FolderOption,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
};

function FolderButton({
  option,
  selected,
  onSelect,
  moveDropTargetPath,
  onMoveDragOver,
  onMoveDragLeave,
  onMoveDrop,
}: FolderButtonProps) {
  const testId = option.path ? testIdPart(option.path) : "root";
  const isMoveTarget = moveDropTargetPath === option.path;
  const canDropAssets = option.virtualKind !== "glb";
  return (
    <button
      data-testid={`asset-folder-${testId}`}
      onClick={() => onSelect(option.path)}
      onDragOver={
        canDropAssets ? (event) => onMoveDragOver(option, event) : undefined
      }
      onDragLeave={
        canDropAssets ? (event) => onMoveDragLeave(option, event) : undefined
      }
      onDrop={canDropAssets ? (event) => onMoveDrop(option, event) : undefined}
      className={`flex w-full items-center gap-1.5 px-2 py-1 text-left text-body hover:bg-surface/60 cursor-pointer ${
        isMoveTarget
          ? "bg-accent-dim text-accent"
          : selected
            ? "bg-selected text-primary"
            : "text-secondary"
      }`}
      style={{ paddingLeft: `${8 + option.depth * 12}px` }}
      title={(option.sourcePath ?? option.path) || option.name}
    >
      {option.virtualKind === "glb" ? (
        <Box size={12} strokeWidth={1.75} className="text-muted shrink-0" />
      ) : (
        <FolderOpen
          size={12}
          strokeWidth={1.75}
          className="text-muted shrink-0"
        />
      )}
      <span className="min-w-0 flex-1 truncate font-medium">{option.name}</span>
      <span className="font-mono text-label text-muted/60 shrink-0">
        {option.fileCount}
      </span>
    </button>
  );
}

type FolderCardProps = {
  node: TreeNode & { kind: "directory" };
  onSelect: (path: string) => void;
  selected: boolean;
  moveDropTargetPath: string | null;
  onMoveDragOver: (
    path: string,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
  onMoveDragLeave: (
    path: string,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
  onMoveDrop: (
    path: string,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
};

function FolderCard({
  node,
  onSelect,
  selected,
  moveDropTargetPath,
  onMoveDragOver,
  onMoveDragLeave,
  onMoveDrop,
}: FolderCardProps) {
  const isMoveTarget = moveDropTargetPath === node.path;
  return (
    <button
      data-testid={`asset-folder-card-${testIdPart(node.path)}`}
      onClick={() => onSelect(node.path)}
      onDragOver={(event) => onMoveDragOver(node.path, event)}
      onDragLeave={(event) => onMoveDragLeave(node.path, event)}
      onDrop={(event) => onMoveDrop(node.path, event)}
      className={`flex h-[74px] w-[132px] shrink-0 flex-col items-center justify-center gap-1 rounded border px-2 py-2 text-secondary hover:text-primary hover:bg-surface/60 hover:border-subtle cursor-pointer text-label ${
        isMoveTarget
          ? "border-accent/60 bg-accent-dim text-accent"
          : selected
          ? "border-accent/50 bg-accent-dim text-primary"
          : "border-transparent"
      }`}
      title={node.path}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded bg-surface border border-subtle text-muted">
        <FolderOpen size={18} strokeWidth={1.75} />
      </span>
      <span className="w-full truncate text-center">{node.name}</span>
    </button>
  );
}

type FolderContentsProps = {
  nodes: FolderContentNode[];
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  assetDiagnostics: AssetDiagnostic[];
  usageCountForFile: (path: string) => number;
  onDelete: (path: string) => void;
  onRename: (path: string, nextName: string) => Promise<void>;
  onClearReferences: (path: string) => void;
  onReplaceReferences: (path: string) => void;
  onInspectFile: (path: string, assetType: AssetType | null) => void;
  onInspectSubAsset: (asset: {
    path: string;
    name: string;
    parentPath: string;
    parentName: string;
    stableUri: string;
    subId: string;
    subKind: GltfSubAssetKind;
    detail: string;
  }) => void;
  onOpenContainer: (path: string) => void;
  onSelectFolder: (path: string) => void;
  selectedAssetPath?: string | null;
  selectedSubAssetPath?: string | null;
  selectedFolderPath?: string | null;
  moveDropTargetPath: string | null;
  onFolderMoveDragOver: (
    path: string,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
  onFolderMoveDragLeave: (
    path: string,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
  onFolderMoveDrop: (
    path: string,
    event: React.DragEvent<HTMLButtonElement>
  ) => void;
};

function FolderContents({
  nodes,
  thumbnailCache,
  assetManifestStore,
  assetDiagnostics,
  usageCountForFile,
  onDelete,
  onRename,
  onClearReferences,
  onReplaceReferences,
  onInspectFile,
  onInspectSubAsset,
  onOpenContainer,
  onSelectFolder,
  selectedAssetPath,
  selectedSubAssetPath,
  selectedFolderPath,
  moveDropTargetPath,
  onFolderMoveDragOver,
  onFolderMoveDragLeave,
  onFolderMoveDrop,
}: FolderContentsProps) {
  if (nodes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-3 text-center text-label text-muted">
        Drop files here or click + to add assets
      </div>
    );
  }

  return (
    <div
      data-testid="asset-browser-grid"
      className="flex min-h-full flex-wrap content-start items-start gap-2 p-2"
    >
      {nodes.map((node) =>
        node.kind === "directory" ? (
          <FolderCard
            key={node.path}
            node={node}
            onSelect={onSelectFolder}
            selected={node.path === selectedFolderPath}
            moveDropTargetPath={moveDropTargetPath}
            onMoveDragOver={onFolderMoveDragOver}
            onMoveDragLeave={onFolderMoveDragLeave}
            onMoveDrop={onFolderMoveDrop}
          />
        ) : node.kind === "gltf-subasset" ? (
          <GltfSubAssetEntry
            key={node.path}
            item={node}
            diagnostics={getDiagnosticsForAssetUris(
              assetDiagnostics,
              [node.parentPath, node.stableUri],
              node.subAsset.id
            )}
            onInspectSubAsset={onInspectSubAsset}
            selected={node.path === selectedSubAssetPath}
          />
        ) : (
          <FileEntry
            key={node.path}
            node={node as TreeNode & { kind: "file" }}
            thumbnailCache={thumbnailCache}
            assetManifestStore={assetManifestStore}
            diagnostics={getDiagnosticsForAssetUris(
              assetDiagnostics,
              getAssetUrisForFile(assetManifestStore, node.path)
            )}
            usageCount={usageCountForFile(node.path)}
            onDelete={onDelete}
            onRename={onRename}
            onClearReferences={onClearReferences}
            onReplaceReferences={onReplaceReferences}
            onInspectFile={onInspectFile}
            onOpenContainer={onOpenContainer}
            selected={node.path === selectedAssetPath}
          />
        )
      )}
    </div>
  );
}

export type AssetBrowserProps = {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
};

export function AssetBrowser({
  collapsed,
  onCollapsedChange,
}: AssetBrowserProps) {
  const world = useEditorWorld();
  const store = useEditorStore();
  const commandStack = useEditorCommandStack();
  const projectFolder = useProjectFolder();
  const { openProjectFolder, reconnectProjectFolder } =
    useProjectFolderActions();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const assetDiagnostics = useAllAssetDiagnostics();
  const reloadAsset = useReloadAsset();
  const entityVersion = useEntities();
  const dragIntent = useEditorDragIntent();
  const inspectedAsset = useInspectedAsset();
  const {
    inspectFileAsset,
    inspectFolderAsset,
    inspectSubAsset,
    openMaterialAsset,
    closeAssetInspectorForPath,
  } = useAssetInspectionActions();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [selectedFolderPath, setSelectedFolderPath] = useState("");
  const [assetAction, setAssetAction] = useState<AssetActionState | null>(null);
  const [assetActionStatus, setAssetActionStatus] =
    useState<AssetActionStatus | null>(null);
  const [createMaterialAction, setCreateMaterialAction] =
    useState<CreateMaterialActionState | null>(null);
  const [moveConflictAction, setMoveConflictAction] =
    useState<AssetMoveConflictState | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const assetManifestVersion = assetManifestStore.getSnapshot();
  const { importDropActive, moveDropTargetPath } =
    getAssetBrowserDropIndicatorState(dragIntent);

  const refresh = useCallback(async () => {
    const nextTree = await projectFolder.listTree();
    setTree(nextTree);
    return nextTree;
  }, [projectFolder]);

  const folderOptions = useMemo<FolderOption[]>(
    () => [
      {
        path: "",
        name: "Project",
        depth: 0,
        children: tree,
        fileCount: countFiles(tree),
      },
      ...buildFolderOptions(tree, assetManifestStore, 1),
    ],
    [assetManifestStore, assetManifestVersion, projectFolder.assetRootName, tree]
  );

  const selectedFolder =
    folderOptions.find((option) => option.path === selectedFolderPath) ??
    folderOptions[0]!;
  const selectedAssetPath =
    inspectedAsset?.kind === "file" ? inspectedAsset.path : null;
  const selectedSubAssetPath =
    inspectedAsset?.kind === "subasset" ? inspectedAsset.path : null;
  const inspectedFolderPath =
    inspectedAsset?.kind === "folder" ? inspectedAsset.path : null;
  const selectedFolderDisplayPath =
    (selectedFolder.sourcePath ?? selectedFolder.path) ||
    `${projectFolder.assetRootName}/`;
  const selectedFolderBreadcrumbs = createFolderBreadcrumbs(
    selectedFolder,
    projectFolder.assetRootName
  );
  const parentFolderPath = selectedFolder.parentPath;
  const createMaterialPreviewPath = useMemo(
    () => uniqueMaterialPath(createMaterialAction?.name ?? "New Material", tree),
    [createMaterialAction?.name, tree]
  );
  const assetActionContext = useMemo<AssetActionContext | null>(() => {
    if (!assetAction) {
      return null;
    }

    const path = assetAction.path;
    const catalogEntries = assetManifestStore.getEntriesByUri(path);
    const stableUris = catalogEntries.map((entry) =>
      assetManifestStore.stableUriForEntry(entry)
    );
    const uris = Array.from(new Set([path, ...stableUris]));
    const rawUsages = findAssetUsages(world, { uris: [path] });
    const stableUsages =
      stableUris.length > 0 ? findAssetUsages(world, { uris: stableUris }) : [];
    const manifestReferences = assetManifestStore.findReferencesToUri(path);

    return {
      path,
      assetType: assetTypeForFile(assetManifestStore, path),
      uris,
      rawUsages,
      stableUsages,
      usages: findAssetUsages(world, { uris }),
      catalogEntries: catalogEntries.map((entry) => ({
        id: entry.id,
        label: entry.label || entry.id,
        stableUri: assetManifestStore.stableUriForEntry(entry),
      })),
      manifestEntries: manifestReferences
        .filter((ref) => ref.kind === "entry")
        .map((ref) => ref.entry.label || ref.entry.id),
      manifestDependencies: manifestReferences
        .filter((ref) => ref.kind === "dependency")
        .map((ref) => ref.entry.label || ref.entry.id),
    };
  }, [
    assetAction?.path,
    assetManifestStore,
    assetManifestVersion,
    entityVersion,
    world,
  ]);
  const assetActionPreview = useMemo<AssetActionPreview | null>(() => {
    if (!assetAction || !assetActionContext) {
      return null;
    }

    if (assetAction.kind === "replace") {
      const replacementInput = assetAction.input.trim();
      const replacementUri = replacementInput
        ? stableUriForPathIfCataloged(assetManifestStore, replacementInput)
        : "";
      const replacementPath = replacementUri
        ? assetManifestStore.resolveCatalogUri(replacementUri)
        : "";
      const replacementType = replacementPath
        ? assetTypeForFile(assetManifestStore, replacementPath)
        : null;
      const typeWarning =
        assetActionContext.assetType &&
        replacementType &&
        !isTypeCompatible(assetActionContext.assetType, replacementType)
          ? `Expected ${assetActionContext.assetType}, but replacement looks like ${replacementType}.`
          : null;
      return {
        canConfirm: replacementUri.length > 0 && assetActionContext.usages.length > 0,
        replacementUri,
        replacementPath,
        replacementType,
        typeWarning,
      };
    }

    return {
      canConfirm:
        assetAction.kind === "delete" || assetActionContext.usages.length > 0,
    };
  }, [assetAction, assetActionContext, assetManifestStore]);

  const handleSelectFolder = (path: string) => {
    setSelectedFolderPath(path);
    const option = folderOptions.find((folder) => folder.path === path);
    if (!option) {
      return;
    }
    inspectFolderAsset({
      path: option.sourcePath ?? option.path,
      name: option.name,
      fileCount: option.fileCount,
      itemCount: option.children.length,
    });
  };

  const handleBack = () => {
    if (parentFolderPath === undefined) {
      return;
    }
    handleSelectFolder(parentFolderPath);
  };

  useEffect(() => {
    if (projectFolder.isOpen) void refresh();
    else {
      setTree([]);
      setSelectedFolderPath("");
    }
  }, [projectFolder, projectFolder.isOpen, refresh]);

  useEffect(() => {
    if (
      selectedFolderPath &&
      !folderOptions.some((option) => option.path === selectedFolderPath)
    ) {
      setSelectedFolderPath("");
    }
  }, [folderOptions, selectedFolderPath]);

  async function importFiles(files: FileList | File[]) {
    let manifestChanged = false;
    let lastImportedPath: string | null = null;
    let lastImportedType: AssetType | null = null;
    for (const file of files) {
      try {
        const relativePath = await projectFolder.importFile(file);
        lastImportedPath = relativePath;
        lastImportedType = inferAssetType(relativePath);
        const entry = await upsertImportedFileAsset(
          assetManifestStore,
          relativePath,
          file
        );
        if (entry) {
          manifestChanged = true;
        }
      } catch (err) {
        console.warn("Failed to import file:", file.name, err);
      }
    }
    if (manifestChanged) {
      try {
        await assetManifestStore.save();
      } catch (err) {
        console.warn("Failed to save asset manifest:", err);
      }
    }
    await refresh();
    if (lastImportedPath) {
      setSelectedFolderPath(folderPathForFile(lastImportedPath));
      await inspectFileAsset(lastImportedPath, lastImportedType);
    }
  }

  function handleCreateMaterial(): void {
    setAssetAction(null);
    setCreateMaterialAction({
      name: "New Material",
      busy: false,
      error: null,
    });
  }

  function updateCreateMaterialName(name: string): void {
    setCreateMaterialAction((current) =>
      current ? { ...current, name, error: null } : current
    );
  }

  async function confirmCreateMaterial(): Promise<void> {
    if (!createMaterialAction || createMaterialAction.busy) {
      return;
    }

    const name = createMaterialAction.name.trim();
    if (!name) {
      return;
    }

    const path = uniqueMaterialPath(name, tree);
    const asset = createDefaultMaterialAsset();

    setCreateMaterialAction((current) =>
      current ? { ...current, busy: true, error: null } : current
    );

    try {
      await projectFolder.writeTextFile(
        path,
        stringifyMaterialAsset(asset),
        "application/json"
      );
      assetManifestStore.upsertImportedAsset({
        uri: path,
        type: "material",
        label: name.trim() || undefined,
      });
      await assetManifestStore.save();
      await refresh();
      setSelectedFolderPath(folderPathForFile(path));
      await openMaterialAsset(path);
      setAssetActionStatus({ tone: "success", message: `Created ${path}` });
      setCreateMaterialAction(null);
    } catch (error) {
      const message = errorMessage(error, "Failed to create material asset");
      setCreateMaterialAction((current) =>
        current ? { ...current, busy: false, error: message } : current
      );
      setAssetActionStatus({ tone: "error", message });
    }
  }

  const usageCountForFile = useCallback(
    (path: string) =>
      findAssetUsages(world, {
        uris: getAssetUrisForFile(assetManifestStore, path),
      }).length,
    [assetManifestStore, assetManifestVersion, entityVersion, world]
  );

  function openAssetAction(kind: AssetActionKind, path: string): void {
    setCreateMaterialAction(null);
    setAssetAction({
      kind,
      path,
      input: "",
      busy: false,
      error: null,
    });
  }

  function updateAssetActionInput(input: string): void {
    setAssetAction((current) =>
      current ? { ...current, input, error: null } : current
    );
  }

  function reloadFileAsset(path: string, extraUris: string[] = []): void {
    const type = assetTypeForFile(assetManifestStore, path);
    if (!type) {
      return;
    }
    reloadAsset(type, [
      ...getAssetUrisForFile(assetManifestStore, path),
      ...extraUris,
    ]);
  }

  async function moveAssetFile(sourcePath: string, targetPath: string): Promise<void> {
    await moveProjectAsset(
      {
        world,
        projectFolder,
        assetManifestStore,
        thumbnailCache,
        executeCommand: (command) => commandStack.execute(command),
        reloadAsset,
      },
      sourcePath,
      targetPath
    );

    await refresh();
    setSelectedFolderPath(folderPathForFile(targetPath));
    await inspectFileAsset(
      targetPath,
      assetTypeForFile(assetManifestStore, targetPath)
    );

    const verb =
      folderPathForFile(sourcePath) === folderPathForFile(targetPath)
        ? "Renamed"
        : "Moved";
    setAssetActionStatus({
      tone: "success",
      message: `${verb} ${sourcePath} to ${targetPath}`,
    });
  }

  async function requestAssetMove(
    sourcePath: string,
    targetPath: string,
    options: { throwOnError?: boolean } = {}
  ): Promise<void> {
    if (sourcePath === targetPath) {
      return;
    }

    setCreateMaterialAction(null);
    setAssetAction(null);
    if (treeContainsFile(tree, targetPath)) {
      setMoveConflictAction({
        sourcePath,
        targetPath,
        busy: false,
        error: null,
      });
      return;
    }

    try {
      await moveAssetFile(sourcePath, targetPath);
    } catch (error) {
      const message = errorMessage(error, "Failed to move asset");
      setAssetActionStatus({ tone: "error", message });
      if (options.throwOnError) {
        throw error;
      }
    }
  }

  async function handleRename(path: string, nextName: string): Promise<void> {
    const nextPath = normalizeAssetRenamePath(path, nextName);
    if (!nextPath) {
      throw new Error("Use a file name, not a path");
    }
    await requestAssetMove(path, nextPath, { throwOnError: true });
  }

  function handleClearReferences(path: string): void {
    openAssetAction("clear", path);
  }

  function handleReplaceReferences(path: string): void {
    openAssetAction("replace", path);
  }

  function handleDelete(path: string): void {
    openAssetAction("delete", path);
  }

  async function confirmMoveConflict(): Promise<void> {
    if (!moveConflictAction || moveConflictAction.busy) {
      return;
    }

    setMoveConflictAction((current) =>
      current ? { ...current, busy: true, error: null } : current
    );

    try {
      await moveAssetFile(
        moveConflictAction.sourcePath,
        moveConflictAction.targetPath
      );
      setMoveConflictAction(null);
    } catch (error) {
      const message = errorMessage(error, "Failed to move asset");
      setMoveConflictAction((current) =>
        current ? { ...current, busy: false, error: message } : current
      );
      setAssetActionStatus({ tone: "error", message });
    }
  }

  async function confirmAssetAction(): Promise<void> {
    if (
      !assetAction ||
      !assetActionContext ||
      !assetActionPreview ||
      !assetActionPreview.canConfirm ||
      assetAction.busy
    ) {
      return;
    }

    setAssetAction((current) =>
      current ? { ...current, busy: true, error: null } : current
    );

    try {
      let statusMessage = "";
      if (assetAction.kind === "replace") {
        const replacementUri = assetActionPreview.replacementUri ?? "";
        if (!replacementUri) {
          throw new Error("Enter a replacement asset URI or path");
        }

        const { changed } = replaceProjectAssetReferences(
          {
            world,
            assetManifestStore,
            executeCommand: (command) => commandStack.execute(command),
          },
          assetAction.path,
          replacementUri
        );
        if (!changed) {
          throw new Error("No scene references changed");
        }
        reloadFileAsset(
          assetActionPreview.replacementPath ?? replacementUri,
          [replacementUri]
        );
        statusMessage = `Replaced ${assetActionContext.usages.length} reference${
          assetActionContext.usages.length === 1 ? "" : "s"
        } to ${assetAction.path}`;
      } else if (assetAction.kind === "clear") {
        const { changed } = clearProjectAssetReferences(
          {
            world,
            assetManifestStore,
            executeCommand: (command) => commandStack.execute(command),
          },
          assetAction.path
        );
        if (!changed) {
          throw new Error("No scene references changed");
        }
        statusMessage = `Cleared ${assetActionContext.usages.length} reference${
          assetActionContext.usages.length === 1 ? "" : "s"
        } to ${assetAction.path}`;
      } else {
        await deleteProjectAsset(
          {
            world,
            projectFolder,
            assetManifestStore,
            thumbnailCache,
            reloadAsset,
          },
          assetAction.path
        );
        closeAssetInspectorForPath(assetAction.path);
        await refresh();
        statusMessage = `Deleted ${assetAction.path}`;
      }

      setAssetActionStatus({ tone: "success", message: statusMessage });
      setAssetAction(null);
    } catch (error) {
      const message = errorMessage(error, "Asset action failed");
      setAssetAction((current) =>
        current ? { ...current, busy: false, error: message } : current
      );
      setAssetActionStatus({ tone: "error", message });
    }
  }

  function handleFolderMoveDragOver(
    targetFolderPath: string,
    event: React.DragEvent
  ): void {
    if (!hasAssetFileDrag(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    store.setDragIntentTarget({
      kind: "asset-browser-folder",
      path: targetFolderPath,
      effect: "move",
      label: targetFolderPath
        ? `Move to ${fileNameForPath(targetFolderPath)}`
        : "Move to Assets",
      valid: true,
    });
  }

  function handleFolderMoveDragLeave(
    targetFolderPath: string,
    event: React.DragEvent
  ): void {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
      const currentTarget = store.getDragIntent()?.target;
      if (
        currentTarget?.kind === "asset-browser-folder" &&
        (currentTarget.path ?? "") === targetFolderPath
      ) {
        store.clearDragIntentTarget();
      }
    }
  }

  function handleFolderMoveDrop(
    targetFolderPath: string,
    event: React.DragEvent
  ): void {
    if (!hasAssetFileDrag(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const action = resolveEditorDropAction(store.getDragIntent());
    store.clearDragIntent();

    if (action.kind === "move-asset") {
      void requestAssetMove(action.sourcePath, action.targetPath);
      return;
    }

    const sourcePath = getAssetFileDragPath(event.dataTransfer);
    if (!sourcePath) {
      return;
    }

    const targetPath = assetPathInFolder(sourcePath, targetFolderPath);
    void requestAssetMove(sourcePath, targetPath);
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      store.beginDragIntent({
        kind: "external-file",
        source: "os",
        label: "Import files",
        effect: "copy",
        target: {
          kind: "asset-browser-root",
          effect: "copy",
          label: "Import files",
          valid: true,
        },
      });
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      store.clearDragIntent();
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const action = resolveEditorDropAction(store.getDragIntent());
    store.clearDragIntent();
    if (
      (action.kind === "import-assets" || e.dataTransfer.files.length > 0) &&
      e.dataTransfer.files.length > 0
    ) {
      importFiles(e.dataTransfer.files);
    }
  };

  const handleBrowse = () => fileInputRef.current?.click();

  const handleOpenProjectFolder = () => {
    if (projectFolder.status === "permission-denied") {
      void reconnectProjectFolder();
      return;
    }
    void openProjectFolder();
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      importFiles(files);
    }
    e.target.value = "";
  };

  if (!projectFolder.isOpen) {
    return (
      <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
        <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle">
          Assets
        </div>
        <button
          onClick={handleOpenProjectFolder}
          className="flex items-center gap-2 px-3 py-3 text-muted hover:text-accent text-body w-full cursor-pointer"
        >
          <FolderOpen size={14} strokeWidth={1.75} />
          {openProjectFolderLabel(projectFolder)}
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="asset-browser-panel"
      className={`min-h-0 flex-1 flex flex-col overflow-hidden ${
        importDropActive ? "ring-1 ring-inset ring-accent/50" : ""
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center justify-between">
        <div className="min-w-0 flex items-center gap-1">
          <button
            onClick={() => onCollapsedChange(!collapsed)}
            className="flex h-5 w-5 items-center justify-center rounded cursor-pointer hover:text-primary hover:bg-surface"
            title={collapsed ? "Expand assets" : "Collapse assets"}
          >
            {collapsed ? (
              <ChevronRight size={10} strokeWidth={2} />
            ) : (
              <ChevronDown size={10} strokeWidth={2} />
            )}
          </button>
          <span className="shrink-0">Assets</span>
          <button
            data-testid="asset-browser-back"
            type="button"
            disabled={parentFolderPath === undefined}
            onClick={handleBack}
            className="ml-1 flex h-5 w-5 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface disabled:opacity-30 disabled:hover:text-muted disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
            title="Back"
          >
            <ChevronLeft size={11} strokeWidth={2} />
          </button>
          <div
            data-testid="asset-browser-breadcrumbs"
            className="min-w-0 flex items-center gap-1 overflow-hidden font-normal normal-case tracking-normal text-muted/60"
            title={selectedFolderDisplayPath}
          >
            {selectedFolderBreadcrumbs.map((crumb, index) => (
              <span
                key={`${crumb.path}:${index}`}
                className="min-w-0 flex items-center gap-1"
              >
                {index > 0 && <span className="text-muted/40">/</span>}
                <button
                  type="button"
                  data-testid={`asset-breadcrumb-${testIdPart(
                    crumb.path || "root"
                  )}`}
                  onClick={() => handleSelectFolder(crumb.path)}
                  className={`min-w-0 truncate rounded px-1 hover:bg-surface hover:text-primary cursor-pointer ${
                    crumb.path === selectedFolder.path
                      ? "text-primary"
                      : "text-muted/60"
                  }`}
                  title={crumb.label}
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            data-testid="create-material-asset"
            onClick={handleCreateMaterial}
            className="text-muted hover:text-accent cursor-pointer p-0.5 rounded hover:bg-surface"
            title="Create material"
          >
            <Palette size={11} strokeWidth={2} />
          </button>
          <button
            onClick={handleBrowse}
            className="text-muted hover:text-accent cursor-pointer p-0.5 rounded hover:bg-surface"
            title="Add assets"
          >
            <Plus size={11} strokeWidth={2} />
          </button>
          <button
            onClick={refresh}
            className="text-muted hover:text-accent cursor-pointer p-0.5 rounded hover:bg-surface"
            title="Refresh"
          >
            <RefreshCw size={10} strokeWidth={2} />
          </button>
        </div>
      </div>
      {assetActionStatus && !collapsed && (
        <div
          data-testid="asset-action-status"
          className={`border-b px-3 py-1.5 text-label ${
            assetActionStatus.tone === "error"
              ? "border-danger/30 bg-danger-dim text-danger"
              : "border-success/30 bg-success-dim text-success"
          }`}
          title={assetActionStatus.message}
        >
          <span className="block truncate">{assetActionStatus.message}</span>
        </div>
      )}
      {assetManifestStore.hasIssues && !collapsed && (
        <div className="border-b border-subtle px-3 py-2 text-label text-amber-300 flex gap-2">
          <AlertTriangle size={12} strokeWidth={1.75} className="shrink-0 mt-0.5" />
          <div className="min-w-0">
            {assetManifestStore.issues.slice(0, 2).map((issue) => (
              <div
                key={`${issue.path}:${issue.message}`}
                className="truncate"
                title={`${issue.path}: ${issue.message}`}
              >
                {issue.path}: {issue.message}
              </div>
            ))}
          </div>
        </div>
      )}
      {!collapsed && (
        <div data-testid="asset-browser-tree" className="min-h-0 flex-1 flex">
          <div
            data-testid="asset-browser-rail"
            className="w-44 shrink-0 overflow-y-auto border-r border-subtle py-1"
          >
            {folderOptions.map((option) => (
              <FolderButton
                key={option.path || "root"}
                option={option}
                selected={option.path === selectedFolder.path}
                onSelect={handleSelectFolder}
                moveDropTargetPath={moveDropTargetPath}
                onMoveDragOver={(folder, event) =>
                  handleFolderMoveDragOver(folder.path, event)
                }
                onMoveDragLeave={(folder, event) =>
                  handleFolderMoveDragLeave(folder.path, event)
                }
                onMoveDrop={(folder, event) =>
                  handleFolderMoveDrop(folder.path, event)
                }
              />
            ))}
          </div>
          <div
            data-testid="asset-browser-contents"
            className="min-w-0 flex-1 overflow-y-auto"
          >
            <FolderContents
              nodes={selectedFolder.children}
              thumbnailCache={thumbnailCache}
              assetManifestStore={assetManifestStore}
              assetDiagnostics={assetDiagnostics}
              usageCountForFile={usageCountForFile}
              onDelete={handleDelete}
              onRename={handleRename}
              onClearReferences={handleClearReferences}
              onReplaceReferences={handleReplaceReferences}
              onInspectFile={inspectFileAsset}
              onInspectSubAsset={inspectSubAsset}
              onOpenContainer={handleSelectFolder}
              onSelectFolder={handleSelectFolder}
              selectedAssetPath={selectedAssetPath}
              selectedSubAssetPath={selectedSubAssetPath}
              selectedFolderPath={inspectedFolderPath}
              moveDropTargetPath={moveDropTargetPath}
              onFolderMoveDragOver={handleFolderMoveDragOver}
              onFolderMoveDragLeave={handleFolderMoveDragLeave}
              onFolderMoveDrop={handleFolderMoveDrop}
            />
          </div>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileInput}
        className="hidden"
      />
      {assetAction && assetActionContext && assetActionPreview && (
        <AssetActionDialog
          action={assetAction}
          context={assetActionContext}
          preview={assetActionPreview}
          onInputChange={updateAssetActionInput}
          onCancel={() => setAssetAction(null)}
          onConfirm={() => void confirmAssetAction()}
        />
      )}
      {createMaterialAction && (
        <CreateMaterialDialog
          action={createMaterialAction}
          previewPath={createMaterialPreviewPath}
          onNameChange={updateCreateMaterialName}
          onCancel={() => setCreateMaterialAction(null)}
          onConfirm={() => void confirmCreateMaterial()}
        />
      )}
      {moveConflictAction && (
        <AssetMoveConflictDialog
          action={moveConflictAction}
          onCancel={() => setMoveConflictAction(null)}
          onConfirm={() => void confirmMoveConflict()}
        />
      )}
    </div>
  );
}
