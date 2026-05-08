import { useState } from "react";
import { ExternalLink, FilePlus2, X } from "lucide-react";
import {
  MaterialGraph,
  stringifyMaterialAsset,
  type MaterialGraphData,
} from "@fnayr/three-engine";
import { getDefault } from "../engine/schema";
import type { AssetManifestStore } from "./AssetManifestStore";
import {
  type AssetType,
  inferAssetType,
  isTypeCompatible,
} from "./assetTypeDetection";
import { useAssetInspector } from "./AssetInspectorContext";
import {
  materialAssetFromStandardMaterial,
  uniqueMaterialPath,
} from "./materialAssetFiles";
import { useAssetManifestStore, useEditor, useProjectFolder } from "./useEditor";

type AssetDragPayload = {
  path?: string;
  uri?: string;
  type?: AssetType | string | null;
};

type MaterialSlotEditorProps = {
  testId: string;
  label: string;
  sourceLabel?: string;
  idLabel?: string;
  value: MaterialGraphData | undefined;
  onChange: (value: MaterialGraphData | undefined) => void;
  canDisable?: boolean;
  emptyLabel?: string;
  summaryTestId?: string;
  dropzoneTestId?: string;
  removeTestId?: string;
};

const materialTextureKeys = [
  "baseColorTexture",
  "normalTexture",
  "roughnessTexture",
  "metalnessTexture",
  "emissiveTexture",
] as const;

export function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export function defaultMaterialGraph(): MaterialGraphData {
  return getDefault(MaterialGraph) as MaterialGraphData;
}

