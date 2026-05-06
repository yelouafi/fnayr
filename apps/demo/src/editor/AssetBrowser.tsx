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
  Palette,
  Save,
  Trash2,
  AlertTriangle,
  X,
} from "lucide-react";
import {
  createDefaultMaterialAsset,
  materializeMaterialAsset,
  StandardMaterial,
  stringifyMaterialAsset,
  type MaterialAsset,
  type StandardMaterialData,
} from "@fnayr/three-engine";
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
import { SchemaField } from "./fields/SchemaField";

type Registry = typeof renderingRegistry;

const ASSET_BROWSER_HEIGHT_STORAGE_KEY = "editor-asset-browser-height";
const ASSET_BROWSER_MIN_HEIGHT = 120;
const ASSET_BROWSER_DEFAULT_HEIGHT = 220;
const ASSET_BROWSER_STORED_MAX_HEIGHT = 720;
const ASSET_BROWSER_MAX_RATIO = 0.68;
const ASSET_BROWSER_RESIZE_STEP = 16;
const ASSET_BROWSER_RESIZE_LARGE_STEP = 48;

type AssetBrowserResizeDrag = {
  pointerId: number;
  startY: number;
  startHeight: number;
};

type ResizeBodyStyles = {
  cursor: string;
  userSelect: string;
};

function getInitialAssetBrowserHeight(): number {
  if (typeof window === "undefined") {
    return ASSET_BROWSER_DEFAULT_HEIGHT;
  }
  const stored = window.localStorage.getItem(ASSET_BROWSER_HEIGHT_STORAGE_KEY);
  const parsed = stored ? Number(stored) : NaN;
  return Number.isFinite(parsed)
    ? Math.min(
        Math.max(Math.round(parsed), ASSET_BROWSER_MIN_HEIGHT),
        ASSET_BROWSER_STORED_MAX_HEIGHT
      )
    : ASSET_BROWSER_DEFAULT_HEIGHT;
}

function getAssetBrowserMaxHeight(containerHeight: number): number {
  return Math.max(
    ASSET_BROWSER_MIN_HEIGHT,
    Math.floor(containerHeight * ASSET_BROWSER_MAX_RATIO)
  );
}

function clampAssetBrowserHeight(
  height: number,
  containerHeight: number
): number {
  return Math.min(
    Math.max(Math.round(height), ASSET_BROWSER_MIN_HEIGHT),
    getAssetBrowserMaxHeight(containerHeight)
  );
}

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

function slugifyMaterialName(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "material";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectFilePaths(nodes: TreeNode[], paths = new Set<string>()): Set<string> {
  for (const node of nodes) {
    if (node.kind === "file") {
      paths.add(node.path);
    } else {
      collectFilePaths(node.children, paths);
    }
  }
  return paths;
}

function uniqueMaterialPath(name: string, tree: TreeNode[]): string {
  const existing = collectFilePaths(tree);
  const base = slugifyMaterialName(name);
  let path = `materials/${base}.material.json`;
  let suffix = 2;
  while (existing.has(path)) {
    path = `materials/${base}-${suffix}.material.json`;
    suffix++;
  }
  return path;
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
  onDelete: (path: string) => void;
  onEditMaterial: (path: string) => void;
};

function FileEntry({
  node,
  thumbnailCache,
  assetManifestStore,
  onDelete,
  onEditMaterial,
}: FileEntryProps) {
  const thumb = thumbnailCache.getThumbnail(node.path);
  const catalogEntry = assetManifestStore.getEntryByUri(node.path);
  const subAssets = getRenderableGltfSubAssets(assetManifestStore, node.path);
  const [contentsOpen, setContentsOpen] = useState(false);
  const assetType = catalogEntry?.type ?? inferAssetType(node.name);
  const isMaterial = assetType === "material";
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
        onClick={() => {
          if (isMaterial) {
            onEditMaterial(node.path);
          }
        }}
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
  onEditMaterial: (path: string) => void;
};

function DirEntry({
  node,
  thumbnailCache,
  assetManifestStore,
  onDelete,
  onEditMaterial,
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
              <DirEntry key={child.path} node={child} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={onDelete} onEditMaterial={onEditMaterial} />
            ) : (
              <FileEntry key={child.path} node={child as TreeNode & { kind: "file" }} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={onDelete} onEditMaterial={onEditMaterial} />
            ),
          )}
        </div>
      )}
    </div>
  );
}

