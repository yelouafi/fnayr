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
  useEditorWorld,
  useProjectFolder,
  useReloadAsset,
  useThumbnailCache,
} from "./EditorReactContext";
import type { TreeNode } from "@fnayr/editor-assets";
import type { ThumbnailCache } from "@fnayr/editor-assets";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import {
  inferAssetType,
  isTypeCompatible,
  type AssetType,
} from "@fnayr/editor-assets";
import { upsertImportedFileAsset } from "@fnayr/editor-assets";
import { uniqueMaterialPath } from "@fnayr/editor-assets";
import { FNAYR_ASSET_MIME, assetTypeDragMime } from "@fnayr/editor-assets";
import type { GltfSubAsset, GltfSubAssetKind } from "@fnayr/editor-assets";
import {
  createClearAssetReferencesCommand,
  createReplaceAssetReferencesCommand,
  findAssetUsageNames,
  findAssetUsages,
} from "@fnayr/editor-core";
import {
  AssetStatusBadge,
  getDiagnosticsForAssetUris,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import { useAssetInspector } from "./AssetInspectorContext";
import type { AssetDiagnostic } from "@fnayr/editor-assets";

export { getDiagnosticsForAssetUris } from "./AssetDiagnosticsBadge";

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

function getStableUriForFile(
  assetManifestStore: AssetManifestStore,
  path: string
): string {
  const entry = assetManifestStore.getEntryByUri(path);
  return entry ? assetManifestStore.stableUriForEntry(entry) : path;
}

function getAssetUrisForFile(
  assetManifestStore: AssetManifestStore,
  path: string
): string[] {
  return Array.from(
    new Set([path, getStableUriForFile(assetManifestStore, path)])
  );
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
  const trimmed = input.trim().replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("..")) {
    return null;
  }

  const nextPath = trimmed.includes("/")
    ? trimmed
    : [folderPathForFile(currentPath), trimmed].filter(Boolean).join("/");
  return nextPath && nextPath !== currentPath ? nextPath : null;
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

function assetTypeForFile(
  assetManifestStore: AssetManifestStore,
  path: string
): AssetType | null {
  const entry = assetManifestStore.getEntryByUri(path);
  return isAssetType(entry?.type) ? entry.type : inferAssetType(path);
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

type FileEntryProps = {
  node: TreeNode & { kind: "file" };
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  diagnostics: AssetDiagnostic[];
  usageCount: number;
  onDelete: (path: string) => void;
  onRename: (path: string) => void;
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
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div className="w-[132px] shrink-0">
      <div
        data-testid={`asset-entry-${testIdPart(node.path)}`}
        draggable
        onDragStart={(e) => setFileDragPayload(e)}
        onClick={() => onInspectFile(node.path, assetType)}
        onDoubleClick={() => {
          if (isGltfContainer) {
            onOpenContainer(virtualGltfFolderPath(node.path));
          }
        }}
        title={isGltfContainer ? `${node.name} contents` : node.name}
        className={`group relative flex h-[74px] flex-col items-center justify-center gap-1 rounded border px-2 py-2 text-secondary hover:text-primary hover:bg-surface/60 hover:border-subtle cursor-grab text-label ${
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
        <span className="w-full truncate text-center" title={node.name}>
          {node.name}
        </span>
        {diagnosticStatus && (
          <AssetStatusBadge
            testId={`asset-health-${testIdPart(node.path)}`}
            status={diagnosticStatus}
            title={`${diagnostics.length} runtime reference${diagnostics.length === 1 ? "" : "s"}`}
            className="absolute left-1 top-1"
          />
        )}
        <span
          data-testid={`asset-usage-count-${testIdPart(node.path)}`}
          className={`absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded bg-surface px-1 text-[10px] leading-4 ${
            usageCount > 0 ? "text-secondary" : "text-muted/70"
          }`}
          title={
            usageCount > 0
              ? `${usageCount} scene reference${usageCount === 1 ? "" : "s"}`
              : "Unused in scene"
          }
        >
          {usageCount > 0 && <Link2 size={9} strokeWidth={2} />}
          {usageCount > 0 ? usageCount : "unused"}
        </span>
        {isGltfContainer && (
          <span
            data-testid={`asset-container-count-${testIdPart(node.path)}`}
            className="absolute bottom-1 right-1 rounded bg-surface px-1 font-mono text-[10px] leading-4 text-muted/80"
            title={`${subAssets.length} virtual assets`}
          >
            {subAssets.length}
          </span>
        )}
        <div className="absolute right-1 top-1 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRename(node.path);
            }}
            className="flex h-5 w-5 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
            title="Rename or move asset"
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
  };

  return (
    <div
      data-testid={`asset-subasset-${testIdPart(item.parentPath)}-${testIdPart(item.subAsset.id)}`}
      draggable={draggable}
      onDragStart={draggable ? setDragPayload : undefined}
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
      title={`${item.subAsset.kind}: ${item.subAsset.id}`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded bg-surface border border-subtle text-muted">
        <Box size={18} strokeWidth={1.75} />
      </span>
      <span className="w-full truncate text-center" title={item.name}>
        {item.name}
      </span>
      {diagnosticStatus && (
        <AssetStatusBadge
          testId={`asset-health-${testIdPart(item.path)}`}
          status={diagnosticStatus}
          title={`${diagnostics.length} runtime reference${diagnostics.length === 1 ? "" : "s"}`}
          className="absolute left-1 top-1"
        />
      )}
      <span className="absolute bottom-1 right-1 rounded bg-surface px-1 text-[10px] leading-4 text-muted/80">
        {item.subAsset.kind}
      </span>
    </div>
  );
}

type FolderButtonProps = {
  option: FolderOption;
  selected: boolean;
  onSelect: (path: string) => void;
};

function FolderButton({ option, selected, onSelect }: FolderButtonProps) {
  const testId = option.path ? testIdPart(option.path) : "root";
  return (
    <button
      data-testid={`asset-folder-${testId}`}
      onClick={() => onSelect(option.path)}
      className={`flex w-full items-center gap-1.5 px-2 py-1 text-left text-body hover:bg-surface/60 cursor-pointer ${
        selected ? "bg-selected text-primary" : "text-secondary"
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
};

function FolderCard({ node, onSelect, selected }: FolderCardProps) {
  return (
    <button
      data-testid={`asset-folder-card-${testIdPart(node.path)}`}
      onClick={() => onSelect(node.path)}
      className={`flex h-[74px] w-[132px] shrink-0 flex-col items-center justify-center gap-1 rounded border px-2 py-2 text-secondary hover:text-primary hover:bg-surface/60 hover:border-subtle cursor-pointer text-label ${
        selected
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
  onRename: (path: string) => void;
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
  const commandStack = useEditorCommandStack();
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const assetDiagnostics = useAllAssetDiagnostics();
  const reloadAsset = useReloadAsset();
  const entityVersion = useEntities();
  const {
    selectedAsset,
    inspectFileAsset,
    inspectFolderAsset,
    inspectSubAsset,
    openMaterialAsset,
    closeAssetInspectorForPath,
  } = useAssetInspector();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [selectedFolderPath, setSelectedFolderPath] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const assetManifestVersion = assetManifestStore.getSnapshot();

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
    selectedAsset?.kind === "file" ? selectedAsset.path : null;
  const selectedSubAssetPath =
    selectedAsset?.kind === "subasset" ? selectedAsset.path : null;
  const inspectedFolderPath =
    selectedAsset?.kind === "folder" ? selectedAsset.path : null;
  const selectedFolderDisplayPath =
    (selectedFolder.sourcePath ?? selectedFolder.path) ||
    `${projectFolder.assetRootName}/`;
  const selectedFolderBreadcrumbs = createFolderBreadcrumbs(
    selectedFolder,
    projectFolder.assetRootName
  );
  const parentFolderPath = selectedFolder.parentPath;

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

  async function handleCreateMaterial() {
    const name = window.prompt("Material name:", "New Material");
    if (!name) {
      return;
    }
    const path = uniqueMaterialPath(name, tree);
    const asset = createDefaultMaterialAsset();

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
    } catch (err) {
      console.warn("Failed to create material asset:", err);
    }
  }

  const usageCountForFile = useCallback(
    (path: string) =>
      findAssetUsages(world, {
        uris: getAssetUrisForFile(assetManifestStore, path),
      }).length,
    [assetManifestStore, assetManifestVersion, entityVersion, world]
  );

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

  async function handleRename(path: string) {
    const nextPath = normalizeAssetMovePath(
      path,
      window.prompt("Rename / move asset:", path) ?? ""
    );
    if (!nextPath) {
      return;
    }

    if (
      treeContainsFile(tree, nextPath) &&
      !window.confirm(`"${nextPath}" already exists. Replace it?`)
    ) {
      return;
    }

    const previousUris = getAssetUrisForFile(assetManifestStore, path);
    const type = assetTypeForFile(assetManifestStore, path);
    try {
      await projectFolder.renameFile(path, nextPath);
      thumbnailCache.invalidate(path);
      thumbnailCache.invalidate(nextPath);
      const replacedEntries = assetManifestStore.getEntriesByUri(nextPath);
      if (replacedEntries.length > 0) {
        assetManifestStore.removeEntriesByUri(nextPath);
      }
      const renamedEntries = assetManifestStore.renameUri(path, nextPath);
      if (renamedEntries.length > 0 || replacedEntries.length > 0) {
        await assetManifestStore.save();
      }

      commandStack.execute(
        createReplaceAssetReferencesCommand(
          world,
          { uris: [path] },
          { uri: nextPath },
          `Update ${fileNameForPath(path)} references`
        )
      );

      if (type) {
        reloadAsset(type, [
          ...previousUris,
          ...getAssetUrisForFile(assetManifestStore, nextPath),
        ]);
      }
      await refresh();
      setSelectedFolderPath(folderPathForFile(nextPath));
      await inspectFileAsset(
        nextPath,
        assetTypeForFile(assetManifestStore, nextPath)
      );
    } catch (err) {
      console.warn("Failed to rename asset:", path, err);
    }
  }

  function handleClearReferences(path: string) {
    const uris = getAssetUrisForFile(assetManifestStore, path);
    const usages = findAssetUsages(world, { uris });
    if (usages.length === 0) {
      return;
    }

    const users = Array.from(new Set(usages.map((usage) => usage.entityName)));
    const ok = window.confirm(
      `Clear ${usages.length} scene reference${
        usages.length === 1 ? "" : "s"
      } to "${path}"?\n\n${users.join(", ")}`
    );
    if (!ok) {
      return;
    }

    commandStack.execute(
      createClearAssetReferencesCommand(
        world,
        { uris },
        `Clear ${fileNameForPath(path)} references`
      )
    );
  }

  function handleReplaceReferences(path: string) {
    const uris = getAssetUrisForFile(assetManifestStore, path);
    const usages = findAssetUsages(world, { uris });
    if (usages.length === 0) {
      return;
    }

    const input = window.prompt("Replacement asset URI or path:", "");
    if (!input) {
      return;
    }
    const replacementInput = input.trim();
    if (!replacementInput) {
      return;
    }

    const replacementUri = stableUriForPathIfCataloged(
      assetManifestStore,
      replacementInput
    );
    const replacementPath = assetManifestStore.resolveCatalogUri(replacementUri);
    const sourceType = assetTypeForFile(assetManifestStore, path);
    const replacementType = assetTypeForFile(
      assetManifestStore,
      replacementPath
    );
    if (
      sourceType &&
      replacementType &&
      !isTypeCompatible(sourceType, replacementType)
    ) {
      const ok = window.confirm(
        `Expected ${sourceType}, but replacement looks like ${replacementType}. Replace references anyway?`
      );
      if (!ok) {
        return;
      }
    }

    const changed = commandStack.execute(
      createReplaceAssetReferencesCommand(
        world,
        { uris },
        { uri: replacementUri },
        `Replace ${fileNameForPath(path)} references`
      )
    );
    if (changed) {
      reloadFileAsset(replacementPath, [replacementUri]);
    }
  }

  async function handleDelete(path: string) {
    const catalogEntries = assetManifestStore.getEntriesByUri(path);
    const assetUris = [
      path,
      ...catalogEntries.map((entry) => assetManifestStore.stableUriForEntry(entry)),
    ];
    const users = findAssetUsageNames(world, { uris: assetUris });
    const manifestReferences = assetManifestStore.findReferencesToUri(path);
    const dependencyUsers = manifestReferences
      .filter((ref) => ref.kind === "dependency")
      .map((ref) => ref.entry.label || ref.entry.id);

    if (users.length > 0 || manifestReferences.length > 0) {
      const lines: string[] = [];
      if (users.length > 0) {
        lines.push(`Scene: ${users.join(", ")}`);
      }
      if (catalogEntries.length > 0) {
        lines.push(
          `Manifest: ${catalogEntries.map((entry) => entry.label || entry.id).join(", ")}`
        );
      }
      if (dependencyUsers.length > 0) {
        lines.push(`Manifest dependencies: ${dependencyUsers.join(", ")}`);
      }
      const ok = window.confirm(
        `"${path}" is referenced by:\n${lines.join(
          "\n"
        )}\n\nDelete file anyway? Scene references will remain unresolved unless you clear or replace them first.`,
      );
      if (!ok) return;
    }
    try {
      await projectFolder.deleteFile(path);
      thumbnailCache.invalidate(path);
      if (catalogEntries.length > 0) {
        assetManifestStore.removeEntriesByUri(path);
        await assetManifestStore.save();
      }
      closeAssetInspectorForPath(path);
      await refresh();
    } catch (err) {
      console.warn("Failed to delete asset:", path, err);
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      importFiles(e.dataTransfer.files);
    }
  };

  const handleBrowse = () => fileInputRef.current?.click();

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
          onClick={() => projectFolder.open()}
          className="flex items-center gap-2 px-3 py-3 text-muted hover:text-accent text-body w-full cursor-pointer"
        >
          <FolderOpen size={14} strokeWidth={1.75} />
          Open Project Folder...
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="asset-browser-panel"
      className={`min-h-0 flex-1 flex flex-col overflow-hidden ${
        dragOver ? "ring-1 ring-inset ring-accent/50" : ""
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
    </div>
  );
}
