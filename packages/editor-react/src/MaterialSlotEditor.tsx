import { useEffect, useMemo, useRef, useState } from "react";
import { CircleDot, ExternalLink, FilePlus2, Search, X } from "lucide-react";
import {
  MaterialGraph,
  type MaterialGraphData,
} from "@fnayr/three-engine";
import { getDefault } from "@fnayr/ecs";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import {
  FNAYR_ASSET_MIME,
  draggedAssetPayloadFromDataTransfer,
  draggedAssetPayloadType,
  draggedAssetPayloadUri,
  isDraggedAssetPayloadCompatible,
} from "@fnayr/editor-assets";
import { createMaterialAssetFile } from "@fnayr/editor-assets";
import { useAssetInspectionActions } from "./AssetInspectorContext";
import {
  useAllAssetDiagnostics,
  useAssetManifestStore,
  useEditorStore,
  useProjectFolder,
  useReloadAsset,
} from "./EditorReactContext";
import {
  AssetStatusBadge,
  assetDiagnosticErrors,
  assetDiagnosticsTitle,
  canInspectAssetPath,
  getAssetReferenceDisplay,
  getAssetReferenceUris,
  getDiagnosticsForAssetReference,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import { resolveEditorDropAction } from "./editorDropActions";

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

export type MaterialAssetPickerOption = {
  id: string;
  label: string;
  path: string;
  stableUri: string;
  selected: boolean;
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
  const display = getAssetReferenceDisplay(assetManifestStore, uri);
  return display.label.startsWith("asset:")
    ? "Missing material"
    : display.label;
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
  payload: { path?: string; uri?: string }
): MaterialGraphData | null {
  const uri = draggedAssetPayloadUri(payload);
  if (!uri) {
    return null;
  }
  return {
    kind: "material",
    type: "material",
    uri,
  };
}

function normalizePickerQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function getMaterialAssetPickerOptions(
  assetManifestStore: AssetManifestStore,
  query = "",
  selectedUri = ""
): MaterialAssetPickerOption[] {
  const selectedPath = selectedUri
    ? assetManifestStore.resolveCatalogUri(selectedUri)
    : "";
  const normalizedQuery = normalizePickerQuery(query);

  return assetManifestStore.manifest.assets
    .filter((entry) => entry.type === "material")
    .map((entry) => {
      const stableUri = assetManifestStore.stableUriForEntry(entry);
      return {
        id: entry.id,
        label: entry.label,
        path: entry.uri,
        stableUri,
        selected:
          selectedUri === stableUri ||
          selectedUri === entry.uri ||
          selectedPath === entry.uri,
      };
    })
    .filter((option) => {
      if (!normalizedQuery) {
        return true;
      }
      return [option.label, option.path, option.stableUri, option.id].some(
        (value) => normalizePickerQuery(value).includes(normalizedQuery)
      );
    })
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label) ||
        a.path.localeCompare(b.path) ||
        a.id.localeCompare(b.id)
    );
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
  const allAssetDiagnostics = useAllAssetDiagnostics();
  const reloadAsset = useReloadAsset();
  const store = useEditorStore();
  const { openMaterialAsset } = useAssetInspectionActions();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const hasValue = value !== undefined && value !== null;
  const embeddedMaterial = value?.kind === "standard" ? value : undefined;
  const materialAssetUri =
    value?.kind === "material" && typeof value.uri === "string"
      ? value.uri
      : "";
  const previousMaterialAssetUriRef = useRef(materialAssetUri);
  const materialAssetPath = materialAssetUri
    ? assetManifestStore.resolveCatalogUri(materialAssetUri)
    : "";
  const canOpenAssignedMaterial = canInspectAssetPath(materialAssetPath);
  const materialDiagnostics = useMemo(
    () =>
      getDiagnosticsForAssetReference(
        allAssetDiagnostics,
        assetManifestStore,
        materialAssetUri
      ),
    [allAssetDiagnostics, assetManifestStore, materialAssetUri]
  );
  const materialStatus = getWorstDiagnosticStatus(materialDiagnostics);
  const diagnosticErrors = assetDiagnosticErrors(materialDiagnostics);
  const dropLabel = hasValue ? "Replace material asset" : "Assign material asset";
  const materialAssetDisplay = materialAssetUri
    ? getAssetReferenceDisplay(assetManifestStore, materialAssetUri)
    : null;
  const materialAssetLabel = materialAssetDisplay?.label.startsWith("asset:")
    ? "Missing material"
    : materialAssetDisplay?.label;
  const materialAssetTitle = materialAssetDisplay?.label.startsWith("asset:")
    ? "Missing material"
    : (materialAssetDisplay?.title ?? dropLabel);
  const summary = hasValue && value
    ? describeMaterialGraph(value, assetManifestStore)
    : emptyLabel;
  const materialPickerOptions = useMemo(
    () =>
      getMaterialAssetPickerOptions(
        assetManifestStore,
        pickerQuery,
        materialAssetUri
      ),
    [assetManifestStore, materialAssetUri, pickerQuery]
  );
  const canClear = canDisable ? hasValue : value?.kind === "material";
  const extractName =
    label.trim().toLowerCase() === "material"
      ? "Material"
      : `${label.trim() || "Material"} Material`;

  function reloadMaterialReference(nextUri: string): void {
    reloadAsset(
      "material",
      getAssetReferenceUris(assetManifestStore, nextUri)
    );
  }

  useEffect(() => {
    const previousUri = previousMaterialAssetUriRef.current;
    previousMaterialAssetUriRef.current = materialAssetUri;
    if (!materialAssetUri || materialAssetUri === previousUri) {
      return;
    }
    reloadMaterialReference(materialAssetUri);
  }, [assetManifestStore, materialAssetUri, reloadAsset]);

  function clearSlot(): void {
    onChange(undefined);
  }

  function openPicker(): void {
    setPickerQuery("");
    setPickerOpen(true);
  }

  function closePicker(): void {
    setPickerOpen(false);
    setPickerQuery("");
  }

  function assignMaterialAsset(option: MaterialAssetPickerOption): void {
    setTypeWarning(null);
    closePicker();
    onChange({
      kind: "material",
      type: "material",
      uri: option.stableUri,
    });
  }

  function isDataTransferCompatible(dataTransfer: DataTransfer): boolean {
    const payload = draggedAssetPayloadFromDataTransfer(dataTransfer);
    return payload
      ? isDraggedAssetPayloadCompatible("material", payload)
      : false;
  }

  function handleDragOver(e: React.DragEvent): void {
    if (!isDataTransferCompatible(e.dataTransfer)) {
      store.clearDragIntentTarget();
      setDragOver(false);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    store.setDragIntentTarget({
      kind: "material-slot",
      effect: "assign",
      label: dropLabel,
      valid: true,
    });
    setDragOver(true);
  }

  function handleDragLeave(): void {
    store.clearDragIntentTarget();
    setDragOver(false);
  }

  function handleDrop(e: React.DragEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const action = resolveEditorDropAction(store.getDragIntent());
    store.clearDragIntent();
    setDragOver(false);

    if (action.kind === "assign-material-slot") {
      const inferred =
        action.asset.assetType ??
        draggedAssetPayloadType({
          path: action.asset.path,
          uri: action.asset.uri,
        });
      if (
        !isDraggedAssetPayloadCompatible("material", {
          path: action.asset.path,
          uri: action.asset.uri,
          sub: action.asset.sub,
          type: action.asset.assetType,
        })
      ) {
        setTypeWarning(`Expected material, got ${inferred}`);
        return;
      }
      const material = materialAssetFromDragPayload(action.asset);
      if (!material) {
        setTypeWarning("Missing material URI");
        return;
      }
      setTypeWarning(null);
      onChange(material);
      return;
    }

    if (!e.dataTransfer.types.includes(FNAYR_ASSET_MIME)) {
      return;
    }

    const payload = draggedAssetPayloadFromDataTransfer(e.dataTransfer);
    if (!payload) {
      setTypeWarning("Could not read material asset");
      return;
    }
    const inferred = draggedAssetPayloadType(payload);
    if (!isDraggedAssetPayloadCompatible("material", payload)) {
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
  }

  async function openAssignedMaterial(): Promise<void> {
    if (!canOpenAssignedMaterial) {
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
      const { path, stableUri } = await createMaterialAssetFile(
        projectFolder,
        assetManifestStore,
        {
          name: extractName,
          material: embeddedMaterial,
        }
      );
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
        {materialStatus && (
          <AssetStatusBadge
            status={materialStatus}
            testId={`${testId}-status`}
            title={assetDiagnosticsTitle(materialDiagnostics)}
            className="shrink-0"
          />
        )}
        {idLabel && (
          <span className="shrink-0 font-mono text-label text-muted">
            {idLabel}
          </span>
        )}
        <button
          type="button"
          data-testid={`${testId}-picker-button`}
          aria-label={`Select ${label} material asset`}
          title="Select material asset"
          onClick={openPicker}
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-subtle text-muted hover:bg-surface-hover hover:text-primary"
        >
          <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        {canOpenAssignedMaterial && (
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
          <span
            className="min-w-0 flex-1 truncate text-label text-muted"
            title={materialAssetTitle}
          >
            {materialAssetLabel ?? dropLabel}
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
        {diagnosticErrors.map((error) => (
          <div key={error} className="mt-1 text-label text-danger">
            {error}
          </div>
        ))}
      </div>
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-end bg-black/25 px-3 py-10"
          role="dialog"
          aria-modal="true"
          aria-label={`Select ${label} material asset`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closePicker();
            }
          }}
        >
          <div
            data-testid={`${testId}-picker`}
            className="flex max-h-[calc(100vh-4rem)] w-[320px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded border border-border bg-panel shadow-xl shadow-black/40"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-subtle px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-primary">
                Select material
              </span>
              <button
                type="button"
                aria-label="Close material picker"
                title="Close"
                onClick={closePicker}
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-surface hover:text-primary"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="border-b border-subtle px-2 py-1.5">
              <div className="flex items-center gap-2 rounded border border-subtle bg-input px-2">
                <Search
                  className="h-3.5 w-3.5 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <input
                  data-testid={`${testId}-picker-search`}
                  type="search"
                  autoFocus
                  value={pickerQuery}
                  placeholder="Search materials"
                  onChange={(event) => setPickerQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      closePicker();
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent py-1 text-body text-primary outline-none placeholder:text-muted"
                />
              </div>
            </div>
            <div
              data-testid={`${testId}-picker-list`}
              className="min-h-0 flex-1 overflow-y-auto py-0.5"
            >
              {materialPickerOptions.length === 0 ? (
                <div
                  data-testid={`${testId}-picker-empty`}
                  className="px-3 py-5 text-center text-label text-muted"
                >
                  No material assets
                </div>
              ) : (
                materialPickerOptions.map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    data-testid={`${testId}-picker-option-${testIdPart(option.id)}`}
                    data-selected={option.selected ? "true" : undefined}
                    title={option.label}
                    onClick={() => assignMaterialAsset(option)}
                    className={`flex h-7 w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-surface hover:text-primary ${
                      option.selected
                        ? "bg-accent-dim/50 text-primary"
                        : "text-secondary"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate text-body">
                      {option.label}
                    </span>
                    {option.selected && (
                      <CircleDot
                        className="h-3.5 w-3.5 shrink-0 text-accent"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
