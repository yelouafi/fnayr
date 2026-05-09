import { useRef, useState } from "react";
import type { ObjectSchema, SchemaLike } from "@fnayr/ecs";
import { SchemaField } from "./SchemaField";
import {
  useAssetManifestStore,
  useProjectFolder,
  useThumbnailCache,
} from "../EditorReactContext";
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

  const uri = (value.uri as string) ?? "";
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