type MaterialAssetEditorProps = {
  path: string;
  value: MaterialAsset;
  issues: string[];
  dirty: boolean;
  saving: boolean;
  onChange: (value: MaterialAsset) => void;
  onSave: () => void;
  onClose: () => void;
};

function MaterialAssetEditor({
  path,
  value,
  issues,
  dirty,
  saving,
  onChange,
  onSave,
  onClose,
}: MaterialAssetEditorProps) {
  return (
    <div
      data-testid="material-asset-editor"
      className="border-t border-subtle bg-panel-alt shrink-0 max-h-[70%] min-h-[72px] flex flex-col"
    >
      <div className="flex items-center gap-2 border-b border-subtle px-3 py-2 shrink-0">
        <Palette size={13} strokeWidth={1.75} className="text-muted shrink-0" />
        <span className="min-w-0 flex-1 truncate text-secondary text-label font-medium">
          {path.split("/").pop() ?? path}
        </span>
        <button
          type="button"
          data-testid="material-asset-save"
          disabled={!dirty || saving}
          onClick={onSave}
          title="Save material"
          className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-accent hover:bg-surface disabled:opacity-30 disabled:hover:text-muted disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
        >
          <Save size={12} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close material"
          className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
        >
          <X size={12} strokeWidth={1.75} />
        </button>
      </div>
      {issues.length > 0 && (
        <div className="border-b border-subtle px-3 py-2 text-label text-amber-300 shrink-0">
          {issues.slice(0, 2).map((issue) => (
            <div key={issue} className="truncate" title={issue}>
              {issue}
            </div>
          ))}
        </div>
      )}
      <div
        data-testid="material-asset-fields"
        className="min-h-0 overflow-y-auto px-3 py-2"
      >
        <SchemaField
          value={value.material}
          schema={StandardMaterial}
          onChange={(material) =>
            onChange({
              ...value,
              material: material as StandardMaterialData,
            })
          }
        />
      </div>
    </div>
  );
}

