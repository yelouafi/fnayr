import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Copy,
  FileIcon,
  FilePlus2,
  Film,
  Folder,
  FolderOpen,
  Image,
  Loader2,
  Music,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { EditorSceneSummary } from "@fnayr/editor-core";
import {
  inferAssetType,
  type AssetType,
  type TreeNode,
} from "@fnayr/editor-assets";
import { useAssetInspectionActions } from "@fnayr/editor-react";
import {
  useAssetManifestStore,
  useEditor,
  useProjectLifecycleState,
  useProjectFolder,
  useSceneControllerState,
  useSceneDirty,
} from "./useEditor";
import {
  projectLifecycleStatusLabel,
  type ProjectLifecycleState,
} from "./projectLifecycle";
import { useSceneSaveActions } from "./unsavedSceneGuard";
import {
  countAssetTreeFiles,
  defaultExpandedAssetPaths,
  nextDuplicateSceneName,
} from "./ProjectPanelUtils";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function projectFolderStatusLabel(status: string): string {
  switch (status) {
    case "opening":
      return "Opening Project Folder...";
    case "unsupported":
      return "Unsupported Browser";
    case "permission-denied":
      return "Permission Needed";
    case "invalid":
      return "Invalid Project Folder";
    case "error":
      return "Project Folder Error";
    default:
      return "Open Project Folder";
  }
}

function ProjectLifecycleStatusRow({
  state,
}: {
  state: ProjectLifecycleState;
}) {
  const statusLabel = projectLifecycleStatusLabel(state);
  if (!statusLabel) {
    return null;
  }

  const tone = state.lastError
    ? "error"
    : state.phase === "idle"
      ? "success"
      : "working";
  const Icon =
    tone === "error"
      ? AlertTriangle
      : tone === "success"
        ? CheckCircle2
        : Loader2;
  const className =
    tone === "error"
      ? "border-danger/30 bg-danger-dim text-danger"
      : tone === "success"
        ? "border-success/30 bg-success-dim text-success"
        : "border-subtle bg-surface/50 text-secondary";

  return (
    <div
      className={`flex items-center gap-2 border-b px-3 py-1.5 text-label ${className}`}
      title={statusLabel}
    >
      <Icon
        size={12}
        strokeWidth={1.75}
        className={`shrink-0 ${tone === "working" ? "animate-spin" : ""}`}
      />
      <span className="block min-w-0 flex-1 truncate">{statusLabel}</span>
    </div>
  );
}

function iconForAssetType(type: AssetType | null) {
  switch (type) {
    case "texture":
      return <Image size={13} strokeWidth={1.75} />;
    case "glb":
      return <Box size={13} strokeWidth={1.75} />;
    case "videoClip":
      return <Film size={13} strokeWidth={1.75} />;
    case "audioClip":
      return <Music size={13} strokeWidth={1.75} />;
    default:
      return <FileIcon size={13} strokeWidth={1.75} />;
  }
}

type SceneRowProps = {
  scene: EditorSceneSummary;
  active: boolean;
  dirty: boolean;
  busy: boolean;
  onOpen: (scene: EditorSceneSummary) => void;
  onRename: (scene: EditorSceneSummary, name: string) => Promise<void>;
  onDuplicate: (scene: EditorSceneSummary) => void;
  onDelete: (scene: EditorSceneSummary) => void;
};

