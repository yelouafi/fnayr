import {
  Box,
  Brush,
  Copy,
  FileIcon,
  Film,
  FolderOpen,
  Image,
  Music,
  Palette,
  Save,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  StandardMaterial,
  type MaterialGraphData,
  type MeshRendererData,
  type StandardMaterialData,
} from "@fnayr/three-engine";
import {
  useAssetInspectionActions,
  useMaterialAssetForm,
  useSelectedAsset,
  type SelectedAsset,
} from "./AssetInspectorContext";
import {
  useAllAssetDiagnostics,
  useEditorCommandStack,
  useEntities,
  useEditorStore,
  useEditorWorld,
  useAssetManifestStore,
  useProjectFolder,
  useSelectedEntity,
  useThumbnailCache,
} from "./EditorReactContext";
import {
  createSetComponentCommand,
  findAssetUsages,
  type AssetUsage,
} from "@fnayr/editor-core";
import {
  AssetStatusBadge,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import { SchemaField } from "./fields/SchemaField";
import type { AssetDiagnostic, GltfSubAssetKind } from "@fnayr/editor-assets";

type EditorAssetUsage = AssetUsage;

type TexturePreviewState =
  | { status: "idle"; src: null; width: null; height: null }
  | { status: "loading"; src: null; width: null; height: null }
  | { status: "ready"; src: string; width: number; height: number }
  | { status: "error"; src: null; width: null; height: null };

const initialTexturePreview: TexturePreviewState = {
  status: "idle",
  src: null,
  width: null,
  height: null,
};

const materialTextureKeys = [
  "baseColorTexture",
  "normalTexture",
  "roughnessTexture",
  "metalnessTexture",
  "emissiveTexture",
] as const;

type GltfInspectorSummary = {
  indexed: boolean;
  sceneCount: number;
  nodeCount: number;
  meshCount: number;
  materialCount: number;
  animationCount: number;
};

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function testIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function assetIcon(type: string | null, size = 18) {
  const props = { size, strokeWidth: 1.75 };
  switch (type) {
    case "texture":
      return <Image {...props} />;
    case "glb":
      return <Box {...props} />;
    case "videoClip":
      return <Film {...props} />;
    case "audioClip":
      return <Music {...props} />;
    case "material":
      return <Palette {...props} />;
    default:
      return <FileIcon {...props} />;
  }
}

function assetTypeLabel(type: string | null): string {
  switch (type) {
    case "glb":
      return "model";
    case "videoClip":
      return "video";
    case "audioClip":
      return "audio";
    case "texture":
    case "material":
      return type;
    default:
      return "file";
  }
}

function channelToCss(value: number | undefined): number {
  return Math.round(Math.max(0, Math.min(1, value ?? 0)) * 255);
}

function colorToCss(color: StandardMaterialData["color"]): string {
  const [r, g, b, a = 1] = color;
  return `rgba(${channelToCss(r)}, ${channelToCss(g)}, ${channelToCss(b)}, ${Math.max(0, Math.min(1, a))})`;
}

function percent(value: number | undefined): string {
  return `${Math.round(Math.max(0, Math.min(1, value ?? 0)) * 100)}%`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function countFromGltfMeta(
  gltf: Record<string, unknown>,
  kind: GltfSubAssetKind
): number {
  const counts = isRecord(gltf.counts) ? gltf.counts : {};
  const fromCounts = counts[kind];
  if (typeof fromCounts === "number" && Number.isFinite(fromCounts)) {
    return fromCounts;
  }

  const subAssets = Array.isArray(gltf.subAssets) ? gltf.subAssets : [];
  return subAssets.filter(
    (subAsset) => isRecord(subAsset) && subAsset.kind === kind
  ).length;
}

export function getGltfInspectorSummary(
  gltfMeta: unknown
): GltfInspectorSummary {
  if (!isRecord(gltfMeta)) {
    return {
      indexed: false,
      sceneCount: 0,
      nodeCount: 0,
      meshCount: 0,
      materialCount: 0,
      animationCount: 0,
    };
  }

  return {
    indexed: true,
    sceneCount: countFromGltfMeta(gltfMeta, "scene"),
    nodeCount: countFromGltfMeta(gltfMeta, "node"),
    meshCount: countFromGltfMeta(gltfMeta, "mesh"),
    materialCount: countFromGltfMeta(gltfMeta, "material"),
    animationCount: countFromGltfMeta(gltfMeta, "animation"),
  };
}

function countMaterialTextures(material: StandardMaterialData): number {
  return materialTextureKeys.reduce(
    (count, key) => count + (material[key] ? 1 : 0),
    0
  );
}

export function materialAssetRefForSelection(
  selectedAsset: SelectedAsset | null
): MaterialGraphData | null {
  if (selectedAsset?.kind !== "file" || selectedAsset.assetType !== "material") {
    return null;
  }

  return {
    kind: "material",
    type: "material",
    uri: selectedAsset.stableUri || selectedAsset.path,
  };
}

async function readImageSize(src: string): Promise<{
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    };
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = src;
  });
}

