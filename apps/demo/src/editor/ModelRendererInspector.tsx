import {
  ModelRenderer,
  type ModelRendererData,
} from "@fnayr/three-engine";
import type { ObjectSchema } from "../engine/schema";
import type { AssetDiagnostic } from "./AssetDiagnosticsStore";
import {
  AssetStatusBadge,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import type { AssetManifestStore } from "./AssetManifestStore";
import { SchemaField } from "./fields/SchemaField";
import { useAssetManifestStore } from "./useEditor";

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
  sub: string;
  meshCount: number;
  materialCount: number;
  overrideCount: number;
  overrideTargetCount: number;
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

export function getModelRendererSummary(
  value: ModelRendererData,
  assetManifestStore: AssetManifestStore
): ModelRendererSummary {
  const uri = value.asset.uri ?? "";
  const entry = catalogEntryForUri(assetManifestStore, uri);
  const subAssets = gltfSubAssets(assetManifestStore, uri);
  const meshCount = subAssets.filter(
    (subAsset): subAsset is GltfSubAssetRecord =>
      isRecord(subAsset) && subAsset.kind === "mesh"
  ).length;
  const materialCount = subAssets.filter(
    (subAsset): subAsset is GltfSubAssetRecord =>
      isRecord(subAsset) && subAsset.kind === "material"
  ).length;
  const materialOverrides = value.asset.options?.materialOverrides ?? {};

  return {
    label: entry?.label ?? entry?.id ?? (uri || "No model"),
    uri,
    resolvedUri: uri ? assetManifestStore.resolveCatalogUri(uri) : "",
    sub: value.asset.sub ?? "",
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
            label="uri"
            value={summary.uri || "-"}
            testId="model-renderer-uri"
          />
          <SummaryCell
            label="resolved"
            value={summary.resolvedUri || "-"}
            testId="model-renderer-resolved-uri"
          />
          <SummaryCell
            label="sub"
            value={summary.sub || "-"}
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
