import { useRef, useState } from "react";
import { X } from "lucide-react";
import { getDefault } from "../../engine/schema";
import type { ObjectSchema, SchemaLike } from "../../engine/schema";
import {
  MaterialGraph,
  type MaterialGraphData,
} from "@fnayr/three-engine";
import { SchemaField } from "./SchemaField";
import {
  useAssetManifestStore,
  useProjectFolder,
  useThumbnailCache,
} from "../useEditor";
import {
  type AssetType,
  inferAssetType,
  isTypeCompatible,
} from "../assetTypeDetection";
import { upsertImportedFileAsset } from "../importedAssetCatalog";
import type { GltfSubAsset } from "../gltfManifestIndex";
import type { AssetManifestStore } from "../AssetManifestStore";

type Props = {
  value: Record<string, unknown>;
  schema: ObjectSchema;
  onChange: (value: Record<string, unknown>) => void;
};

const acceptByType: Record<string, string> = {
  texture: "image/*",
  glb: ".glb,.gltf",
  material: ".json",
  videoClip: "video/*",
  audioClip: "audio/*",
};

type AssetDragPayload = {
  id?: string;
  path?: string;
  uri?: string;
  sub?: string;
  label?: string;
  type?: AssetType | string | null;
};

const materialTextureKeys = [
  "baseColorTexture",
  "normalTexture",
  "roughnessTexture",
  "metalnessTexture",
  "emissiveTexture",
] as const;

function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getGltfMeshSubAssets(
  assetManifestStore: AssetManifestStore,
  uri: string
): GltfSubAsset[] {
  return getGltfSubAssets(assetManifestStore, uri).filter(
    (subAsset) => subAsset.kind === "mesh"
  );
}

function getGltfSubAssets(
  assetManifestStore: AssetManifestStore,
  uri: string
): GltfSubAsset[] {
  const catalogUri = assetManifestStore.resolveCatalogUri(uri);
  const entry = assetManifestStore.getEntryByUri(catalogUri);
  const gltf = isRecord(entry?.meta?.gltf) ? entry.meta.gltf : undefined;
  const subAssets = Array.isArray(gltf?.subAssets) ? gltf.subAssets : [];
  return subAssets.filter((subAsset): subAsset is GltfSubAsset => {
    if (!isRecord(subAsset)) {
      return false;
    }
    return (
      typeof subAsset.kind === "string" &&
      typeof subAsset.id === "string" &&
      typeof subAsset.label === "string"
    );
  });
}

function gltfMaterialLabelsForMesh(
  mesh: GltfSubAsset,
  materials: GltfSubAsset[]
): string {
  const indices = mesh.materialIndices ?? [];
  if (indices.length === 0) {
    return "";
  }
  const byIndex = new Map(materials.map((material) => [material.index, material]));
  return indices
    .map((index) => byIndex.get(index)?.label ?? `material ${index}`)
    .join(", ");
}

function getMaterialOverrides(
  value: Record<string, unknown>
): Record<string, MaterialGraphData> {
  const options = isRecord(value.options) ? value.options : {};
  const overrides = isRecord(options.materialOverrides)
    ? options.materialOverrides
    : {};
  return overrides as Record<string, MaterialGraphData>;
}

function getCatalogLabel(
  assetManifestStore: AssetManifestStore,
  uri: string
): string {
  const catalogPrefix = "asset:";
  const entry = uri.startsWith(catalogPrefix)
    ? assetManifestStore.getEntry(uri.slice(catalogPrefix.length))
    : assetManifestStore.getEntryByUri(
        assetManifestStore.resolveCatalogUri(uri)
      ) ?? assetManifestStore.getEntryByUri(uri);
  return entry?.label ?? entry?.id ?? uri;
}

function hasTextureRef(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.kind === "asset" &&
    value.type === "texture" &&
    typeof value.uri === "string" &&
    value.uri.length > 0
  );
}

function countTextureRefs(material: MaterialGraphData): number {
  if (!isRecord(material) || material.kind !== "standard") {
    return 0;
  }
  return materialTextureKeys.reduce(
    (count, key) => count + (hasTextureRef(material[key]) ? 1 : 0),
    0
  );
}

function describeMaterialOverride(
  material: MaterialGraphData,
  assetManifestStore: AssetManifestStore
): string {
  if (!isRecord(material)) {
    return "override";
  }
  if (material.kind === "material") {
    const uri = typeof material.uri === "string" ? material.uri : "";
    return uri
      ? `material, ${getCatalogLabel(assetManifestStore, uri)}`
      : "material";
  }
  if (material.kind === "standard") {
    const textureCount = countTextureRefs(material);
    return textureCount > 0
      ? `standard, ${textureCount} texture${textureCount === 1 ? "" : "s"}`
      : "standard";
  }
  return "override";
}

