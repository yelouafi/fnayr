import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  CircleDot,
  ExternalLink,
  FolderOpen,
  Search,
  X,
} from "lucide-react";
import type { ObjectSchema, SchemaLike } from "@fnayr/ecs";
import { SchemaField } from "./SchemaField";
import {
  useAllAssetDiagnostics,
  useAssetManifestStore,
  useEditorStore,
  useProjectFolder,
  useReloadAsset,
  useThumbnailCache,
} from "../EditorReactContext";
import { useAssetInspectionActions } from "../AssetInspectorContext";
import {
  FNAYR_ASSET_MIME,
  type AssetManifestStore,
  type AssetType,
  draggedAssetPayloadFromDataTransfer,
  draggedAssetPayloadType,
  draggedAssetPayloadUri,
  inferAssetType,
  isTypeCompatible,
  isDraggedAssetPayloadCompatible,
} from "@fnayr/editor-assets";
import { upsertImportedFileAsset } from "@fnayr/editor-assets";
import {
  AssetStatusBadge,
  assetDiagnosticErrors,
  assetDiagnosticsTitle,
  canInspectAssetPath,
  getAssetReferenceDisplay,
  getAssetReferenceUris,
  getDiagnosticsForAssetReference,
  getWorstDiagnosticStatus,
} from "../AssetDiagnosticsBadge";
import { resolveEditorDropAction } from "../editorDropActions";

type Props = {
  value: Record<string, unknown>;
  schema: ObjectSchema;
  onChange: (value: Record<string, unknown>) => void;
};

export type AssetPickerOption = {
  id: string;
  label: string;
  path: string;
  stableUri: string;
  sub?: string;
  selected: boolean;
};

export type GltfSubAssetPickerOption = {
  id: string;
  label: string;
  kind: "model" | "node" | "mesh";
  selected: boolean;
};

const acceptByType: Record<string, string> = {
  mesh: ".glb,.gltf",
  texture: "image/*",
  glb: ".glb,.gltf",
  material: ".json",
  videoClip: "video/*",
  audioClip: "audio/*",
};

function isKnownAssetType(value: unknown): value is AssetType {
  return (
    value === "mesh" ||
    value === "texture" ||
    value === "glb" ||
    value === "material" ||
    value === "videoClip" ||
    value === "audioClip"
  );
}

function assetTypeForReference(
  schemaType: string | undefined,
  uri: string
): AssetType | null {
  if (isKnownAssetType(schemaType)) {
    return schemaType;
  }
  return inferAssetType(uri);
}

function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function normalizePickerQuery(value: string): string {
  return value.trim().toLowerCase();
}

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

export function getAssetPickerOptions(
  assetManifestStore: AssetManifestStore,
  assetType: string | undefined,
  query = "",
  selectedUri = "",
  selectedSub = ""
): AssetPickerOption[] {
  if (!assetType) {
    return [];
  }

  const selectedPath = selectedUri
    ? assetManifestStore.resolveCatalogUri(selectedUri)
    : "";
  const normalizedQuery = normalizePickerQuery(query);

  return assetManifestStore.manifest.assets
    .filter((entry) => entry.type === assetType)
    .map((entry) => {
      const stableUri = assetManifestStore.stableUriForEntry(entry);
      return {
        id: entry.id,
        label: entry.label,
        path: entry.uri,
        stableUri,
        ...(entry.sub ? { sub: entry.sub } : {}),
        selected:
          (selectedUri === stableUri ||
            selectedUri === entry.uri ||
            selectedPath === entry.uri) &&
          (entry.sub ?? "") === selectedSub,
      };
    })
    .filter((option) => {
      if (!normalizedQuery) {
        return true;
      }
      return [option.label, option.path, option.id].some((value) =>
        normalizePickerQuery(value).includes(normalizedQuery)
      );
    })
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label) ||
        a.path.localeCompare(b.path) ||
        a.id.localeCompare(b.id)
    );
}