function SceneRow({
  scene,
  active,
  dirty,
  busy,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: SceneRowProps) {
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(scene.name);
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!renaming) {
      setRenameDraft(scene.name);
      setRenameError(null);
    }
  }, [renaming, scene.name]);

  useEffect(() => {
    if (!renaming) {
      return;
    }
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renaming]);

  function beginRename(event?: MouseEvent<HTMLButtonElement>): void {
    event?.stopPropagation();
    setRenameDraft(scene.name);
    setRenameError(null);
    setRenaming(true);
  }

  function cancelRename(): void {
    setRenameDraft(scene.name);
    setRenameError(null);
    setRenaming(false);
  }

  async function commitRename(): Promise<void> {
    const name = renameDraft.trim();
    if (name === scene.name) {
      cancelRename();
      return;
    }
    if (!name) {
      setRenameError("Name required");
      return;
    }

    try {
      await onRename(scene, name);
      setRenaming(false);
      setRenameError(null);
    } catch (error) {
      setRenameError(errorMessage(error, "Rename failed"));
    }
  }

  return (
    <div
      data-testid={`project-scene-${scene.id}`}
      className={`group border-b border-subtle/60 px-2 py-1.5 ${
        active ? "bg-accent-dim" : "hover:bg-surface/60"
      }`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <FileIcon
          size={13}
          strokeWidth={1.75}
          className={active ? "shrink-0 text-accent" : "shrink-0 text-muted"}
        />
        {renaming ? (
          <input
            ref={renameInputRef}
            data-testid={`project-scene-rename-${scene.id}`}
            value={renameDraft}
            disabled={busy}
            onChange={(event) => {
              setRenameDraft(event.target.value);
              setRenameError(null);
            }}
            onBlur={() => {
              void commitRename();
            }}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                event.preventDefault();
                void commitRename();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancelRename();
              }
            }}
            className="h-6 min-w-0 flex-1 rounded border border-focus bg-input px-1.5 text-label text-primary outline-none disabled:opacity-60"
          />
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpen(scene)}
            onDoubleClick={(event) => beginRename(event)}
            title={scene.name}
            className={`min-w-0 flex-1 truncate text-left text-body disabled:cursor-default ${
              active ? "font-medium text-primary" : "text-secondary"
            }`}
          >
            {scene.name}
            {active && dirty ? " *" : ""}
          </button>
        )}
        {!renaming && (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <button
              type="button"
              disabled={busy}
              onClick={beginRename}
              className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-40"
              title="Rename scene"
            >
              <Pencil size={11} strokeWidth={2} />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                onDuplicate(scene);
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-40"
              title="Duplicate scene"
            >
              <Copy size={11} strokeWidth={2} />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                onDelete(scene);
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-danger-dim hover:text-danger disabled:opacity-40"
              title="Delete scene"
            >
              <Trash2 size={11} strokeWidth={2} />
            </button>
          </div>
        )}
      </div>
      {renameError && (
        <div className="mt-1 truncate pl-5 text-label text-danger" title={renameError}>
          {renameError}
        </div>
      )}
    </div>
  );
}

type AssetTreeNodeProps = {
  node: TreeNode;
  depth: number;
  expandedPaths: ReadonlySet<string>;
  onToggle: (path: string) => void;
  onSelectFile: (node: Extract<TreeNode, { kind: "file" }>) => void;
  onSelectFolder: (node: Extract<TreeNode, { kind: "directory" }>) => void;
};

function AssetTreeNode({
  node,
  depth,
  expandedPaths,
  onToggle,
  onSelectFile,
  onSelectFolder,
}: AssetTreeNodeProps) {
  const paddingLeft = 8 + depth * 12;

  if (node.kind === "directory") {
    const expanded = expandedPaths.has(node.path);
    const fileCount = countAssetTreeFiles(node.children);

    return (
      <div>
        <div
          className="flex min-w-0 items-center gap-1 px-2 py-1 text-body text-secondary hover:bg-surface/60"
          style={{ paddingLeft }}
        >
          <button
            type="button"
            onClick={() => onToggle(node.path)}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary"
            title={expanded ? "Collapse folder" : "Expand folder"}
          >
            {expanded ? (
              <ChevronDown size={11} strokeWidth={2} />
            ) : (
              <ChevronRight size={11} strokeWidth={2} />
            )}
          </button>
          <Folder size={13} strokeWidth={1.75} className="shrink-0 text-muted" />
          <button
            type="button"
            onClick={() => {
              onSelectFolder(node);
              onToggle(node.path);
            }}
            title={node.path}
            className="min-w-0 flex-1 truncate text-left"
          >
            {node.name}
          </button>
          <span className="shrink-0 font-mono text-label text-muted">
            {fileCount}
          </span>
        </div>
        {expanded &&
          node.children.map((child) => (
            <AssetTreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              expandedPaths={expandedPaths}
              onToggle={onToggle}
              onSelectFile={onSelectFile}
              onSelectFolder={onSelectFolder}
            />
          ))}
      </div>
    );
  }

  const assetType = inferAssetType(node.name);
  return (
    <button
      type="button"
      data-testid={`project-asset-${node.path}`}
      onClick={() => onSelectFile(node)}
      title={node.path}
      className="flex w-full min-w-0 items-center gap-1.5 px-2 py-1 text-left text-body text-secondary hover:bg-surface/60 hover:text-primary"
      style={{ paddingLeft: paddingLeft + 25 }}
    >
      <span className="shrink-0 text-muted">{iconForAssetType(assetType)}</span>
      <span className="min-w-0 flex-1 truncate">{node.name}</span>
    </button>
  );
}

