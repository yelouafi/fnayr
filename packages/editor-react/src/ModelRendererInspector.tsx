import {
  ModelRenderer,
  type MaterialGraphData,
  type ModelRendererData,
} from "@fnayr/three-engine";
import type { ObjectSchema } from "@fnayr/ecs";
import type { AssetDiagnostic } from "@fnayr/editor-assets";
import {
  AssetStatusBadge,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import { SchemaField } from "./fields/SchemaField";
import {
  MaterialSlotEditor,
  testIdPart,
} from "./MaterialSlotEditor";
import type { GltfSubAsset } from "@fnayr/editor-assets";
import { useAssetManifestStore } from "./EditorReactContext";

type Props = {
  value: ModelRendererData;
  diagnostics: AssetDiagnostic[];
  onChange: (value: ModelRendererData) => void;
};

type GltfMeta = {
  subAssets?: unknown[];
};

type GltfSubAssetRecord = {
  kind?: unknown;
};

type ModelRendererSummary = {
  label: string;
  uri: string;
  resolvedUri: string;
  source: string;
  sub: string;
  subLabel: string;
  meshCount: number;
  materialCount: number;
  overrideCount: number;
  overrideTargetCount: number;
};

export type ModelMaterialSlot = {
  id: string;
  label: string;
  sourceLabel: string;
};

const assetSchema = ModelRenderer.properties.asset as ObjectSchema;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function catalogEntryForUri(
  assetManifestStore: AssetManifestStore,
  uri: string
) {
  if (!uri) {
    return undefined;
  }

  if (uri.startsWith("asset:")) {
    return assetManifestStore.getEntry(uri.slice("asset:".length));
  }

  return (
    assetManifestStore.getEntryByUri(assetManifestStore.resolveCatalogUri(uri)) ??
    assetManifestStore.getEntryByUri(uri)
  );
}

function gltfSubAssets(assetManifestStore: AssetManifestStore, uri: string) {
  const entry = catalogEntryForUri(assetManifestStore, uri);
  const gltf = isRecord(entry?.meta?.gltf)
    ? (entry.meta.gltf as GltfMeta)
    : undefined;
  return Array.isArray(gltf?.subAssets) ? gltf.subAssets : [];
}

function isGltfSubAsset(value: unknown): value is GltfSubAsset {
  return (
    isRecord(value) &&
    typeof value.kind === "string" &&
    typeof value.id === "string" &&
    typeof value.label === "string" &&
    typeof value.index === "number"
  );
}

function typedGltfSubAssets(
  assetManifestStore: AssetManifestStore,
  uri: string
): GltfSubAsset[] {
  return gltfSubAssets(assetManifestStore, uri).filter(isGltfSubAsset);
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

export function getModelMaterialOverrides(
  value: ModelRendererData
): Record<string, MaterialGraphData> {
  const options = isRecord(value.asset.options) ? value.asset.options : {};
  const overrides = isRecord(options.materialOverrides)
    ? options.materialOverrides
    : {};
  return overrides as Record<string, MaterialGraphData>;
}

export function getModelMaterialSlots(
  value: ModelRendererData,
  assetManifestStore: AssetManifestStore
): ModelMaterialSlot[] {
  const uri = value.asset.uri ?? "";
  const subAssets = typedGltfSubAssets(assetManifestStore, uri);
  const materials = subAssets.filter((subAsset) => subAsset.kind === "material");
  return subAssets
    .filter((subAsset) => subAsset.kind === "mesh")
    .map((mesh) => ({
      id: mesh.id,
      label: mesh.label,
      sourceLabel: gltfMaterialLabelsForMesh(mesh, materials),
    }));
}

export function nextModelRendererWithMaterialOverride(
  value: ModelRendererData,
  target: string,
  material: MaterialGraphData | undefined
): ModelRendererData {
  const assetRecord = value.asset as unknown as Record<string, unknown>;
  const options = isRecord(assetRecord.options) ? { ...assetRecord.options } : {};
  const overrides = { ...getModelMaterialOverrides(value) };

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
    const { options: _options, ...rest } = assetRecord;
    return {
      ...value,
      asset: rest as unknown as ModelRendererData["asset"],
    };
  }

  return {
    ...value,
    asset: {
      ...value.asset,
      options: options as ModelRendererData["asset"]["options"],
    },
  };
}

export function getModelRendererSummary(
  value: ModelRendererData,
  assetManifestStore: AssetManifestStore
): ModelRendererSummary {
  const uri = value.asset.uri ?? "";
  const entry = catalogEntryForUri(assetManifestStore, uri);
  const resolvedUri = uri ? assetManifestStore.resolveCatalogUri(uri) : "";
  const sub = value.asset.sub ?? "";
  const subAssets = gltfSubAssets(assetManifestStore, uri);
  const selectedSubAsset = sub
    ? subAssets.find(
        (subAsset): subAsset is GltfSubAsset =>
          isGltfSubAsset(subAsset) &&
          (subAsset.kind === "node" || subAsset.kind === "mesh") &&
          subAsset.id === sub
      )
    : undefined;
  const meshCount = subAssets.filter(
    (subAsset): subAsset is GltfSubAssetRecord =>
      isRecord(subAsset) && subAsset.kind === "mesh"
  ).length;
  const materialCount = subAssets.filter(
    (subAsset): subAsset is GltfSubAssetRecord =>
      isRecord(subAsset) && subAsset.kind === "material"
  ).length;
  const materialOverrides = getModelMaterialOverrides(value);

  return {
    label: entry?.label ?? entry?.id ?? (uri || "No model"),
    uri,
    resolvedUri,
    source:
      entry?.uri ??
      (resolvedUri && !resolvedUri.startsWith("asset:") ? resolvedUri : ""),
    sub,
    subLabel: sub ? selectedSubAsset?.label ?? "Missing part" : "Whole model",
    meshCount,
    materialCount,
    overrideCount: Object.keys(materialOverrides).length,
    overrideTargetCount: meshCount,
  };
}

function SummaryCell({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId: string;
}) {
  return (
    <div className="min-w-0">
      <div className="text-muted text-label font-medium">{label}</div>
      <div
        data-testid={testId}
        className="truncate text-body text-secondary"
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

export function ModelRendererInspector({
  value,
  diagnostics,
  onChange,
}: Props) {
  const assetManifestStore = useAssetManifestStore();
  const summary = getModelRendererSummary(value, assetManifestStore);
  const materialSlots = getModelMaterialSlots(value, assetManifestStore);
  const materialOverrides = getModelMaterialOverrides(value);
  const activeMaterialOverrideCount = materialSlots.filter(
    (slot) => materialOverrides[slot.id] !== undefined
  ).length;
  const status = getWorstDiagnosticStatus(diagnostics);

  function setShadowFlag(
    key: "castShadow" | "receiveShadow",
    nextValue: boolean
  ) {
    onChange({
      ...value,
      [key]: nextValue,
    });
  }

  return (
    <div data-testid="model-renderer-inspector" className="flex flex-col gap-2">
      <div
        data-testid="model-renderer-summary"
        className="rounded border border-subtle bg-surface/40 px-2 py-2"
      >
        <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-muted text-label font-medium">asset</div>
            <div
              data-testid="model-renderer-asset-label"
              className="truncate text-body font-medium text-primary"
              title={summary.label}
            >
              {summary.label}
            </div>
          </div>
          {status ? (
            <AssetStatusBadge
              testId="model-renderer-status"
              status={status}
              title={`${diagnostics.length} runtime asset${
                diagnostics.length === 1 ? "" : "s"
              }`}
            />
          ) : (
            <span
              data-testid="model-renderer-status"
              className="rounded border border-subtle bg-surface px-1.5 py-0.5 text-[10px] font-medium leading-none text-muted"
            >
              {summary.uri ? "Untracked" : "None"}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <SummaryCell
            label="source"
            value={summary.source || "-"}
            testId="model-renderer-source"
          />
          <SummaryCell
            label="part"
            value={summary.subLabel}
            testId="model-renderer-sub"
          />
          <SummaryCell
            label="meshes"
            value={String(summary.meshCount)}
            testId="model-renderer-mesh-count"
          />
          <SummaryCell
            label="materials"
            value={String(summary.materialCount)}
            testId="model-renderer-material-count"
          />
          <SummaryCell
            label="overrides"
            value={`${summary.overrideCount}/${summary.overrideTargetCount}`}
            testId="model-renderer-override-count"
          />
        </div>
      </div>

      <div data-schema-field="asset">
        <div className="text-muted text-label mb-0.5 font-medium">asset</div>
        <SchemaField
          value={value.asset}
          schema={assetSchema}
          onChange={(asset) =>
            onChange({
              ...value,
              asset: asset as ModelRendererData["asset"],
            })
          }
        />
      </div>

      {materialSlots.length > 0 && (
        <div
          data-testid="model-material-overrides"
          className="flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-muted text-label font-medium">
              mesh material overrides
            </div>
            <span
              data-testid="model-material-override-count"
              className="rounded border border-subtle bg-surface px-1.5 py-0.5 text-label tabular-nums text-muted"
            >
              {activeMaterialOverrideCount}/{materialSlots.length}
            </span>
          </div>
          {materialSlots.map((slot) => {
            const safeId = testIdPart(slot.id);
            return (
              <MaterialSlotEditor
                key={slot.id}
                testId={`model-material-override-${safeId}`}
                label={slot.label}
                sourceLabel={slot.sourceLabel}
                value={materialOverrides[slot.id]}
                onChange={(material) =>
                  onChange(
                    nextModelRendererWithMaterialOverride(
                      value,
                      slot.id,
                      material
                    )
                  )
                }
                emptyLabel="Original material"
                summaryTestId={`model-material-override-summary-${safeId}`}
                dropzoneTestId={`model-material-override-dropzone-${safeId}`}
                removeTestId={`model-material-override-remove-${safeId}`}
              />
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex items-center gap-2 rounded border border-subtle bg-surface/40 px-2 py-1.5 text-body text-secondary cursor-pointer">
          <input
            data-testid="model-renderer-cast-shadow"
            type="checkbox"
            checked={value.castShadow ?? false}
            onChange={(event) =>
              setShadowFlag("castShadow", event.target.checked)
            }
          />
          <span>cast shadow</span>
        </label>
        <label className="flex items-center gap-2 rounded border border-subtle bg-surface/40 px-2 py-1.5 text-body text-secondary cursor-pointer">
          <input
            data-testid="model-renderer-receive-shadow"
            type="checkbox"
            checked={value.receiveShadow ?? false}
            onChange={(event) =>
              setShadowFlag("receiveShadow", event.target.checked)
            }
          />
          <span>receive shadow</span>
        </label>
      </div>
    </div>
  );
}