export function getGltfSubAssetPickerOptions(
  assetManifestStore: AssetManifestStore,
  uri: string,
  query = "",
  selectedSub = ""
): GltfSubAssetPickerOption[] {
  const normalizedQuery = normalizePickerQuery(query);
  const entry = catalogEntryForUri(assetManifestStore, uri);
  const gltf = isRecord(entry?.meta?.gltf)
    ? (entry.meta.gltf as Record<string, unknown>)
    : undefined;
  const subAssets = Array.isArray(gltf?.subAssets) ? gltf.subAssets : [];
  const options: GltfSubAssetPickerOption[] = [
    {
      id: "",
      label: "Whole model",
      kind: "model",
      selected: selectedSub === "",
    },
  ];

  for (const subAsset of subAssets) {
    if (!isRecord(subAsset)) {
      continue;
    }
    if (subAsset.kind !== "node" && subAsset.kind !== "mesh") {
      continue;
    }
    if (typeof subAsset.id !== "string" || typeof subAsset.label !== "string") {
      continue;
    }
    options.push({
      id: subAsset.id,
      label: subAsset.label,
      kind: subAsset.kind,
      selected: selectedSub === subAsset.id,
    });
  }

  if (!normalizedQuery) {
    return options;
  }

  return options.filter((option) =>
    [option.label, option.kind, option.id].some((value) =>
      normalizePickerQuery(value).includes(normalizedQuery)
    )
  );
}