export function ProjectPanel() {
  const { projectLifecycle, sceneController, store } = useEditor();
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();
  const projectLifecycleState = useProjectLifecycleState();
  const sceneState = useSceneControllerState();
  const sceneDirty = useSceneDirty();
  const { confirmSceneAction } = useSceneSaveActions();
  const { closeAssetInspector, inspectFileAsset, inspectFolderAsset } =
    useAssetInspectionActions();
  const projectFolderVersion = projectFolder.getSnapshot();
  const currentSceneId = store.getSceneId();
  const [scenes, setScenes] = useState<EditorSceneSummary[]>([]);
  const [assetTree, setAssetTree] = useState<TreeNode[]>([]);
  const [expandedAssetPaths, setExpandedAssetPaths] = useState<Set<string>>(
    () => new Set()
  );
  const [scenesLoading, setScenesLoading] = useState(false);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const sceneRefreshTokenRef = useRef(0);
  const assetRefreshTokenRef = useRef(0);
  const sceneBusy = sceneState.phase !== "idle";
  const projectLifecycleBusy = projectLifecycleState.phase !== "idle";

  const refreshScenes = useCallback(async () => {
    const token = ++sceneRefreshTokenRef.current;
    if (!projectFolder.isOpen) {
      setScenes([]);
      setSceneError(null);
      setScenesLoading(false);
      return;
    }

    setScenesLoading(true);
    setSceneError(null);
    try {
      const nextScenes = await sceneController.listScenes();
      if (sceneRefreshTokenRef.current === token) {
        setScenes(nextScenes);
      }
    } catch (error) {
      if (sceneRefreshTokenRef.current === token) {
        setSceneError(errorMessage(error, "Failed to load scenes"));
      }
    } finally {
      if (sceneRefreshTokenRef.current === token) {
        setScenesLoading(false);
      }
    }
  }, [projectFolder.isOpen, sceneController]);

  const refreshAssets = useCallback(async () => {
    const token = ++assetRefreshTokenRef.current;
    if (!projectFolder.isOpen) {
      setAssetTree([]);
      setExpandedAssetPaths(new Set());
      setAssetError(null);
      setAssetsLoading(false);
      return;
    }

    setAssetsLoading(true);
    setAssetError(null);
    try {
      const nextTree = await projectFolder.listTree();
      if (assetRefreshTokenRef.current === token) {
        setAssetTree(nextTree);
        setExpandedAssetPaths((current) =>
          current.size > 0 ? current : defaultExpandedAssetPaths(nextTree)
        );
      }
    } catch (error) {
      if (assetRefreshTokenRef.current === token) {
        setAssetError(errorMessage(error, "Failed to load assets"));
      }
    } finally {
      if (assetRefreshTokenRef.current === token) {
        setAssetsLoading(false);
      }
    }
  }, [projectFolder]);

  useEffect(() => {
    void refreshScenes();
    void refreshAssets();
  }, [
    projectFolderVersion,
    projectLifecycleState.readyVersion,
    refreshAssets,
    refreshScenes,
  ]);

  async function handleNewScene(): Promise<void> {
    if (!(await confirmSceneAction("creating a new scene"))) {
      return;
    }

    closeAssetInspector();
    try {
      await sceneController.newScene();
      await refreshScenes();
    } catch (error) {
      setSceneError(errorMessage(error, "Failed to create scene"));
    }
  }

  async function handleChooseProjectFolder(): Promise<void> {
    await projectLifecycle.openProjectFolder();
  }

  async function handleReconnectProjectFolder(): Promise<void> {
    await projectLifecycle.reconnectProjectFolder();
  }

  async function handleOpenScene(scene: EditorSceneSummary): Promise<void> {
    if (scene.id === currentSceneId) {
      return;
    }
    if (!(await confirmSceneAction("opening another scene"))) {
      return;
    }

    closeAssetInspector();
    try {
      await sceneController.openScene(scene.id);
    } catch (error) {
      setSceneError(errorMessage(error, "Failed to open scene"));
    }
  }

  async function handleRenameScene(
    scene: EditorSceneSummary,
    name: string
  ): Promise<void> {
    await sceneController.renameScene(scene.id, name);
    await refreshScenes();
  }

  async function handleDuplicateScene(scene: EditorSceneSummary): Promise<void> {
    const name = nextDuplicateSceneName(scene.name, scenes);
    try {
      await sceneController.duplicateScene(scene.id, name);
      await refreshScenes();
    } catch (error) {
      setSceneError(errorMessage(error, "Failed to duplicate scene"));
    }
  }

  async function handleDeleteScene(scene: EditorSceneSummary): Promise<void> {
    if (
      scene.id === currentSceneId &&
      !(await confirmSceneAction("deleting the current scene"))
    ) {
      return;
    }
    if (!window.confirm(`Delete scene "${scene.name}"?`)) {
      return;
    }

    closeAssetInspector();
    try {
      await sceneController.deleteScene(scene.id);
      await refreshScenes();
    } catch (error) {
      setSceneError(errorMessage(error, "Failed to delete scene"));
    }
  }

  function handleToggleAssetFolder(path: string): void {
    setExpandedAssetPaths((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  async function handleInspectFile(
    node: Extract<TreeNode, { kind: "file" }>
  ): Promise<void> {
    try {
      await inspectFileAsset(node.path, inferAssetType(node.name));
    } catch (error) {
      setAssetError(errorMessage(error, "Failed to inspect asset"));
    }
  }

  function handleInspectFolder(
    node: Extract<TreeNode, { kind: "directory" }>
  ): void {
    inspectFolderAsset({
      path: node.path,
      name: node.name,
      fileCount: countAssetTreeFiles(node.children),
      itemCount: node.children.length,
    });
  }

  const projectLabel = projectFolder.isOpen
    ? (projectFolder.name ?? "Project")
    : "Project";
  const projectStatus = projectFolder.isOpen
    ? `${projectFolder.assetRootName ?? "assets"}/`
    : projectLifecycleState.phase === "opening"
      ? "Opening Project Folder..."
      : projectFolder.status === "closed" || projectFolder.status === "cancelled"
        ? "No folder selected"
        : projectFolderStatusLabel(projectFolder.status);

  return (
    <aside
      data-testid="project-panel"
      className="w-[260px] shrink-0 border-r border-subtle bg-panel min-h-0 flex flex-col"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle px-3">
        <FolderOpen size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-body font-medium text-primary">
            {projectLabel}
          </div>
          <div className="truncate text-label text-muted">{projectStatus}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            void refreshScenes();
            void refreshAssets();
          }}
          disabled={!projectFolder.isOpen || scenesLoading || assetsLoading}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-40"
          title="Refresh project"
        >
          <RefreshCw size={11} strokeWidth={2} />
        </button>
      </div>
      <ProjectLifecycleStatusRow state={projectLifecycleState} />
      {projectFolder.isOpen && assetManifestStore.hasIssues && (
        <div className="flex gap-2 border-b border-subtle px-3 py-2 text-label text-amber-300">
          <AlertTriangle
            size={12}
            strokeWidth={1.75}
            className="mt-0.5 shrink-0"
          />
          <div className="min-w-0">
            {assetManifestStore.issues.slice(0, 2).map((issue) => (
              <div
                key={`${issue.path}:${issue.message}`}
                className="truncate"
                title={`${issue.path}: ${issue.message}`}
              >
                {issue.path}: {issue.message}
              </div>
            ))}
          </div>
        </div>
      )}

      {!projectFolder.isOpen ? (
        <div className="border-b border-subtle">
          {projectFolder.status === "permission-denied" ? (
            <div className="space-y-1 px-3 py-3">
              <button
                type="button"
                disabled={projectLifecycleBusy}
                onClick={() => {
                  void handleReconnectProjectFolder();
                }}
                className="flex w-full items-center gap-2 rounded px-1 py-1.5 text-body text-secondary hover:bg-surface/60 hover:text-accent disabled:opacity-50"
              >
                <FolderOpen size={14} strokeWidth={1.75} />
                <span className="min-w-0 truncate">
                  Reconnect Project Folder
                </span>
              </button>
              <button
                type="button"
                disabled={projectLifecycleBusy}
                onClick={() => {
                  void handleChooseProjectFolder();
                }}
                className="flex w-full items-center gap-2 rounded px-1 py-1.5 text-body text-muted hover:bg-surface/60 hover:text-secondary disabled:opacity-50"
              >
                <Folder size={14} strokeWidth={1.75} />
                <span className="min-w-0 truncate">Choose Another Folder</span>
              </button>
              {projectFolder.lastError && (
                <div
                  className="truncate pl-6 text-label text-danger"
                  title={projectFolder.lastError}
                >
                  {projectFolder.lastError}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={projectLifecycleBusy || projectFolder.status === "opening"}
              onClick={() => {
                void handleChooseProjectFolder();
              }}
              className="flex w-full items-center gap-2 px-3 py-3 text-body text-secondary hover:bg-surface/60 hover:text-accent disabled:opacity-50"
            >
              <FolderOpen size={14} strokeWidth={1.75} />
              <span className="min-w-0 truncate">
                {projectFolderStatusLabel(projectFolder.status)}
              </span>
            </button>
          )}
        </div>
      ) : (
        <>
          <section className="flex min-h-[150px] max-h-[42%] flex-col border-b border-subtle">
            <div className="flex h-8 shrink-0 items-center justify-between border-b border-subtle px-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-header font-medium uppercase tracking-widest text-muted">
                  Scenes
                </span>
                {scenesLoading && (
                  <span className="text-label text-muted">Loading</span>
                )}
              </div>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={sceneBusy}
                  onClick={() => void handleNewScene()}
                  className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-40"
                  title="New scene"
                >
                  <FilePlus2 size={11} strokeWidth={2} />
                </button>
                <button
                  type="button"
                  disabled={sceneBusy || scenesLoading}
                  onClick={() => void refreshScenes()}
                  className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-40"
                  title="Refresh scenes"
                >
                  <RefreshCw size={10} strokeWidth={2} />
                </button>
              </div>
            </div>
            {sceneError && (
              <div
                className="border-b border-danger/30 bg-danger-dim px-3 py-1.5 text-label text-danger"
                title={sceneError}
              >
                <span className="block truncate">{sceneError}</span>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {scenes.length === 0 && !scenesLoading ? (
                <div className="px-3 py-2 text-body text-muted">
                  No saved scenes
                </div>
              ) : (
                scenes.map((scene) => (
                  <SceneRow
                    key={scene.id}
                    scene={scene}
                    active={scene.id === currentSceneId}
                    dirty={scene.id === currentSceneId && sceneDirty}
                    busy={sceneBusy}
                    onOpen={(nextScene) => void handleOpenScene(nextScene)}
                    onRename={handleRenameScene}
                    onDuplicate={(nextScene) =>
                      void handleDuplicateScene(nextScene)
                    }
                    onDelete={(nextScene) => void handleDeleteScene(nextScene)}
                  />
                ))
              )}
            </div>
          </section>

          <section className="min-h-0 flex-1 flex flex-col">
            <div className="flex h-8 shrink-0 items-center justify-between border-b border-subtle px-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-header font-medium uppercase tracking-widest text-muted">
                  Assets
                </span>
                <span className="font-mono text-label text-muted">
                  {countAssetTreeFiles(assetTree)}
                </span>
              </div>
              <button
                type="button"
                disabled={assetsLoading}
                onClick={() => void refreshAssets()}
                className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-40"
                title="Refresh assets"
              >
                <RefreshCw size={10} strokeWidth={2} />
              </button>
            </div>
            {assetError && (
              <div
                className="border-b border-danger/30 bg-danger-dim px-3 py-1.5 text-label text-danger"
                title={assetError}
              >
                <span className="block truncate">{assetError}</span>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {assetTree.length === 0 && !assetsLoading ? (
                <div className="px-3 py-2 text-body text-muted">No assets</div>
              ) : (
                assetTree.map((node) => (
                  <AssetTreeNode
                    key={node.path}
                    node={node}
                    depth={0}
                    expandedPaths={expandedAssetPaths}
                    onToggle={handleToggleAssetFolder}
                    onSelectFile={(assetNode) => void handleInspectFile(assetNode)}
                    onSelectFolder={handleInspectFolder}
                  />
                ))
              )}
            </div>
          </section>
        </>
      )}
    </aside>
  );
}
