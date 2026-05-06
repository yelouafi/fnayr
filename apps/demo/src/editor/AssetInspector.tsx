import {
  Box,
  FileIcon,
  Film,
  FolderOpen,
  Image,
  Music,
  Palette,
  Save,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  StandardMaterial,
  type StandardMaterialData,
} from "@fnayr/three-engine";
import { useAssetInspector } from "./AssetInspectorContext";
import {
  useAssetManifestStore,
  useProjectFolder,
  useThumbnailCache,
} from "./useEditor";
import { SchemaField } from "./fields/SchemaField";
import type { GltfSubAsset } from "./gltfManifestIndex";

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assetIcon(type: string | null, size = 18) {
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

function assetTypeLabel(type: string | null): string {
  switch (type) {
    case "glb":
      return "model";
    case "videoClip":
      return "video";
    case "audioClip":
      return "audio";
    case "texture":
    case "material":
      return type;
    default:
      return "file";
  }
}

function getGltfSubAssets(value: unknown): GltfSubAsset[] {
  const gltf = isRecord(value) ? value : undefined;
  const subAssets = Array.isArray(gltf?.subAssets) ? gltf.subAssets : [];
  return subAssets.filter((subAsset): subAsset is GltfSubAsset => {
    return (
      isRecord(subAsset) &&
      typeof subAsset.id === "string" &&
      typeof subAsset.kind === "string" &&
      typeof subAsset.label === "string"
    );
  });
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="border-b border-subtle px-3 py-2">
      <div className="text-muted text-label mb-0.5 font-medium">{label}</div>
      <div className="text-secondary text-body break-words">{value}</div>
    </div>
  );
}

export function AssetInspector() {
  const {
    selectedAsset,
    materialDraft,
    materialIssues,
    materialDirty,
    materialSaving,
    updateMaterialDraft,
    saveMaterialAsset,
    closeAssetInspector,
  } = useAssetInspector();
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();

  if (!selectedAsset) {
    return null;
  }

  const catalogEntry =
    selectedAsset.kind === "file"
      ? assetManifestStore.getEntryByUri(selectedAsset.path)
      : null;
  const thumbnail =
    selectedAsset.kind === "file" &&
    (selectedAsset.assetType === "texture" || selectedAsset.assetType === "glb") &&
    projectFolder.isOpen
      ? thumbnailCache.getThumbnail(selectedAsset.path)
      : null;
  const gltfSubAssets =
    selectedAsset.kind === "file"
      ? getGltfSubAssets(catalogEntry?.meta?.gltf)
      : [];

  if (selectedAsset.kind !== "file" || selectedAsset.assetType !== "material") {
    return (
      <div data-testid="asset-inspector" className="h-full min-h-0 flex flex-col">
        <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2 shrink-0">
          <span>Inspector</span>
          <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">
            {selectedAsset.kind}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="border-b border-subtle bg-surface/50 px-3 py-3">
            <div className="flex items-center gap-3">
              {thumbnail ? (
                <img
                  src={thumbnail}
                  alt=""
                  className="h-12 w-12 object-contain rounded bg-surface border border-subtle shrink-0"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded bg-surface border border-subtle text-muted shrink-0">
                  {selectedAsset.kind === "folder" ? (
                    <FolderOpen size={20} strokeWidth={1.75} />
                  ) : (
                    assetIcon(selectedAsset.assetType, 20)
                  )}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-primary text-body font-medium">
                  {selectedAsset.name}
                </div>
                <div className="text-muted text-label">
                  {selectedAsset.kind === "folder"
                    ? "folder"
                    : assetTypeLabel(selectedAsset.assetType)}
                </div>
              </div>
              <button
                type="button"
                onClick={closeAssetInspector}
                title="Close asset"
                className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
              >
                <X size={12} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <InfoRow
            label="path"
            value={
              selectedAsset.kind === "folder"
                ? selectedAsset.path || `${projectFolder.assetRootName}/`
                : selectedAsset.path
            }
          />
          {selectedAsset.kind === "folder" ? (
            <>
              <InfoRow label="files" value={selectedAsset.fileCount} />
              <InfoRow label="items" value={selectedAsset.itemCount} />
            </>
          ) : (
            <>
              <InfoRow label="stable uri" value={selectedAsset.stableUri} />
              {selectedAsset.catalogId && (
                <InfoRow label="catalog id" value={selectedAsset.catalogId} />
              )}
              {selectedAsset.catalogLabel && (
                <InfoRow label="label" value={selectedAsset.catalogLabel} />
              )}
              {gltfSubAssets.length > 0 && (
                <div className="border-b border-subtle px-3 py-2">
                  <div className="text-muted text-label mb-1 font-medium">
                    glb contents
                  </div>
                  <div className="flex flex-col gap-1">
                    {gltfSubAssets.slice(0, 10).map((subAsset) => (
                      <div
                        key={subAsset.id}
                        className="flex items-center gap-2 text-label text-secondary"
                      >
                        <span className="text-muted">{subAsset.kind}</span>
                        <span className="min-w-0 flex-1 truncate">
                          {subAsset.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="asset-inspector" className="h-full min-h-0 flex flex-col">
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2 shrink-0">
        <span>Inspector</span>
        <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">
          asset
        </span>
      </div>

      <div
        data-testid="material-asset-editor"
        className="min-h-0 flex-1 flex flex-col"
      >
        <div className="flex items-center gap-2 border-b border-subtle bg-surface/50 px-3 py-1.5 shrink-0">
          <Palette
            size={13}
            strokeWidth={1.75}
            className="text-muted shrink-0"
          />
          <span
            className="min-w-0 flex-1 truncate text-secondary text-body font-medium"
            title={selectedAsset.path}
          >
            {fileName(selectedAsset.path)}
          </span>
          <button
            type="button"
            data-testid="material-asset-save"
            disabled={!materialDirty || materialSaving || !materialDraft}
            onClick={saveMaterialAsset}
            title="Save material"
            className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-accent hover:bg-surface disabled:opacity-30 disabled:hover:text-muted disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
          >
            <Save size={12} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={closeAssetInspector}
            title="Close material"
            className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
          >
            <X size={12} strokeWidth={1.75} />
          </button>
        </div>

        {materialIssues.length > 0 && (
          <div className="border-b border-subtle px-3 py-2 text-label text-amber-300 shrink-0">
            {materialIssues.slice(0, 2).map((issue) => (
              <div key={issue} className="truncate" title={issue}>
                {issue}
              </div>
            ))}
          </div>
        )}

        <div
          data-testid="material-asset-fields"
          className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
        >
          {materialDraft ? (
            <SchemaField
              value={materialDraft.material}
              schema={StandardMaterial}
              onChange={(material) =>
                updateMaterialDraft({
                  ...materialDraft,
                  material: material as StandardMaterialData,
                })
              }
            />
          ) : (
            <div className="py-4 text-center text-label text-muted">
              Loading material...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