async function writeClipboard(value: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return true;
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  return copied;
}

function InfoRow({
  label,
  value,
  action,
  testId,
}: {
  label: string;
  value: ReactNode;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="border-b border-subtle px-3 py-2">
      <div className="text-muted text-label mb-0.5 font-medium">{label}</div>
      <div className="flex items-center gap-2 text-secondary text-body break-words">
        <div className="min-w-0 flex-1 break-words">{value}</div>
        {action}
      </div>
    </div>
  );
}

function CopyButton({
  value,
  title,
  testId,
}: {
  value: string;
  title: string;
  testId: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timeout = window.setTimeout(() => setCopied(false), 1200);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  return (
    <button
      type="button"
      data-testid={testId}
      onClick={async () => {
        const didCopy = await writeClipboard(value).catch(() => false);
        setCopied(didCopy);
      }}
      title={copied ? "Copied" : title}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted hover:text-accent hover:bg-surface cursor-pointer"
    >
      <Copy size={12} strokeWidth={1.75} />
    </button>
  );
}

export function usageQueryForAsset(
  selectedAsset: SelectedAsset | null
): { uris: string[]; sub?: string } | null {
  if (!selectedAsset || selectedAsset.kind === "folder") {
    return null;
  }

  if (selectedAsset.kind === "subasset") {
    return {
      uris: Array.from(
        new Set([selectedAsset.parentPath, selectedAsset.stableUri])
      ),
      sub: selectedAsset.subId,
    };
  }

  return {
    uris: Array.from(new Set([selectedAsset.path, selectedAsset.stableUri])),
  };
}

export function diagnosticsForUsage(
  diagnostics: readonly AssetDiagnostic[],
  usage: EditorAssetUsage
): AssetDiagnostic[] {
  return diagnostics.filter((diagnostic) => {
    if (
      diagnostic.entity !== usage.entity ||
      diagnostic.componentType !== usage.componentType
    ) {
      return false;
    }

    const sameUri =
      diagnostic.uri === usage.uri || diagnostic.resolvedUri === usage.uri;
    const sameSub = (diagnostic.sub ?? "") === (usage.sub ?? "");
    return sameUri && sameSub;
  });
}

function AssetUsagePanel({
  usages,
  diagnostics,
  onOpenUsage,
}: {
  usages: EditorAssetUsage[];
  diagnostics: readonly AssetDiagnostic[];
  onOpenUsage: (usage: EditorAssetUsage) => void;
}) {
  return (
    <div data-testid="asset-usages" className="border-b border-subtle px-3 py-2">
      <div className="text-muted text-label mb-1 font-medium">Used by</div>
      {usages.length === 0 ? (
        <div className="text-label text-muted">No scene references</div>
      ) : (
        <div className="flex flex-col gap-1">
          {usages.map((usage) => {
            const usageDiagnostics = diagnosticsForUsage(diagnostics, usage);
            const status = getWorstDiagnosticStatus(usageDiagnostics);
            return (
              <button
                key={`${usage.entity}:${usage.componentType}:${usage.pathKey}:${usage.uri}:${usage.sub ?? ""}`}
                type="button"
                data-testid={`asset-usage-${usage.entity}-${testIdPart(
                  usage.componentType
                )}-${testIdPart(usage.pathKey)}`}
                onClick={() => onOpenUsage(usage)}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded px-2 py-1 text-left text-secondary hover:bg-surface hover:text-primary cursor-pointer"
                title={`${usage.entityName} / ${usage.componentType} / ${usage.pathKey}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-body font-medium">
                    {usage.entityName}
                  </span>
                  <span className="block truncate text-label text-muted">
                    {usage.componentType} / {usage.pathKey}
                  </span>
                </span>
                {status && (
                  <AssetStatusBadge
                    status={status}
                    title={`${usageDiagnostics.length} runtime reference${usageDiagnostics.length === 1 ? "" : "s"}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TexturePreview({
  fallbackSrc,
  state,
}: {
  fallbackSrc: string | null;
  state: TexturePreviewState;
}) {
  const src = state.src ?? fallbackSrc;
  const dimensions =
    state.status === "ready"
      ? `${state.width} x ${state.height}`
      : state.status === "loading"
        ? "Loading..."
        : state.status === "error"
          ? "Unavailable"
          : "Unknown";

  return (
    <>
      <div
        data-testid="asset-texture-preview"
        className="border-b border-subtle bg-surface/30 px-3 py-3"
      >
        <div className="flex h-28 items-center justify-center rounded border border-subtle bg-surface/60 overflow-hidden">
          {src ? (
            <img
              src={src}
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          ) : (
            <Image size={28} strokeWidth={1.5} className="text-muted" />
          )}
        </div>
      </div>
      <InfoRow
        label="dimensions"
        value={dimensions}
        testId="asset-texture-dimensions"
      />
    </>
  );
}

function ModelStat({
  label,
  value,
  testId,
}: {
  label: string;
  value: string | number;
  testId: string;
}) {
  return (
    <div className="rounded border border-subtle bg-surface/40 px-2 py-1.5">
      <div
        data-testid={testId}
        className="text-body font-medium tabular-nums text-primary"
      >
        {value}
      </div>
      <div className="text-label text-muted">{label}</div>
    </div>
  );
}

function ModelAssetDetails({
  path,
  summary,
}: {
  path: string;
  summary: GltfInspectorSummary;
}) {
  return (
    <>
      <div
        data-testid="asset-model-summary"
        className="border-b border-subtle px-3 py-2"
      >
        <div className="mb-1.5 text-label font-medium text-muted">Model</div>
        {summary.indexed ? (
          <div className="grid grid-cols-2 gap-1.5">
            <ModelStat
              label="meshes"
              value={summary.meshCount}
              testId="asset-model-mesh-count"
            />
            <ModelStat
              label="materials"
              value={summary.materialCount}
              testId="asset-model-material-count"
            />
            <ModelStat
              label="animations"
              value={summary.animationCount}
              testId="asset-model-animation-count"
            />
            <ModelStat
              label="nodes"
              value={summary.nodeCount}
              testId="asset-model-node-count"
            />
          </div>
        ) : (
          <div className="text-label text-muted">Not indexed yet</div>
        )}
      </div>
      <InfoRow label="source file" value={path} testId="asset-source-file" />
    </>
  );
}

function subAssetKindLabel(kind: GltfSubAssetKind): string {
  switch (kind) {
    case "scene":
      return "Scene";
    case "node":
      return "Node";
    case "mesh":
      return "Mesh";
    case "material":
      return "Material";
    case "animation":
      return "Animation";
    case "camera":
      return "Camera";
    case "skin":
      return "Skin";
    case "texture":
      return "Texture";
    case "image":
      return "Image";
  }
}

function friendlySubAssetDetail(
  kind: GltfSubAssetKind,
  detail: string
): string {
  if (kind === "node" && detail.startsWith("mesh ")) {
    return "Uses mesh";
  }
  if (kind === "material") {
    return "Material slot";
  }
  if (kind === "mesh" && detail === "1 primitives") {
    return "1 primitive";
  }
  return detail;
}

function GltfSubAssetDetails({
  selectedAsset,
}: {
  selectedAsset: Extract<SelectedAsset, { kind: "subasset" }>;
}) {
  return (
    <>
      <InfoRow
        label="model"
        value={selectedAsset.parentName}
        testId="asset-subasset-parent"
      />
      <InfoRow
        label="type"
        value={subAssetKindLabel(selectedAsset.subKind)}
        testId="asset-subasset-kind"
      />
      <InfoRow
        label="detail"
        value={friendlySubAssetDetail(
          selectedAsset.subKind,
          selectedAsset.detail
        )}
        testId="asset-subasset-detail"
      />
    </>
  );
}

function MaterialMetric({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-label">
        <span className="text-muted">{label}</span>
        <span className="font-mono text-muted">{percent(value)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded bg-input">
        <div
          className="h-full rounded bg-accent"
          style={{ width: percent(value) }}
        />
      </div>
    </div>
  );
}

function StandardMaterialPreview({
  material,
}: {
  material: StandardMaterialData;
}) {
  const swatchColor = colorToCss(material.color);
  const textureCount = countMaterialTextures(material);

  return (
    <div
      data-testid="material-asset-preview"
      className="border-b border-subtle bg-surface/30 px-3 py-3"
    >
      <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3">
        <div
          data-testid="material-asset-preview-swatch"
          className="h-[72px] w-[72px] rounded border border-subtle shadow-inner"
          style={{
            background:
              `linear-gradient(135deg, ${swatchColor} 0%, ${swatchColor} 58%, rgba(255,255,255,0.16) 100%)`,
          }}
        />
        <div className="min-w-0 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <MaterialMetric label="roughness" value={material.roughness} />
            <MaterialMetric label="metalness" value={material.metalness} />
          </div>
          <div className="flex items-center justify-between gap-2 rounded border border-subtle bg-surface/50 px-2 py-1.5 text-label">
            <span className="text-muted">textures</span>
            <span
              data-testid="material-asset-preview-texture-count"
              className="font-mono text-secondary"
            >
              {textureCount}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AssetInspector() {
  const world = useEditorWorld();
  const store = useEditorStore();
  const commandStack = useEditorCommandStack();
  const selectedEntity = useSelectedEntity();
  const entityVersion = useEntities();
  const assetDiagnostics = useAllAssetDiagnostics();
  const {
    materialDraft,
    materialIssues,
    materialDirty,
    materialSaving,
    updateMaterialDraft,
    saveMaterialAsset,
  } = useMaterialAssetForm();
  const { closeAssetInspector } = useAssetInspectionActions();
  const selectedAsset = useSelectedAsset();
  const projectFolder = useProjectFolder();
  const thumbnailCache = useThumbnailCache();
  const assetManifestStore = useAssetManifestStore();
  const materialAssetRef = materialAssetRefForSelection(selectedAsset);
  const selectedMeshRenderer =
    selectedEntity !== null &&
    world.isAlive(selectedEntity) &&
    world.hasComponent(selectedEntity, "MeshRenderer")
      ? (world.getComponent(selectedEntity, "MeshRenderer") as MeshRendererData)
      : null;
  const selectedEntityMeta =
    selectedEntity !== null && world.isAlive(selectedEntity)
      ? (world.getComponent(selectedEntity, "Meta") as
          | { name?: string }
          | undefined)
      : undefined;
  const selectedEntityName =
    selectedEntity !== null && world.isAlive(selectedEntity)
      ? (selectedEntityMeta?.name ?? `Entity #${selectedEntity}`)
      : null;
  const canApplyMaterialToSelectedMesh =
    materialAssetRef !== null &&
    selectedEntity !== null &&
    selectedMeshRenderer !== null;
  const usageQuery = useMemo(
    () => usageQueryForAsset(selectedAsset),
    [selectedAsset]
  );
  const usages = useMemo(
    () => (usageQuery ? findAssetUsages(world, usageQuery) : []),
    [entityVersion, usageQuery, world]
  );
  const handleOpenUsage = (usage: EditorAssetUsage) => {
    store.inspectEntityComponent(usage.entity, usage.componentType);
  };
  const texturePath =
    selectedAsset?.kind === "file" && selectedAsset.assetType === "texture"
      ? selectedAsset.path
      : null;
  const [texturePreview, setTexturePreview] =
    useState<TexturePreviewState>(initialTexturePreview);

  function applyMaterialToSelectedMesh(): void {
    if (
      selectedEntity === null ||
      selectedMeshRenderer === null ||
      materialAssetRef === null
    ) {
      return;
    }

    commandStack.execute(
      createSetComponentCommand(
        world,
        selectedEntity,
        "MeshRenderer",
        {
          ...selectedMeshRenderer,
          material: materialAssetRef,
        },
        `Apply ${fileName(selectedAsset?.path ?? "material")} material`
      )
    );
  }

  useEffect(() => {
    if (!texturePath || !projectFolder.isOpen) {
      setTexturePreview(initialTexturePreview);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    const path = texturePath;

    setTexturePreview({
      status: "loading",
      src: null,
      width: null,
      height: null,
    });

    async function loadTexturePreview() {
      try {
        const file = await projectFolder.getFile(path);
        if (cancelled) {
          return;
        }

        objectUrl = URL.createObjectURL(file);
        const size = await readImageSize(objectUrl);
        if (cancelled) {
          return;
        }

        setTexturePreview({
          status: "ready",
          src: objectUrl,
          width: size.width,
          height: size.height,
        });
      } catch {
        if (!cancelled) {
          if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
          }
          setTexturePreview({
            status: "error",
            src: null,
            width: null,
            height: null,
          });
        }
      }
    }

    loadTexturePreview();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [projectFolder, texturePath]);

  if (!selectedAsset) {
    return null;
  }

  const catalogEntry =
    selectedAsset.kind === "file"
      ? assetManifestStore.getEntryByUri(selectedAsset.path)
      : null;
  const gltfSummary = getGltfInspectorSummary(catalogEntry?.meta?.gltf);
  const thumbnail =
    selectedAsset.kind === "file" &&
    (selectedAsset.assetType === "texture" || selectedAsset.assetType === "glb") &&
    projectFolder.isOpen
      ? thumbnailCache.getThumbnail(selectedAsset.path)
      : null;

  if (selectedAsset.kind !== "file" || selectedAsset.assetType !== "material") {
    return (
      <div data-testid="asset-inspector" className="h-full min-h-0 flex flex-col">
        <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2 shrink-0">
          <span>Inspector</span>
          <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">
            {selectedAsset.kind}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="border-b border-subtle bg-surface/50 px-3 py-3">
            <div className="flex items-center gap-3">
              {thumbnail ? (
                <img
                  src={thumbnail}
                  alt=""
                  className="h-12 w-12 object-contain rounded bg-surface border border-subtle shrink-0"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded bg-surface border border-subtle text-muted shrink-0">
                  {selectedAsset.kind === "folder" ? (
                    <FolderOpen size={20} strokeWidth={1.75} />
                  ) : selectedAsset.kind === "subasset" ? (
                    <Box size={20} strokeWidth={1.75} />
                  ) : (
                    assetIcon(selectedAsset.assetType, 20)
                  )}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-primary text-body font-medium">
                  {selectedAsset.name}
                </div>
                <div className="text-muted text-label">
                  {selectedAsset.kind === "folder"
                    ? "folder"
                    : selectedAsset.kind === "subasset"
                      ? selectedAsset.subKind
                    : assetTypeLabel(selectedAsset.assetType)}
                </div>
              </div>
              <button
                type="button"
                onClick={closeAssetInspector}
                title="Close asset"
                className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
              >
                <X size={12} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {selectedAsset.kind === "folder" ? (
            <>
              <InfoRow
                label="path"
                value={selectedAsset.path || `${projectFolder.assetRootName}/`}
              />
              <InfoRow label="files" value={selectedAsset.fileCount} />
              <InfoRow label="items" value={selectedAsset.itemCount} />
            </>
          ) : selectedAsset.kind === "subasset" ? (
            <GltfSubAssetDetails selectedAsset={selectedAsset} />
          ) : selectedAsset.assetType === "glb" ? (
            <ModelAssetDetails
              path={selectedAsset.path}
              summary={gltfSummary}
            />
          ) : (
            <>
              <InfoRow label="path" value={selectedAsset.path} />
              <InfoRow
                label="stable uri"
                value={
                  <span className="font-mono text-label">
                    {selectedAsset.stableUri}
                  </span>
                }
                action={
                  <CopyButton
                    value={selectedAsset.stableUri}
                    title="Copy stable URI"
                    testId="asset-copy-stable-uri"
                  />
                }
                testId="asset-stable-uri"
              />
              {selectedAsset.catalogId && (
                <InfoRow label="catalog id" value={selectedAsset.catalogId} />
              )}
              {selectedAsset.catalogLabel && (
                <InfoRow label="label" value={selectedAsset.catalogLabel} />
              )}
              {selectedAsset.assetType === "texture" && (
                <TexturePreview
                  fallbackSrc={thumbnail}
                  state={texturePreview}
                />
              )}
            </>
          )}
          {selectedAsset.kind !== "folder" && (
            <AssetUsagePanel
              usages={usages}
              diagnostics={assetDiagnostics}
              onOpenUsage={handleOpenUsage}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="asset-inspector" className="h-full min-h-0 flex flex-col">
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2 shrink-0">
        <span>Inspector</span>
        <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">
          asset
        </span>
      </div>

      <div
        data-testid="material-asset-editor"
        className="min-h-0 flex-1 flex flex-col"
      >
        <div className="flex items-center gap-2 border-b border-subtle bg-surface/50 px-3 py-1.5 shrink-0">
          <Palette
            size={13}
            strokeWidth={1.75}
            className="text-muted shrink-0"
          />
          <span
            className="min-w-0 flex-1 truncate text-secondary text-body font-medium"
            title={selectedAsset.path}
          >
            {fileName(selectedAsset.path)}
          </span>
          <button
            type="button"
            data-testid="material-asset-save"
            disabled={!materialDirty || materialSaving || !materialDraft}
            onClick={saveMaterialAsset}
            title="Save material"
            className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-accent hover:bg-surface disabled:opacity-30 disabled:hover:text-muted disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
          >
            <Save size={12} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={closeAssetInspector}
            title="Close material"
            className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-primary hover:bg-surface cursor-pointer"
          >
            <X size={12} strokeWidth={1.75} />
          </button>
        </div>

        {materialIssues.length > 0 && (
          <div className="border-b border-subtle px-3 py-2 text-label text-amber-300 shrink-0">
            {materialIssues.slice(0, 2).map((issue) => (
              <div key={issue} className="truncate" title={issue}>
                {issue}
              </div>
            ))}
          </div>
        )}

        {materialDraft && (
          <>
            <StandardMaterialPreview material={materialDraft.material} />
            <div className="border-b border-subtle px-3 py-2">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span
                  data-testid="material-asset-status"
                  className={`text-label ${
                    materialSaving
                      ? "text-accent"
                      : materialDirty
                        ? "text-amber-300"
                        : "text-muted"
                  }`}
                >
                  {materialSaving
                    ? "Saving..."
                    : materialDirty
                      ? "Unsaved changes"
                      : "Saved"}
                </span>
                <button
                  type="button"
                  data-testid="material-asset-apply-selected"
                  disabled={!canApplyMaterialToSelectedMesh}
                  onClick={applyMaterialToSelectedMesh}
                  title={
                    canApplyMaterialToSelectedMesh
                      ? `Apply to ${selectedEntityName}`
                      : "Select a mesh entity to apply this material"
                  }
                  className="inline-flex h-7 items-center gap-1.5 rounded border border-accent/40 bg-accent-dim px-2 text-label font-medium text-accent hover:bg-accent-dim/70 disabled:cursor-default disabled:border-subtle disabled:bg-transparent disabled:text-muted disabled:opacity-50"
                >
                  <Brush size={12} strokeWidth={1.75} />
                  Apply to selected mesh
                </button>
              </div>
              <div
                data-testid="material-asset-apply-target"
                className="truncate text-label text-muted"
                title={selectedEntityName ?? undefined}
              >
                {canApplyMaterialToSelectedMesh
                  ? `Target: ${selectedEntityName}`
                  : "No mesh entity selected"}
              </div>
            </div>
          </>
        )}

        <AssetUsagePanel
          usages={usages}
          diagnostics={assetDiagnostics}
          onOpenUsage={handleOpenUsage}
        />

        <div
          data-testid="material-asset-fields"
          className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
        >
          {materialDraft ? (
            <SchemaField
              value={materialDraft.material}
              schema={StandardMaterial}
              onChange={(material) =>
                updateMaterialDraft({
                  ...materialDraft,
                  material: material as StandardMaterialData,
                })
              }
            />
          ) : (
            <div className="py-4 text-center text-label text-muted">
              Loading material...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