export function AssetBrowser() {
  const { world, reloadAsset } = useEditor();
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [materialPath, setMaterialPath] = useState<string | null>(null);
  const [materialDraft, setMaterialDraft] = useState<MaterialAsset | null>(null);
  const [materialIssues, setMaterialIssues] = useState<string[]>([]);
  const [materialDirty, setMaterialDirty] = useState(false);
  const [materialSaving, setMaterialSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [assetBrowserHeight, setAssetBrowserHeight] = useState(
    getInitialAssetBrowserHeight
  );
  const [assetBrowserMaxHeight, setAssetBrowserMaxHeight] = useState(
    ASSET_BROWSER_DEFAULT_HEIGHT
  );
  const assetBrowserHeightRef = useRef(assetBrowserHeight);
  const resizeDragRef = useRef<AssetBrowserResizeDrag | null>(null);
  const resizeBodyStylesRef = useRef<ResizeBodyStyles | null>(null);
  const [resizing, setResizing] = useState(false);

  const refresh = useCallback(() => {
    projectFolder.listTree().then(setTree);
  }, [projectFolder]);

  const getPanelContainerHeight = () =>
    panelRef.current?.parentElement?.clientHeight ??
    (typeof window === "undefined"
      ? ASSET_BROWSER_DEFAULT_HEIGHT / ASSET_BROWSER_MAX_RATIO
      : window.innerHeight);

  const updateAssetBrowserHeight = (height: number) => {
    const next = clampAssetBrowserHeight(height, getPanelContainerHeight());
    assetBrowserHeightRef.current = next;
    setAssetBrowserHeight(next);
    return next;
  };

  const saveAssetBrowserHeight = () => {
    window.localStorage.setItem(
      ASSET_BROWSER_HEIGHT_STORAGE_KEY,
      String(assetBrowserHeightRef.current)
    );
  };

  const restoreResizeBodyStyles = () => {
    const previous = resizeBodyStylesRef.current;
    if (!previous) {
      return;
    }
    document.body.style.cursor = previous.cursor;
    document.body.style.userSelect = previous.userSelect;
    resizeBodyStylesRef.current = null;
  };

  useEffect(() => {
    if (projectFolder.isOpen) refresh();
    else setTree([]);
  }, [projectFolder, projectFolder.isOpen, refresh]);

  useEffect(() => {
    const syncBounds = () => {
      const containerHeight = getPanelContainerHeight();
      setAssetBrowserMaxHeight(getAssetBrowserMaxHeight(containerHeight));
      setAssetBrowserHeight((height) => {
        const next = clampAssetBrowserHeight(height, containerHeight);
        assetBrowserHeightRef.current = next;
        return next;
      });
    };

    syncBounds();

    const parent = panelRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") {
      return;
    }

    const resizeObserver = new ResizeObserver(syncBounds);
    resizeObserver.observe(parent);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      restoreResizeBodyStyles();
    };
  }, []);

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

  async function openMaterialAsset(path: string) {
    setMaterialPath(path);
    setMaterialDirty(false);
    try {
      const file = await projectFolder.getFile(path);
      const raw = JSON.parse(await file.text());
      const result = materializeMaterialAsset(raw);
      setMaterialDraft(result.value);
      setMaterialIssues(
        result.issues.map((issue) => `${issue.path}: ${issue.message}`)
      );
    } catch (error) {
      setMaterialDraft(createDefaultMaterialAsset());
      setMaterialIssues([
        error instanceof Error ? error.message : "Failed to load material",
      ]);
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
      setMaterialPath(path);
      setMaterialDraft(asset);
      setMaterialIssues([]);
      setMaterialDirty(false);
      refresh();
    } catch (err) {
      console.warn("Failed to create material asset:", err);
    }
  }

  async function handleSaveMaterial() {
    if (!materialPath || !materialDraft) {
      return;
    }

    const result = materializeMaterialAsset(materialDraft);
    setMaterialIssues(
      result.issues.map((issue) => `${issue.path}: ${issue.message}`)
    );
    if (result.issues.length > 0) {
      return;
    }

    setMaterialSaving(true);
    try {
      await projectFolder.writeTextFile(
        materialPath,
        stringifyMaterialAsset(result.value),
        "application/json"
      );
      const entry = assetManifestStore.upsertImportedAsset({
        uri: materialPath,
        type: "material",
      });
      await assetManifestStore.save();
      reloadAsset("material", [
        materialPath,
        assetManifestStore.stableUriForEntry(entry),
      ]);
      setMaterialDraft(result.value);
      setMaterialDirty(false);
      refresh();
    } catch (err) {
      console.warn("Failed to save material asset:", err);
    } finally {
      setMaterialSaving(false);
    }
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
      if (materialPath === path) {
        setMaterialPath(null);
        setMaterialDraft(null);
        setMaterialDirty(false);
        setMaterialIssues([]);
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

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: assetBrowserHeightRef.current,
    };
    resizeBodyStylesRef.current = {
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
    };
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    setResizing(true);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    updateAssetBrowserHeight(drag.startHeight + drag.startY - e.clientY);
  };

  const finishResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resizeDragRef.current = null;
    restoreResizeBodyStyles();
    saveAssetBrowserHeight();
    setResizing(false);
  };

  const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey
      ? ASSET_BROWSER_RESIZE_LARGE_STEP
      : ASSET_BROWSER_RESIZE_STEP;
    let nextHeight: number | null = null;

    if (e.key === "ArrowUp") {
      nextHeight = assetBrowserHeightRef.current + step;
    } else if (e.key === "ArrowDown") {
      nextHeight = assetBrowserHeightRef.current - step;
    } else if (e.key === "PageUp") {
      nextHeight =
        assetBrowserHeightRef.current + ASSET_BROWSER_RESIZE_LARGE_STEP;
    } else if (e.key === "PageDown") {
      nextHeight =
        assetBrowserHeightRef.current - ASSET_BROWSER_RESIZE_LARGE_STEP;
    } else if (e.key === "Home") {
      nextHeight = ASSET_BROWSER_MIN_HEIGHT;
    } else if (e.key === "End") {
      nextHeight = assetBrowserMaxHeight;
    }

    if (nextHeight == null) {
      return;
    }

    e.preventDefault();
    updateAssetBrowserHeight(nextHeight);
    saveAssetBrowserHeight();
  };

  const resizeHandle = (
    <div
      data-testid="asset-browser-resize-handle"
      role="separator"
      aria-label="Resize assets panel"
      aria-orientation="horizontal"
      aria-valuemin={ASSET_BROWSER_MIN_HEIGHT}
      aria-valuemax={assetBrowserMaxHeight}
      aria-valuenow={assetBrowserHeight}
      tabIndex={0}
      title="Resize assets panel"
      onPointerDown={handleResizePointerDown}
      onPointerMove={handleResizePointerMove}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      onKeyDown={handleResizeKeyDown}
      className={`group relative h-1.5 shrink-0 cursor-row-resize touch-none ${
        resizing ? "bg-accent/15" : "hover:bg-accent/10"
      }`}
    >
      <div
        className={`absolute left-1/2 top-1/2 h-px w-12 -translate-x-1/2 -translate-y-1/2 rounded-full ${
          resizing ? "bg-accent" : "bg-border group-hover:bg-accent/70"
        }`}
      />
    </div>
  );

  if (!projectFolder.isOpen) {
    return (
      <div
        ref={panelRef}
        data-testid="asset-browser"
        className="border-t border-subtle min-h-[120px] shrink-0 flex flex-col overflow-hidden"
        style={{ height: assetBrowserHeight }}
      >
        {resizeHandle}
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
      ref={panelRef}
      data-testid="asset-browser"
      className={`border-t border-subtle min-h-[120px] shrink-0 flex flex-col overflow-hidden ${
        dragOver ? "ring-1 ring-inset ring-accent/50" : ""
      }`}
      style={collapsed ? undefined : { height: assetBrowserHeight }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {resizeHandle}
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
        <div data-testid="asset-browser-tree" className="min-h-0 flex-1 overflow-y-auto">
          {tree.length === 0 ? (
            <div className="px-3 py-4 text-muted text-label text-center">
              Drop files here or click + to add assets
            </div>
          ) : (
            tree.map((node) =>
              node.kind === "directory" ? (
                <DirEntry key={node.path} node={node} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={handleDelete} onEditMaterial={openMaterialAsset} />
              ) : (
                <FileEntry key={node.path} node={node as TreeNode & { kind: "file" }} thumbnailCache={thumbnailCache} assetManifestStore={assetManifestStore} onDelete={handleDelete} onEditMaterial={openMaterialAsset} />
              ),
            )
          )}
        </div>
      )}
      {materialPath && materialDraft && (
        <MaterialAssetEditor
          path={materialPath}
          value={materialDraft}
          issues={materialIssues}
          dirty={materialDirty}
          saving={materialSaving}
          onChange={(next) => {
            setMaterialDraft(next);
            setMaterialDirty(true);
          }}
          onSave={handleSaveMaterial}
          onClose={() => {
            setMaterialPath(null);
            setMaterialDraft(null);
            setMaterialDirty(false);
            setMaterialIssues([]);
          }}
        />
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