function nextValueWithMaterialOverride(
  value: Record<string, unknown>,
  target: string,
  material: MaterialGraphData | undefined
): Record<string, unknown> {
  const options = isRecord(value.options) ? { ...value.options } : {};
  const overrides = { ...getMaterialOverrides(value) };
  if (material) {
    overrides[target] = material;
  } else {
    delete overrides[target];
  }

  if (Object.keys(overrides).length > 0) {
    options.materialOverrides = overrides;
  } else {
    delete options.materialOverrides;
  }

  if (Object.keys(options).length === 0) {
    const { options: _options, ...rest } = value;
    return rest;
  }

  return { ...value, options };
}

function defaultMaterialGraph(): MaterialGraphData {
  return getDefault(MaterialGraph) as MaterialGraphData;
}

export function AssetRefField({ value, schema, onChange }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const assetType = value.type as string | undefined;
  const accept = assetType ? acceptByType[assetType] : undefined;

  function checkTypeWarningForType(inferred: AssetType | string | null): boolean {
    if (!assetType) return false;
    if (!isTypeCompatible(assetType, inferred)) {
      setTypeWarning(`Expected ${assetType}, got ${inferred}`);
      return true;
    }
    setTypeWarning(null);
    return false;
  }

  function checkTypeWarning(filename: string): boolean {
    return checkTypeWarningForType(inferAssetType(filename));
  }

  async function importFileToCatalog(file: File): Promise<string> {
    const relativePath = await projectFolder.importFile(file);
    const entry = await upsertImportedFileAsset(
      assetManifestStore,
      relativePath,
      file,
      assetType
    );
    if (!entry) {
      return relativePath;
    }

    await assetManifestStore.save();
    return assetManifestStore.stableUriForEntry(entry);
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    checkTypeWarning(file.name);

    try {
      const uri = await importFileToCatalog(file);
      onChange({ ...value, uri });
    } catch (err) {
      console.warn("Failed to import file:", err);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (
      e.dataTransfer.types.includes("application/x-fnayr-asset") ||
      e.dataTransfer.types.includes("Files")
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDragOver(true);
    }
  };

  const handleDragLeave = () => setDragOver(false);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);

    // Internal asset browser drop
    const assetData = e.dataTransfer.getData("application/x-fnayr-asset");
    if (assetData) {
      try {
        const payload = JSON.parse(assetData) as AssetDragPayload;
        checkTypeWarningForType(
          payload.type ?? (payload.path ? inferAssetType(payload.path) : null)
        );
        onChange({
          ...value,
          uri: payload.uri ?? payload.path ?? "",
          sub: payload.sub ?? "",
        });
        return;
      } catch {}
    }

    // External file drop from OS
    const file = e.dataTransfer.files?.[0];
    if (file) {
      checkTypeWarning(file.name);

      try {
        const uri = await importFileToCatalog(file);
        onChange({ ...value, uri });
      } catch (err) {
        console.warn("Failed to import dropped file:", err);
      }
    }
  };

  function isExternalUrl(s: string): boolean {
    return s.startsWith("http://") || s.startsWith("https://");
  }

  const importExternalUrl = async (url: string) => {
    if (!isExternalUrl(url) || !projectFolder.isOpen) return;
    setImporting(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
      const blob = await res.blob();
      const filename = url.split("/").pop()?.split("?")[0] || "asset";
      const file = new File([blob], filename, { type: blob.type });
      checkTypeWarning(filename);
      const uri = await importFileToCatalog(file);
      onChange({ ...value, uri });
    } catch (err) {
      console.warn("Failed to import external URL:", err);
    } finally {
      setImporting(false);
    }
  };

  const uri = (value.uri as string) ?? "";
  const thumbnailUri = assetManifestStore.resolveCatalogUri(uri);
  const thumb =
    thumbnailUri && projectFolder.isOpen
      ? thumbnailCache.getThumbnail(thumbnailUri)
      : null;
  const gltfMeshSubAssets =
    assetType === "glb" && uri
      ? getGltfMeshSubAssets(assetManifestStore, uri)
      : [];
  const gltfMaterialSubAssets =
    assetType === "glb" && uri
      ? getGltfSubAssets(assetManifestStore, uri).filter(
          (subAsset) => subAsset.kind === "material"
        )
      : [];
  const materialOverrides = getMaterialOverrides(value);
  const activeMaterialOverrideCount = gltfMeshSubAssets.filter(
    (subAsset) => materialOverrides[subAsset.id] !== undefined
  ).length;

  function setMaterialOverride(
    target: string,
    material: MaterialGraphData | undefined
  ): void {
    onChange(nextValueWithMaterialOverride(value, target, material));
  }

  function handleMaterialOverrideDrop(
    e: React.DragEvent,
    target: string
  ): void {
    e.preventDefault();
    e.stopPropagation();
    const assetData = e.dataTransfer.getData("application/x-fnayr-asset");
    if (!assetData) {
      return;
    }

    try {
      const payload = JSON.parse(assetData) as AssetDragPayload;
      const inferred =
        payload.type ?? (payload.path ? inferAssetType(payload.path) : null);
      if (!isTypeCompatible("material", inferred)) {
        setTypeWarning(`Expected material, got ${inferred}`);
        return;
      }
      setTypeWarning(null);
      setMaterialOverride(target, {
        kind: "material",
        type: "material",
        uri: payload.uri ?? payload.path ?? "",
      });
    } catch {}
  }

  function handleMaterialOverrideDragOver(e: React.DragEvent): void {
    if (e.dataTransfer.types.includes("application/x-fnayr-asset")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {/* URI field with browse button */}
      <div>
        <div className="text-muted text-label mb-0.5 font-medium flex items-center gap-2">
          <span>uri</span>
          {thumb && <img src={thumb} alt="" className="w-8 h-8 object-contain rounded border border-subtle" />}
        </div>
        <div
          data-testid={`asset-ref-dropzone-${assetType ?? "unknown"}`}
          className={`flex gap-1 rounded ${dragOver ? "ring-1 ring-accent/50" : ""}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <input
            data-testid={`asset-ref-uri-${assetType ?? "unknown"}`}
            type="text"
            value={uri}
            disabled={importing}
            onChange={(e) => {
              setTypeWarning(null);
              onChange({ ...value, uri: e.target.value });
            }}
            onBlur={() => importExternalUrl(uri)}
            onKeyDown={(e) => {
              if (e.key === "Enter") importExternalUrl(uri);
            }}
            className="bg-input border border-subtle rounded px-1.5 py-1 w-full text-primary outline-none focus:border-focus hover:border-border min-w-0 text-body"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="bg-surface border border-subtle rounded px-2 py-1 text-secondary hover:text-primary hover:bg-surface-hover shrink-0 text-label font-medium cursor-pointer"
          >
            Browse
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={accept}
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
        {importing && (
          <div className="text-accent text-label mt-1">Importing...</div>
        )}
        {typeWarning && (
          <div className="text-amber-400 text-label mt-1">{typeWarning}</div>
        )}
      </div>

      {gltfMeshSubAssets.length > 0 && (
        <div data-testid="model-material-overrides" className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-muted text-label font-medium">
              mesh material overrides
            </div>
            <span
              data-testid="model-material-override-count"
              className="rounded border border-subtle bg-surface px-1.5 py-0.5 text-muted text-label tabular-nums"
            >
              {activeMaterialOverrideCount}/{gltfMeshSubAssets.length}
            </span>
          </div>
          {gltfMeshSubAssets.map((subAsset) => {
            const override = materialOverrides[subAsset.id];
            const enabled = override !== undefined;
            const summary = enabled
              ? describeMaterialOverride(override, assetManifestStore)
              : "";
            const materialLabels = gltfMaterialLabelsForMesh(
              subAsset,
              gltfMaterialSubAssets
            );
            return (
              <div
                key={subAsset.id}
                data-testid={`model-material-override-${testIdPart(subAsset.id)}`}
                className="border border-subtle rounded bg-surface/40"
              >
                <div className="flex items-center gap-2 px-2 py-1.5">
                  <label className="flex min-w-0 flex-1 items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) =>
                        setMaterialOverride(
                          subAsset.id,
                          e.target.checked ? defaultMaterialGraph() : undefined
                        )
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-secondary text-body">
                        {subAsset.label}
                      </span>
                      {materialLabels && (
                        <span className="block truncate text-muted text-label">
                          {materialLabels}
                        </span>
                      )}
                    </span>
                  </label>
                  {enabled && (
                    <span
                      data-testid={`model-material-override-summary-${testIdPart(subAsset.id)}`}
                      className="min-w-0 max-w-32 truncate text-muted text-label"
                      title={summary}
                    >
                      {summary}
                    </span>
                  )}
                  <span className="font-mono text-muted text-label shrink-0">
                    {subAsset.id}
                  </span>
                  {enabled && (
                    <button
                      type="button"
                      data-testid={`model-material-override-remove-${testIdPart(subAsset.id)}`}
                      aria-label={`Remove ${subAsset.label} material override`}
                      title="Remove override"
                      onClick={() => setMaterialOverride(subAsset.id, undefined)}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-subtle text-muted hover:text-primary hover:bg-surface-hover cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div
                  data-testid={`model-material-override-dropzone-${testIdPart(subAsset.id)}`}
                  onDragOver={handleMaterialOverrideDragOver}
                  onDrop={(e) => handleMaterialOverrideDrop(e, subAsset.id)}
                  className="border-t border-subtle px-2 py-1.5"
                >
                  {enabled ? (
                    <SchemaField
                      value={override}
                      schema={MaterialGraph}
                      onChange={(next) =>
                        setMaterialOverride(
                          subAsset.id,
                          next as MaterialGraphData
                        )
                      }
                    />
                  ) : (
                    <div className="h-6 rounded border border-dashed border-subtle" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Remaining fields (skip literal types and hidden fields, same as ObjectField) */}
      {Object.entries(schema.properties)
        .filter(
          ([key, propSchema]) =>
            key !== "uri" &&
            propSchema.type !== "literal" &&
            !propSchema.meta?.hidden
        )
        .map(([key, propSchema]) => (
          <div key={key}>
            <div className="text-muted text-label mb-0.5 font-medium">{key}</div>
            <SchemaField
              value={value[key]}
              schema={propSchema as SchemaLike}
              onChange={(v) => onChange({ ...value, [key]: v })}
            />
          </div>
        ))}
    </div>
  );
}
