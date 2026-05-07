import { useState } from "react";
import { X } from "lucide-react";
import {
  MaterialGraph,
  type MaterialGraphData,
} from "@fnayr/three-engine";
import { getDefault } from "../engine/schema";
import { SchemaField } from "./fields/SchemaField";
import type { AssetManifestStore } from "./AssetManifestStore";
import {
  type AssetType,
  inferAssetType,
  isTypeCompatible,
} from "./assetTypeDetection";
import { useAssetManifestStore } from "./useEditor";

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
  checkboxTestId?: string;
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
      ? `material, ${getCatalogLabel(assetManifestStore, uri)}`
      : "material";
  }
  if (material.kind === "standard") {
    const textureCount = countTextureRefs(material);
    return textureCount > 0
      ? `standard, ${textureCount} texture${textureCount === 1 ? "" : "s"}`
      : "standard";
  }
  return "material";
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
  checkboxTestId = `${testId}-enabled`,
}: MaterialSlotEditorProps) {
  const assetManifestStore = useAssetManifestStore();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const hasValue = value !== undefined && value !== null;
  const enabled = canDisable ? hasValue : true;
  const editorValue = hasValue
    ? value
    : enabled
      ? defaultMaterialGraph()
      : undefined;
  const summary = enabled
    ? describeMaterialGraph(
        editorValue ?? defaultMaterialGraph(),
        assetManifestStore
      )
    : emptyLabel;

  function setEnabled(nextEnabled: boolean): void {
    onChange(nextEnabled ? defaultMaterialGraph() : undefined);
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
        {canDisable ? (
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
            <input
              data-testid={checkboxTestId}
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="accent-accent"
            />
            {labelContent}
          </label>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {labelContent}
          </div>
        )}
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
        {canDisable && enabled && (
          <button
            type="button"
            data-testid={removeTestId}
            aria-label={`Remove ${label} material override`}
            title="Remove override"
            onClick={() => onChange(undefined)}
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
        {enabled && editorValue ? (
          <SchemaField
            value={editorValue}
            schema={MaterialGraph}
            onChange={(next) => onChange(next as MaterialGraphData)}
          />
        ) : (
          <div className="h-6 rounded border border-dashed border-subtle" />
        )}
        {typeWarning && (
          <div className="mt-1 text-label text-amber-400">{typeWarning}</div>
        )}
      </div>
    </div>
  );
}
