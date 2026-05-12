import { useEffect, useMemo, useRef, useState } from "react";
import {
  CircleDot,
  ExternalLink,
  ImageIcon,
  Search,
  Trash2,
  X,
} from "lucide-react";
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
import { resolveEditorDropAction } from "../editorDropActions";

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

export type TextureAssetPickerOption = {
  id: string;
  label: string;
  path: string;
  stableUri: string;
  selected: boolean;
};

function makeTextureRef(uri: string, sub = ""): TextureRef {
  return { kind: "asset", type: "texture", uri, sub };
}

function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function normalizePickerQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function getTextureAssetPickerOptions(
  assetManifestStore: AssetManifestStore,
  query = "",
  selectedUri = ""
): TextureAssetPickerOption[] {
  const selectedPath = selectedUri
    ? assetManifestStore.resolveCatalogUri(selectedUri)
    : "";
  const normalizedQuery = normalizePickerQuery(query);

  return assetManifestStore.manifest.assets
    .filter((entry) => entry.type === "texture")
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

export function TextureSlotField({ value, onChange }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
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
  const texturePickerOptions = useMemo(
    () => getTextureAssetPickerOptions(assetManifestStore, pickerQuery, uri),
    [assetManifestStore, pickerQuery, uri]
  );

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

  function droppedAssetType(payload: {
    path?: string;
    uri?: string;
    assetType?: string | null;
  }): string | null {
    return payload.assetType ?? inferAssetType(payload.path ?? payload.uri ?? "");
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
      store.clearDragIntentTarget();
      setDragOver(false);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const target = {
      kind: "texture-slot" as const,
      effect: "assign" as const,
      label: "Assign texture",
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

    if (action.kind === "assign-texture-slot") {
      if (checkTypeWarning(droppedAssetType(action.asset))) {
        return;
      }
      const nextUri = action.asset.uri ?? action.asset.path ?? "";
      if (nextUri) {
        onChange(makeTextureRef(nextUri, action.asset.sub ?? ""));
      } else {
        setTypeWarning("Missing texture URI");
      }
      return;
    }

    if (
      action.kind === "import-external-file" &&
      action.targetKind === "texture-slot"
    ) {
      const file = e.dataTransfer.files?.[0];
      if (file) {
        await handleFile(file);
        return;
      }
    }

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

  const openImporter = () => {
    if (importing) return;
    fileInputRef.current?.click();
  };

  function openAssetPicker(event: React.MouseEvent<HTMLButtonElement>): void {
    event.stopPropagation();
    setPickerQuery("");
    setPickerOpen(true);
  }

  function closeAssetPicker(): void {
    setPickerOpen(false);
    setPickerQuery("");
  }

  function assignTextureAsset(option: TextureAssetPickerOption): void {
    setTypeWarning(null);
    closeAssetPicker();
    onChange(makeTextureRef(option.stableUri));
  }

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
        onClick={openImporter}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openImporter();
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

        <button
          type="button"
          data-testid="asset-ref-picker-button-texture"
          aria-label="Select texture asset"
          title="Select texture asset"
          onClick={openAssetPicker}
          className="text-muted hover:text-primary shrink-0 cursor-pointer"
        >
          <CircleDot size={10} strokeWidth={2} aria-hidden="true" />
        </button>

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

      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-end bg-black/25 px-3 py-10"
          role="dialog"
          aria-modal="true"
          aria-label="Select texture asset"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeAssetPicker();
            }
          }}
        >
          <div
            data-testid="asset-ref-picker-texture"
            className="flex max-h-[calc(100vh-4rem)] w-[320px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded border border-border bg-panel shadow-xl shadow-black/40"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-subtle px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-primary">
                Select texture
              </span>
              <button
                type="button"
                aria-label="Close texture picker"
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
                  data-testid="asset-ref-picker-search-texture"
                  type="search"
                  autoFocus
                  value={pickerQuery}
                  placeholder="Search textures"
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
              data-testid="asset-ref-picker-list-texture"
              className="min-h-0 flex-1 overflow-y-auto py-0.5"
            >
              {texturePickerOptions.length === 0 ? (
                <div
                  data-testid="asset-ref-picker-empty-texture"
                  className="px-3 py-5 text-center text-label text-muted"
                >
                  No texture assets
                </div>
              ) : (
                texturePickerOptions.map((option) => {
                  const optionThumb =
                    projectFolder.isOpen
                      ? thumbnailCache.getThumbnail(option.path)
                      : null;

                  return (
                    <button
                      type="button"
                      key={option.id}
                      data-testid={`asset-ref-picker-option-${testIdPart(option.id)}`}
                      data-selected={option.selected ? "true" : undefined}
                      title={option.label}
                      onClick={() => assignTextureAsset(option)}
                      className={`flex h-7 w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-surface hover:text-primary ${
                        option.selected
                          ? "bg-accent-dim/50 text-primary"
                          : "text-secondary"
                      }`}
                    >
                      {optionThumb ? (
                        <img
                          src={optionThumb}
                          alt=""
                          className="h-4 w-4 shrink-0 rounded border border-subtle bg-surface object-contain"
                          draggable={false}
                        />
                      ) : (
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-subtle bg-surface text-muted">
                          <ImageIcon className="h-3 w-3" aria-hidden="true" />
                        </span>
                      )}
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
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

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
