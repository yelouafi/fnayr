import { useState, useEffect, useCallback, useRef } from "react";
import {
  ChevronRight,
  ChevronDown,
  Image,
  Box,
  Film,
  Music,
  FileIcon,
  RefreshCw,
  FolderOpen,
  Plus,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import {
  useAssetManifestStore,
  useEditor,
  useProjectFolder,
  useThumbnailCache,
} from "./useEditor";
import type { TreeNode, FolderNode } from "./ProjectFolder";
import type { ThumbnailCache } from "./ThumbnailCache";
import type { AssetManifestStore } from "./AssetManifestStore";
import type { EcsWorld } from "../engine/ecs/world";
import type { renderingRegistry } from "../engine/rendering/components";
import { inferAssetType } from "./assetTypeDetection";
import { upsertImportedFileAsset } from "./importedAssetCatalog";
import type { GltfSubAsset } from "./gltfManifestIndex";

type Registry = typeof renderingRegistry;

/** Recursively search a value for any `uri` property matching one of the paths. */
function deepHasAnyUri(value: unknown, uris: Set<string>): boolean {
  if (value == null || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.uri === "string" && uris.has(obj.uri)) return true;
  for (const v of Object.values(obj)) {
    if (deepHasAnyUri(v, uris)) return true;
  }
  return false;
}

/** Return entity names that reference the given asset path. */
function findUsages(world: EcsWorld<Registry>, assetUris: string[]): string[] {
  const users: string[] = [];
  const uris = new Set(assetUris);
  const compTypes = ["MeshRenderer", "ModelRenderer"] as const;
  world.forEachEntity((entity) => {
    for (const comp of compTypes) {
      if (!world.hasComponent(entity, comp)) continue;
      const data = world.getComponent(entity, comp);
      if (deepHasAnyUri(data, uris)) {
        const meta = world.getComponent(entity, "Meta") as { name: string } | undefined;
        users.push(meta?.name || `Entity ${entity}`);
        break;
      }
    }
  });
  return users;
}

function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRenderableGltfSubAssets(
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
      (subAsset.kind === "node" || subAsset.kind === "mesh") &&
      typeof subAsset.id === "string" &&
      typeof subAsset.label === "string"
    );
  });
}

function iconForFile(name: string) {
  const type = inferAssetType(name);
  const props = { size: 14, strokeWidth: 1.75 };
  switch (type) {
    case "texture":
      return <Image {...props} />;
    case "glb":
      return <Box {...props} />;
    case "videoClip":
      return <Film {...props} />;
    case "audioClip":
      return <Music {...props} />;
    default:
      return <FileIcon {...props} />;
  }
}

type FileEntryProps = {
  node: TreeNode & { kind: "file" };
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  onDelete: (path: string) => void;
};

