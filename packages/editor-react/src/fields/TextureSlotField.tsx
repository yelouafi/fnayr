import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, ImageIcon, Trash2 } from "lucide-react";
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

export type TextureRef = {
  kind: "asset";
  type: "texture";
  uri: string;
  sub?: string;
  options?: Record<string, unknown>;
};

type Props = {
  value: TextureRef | undefined;
  onChange: (value: TextureRef | undefined) => void;
};

function makeTextureRef(uri: string, sub = ""): TextureRef {
  return { kind: "asset", type: "texture", uri, sub };
}

export function TextureSlotField({ value, onChange }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const allAssetDiagnostics = useAllAssetDiagnostics();
  const reloadAsset = useReloadAsset();
  const { inspectFileAsset } = useAssetInspector();
  const [dragOver, setDragOver] = useState(false);
  const [typeWarning, setTypeWarning] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const uri = value?.uri ?? "";
  const sub = value?.sub;
  const filled = uri.length > 0;
  const thumbnailUri = filled ? assetManifestStore.resolveCatalogUri(uri) : "";
  const canOpenAssignedTexture = canInspectAssetPath(thumbnailUri);
  const thumb =
    filled && projectFolder.isOpen
      ? thumbnailCache.getThumbnail(thumbnailUri)
      : null;
  const textureDiagnostics = useMemo(
    () =>
      getDiagnosticsForAssetReference(
        allAssetDiagnostics,
        assetManifestStore,
        uri,
        sub
      ),
    [allAssetDiagnostics, assetManifestStore, sub, uri]
  );
  const textureStatus = getWorstDiagnosticStatus(textureDiagnostics);
  const diagnosticErrors = assetDiagnosticErrors(textureDiagnostics);
  const previousUriRef = useRef(uri);

  const catalogEntry = filled
    ? uri.startsWith("asset:")
      ? assetManifestStore.getEntry(uri.slice("asset:".length))
      : assetManifestStore.getEntryByUri(thumbnailUri) ??
        assetManifestStore.getEntryByUri(uri)
    : null;
  const label = catalogEntry?.label ?? catalogEntry?.id ?? uri;

  function reloadTextureReference(nextUri: string): void {
    reloadAsset("texture", getAssetReferenceUris(assetManifestStore, nextUri));
  }

  useEffect(() => {
    const previousUri = previousUriRef.current;
    previousUriRef.current = uri;
    if (!uri || uri === previousUri) {
      return;
    }
    reloadTextureReference(uri);
  }, [assetManifestStore, reloadAsset, uri]);

  function checkTypeWarning(inferred: string | null): boolean {
    if (!isTypeCompatible("texture", inferred)) {
      setTypeWarning(`Expected texture, got ${inferred}`);
      return true;
    }
    setTypeWarning(null);
    return false;
  }

  function isFileDropCompatible(file: File | undefined): boolean {
    return file ? isTypeCompatible("texture", inferAssetType(file.name)) : true;
  }

  function isDataTransferCompatible(dataTransfer: DataTransfer): boolean {
    const payload = draggedAssetPayloadFromDataTransfer(dataTransfer);
    if (payload) {
      return isDraggedAssetPayloadCompatible("texture", payload);
    }
    if (dataTransfer.types.includes("Files")) {
      return isFileDropCompatible(dataTransfer.files?.[0]);
    }
    return false;
  }

  async function importFileToCatalog(file: File): Promise<string> {
    const relativePath = await projectFolder.importFile(file);
    const entry = await upsertImportedFileAsset(
      assetManifestStore,
      relativePath,
      file,
      "texture"
    );
    if (!entry) {
      return relativePath;
    }
    await assetManifestStore.save();
    return assetManifestStore.stableUriForEntry(entry);
  }

  async function handleFile(file: File) {
    if (checkTypeWarning(inferAssetType(file.name))) return;
    setImporting(true);
    try {
      const next = await importFileToCatalog(file);
      onChange(makeTextureRef(next));
    } catch (err) {
      console.warn("Failed to import texture file:", err);
    } finally {
      setImporting(false);
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await handleFile(file);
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

    if (e.dataTransfer.types.includes(FNAYR_ASSET_MIME)) {
      const payload = draggedAssetPayloadFromDataTransfer(e.dataTransfer);
      if (payload) {
        if (checkTypeWarning(draggedAssetPayloadType(payload))) return;
        const nextUri = draggedAssetPayloadUri(payload);
        if (nextUri) {
          onChange(makeTextureRef(nextUri, payload.sub ?? ""));
        } else {
          setTypeWarning("Missing texture URI");
        }
        return;
      }
      setTypeWarning("Could not read texture asset");
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file) await handleFile(file);
  };

  const openPicker = () => {
    if (importing) return;
    fileInputRef.current?.click();
  };

  async function openAssignedTexture(
    event: React.MouseEvent<HTMLButtonElement>
  ): Promise<void> {
    event.stopPropagation();
    if (!canOpenAssignedTexture) {
      return;
    }
    await inspectFileAsset(thumbnailUri, "texture");
  }

  return (
    <div className="flex flex-col gap-1">
      <div
        data-testid="asset-ref-dropzone-texture"
        data-uri={filled ? uri : ""}
        role="button"
        tabIndex={0}
        onClick={openPicker}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openPicker();
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`group flex items-center gap-2 rounded px-1.5 py-1 cursor-pointer text-body transition-colors ${
          dragOver
            ? "bg-accent/10 ring-1 ring-accent/50"
            : filled
            ? "hover:bg-surface/60"
            : "border border-dashed border-subtle hover:border-border"
        }`}
      >
        {thumb ? (
          <img
            src={thumb}
            alt=""
            className="w-6 h-6 object-contain shrink-0 rounded bg-surface border border-subtle"
            draggable={false}
          />
        ) : (
          <span className="w-6 h-6 shrink-0 rounded bg-surface border border-subtle flex items-center justify-center">
            <ImageIcon
              className={`h-3.5 w-3.5 ${filled ? "text-muted" : "text-muted/60"}`}
              aria-hidden="true"
            />
          </span>
        )}

        <span
          className={`truncate flex-1 ${filled ? "text-secondary group-hover:text-primary" : "text-muted"}`}
          title={filled ? label : undefined}
        >
          {filled ? label : importing ? "Importing…" : "Drop texture or click"}
        </span>

        {textureStatus && (
          <AssetStatusBadge
            status={textureStatus}
            testId="asset-ref-status-texture"
            title={assetDiagnosticsTitle(textureDiagnostics)}
            className="shrink-0"
          />
        )}

        {filled && canOpenAssignedTexture && (
          <button
            type="button"
            aria-label="Open texture asset"
            title="Open texture asset"
            onClick={openAssignedTexture}
            className="text-muted hover:text-primary opacity-0 group-hover:opacity-100 focus:opacity-100 shrink-0 cursor-pointer"
          >
            <ExternalLink size={10} strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        {filled && (
          <button
            type="button"
            aria-label="Clear texture"
            title="Clear texture"
            onClick={(e) => {
              e.stopPropagation();
              setTypeWarning(null);
              onChange(undefined);
            }}
            className="text-muted hover:text-danger opacity-0 group-hover:opacity-100 focus:opacity-100 shrink-0 cursor-pointer"
          >
            <Trash2 size={10} strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {typeWarning && (
        <div className="text-amber-400 text-label">{typeWarning}</div>
      )}
      {diagnosticErrors.map((error) => (
        <div key={error} className="text-danger text-label">
          {error}
        </div>
      ))}
    </div>
  );
}
