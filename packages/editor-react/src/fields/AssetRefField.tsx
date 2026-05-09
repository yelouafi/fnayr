import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FolderOpen } from "lucide-react";
import type { ObjectSchema, SchemaLike } from "@fnayr/ecs";
import { SchemaField } from "./SchemaField";
import {
  useAllAssetDiagnostics,
  useAssetManifestStore,
  useProjectFolder,
  useReloadAsset,
  useThumbnailCache,
} from "../EditorReactContext";
import { useAssetInspector } from "../AssetInspectorContext";
import {
  FNAYR_ASSET_MIME,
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
  getAssetReferenceUris,
  getDiagnosticsForAssetReference,
  getWorstDiagnosticStatus,
} from "../AssetDiagnosticsBadge";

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

function isKnownAssetType(value: unknown): value is AssetType {
  return (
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

export function AssetRefField({ value, schema, onChange }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const manualUriEditRef = useRef(false);
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const allAssetDiagnostics = useAllAssetDiagnostics();
  const reloadAsset = useReloadAsset();
  const { inspectFileAsset } = useAssetInspector();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const assetType = value.type as string | undefined;
  const accept = assetType ? acceptByType[assetType] : undefined;
  const uri = (value.uri as string) ?? "";
  const sub = typeof value.sub === "string" ? value.sub : undefined;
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
      setDragOver(false);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDragOver(true);
  };

  const handleDragLeave = () => setDragOver(false);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);

    // Internal asset browser drop
    if (e.dataTransfer.types.includes(FNAYR_ASSET_MIME)) {
      const payload = draggedAssetPayloadFromDataTransfer(e.dataTransfer);
      if (payload) {
        if (checkTypeWarningForType(draggedAssetPayloadType(payload))) {
          return;
        }
        const uri = draggedAssetPayloadUri(payload);
        if (!uri) {
          setTypeWarning("Missing asset URI");
          return;
        }
        manualUriEditRef.current = false;
        onChange({
          ...value,
          uri,
          sub: payload.sub ?? "",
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

  return (
    <div className="flex flex-col gap-2">
      {/* URI field with browse button */}
      <div>
        <div className="text-muted text-label mb-0.5 font-medium flex items-center gap-2">
          <span>uri</span>
          {thumb && <img src={thumb} alt="" className="w-8 h-8 object-contain rounded border border-subtle" />}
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