export function AssetRefField({ value, schema, onChange }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const manualUriEditRef = useRef(false);
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const allAssetDiagnostics = useAllAssetDiagnostics();
  const reloadAsset = useReloadAsset();
  const store = useEditorStore();
  const { inspectFileAsset } = useAssetInspectionActions();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [subPickerOpen, setSubPickerOpen] = useState(false);
  const [subPickerQuery, setSubPickerQuery] = useState("");

  const assetType = value.type as string | undefined;
  const useAssetPicker = assetType === "glb" || assetType === "mesh";
  const useSubPicker = assetType === "glb";
  const assetNoun =
    assetType === "glb"
      ? "model"
      : assetType === "mesh"
        ? "mesh"
        : assetType ?? "asset";
  const accept = assetType ? acceptByType[assetType] : undefined;
  const uri = (value.uri as string) ?? "";
  const sub = typeof value.sub === "string" ? value.sub : "";
  const assetPath = uri ? assetManifestStore.resolveCatalogUri(uri) : "";
  const inspectorAssetType = assetTypeForReference(assetType, assetPath || uri);
  const canOpenAssignedAsset = canInspectAssetPath(assetPath);
  const assetDiagnostics = useMemo(
    () =>
      getDiagnosticsForAssetReference(
        allAssetDiagnostics,
        assetManifestStore,
        uri,
        sub
      ),
    [allAssetDiagnostics, assetManifestStore, sub, uri]
  );
  const assetStatus = getWorstDiagnosticStatus(assetDiagnostics);
  const diagnosticErrors = assetDiagnosticErrors(assetDiagnostics);
  const previousUriRef = useRef(uri);
  const assetDisplay = uri
    ? getAssetReferenceDisplay(assetManifestStore, uri)
    : null;
  const assetLabel =
    assetDisplay?.label && !assetDisplay.label.startsWith("asset:")
      ? assetDisplay.label
      : uri
        ? `Missing ${assetNoun}`
        : "";
  const assetPickerOptions = useMemo(
    () =>
      useAssetPicker
        ? getAssetPickerOptions(assetManifestStore, assetType, pickerQuery, uri, sub)
        : [],
    [assetManifestStore, assetType, pickerQuery, sub, uri, useAssetPicker]
  );
  const subPickerOptions = useMemo(
    () =>
      useSubPicker
        ? getGltfSubAssetPickerOptions(
            assetManifestStore,
            uri,
            subPickerQuery,
            sub
          )
        : [],
    [assetManifestStore, sub, subPickerQuery, uri, useSubPicker]
  );
  const selectedSubOption = useMemo(
    () =>
      useSubPicker
        ? getGltfSubAssetPickerOptions(assetManifestStore, uri, "", sub).find(
            (option) => option.selected
          )
        : undefined,
    [assetManifestStore, sub, uri, useSubPicker]
  );
  const subLabel = uri
    ? selectedSubOption?.label ?? "Missing part"
    : "Choose a model first";
  const assetTitle = assetDisplay
    ? [assetLabel, assetDisplay.path]
        .filter(
          (entry, index, entries) => entry && entries.indexOf(entry) === index
        )
        .join("\n")
    : undefined;

  function reloadAssetReference(nextUri: string): void {
    const type = assetTypeForReference(assetType, nextUri);
    if (!type) {
      return;
    }
    reloadAsset(type, getAssetReferenceUris(assetManifestStore, nextUri));
  }

  useEffect(() => {
    const previousUri = previousUriRef.current;
    previousUriRef.current = uri;
    if (!uri || uri === previousUri || manualUriEditRef.current) {
      return;
    }
    reloadAssetReference(uri);
  }, [assetManifestStore, assetType, reloadAsset, uri]);

  function checkTypeWarningForType(inferred: AssetType | string | null): boolean {
    if (!assetType) return false;
    if (!isTypeCompatible(assetType, inferred)) {
      setTypeWarning(`Expected ${assetType}, got ${inferred}`);
      return true;
    }
    setTypeWarning(null);
    return false;
  }

  function isFileDropCompatible(file: File | undefined): boolean {
    if (!assetType) {
      return true;
    }
    return file ? isTypeCompatible(assetType, inferAssetType(file.name)) : true;
  }

  function isDataTransferCompatible(dataTransfer: DataTransfer): boolean {
    const payload = draggedAssetPayloadFromDataTransfer(dataTransfer);
    if (payload) {
      return assetType
        ? isDraggedAssetPayloadCompatible(assetType, payload)
        : true;
    }
    if (dataTransfer.types.includes("Files")) {
      return isFileDropCompatible(dataTransfer.files?.[0]);
    }
    return false;
  }

  function checkTypeWarning(filename: string): boolean {
    return checkTypeWarningForType(inferAssetType(filename));
  }

  function droppedAssetType(payload: {
    path?: string;
    uri?: string;
    type?: string | null;
    assetType?: string | null;
  }): AssetType | string | null {
    return (
      payload.type ??
      payload.assetType ??
      inferAssetType(payload.path ?? payload.uri ?? "")
    );
  }

  function isDroppedAssetCompatible(payload: {
    path?: string;
    uri?: string;
    sub?: string;
    type?: string | null;
    assetType?: string | null;
  }): boolean {
    return assetType
      ? isDraggedAssetPayloadCompatible(assetType, {
          path: payload.path,
          uri: payload.uri,
          sub: payload.sub,
          type: payload.type ?? payload.assetType,
        })
      : !checkTypeWarningForType(droppedAssetType(payload));
  }

  function droppedAssetRef(payload: {
    path?: string;
    uri?: string;
    sub?: string;
  }): {
    uri: string;
    sub: string;
  } {
    let uri = draggedAssetPayloadUri(payload);
    const payloadSub = payload.sub ?? "";

    if (assetType === "mesh" && payload.path && payloadSub.startsWith("mesh/")) {
      const meshEntry = assetManifestStore.getEntryByUri(
        `${payload.path}#${payloadSub}`
      );
      if (meshEntry?.type === "mesh") {
        uri = assetManifestStore.stableUriForEntry(meshEntry);
      }
    }

    return {
      uri,
      sub: payloadSub,
    };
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

    if (checkTypeWarning(file.name)) {
      return;
    }

    try {
      const uri = await importFileToCatalog(file);
      manualUriEditRef.current = false;
      onChange({ ...value, uri });
    } catch (err) {
      console.warn("Failed to import file:", err);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!isDataTransferCompatible(e.dataTransfer)) {
      store.clearDragIntentTarget();
      setDragOver(false);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const target = {
      kind: "asset-ref" as const,
      effect: "assign" as const,
      label: `Assign ${assetNoun}`,
      valid: true,
    };
    if (e.dataTransfer.types.includes("Files")) {
      store.beginDragIntent({
        kind: "external-file",
        source: "os",
        label: target.label,
        effect: "copy",
        target,
      });
    } else {
      store.setDragIntentTarget(target);
    }
    setDragOver(true);
  };

  const handleDragLeave = () => {
    if (store.getDragIntent()?.kind === "external-file") {
      store.clearDragIntent();
    } else {
      store.clearDragIntentTarget();
    }
    setDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const action = resolveEditorDropAction(store.getDragIntent());
    store.clearDragIntent();
    setDragOver(false);

    if (action.kind === "assign-asset-ref") {
      if (!isDroppedAssetCompatible(action.asset)) {
        if (assetType) {
          setTypeWarning(
            `Expected ${assetType}, got ${droppedAssetType(action.asset)}`
          );
        }
        return;
      }
      setTypeWarning(null);
      const { uri, sub } = droppedAssetRef(action.asset);
      if (!uri) {
        setTypeWarning("Missing asset URI");
        return;
      }
      manualUriEditRef.current = false;
      onChange({
        ...value,
        uri,
        sub,
      });
      return;
    }

    if (
      action.kind === "import-external-file" &&
      action.targetKind === "asset-ref"
    ) {
      const file = e.dataTransfer.files?.[0];
      if (file) {
        if (checkTypeWarning(file.name)) {
          return;
        }

        try {
          const uri = await importFileToCatalog(file);
          manualUriEditRef.current = false;
          onChange({ ...value, uri });
        } catch (err) {
          console.warn("Failed to import dropped file:", err);
        }
        return;
      }
    }

    // Internal asset browser drop
    if (e.dataTransfer.types.includes(FNAYR_ASSET_MIME)) {
      const payload = draggedAssetPayloadFromDataTransfer(e.dataTransfer);
      if (payload) {
        if (
          assetType
            ? !isDraggedAssetPayloadCompatible(assetType, payload)
            : checkTypeWarningForType(draggedAssetPayloadType(payload))
        ) {
          if (assetType) {
            setTypeWarning(
              `Expected ${assetType}, got ${draggedAssetPayloadType(payload)}`
            );
          }
          return;
        }
        setTypeWarning(null);
        const { uri, sub } = droppedAssetRef(payload);
        if (!uri) {
          setTypeWarning("Missing asset URI");
          return;
        }
        manualUriEditRef.current = false;
        onChange({
          ...value,
          uri,
          sub,
        });
        return;
      }
      setTypeWarning("Could not read asset");
      return;
    }

    // External file drop from OS
    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (checkTypeWarning(file.name)) {
        return;
      }

      try {
        const uri = await importFileToCatalog(file);
        manualUriEditRef.current = false;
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
    manualUriEditRef.current = false;
    setImporting(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
      const blob = await res.blob();
      const filename = url.split("/").pop()?.split("?")[0] || "asset";
      const file = new File([blob], filename, { type: blob.type });
      if (checkTypeWarning(filename)) {
        return;
      }
      const uri = await importFileToCatalog(file);
      onChange({ ...value, uri });
    } catch (err) {
      console.warn("Failed to import external URL:", err);
    } finally {
      setImporting(false);
    }
  };

  function commitUri(nextUri: string): void {
    manualUriEditRef.current = false;
    if (isExternalUrl(nextUri)) {
      void importExternalUrl(nextUri);
      return;
    }
    reloadAssetReference(nextUri);
  }

  function openImporter(): void {
    if (importing) {
      return;
    }
    fileInputRef.current?.click();
  }

  function openAssetPicker(event: React.MouseEvent<HTMLButtonElement>): void {
    event.stopPropagation();
    setPickerQuery("");
    setPickerOpen(true);
  }

  function closeAssetPicker(): void {
    setPickerOpen(false);
    setPickerQuery("");
  }

  function assignAsset(option: AssetPickerOption): void {
    manualUriEditRef.current = false;
    setTypeWarning(null);
    closeAssetPicker();
    onChange({
      ...value,
      uri: option.stableUri,
      sub: option.sub ?? "",
    });
  }

  function openSubPicker(event: React.MouseEvent<HTMLButtonElement>): void {
    event.stopPropagation();
    if (!uri) {
      return;
    }
    setSubPickerQuery("");
    setSubPickerOpen(true);
  }

  function closeSubPicker(): void {
    setSubPickerOpen(false);
    setSubPickerQuery("");
  }

  function assignSubAsset(option: GltfSubAssetPickerOption): void {
    closeSubPicker();
    onChange({
      ...value,
      sub: option.id,
    });
  }

  async function openAssignedAsset(): Promise<void> {
    if (!canOpenAssignedAsset) {
      return;
    }
    await inspectFileAsset(assetPath, inspectorAssetType);
  }

  const thumbnailUri = assetManifestStore.resolveCatalogUri(uri);
  const thumb =
    thumbnailUri && projectFolder.isOpen
      ? thumbnailCache.getThumbnail(thumbnailUri)
      : null;
  const remainingFields = Object.entries(schema.properties).filter(
    ([key, propSchema]) =>
      key !== "uri" &&
      (!useAssetPicker || key !== "sub") &&
      propSchema.type !== "literal" &&
      !propSchema.meta?.hidden
  );

  if (useAssetPicker) {
    return (
      <div className="flex flex-col gap-2">
        <div>
          <div
            data-testid={`asset-ref-dropzone-${assetType}`}
            data-uri={uri}
            role="button"
            tabIndex={0}
            onClick={openImporter}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openImporter();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`group flex items-center gap-2 rounded px-1.5 py-1 text-body transition-colors ${
              dragOver
                ? "bg-accent/10 ring-1 ring-accent/50"
                : uri
                  ? "hover:bg-surface/60"
                  : "border border-dashed border-subtle hover:border-border"
            }`}
          >
            {thumb ? (
              <img
                src={thumb}
                alt=""
                className="h-6 w-6 shrink-0 rounded border border-subtle bg-surface object-contain"
                draggable={false}
              />
            ) : (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-subtle bg-surface">
                <Box
                  className={`h-3.5 w-3.5 ${uri ? "text-muted" : "text-muted/60"}`}
                  aria-hidden="true"
                />
              </span>
            )}

            <span
              className={`min-w-0 flex-1 truncate ${
                uri ? "text-secondary group-hover:text-primary" : "text-muted"
              }`}
              title={assetTitle}
            >
              {uri
                ? assetLabel
                : importing
                  ? "Importing..."
                  : `Drop ${assetNoun} or import`}
            </span>

            {assetStatus && (
              <AssetStatusBadge
                status={assetStatus}
                testId={`asset-ref-status-${assetType}`}
                title={assetDiagnosticsTitle(assetDiagnostics)}
                className="shrink-0"
              />
            )}

            <button
              type="button"
              data-testid={`asset-ref-picker-button-${assetType}`}
              aria-label={`Select ${assetNoun} asset`}
              title={`Select ${assetNoun} asset`}
              onClick={openAssetPicker}
              className="shrink-0 cursor-pointer text-muted hover:text-primary"
            >
              <CircleDot size={10} strokeWidth={2} aria-hidden="true" />
            </button>

            {canOpenAssignedAsset && (
              <button
                type="button"
                aria-label="Open assigned asset"
                title="Open assigned asset"
                onClick={(event) => {
                  event.stopPropagation();
                  void openAssignedAsset();
                }}
                className="shrink-0 cursor-pointer text-muted opacity-0 hover:text-primary focus:opacity-100 group-hover:opacity-100"
              >
                <ExternalLink size={10} strokeWidth={2} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              aria-label={`Import ${assetNoun} asset`}
              title={`Import ${assetNoun} asset`}
              onClick={(event) => {
                event.stopPropagation();
                openImporter();
              }}
              className="shrink-0 cursor-pointer text-muted opacity-0 hover:text-primary focus:opacity-100 group-hover:opacity-100"
            >
              <FolderOpen size={10} strokeWidth={2} aria-hidden="true" />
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
            <div className="mt-1 text-label text-accent">Importing...</div>
          )}
          {typeWarning && (
            <div className="mt-1 text-label text-amber-400">{typeWarning}</div>
          )}
          {diagnosticErrors.map((error) => (
            <div key={error} className="mt-1 text-label text-danger">
              {error}
            </div>
          ))}
        </div>

        {useSubPicker && (
          <button
            type="button"
            data-testid={`asset-ref-sub-picker-button-${assetType}`}
            disabled={!uri}
            aria-label={`Select ${assetNoun} part`}
            title={uri ? `Select ${assetNoun} part` : "Choose a model first"}
            onClick={openSubPicker}
            className={`flex h-7 items-center gap-2 rounded px-1.5 text-left text-body transition-colors ${
              uri
                ? "cursor-pointer text-secondary hover:bg-surface/60 hover:text-primary"
                : "cursor-not-allowed text-muted/70"
            }`}
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-subtle bg-surface">
              <Box className="h-3 w-3 text-muted" aria-hidden="true" />
            </span>
            <span className="shrink-0 text-label font-medium text-muted">
              part
            </span>
            <span
              data-testid={`asset-ref-sub-label-${assetType}`}
              className="min-w-0 flex-1 truncate"
              title={subLabel}
            >
              {subLabel}
            </span>
            <CircleDot className="h-3 w-3 shrink-0 text-muted" aria-hidden="true" />
          </button>
        )}

        {pickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-end bg-black/25 px-3 py-10"
            role="dialog"
            aria-modal="true"
            aria-label={`Select ${assetNoun} asset`}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closeAssetPicker();
              }
            }}
          >
            <div
              data-testid={`asset-ref-picker-${assetType}`}
              className="flex max-h-[calc(100vh-4rem)] w-[320px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded border border-border bg-panel shadow-xl shadow-black/40"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center gap-2 border-b border-subtle px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-body font-medium text-primary">
                  Select {assetNoun}
                </span>
                <button
                  type="button"
                  aria-label={`Close ${assetNoun} picker`}
                  title="Close"
                  onClick={closeAssetPicker}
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
                    data-testid={`asset-ref-picker-search-${assetType}`}
                    type="search"
                    autoFocus
                    value={pickerQuery}
                    placeholder={`Search ${assetNoun}s`}
                    onChange={(event) => setPickerQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        closeAssetPicker();
                      }
                    }}
                    className="min-w-0 flex-1 bg-transparent py-1 text-body text-primary outline-none placeholder:text-muted"
                  />
                </div>
              </div>
              <div
                data-testid={`asset-ref-picker-list-${assetType}`}
                className="min-h-0 flex-1 overflow-y-auto py-0.5"
              >
                {assetPickerOptions.length === 0 ? (
                  <div
                    data-testid={`asset-ref-picker-empty-${assetType}`}
                    className="px-3 py-5 text-center text-label text-muted"
                  >
                    No {assetNoun} assets
                  </div>
                ) : (
                  assetPickerOptions.map((option) => (
                    <button
                      type="button"
                      key={option.id}
                      data-testid={`asset-ref-picker-option-${testIdPart(option.id)}`}
                      data-selected={option.selected ? "true" : undefined}
                      title={option.label}
                      onClick={() => assignAsset(option)}
                      className={`flex h-7 w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-surface hover:text-primary ${
                        option.selected
                          ? "bg-accent-dim/50 text-primary"
                          : "text-secondary"
                      }`}
                    >
                      <Box
                        className="h-3.5 w-3.5 shrink-0 text-muted"
                        aria-hidden="true"
                      />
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

        {useSubPicker && subPickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-end bg-black/25 px-3 py-10"
            role="dialog"
            aria-modal="true"
            aria-label={`Select ${assetNoun} part`}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closeSubPicker();
              }
            }}
          >
            <div
              data-testid={`asset-ref-sub-picker-${assetType}`}
              className="flex max-h-[calc(100vh-4rem)] w-[320px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded border border-border bg-panel shadow-xl shadow-black/40"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center gap-2 border-b border-subtle px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-body font-medium text-primary">
                  Select {assetNoun} part
                </span>
                <button
                  type="button"
                  aria-label={`Close ${assetNoun} part picker`}
                  title="Close"
                  onClick={closeSubPicker}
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
                    data-testid={`asset-ref-sub-picker-search-${assetType}`}
                    type="search"
                    autoFocus
                    value={subPickerQuery}
                    placeholder="Search parts"
                    onChange={(event) => setSubPickerQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        closeSubPicker();
                      }
                    }}
                    className="min-w-0 flex-1 bg-transparent py-1 text-body text-primary outline-none placeholder:text-muted"
                  />
                </div>
              </div>
              <div
                data-testid={`asset-ref-sub-picker-list-${assetType}`}
                className="min-h-0 flex-1 overflow-y-auto py-0.5"
              >
                {subPickerOptions.length === 0 ? (
                  <div
                    data-testid={`asset-ref-sub-picker-empty-${assetType}`}
                    className="px-3 py-5 text-center text-label text-muted"
                  >
                    No model parts
                  </div>
                ) : (
                  subPickerOptions.map((option) => (
                    <button
                      type="button"
                      key={option.id || "whole-model"}
                      data-testid={`asset-ref-sub-picker-option-${
                        option.id ? testIdPart(option.id) : "whole-model"
                      }`}
                      data-selected={option.selected ? "true" : undefined}
                      title={option.label}
                      onClick={() => assignSubAsset(option)}
                      className={`flex h-7 w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-surface hover:text-primary ${
                        option.selected
                          ? "bg-accent-dim/50 text-primary"
                          : "text-secondary"
                      }`}
                    >
                      <Box
                        className="h-3.5 w-3.5 shrink-0 text-muted"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate text-body">
                        {option.label}
                      </span>
                      <span className="shrink-0 rounded border border-subtle px-1 py-0.5 text-[10px] uppercase leading-none text-muted">
                        {option.kind === "model" ? "all" : option.kind}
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

        {remainingFields.map(([key, propSchema]) => (
          <div key={key}>
            <div className="mb-0.5 text-label font-medium text-muted">{key}</div>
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

  return (
    <div className="flex flex-col gap-2">
      {/* URI field with browse button */}
      <div>
        <div className="text-muted text-label mb-0.5 font-medium flex items-center gap-2">
          <span>uri</span>
          {thumb && (
            <img
              src={thumb}
              alt=""
              className="w-8 h-8 object-contain rounded border border-subtle"
            />
          )}
          {assetStatus && (
            <AssetStatusBadge
              status={assetStatus}
              testId={`asset-ref-status-${assetType ?? "unknown"}`}
              title={assetDiagnosticsTitle(assetDiagnostics)}
            />
          )}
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
              manualUriEditRef.current = true;
              setTypeWarning(null);
              onChange({ ...value, uri: e.target.value });
            }}
            onBlur={() => commitUri(uri)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitUri(uri);
            }}
            className="bg-input border border-subtle rounded px-1.5 py-1 w-full text-primary outline-none focus:border-focus hover:border-border min-w-0 text-body"
          />
          {canOpenAssignedAsset && (
            <button
              type="button"
              aria-label="Open assigned asset"
              title="Open assigned asset"
              onClick={openAssignedAsset}
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded border border-subtle bg-surface text-muted hover:bg-surface-hover hover:text-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Browse asset"
            title="Browse asset"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded border border-subtle bg-surface text-muted hover:bg-surface-hover hover:text-primary"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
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
        {diagnosticErrors.map((error) => (
          <div key={error} className="text-danger text-label mt-1">
            {error}
          </div>
        ))}
      </div>

      {/* Remaining fields (skip literal types and hidden fields, same as ObjectField) */}
      {remainingFields.map(([key, propSchema]) => (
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