function FileEntry({
  node,
  thumbnailCache,
  assetManifestStore,
  onDelete,
}: FileEntryProps) {
  const thumb = thumbnailCache.getThumbnail(node.path);
  const catalogEntry = assetManifestStore.getEntryByUri(node.path);
  const subAssets = getRenderableGltfSubAssets(assetManifestStore, node.path);
  const [contentsOpen, setContentsOpen] = useState(false);
  const stableUri = catalogEntry
    ? assetManifestStore.stableUriForEntry(catalogEntry)
    : node.path;

  const setFileDragPayload = (e: React.DragEvent, subAsset?: GltfSubAsset) => {
    const inferredType = inferAssetType(node.name);
    const data = JSON.stringify({
      id: catalogEntry?.id,
      path: node.path,
      uri: stableUri,
      type: catalogEntry?.type ?? inferredType,
      sub: subAsset?.id,
      label: subAsset?.label,
    });
    e.dataTransfer.setData("application/x-fnayr-asset", data);
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div>
      <div
        data-testid={`asset-entry-${testIdPart(node.path)}`}
        draggable
        onDragStart={(e) => setFileDragPayload(e)}
        className="group flex items-center gap-2 px-3 py-1 text-secondary hover:text-primary hover:bg-surface/60 cursor-grab text-body"
      >
        {subAssets.length > 0 ? (
          <button
            data-testid={`asset-contents-toggle-${testIdPart(node.path)}`}
            onClick={(e) => {
              e.stopPropagation();
              setContentsOpen(!contentsOpen);
            }}
            className="text-muted hover:text-primary cursor-pointer shrink-0"
            title={contentsOpen ? "Collapse contents" : "Expand contents"}
          >
            {contentsOpen ? (
              <ChevronDown size={11} strokeWidth={2} />
            ) : (
              <ChevronRight size={11} strokeWidth={2} />
            )}
          </button>
        ) : (
          <span className="w-[11px] shrink-0" />
        )}
        {thumb ? (
          <img src={thumb} alt="" className="w-6 h-6 object-contain shrink-0 rounded bg-surface border border-subtle" />
        ) : (
          <span className="text-muted">{iconForFile(node.name)}</span>
        )}
        <span className="truncate flex-1">{node.name}</span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete(node.path);
          }}
          className="text-muted hover:text-danger opacity-0 group-hover:opacity-100 shrink-0 cursor-pointer"
          title="Remove asset"
        >
          <Trash2 size={10} strokeWidth={2} />
        </button>
      </div>
      {contentsOpen && subAssets.length > 0 && (
        <div className="pl-9">
          {subAssets.map((subAsset) => (
            <div
              key={subAsset.id}
              data-testid={`asset-subasset-${testIdPart(node.path)}-${testIdPart(subAsset.id)}`}
              draggable
              onDragStart={(e) => setFileDragPayload(e, subAsset)}
              className="flex items-center gap-2 px-3 py-1 text-muted hover:text-primary hover:bg-surface/50 cursor-grab text-label"
              title={`${subAsset.kind}: ${subAsset.id}`}
            >
              <Box size={11} strokeWidth={1.75} className="shrink-0" />
              <span className="truncate flex-1">{subAsset.label}</span>
              <span className="font-mono text-muted/60 shrink-0">{subAsset.id}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type DirEntryProps = {
  node: FolderNode;
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  onDelete: (path: string) => void;
};

function DirEntry({
  node,
  thumbnailCache,
  assetManifestStore,
  onDelete,
}: DirEntryProps) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        data-testid={`asset-folder-${testIdPart(node.path)}`}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-3 py-1 w-full text-left text-secondary hover:text-primary hover:bg-surface/60 text-body cursor-pointer"
      >
        {open ? <ChevronDown size={12} strokeWidth={2} className="text-muted" /> : <ChevronRight size={12} strokeWidth={2} className="text-muted" />}
        <span className="truncate font-medium">{node.name}</span>
      </button>
      {open && (
        <div className="pl-3">
          {node.children.map((child) =>
            child.kind === "directory" ? (
              <DirEntry key={child.path} node={child} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={onDelete} />
            ) : (
              <FileEntry key={child.path} node={child as TreeNode & { kind: "file" }} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={onDelete} />
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function AssetBrowser() {
  const { world } = useEditor();
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    projectFolder.listTree().then(setTree);
  }, [projectFolder]);

  useEffect(() => {
    if (projectFolder.isOpen) refresh();
    else setTree([]);
  }, [projectFolder, projectFolder.isOpen, refresh]);

  async function importFiles(files: FileList | File[]) {
    let manifestChanged = false;
    for (const file of files) {
      try {
        const relativePath = await projectFolder.importFile(file);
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
    refresh();
  }

  async function handleDelete(path: string) {
    const catalogEntries = assetManifestStore.getEntriesByUri(path);
    const assetUris = [
      path,
      ...catalogEntries.map((entry) => assetManifestStore.stableUriForEntry(entry)),
    ];
    const users = findUsages(world, assetUris);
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
        `"${path}" is referenced by:\n${lines.join("\n")}\n\nDelete anyway?`,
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
      refresh();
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
      <div className="border-t border-subtle min-h-[120px]">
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
      className={`border-t border-subtle min-h-[120px] ${dragOver ? "ring-1 ring-inset ring-accent/50" : ""}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center justify-between">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex items-center gap-1 cursor-pointer hover:text-primary"
        >
          {collapsed ? <ChevronRight size={10} strokeWidth={2} /> : <ChevronDown size={10} strokeWidth={2} />}
          <span>Assets</span>
          <span className="font-normal normal-case tracking-normal text-muted/50 ml-1">{projectFolder.assetRootName}/</span>
        </button>
        <div className="flex items-center gap-0.5">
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
        <div className="max-h-[200px] overflow-y-auto">
          {tree.length === 0 ? (
            <div className="px-3 py-4 text-muted text-label text-center">
              Drop files here or click + to add assets
            </div>
          ) : (
            tree.map((node) =>
              node.kind === "directory" ? (
                <DirEntry key={node.path} node={node} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={handleDelete} />
              ) : (
                <FileEntry key={node.path} node={node as TreeNode & { kind: "file" }} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={handleDelete} />
              ),
            )
          )}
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