export function getCatalogLabel(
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

export function describeMaterialGraph(
  material: MaterialGraphData,
  assetManifestStore: AssetManifestStore
): string {
  if (!isRecord(material)) {
    return "material";
  }
  if (material.kind === "material") {
    const uri = typeof material.uri === "string" ? material.uri : "";
    return uri
      ? `Material asset, ${getCatalogLabel(assetManifestStore, uri)}`
      : "Material asset";
  }
  if (material.kind === "standard") {
    const textureCount = countTextureRefs(material);
    return textureCount > 0
      ? `Embedded standard, ${textureCount} texture${textureCount === 1 ? "" : "s"}`
      : "Embedded standard";
  }
  return "Material";
}

function materialAssetFromDragPayload(
  payload: AssetDragPayload
): MaterialGraphData | null {
  const uri = payload.uri ?? payload.path ?? "";
  if (!uri) {
    return null;
  }
  return {
    kind: "material",
    type: "material",
    uri,
  };
}

export function MaterialSlotEditor({
  testId,
  label,
  sourceLabel,
  idLabel,
  value,
  onChange,
  canDisable = true,
  emptyLabel = "original",
  summaryTestId = `${testId}-summary`,
  dropzoneTestId = `${testId}-dropzone`,
  removeTestId = `${testId}-remove`,
}: MaterialSlotEditorProps) {
  const assetManifestStore = useAssetManifestStore();
  const projectFolder = useProjectFolder();
  const { reloadAsset } = useEditor();
  const { openMaterialAsset } = useAssetInspector();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const hasValue = value !== undefined && value !== null;
  const embeddedMaterial = value?.kind === "standard" ? value : undefined;
  const materialAssetUri =
    value?.kind === "material" && typeof value.uri === "string"
      ? value.uri
      : "";
  const materialAssetPath = materialAssetUri
    ? assetManifestStore.resolveCatalogUri(materialAssetUri)
    : "";
  const summary = hasValue && value
    ? describeMaterialGraph(value, assetManifestStore)
    : emptyLabel;
  const canClear = canDisable ? hasValue : value?.kind === "material";
  const dropLabel = hasValue ? "Replace material asset" : "Assign material asset";
  const extractName =
    label.trim().toLowerCase() === "material"
      ? "Material"
      : `${label.trim() || "Material"} Material`;

  function clearSlot(): void {
    onChange(undefined);
  }

  function handleDragOver(e: React.DragEvent): void {
    if (e.dataTransfer.types.includes("application/x-fnayr-asset")) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      setDragOver(true);
    }
  }

  function handleDragLeave(): void {
    setDragOver(false);
  }

  function handleDrop(e: React.DragEvent): void {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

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
      const material = materialAssetFromDragPayload(payload);
      if (!material) {
        setTypeWarning("Missing material URI");
        return;
      }
      setTypeWarning(null);
      onChange(material);
    } catch {
      setTypeWarning("Could not read material asset");
    }
  }

  async function openAssignedMaterial(): Promise<void> {
    if (!materialAssetPath) {
      return;
    }
    await openMaterialAsset(materialAssetPath);
  }

  async function extractEmbeddedMaterial(): Promise<void> {
    if (!embeddedMaterial || extracting) {
      return;
    }
    if (!projectFolder.isOpen) {
      setTypeWarning("Open a project folder first");
      return;
    }

    setExtracting(true);
    try {
      const tree = await projectFolder.listTree();
      const path = uniqueMaterialPath(extractName, tree);
      const asset = materialAssetFromStandardMaterial(embeddedMaterial);
      await projectFolder.writeTextFile(
        path,
        stringifyMaterialAsset(asset),
        "application/json"
      );
      const entry = assetManifestStore.upsertImportedAsset({
        uri: path,
        type: "material",
        label: extractName,
      });
      await assetManifestStore.save();
      const stableUri = assetManifestStore.stableUriForEntry(entry);
      reloadAsset("material", [path, stableUri]);
      setTypeWarning(null);
      onChange({
        kind: "material",
        type: "material",
        uri: stableUri,
      });
      await openMaterialAsset(path);
    } catch (error) {
      console.warn("Failed to extract material asset:", error);
      setTypeWarning("Failed to extract material asset");
    } finally {
      setExtracting(false);
    }
  }

  const labelContent = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-body text-secondary">{label}</span>
      {sourceLabel && (
        <span className="block truncate text-label text-muted">
          {sourceLabel}
        </span>
      )}
    </span>
  );

  return (
    <div
      data-testid={testId}
      className="overflow-hidden rounded border border-subtle bg-surface/40"
    >
      <div className="flex items-center gap-2 px-2 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {labelContent}
        </div>
        <span
          data-testid={summaryTestId}
          className="min-w-0 max-w-32 truncate text-label text-muted"
          title={summary}
        >
          {summary}
        </span>
        {idLabel && (
          <span className="shrink-0 font-mono text-label text-muted">
            {idLabel}
          </span>
        )}
        {materialAssetPath && (
          <button
            type="button"
            data-testid={`${testId}-open`}
            aria-label={`Open ${label} material asset`}
            title="Open material asset"
            onClick={openAssignedMaterial}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-subtle text-muted hover:bg-surface-hover hover:text-primary"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        {embeddedMaterial && (
          <button
            type="button"
            data-testid={`${testId}-extract`}
            aria-label={`Extract ${label} material asset`}
            title="Extract material asset"
            onClick={extractEmbeddedMaterial}
            disabled={extracting}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-subtle text-muted hover:bg-surface-hover hover:text-primary disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        {canClear && (
          <button
            type="button"
            data-testid={removeTestId}
            aria-label={`Clear ${label} material`}
            title={canDisable ? "Remove override" : "Reset material"}
            onClick={clearSlot}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-subtle text-muted hover:bg-surface-hover hover:text-primary"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        data-testid={dropzoneTestId}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`border-t border-subtle px-2 py-1.5 ${
          dragOver ? "ring-1 ring-inset ring-accent/50" : ""
        }`}
      >
        <div className="flex min-h-8 items-center gap-2 rounded border border-dashed border-subtle px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate text-label text-muted">
            {materialAssetUri || dropLabel}
          </span>
          {value?.kind === "standard" && (
            <span className="shrink-0 rounded border border-subtle bg-surface px-1.5 py-0.5 text-[10px] font-medium leading-none text-muted">
              embedded
            </span>
          )}
        </div>
        {typeWarning && (
          <div className="mt-1 text-label text-amber-400">{typeWarning}</div>
        )}
      </div>
    </div>
  );
}
