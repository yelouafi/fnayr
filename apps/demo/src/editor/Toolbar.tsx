import { useEffect, useRef } from "react";
import {
  Copy,
  FilePlus2,
  Save,
  SaveAll,
  FolderOpen,
  FolderRoot,
  FolderSync,
  Pencil,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  captureEntityEditorGeneratedMaterialAssets,
  cleanupEditorGeneratedMaterialAssets,
  restoreEditorGeneratedMaterialAssets,
  type ProjectFolder,
} from "@fnayr/editor-assets";
import {
  useCommandStackState,
  useEditor,
  useProjectFolder,
  useSceneControllerState,
  useSceneDirty,
  useSelectedEntity,
  useTransformToolState,
} from "./useEditor";
import { useSceneSaveActions } from "./unsavedSceneGuard";
import {
  FocusSelectedToolbarButton,
  ToolbarButton,
  ToolbarSeparator,
  TransformToolbarControls,
  useAssetInspector,
} from "@fnayr/editor-react";
import { getEditorActionShortcut } from "./editorShortcuts";
import {
  createDeleteSelectedEntitiesCommand,
  createDuplicateSelectedEntitiesCommand,
  createEntityClipboard,
  createPasteEntityClipboardCommand,
  getTopLevelSelectedEntities,
  type EntityClipboard,
} from "./selectionActions";
import type { editorRegistry } from "./editorRegistry";
import type { EditorSceneSummary } from "@fnayr/editor-core";

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

function projectFolderTitle(projectFolder: ProjectFolder): string {
  if (projectFolder.isOpen) {
    return `Project: ${projectFolder.name} (${projectFolder.assetRootName}/)`;
  }

  switch (projectFolder.status) {
    case "opening":
      return "Opening Project Folder";
    case "unsupported":
      return "File System Access API is not supported by this browser";
    case "permission-denied":
      return "Project folder permission denied";
    case "invalid":
      return projectFolder.lastError ?? "Invalid project folder";
    case "error":
      return projectFolder.lastError ?? "Could not open project folder";
    default:
      return "Open Project Folder";
  }
}

function pickSceneFromPrompt(
  scenes: readonly EditorSceneSummary[],
  title: string
): EditorSceneSummary | null {
  if (scenes.length === 0) {
    window.alert("No saved scenes found.");
    return null;
  }

  const listStr = scenes
    .map((scene, index) => `${index + 1}. ${scene.name}`)
    .join("\n");
  const choice = window.prompt(`${title} (1-${scenes.length}):\n${listStr}`);
  if (!choice) {
    return null;
  }

  const index = parseInt(choice, 10) - 1;
  return Number.isNaN(index) || index < 0 || index >= scenes.length
    ? null
    : (scenes[index] ?? null);
}

export function ToolbarLeftGroup() {
  const {
    store,
    world,
    hierarchy,
    sceneController,
    commandStack,
    projectFolder,
    assetManifestStore,
    thumbnailCache,
  } = useEditor();
  const { closeAssetInspector, selectedAsset } = useAssetInspector();
  const entityClipboardRef = useRef<EntityClipboard<typeof editorRegistry> | null>(
    null,
  );
  const sceneDirty = useSceneDirty();
  const sceneState = useSceneControllerState();
  const commandState = useCommandStackState();
  const { confirmSceneAction, saveScene, saveSceneAs } =
    useSceneSaveActions();
  const sceneBusy = sceneState.phase !== "idle";

  function getSelectedRoots() {
    return getTopLevelSelectedEntities(
      world,
      hierarchy,
      store.getSelectedEntities(),
    );
  }

  async function handleDeleteSelection() {
    const targets = getSelectedRoots();
    if (targets.length === 0) {
      return;
    }

    const snapshots = Array.from(
      new Map(
        (
          await Promise.all(
            targets.map((entity) =>
              captureEntityEditorGeneratedMaterialAssets({
                world,
                hierarchy,
                projectFolder,
                assetManifestStore,
                entity,
              }),
            ),
          )
        )
          .flat()
          .map((snapshot) => [snapshot.path, snapshot] as const),
      ).values(),
    );
    const command = createDeleteSelectedEntitiesCommand(
      world,
      hierarchy,
      targets,
    );
    if (!command) {
      return;
    }

    commandStack.execute({
      label: command.label,
      execute: () => {
        command.execute();
        store.selectEntity(null);
        closeAssetInspector();
        void cleanupEditorGeneratedMaterialAssets({
          world,
          projectFolder,
          assetManifestStore,
          thumbnailCache,
          snapshots,
        });
      },
      undo: () => {
        command.undo();
        void restoreEditorGeneratedMaterialAssets({
          projectFolder,
          assetManifestStore,
          snapshots,
        });
      },
    });
  }

  function handleDuplicateSelection() {
    const command = createDuplicateSelectedEntitiesCommand(
      world,
      hierarchy,
      store.getSelectedEntities(),
    );
    if (!command) {
      return;
    }

    commandStack.execute({
      label: command.label,
      execute: () => {
        command.execute();
        store.selectEntities(command.getRootEntities());
        closeAssetInspector();
      },
      undo: command.undo,
    });
  }

  function handleCopySelection() {
    entityClipboardRef.current = createEntityClipboard(
      world,
      hierarchy,
      store.getSelectedEntities(),
    );
  }

  function handlePasteSelection() {
    if (!entityClipboardRef.current) {
      return;
    }

    const command = createPasteEntityClipboardCommand(
      world,
      hierarchy,
      entityClipboardRef.current,
    );
    if (!command) {
      return;
    }

    commandStack.execute({
      label: command.label,
      execute: () => {
        command.execute();
        store.selectEntities(command.getRootEntities());
        closeAssetInspector();
      },
      undo: command.undo,
    });
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isEditableShortcutTarget(e.target)) {
        return;
      }

      const shortcut = getEditorActionShortcut(e);
      if (!shortcut) {
        return;
      }

      if (
        shortcut !== "undo" &&
        shortcut !== "redo" &&
        selectedAsset !== null
      ) {
        return;
      }

      if (
        (shortcut === "copy" ||
          shortcut === "delete" ||
          shortcut === "duplicate") &&
        getSelectedRoots().length === 0
      ) {
        return;
      }

      if (shortcut === "paste" && entityClipboardRef.current === null) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (sceneBusy) {
        return;
      }

      if (shortcut === "undo" && commandState.canUndo) {
        commandStack.undo();
      } else if (shortcut === "redo" && commandState.canRedo) {
        commandStack.redo();
      } else if (shortcut === "copy") {
        handleCopySelection();
      } else if (shortcut === "paste") {
        handlePasteSelection();
      } else if (shortcut === "duplicate") {
        handleDuplicateSelection();
      } else if (shortcut === "delete") {
        void handleDeleteSelection();
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    assetManifestStore,
    closeAssetInspector,
    commandStack,
    commandState.canRedo,
    commandState.canUndo,
    hierarchy,
    projectFolder,
    sceneBusy,
    selectedAsset,
    store,
    thumbnailCache,
    world,
  ]);

  async function handleSave() {
    await saveScene();
  }

  async function handleSaveAs() {
    await saveSceneAs();
  }

  async function handleNewScene() {
    if (!(await confirmSceneAction("creating a new scene"))) {
      return;
    }

    closeAssetInspector();
    try {
      await sceneController.newScene();
    } catch (err) {
      console.error("Failed to create new scene:", err);
    }
  }

  async function handleLoad() {
    try {
      const scenes = await sceneController.listScenes();
      const scene = pickSceneFromPrompt(scenes, "Open scene");
      if (!scene) return;

      if (!(await confirmSceneAction("opening another scene"))) {
        return;
      }

      closeAssetInspector();
      await sceneController.openScene(scene.id);
    } catch (err) {
      console.error("Failed to load scene:", err);
    }
  }

  async function handleRenameScene() {
    const sceneId = store.getSceneId();
    const currentName = store.getSceneName() ?? "";
    if (!sceneId) {
      window.alert("Save the scene before renaming it.");
      return;
    }

    const name = window.prompt("Scene name:", currentName);
    if (!name) return;

    try {
      await sceneController.renameScene(sceneId, name);
    } catch (err) {
      console.error("Failed to rename scene:", err);
    }
  }

  async function handleDuplicateScene() {
    try {
      const scenes = await sceneController.listScenes();
      const scene = pickSceneFromPrompt(scenes, "Duplicate scene");
      if (!scene) return;

      const name = window.prompt("Duplicate scene as:", `${scene.name} Copy`);
      if (!name) return;

      await sceneController.duplicateScene(scene.id, name);
    } catch (err) {
      console.error("Failed to duplicate scene:", err);
    }
  }

  async function handleDeleteScene() {
    try {
      const scenes = await sceneController.listScenes();
      const scene = pickSceneFromPrompt(scenes, "Delete scene");
      if (!scene) return;

      const isCurrentScene = store.getSceneId() === scene.id;
      if (
        isCurrentScene &&
        !(await confirmSceneAction("deleting the current scene"))
      ) {
        return;
      }

      if (!window.confirm(`Delete scene "${scene.name}"?`)) {
        return;
      }

      closeAssetInspector();
      await sceneController.deleteScene(scene.id);
    } catch (err) {
      console.error("Failed to delete scene:", err);
    }
  }

  return (
    <div data-testid="toolbar-left" className="flex items-center gap-0.5">
      <ToolbarButton
        onClick={() => commandStack.undo()}
        disabled={sceneBusy || !commandState.canUndo}
        testId="toolbar-undo"
        title={
          commandState.undoLabel
            ? `Undo ${commandState.undoLabel} (Ctrl/Cmd+Z)`
            : "Undo (Ctrl/Cmd+Z)"
        }
      >
        <Undo2 size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => commandStack.redo()}
        disabled={sceneBusy || !commandState.canRedo}
        testId="toolbar-redo"
        title={
          commandState.redoLabel
            ? `Redo ${commandState.redoLabel} (Ctrl/Cmd+Y)`
            : "Redo (Ctrl/Cmd+Y)"
        }
      >
        <Redo2 size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarSeparator />
      <ToolbarButton
        onClick={handleNewScene}
        disabled={sceneBusy}
        title={
          sceneState.phase === "loading"
            ? "Scene operation in progress"
            : "New Scene"
        }
      >
        <FilePlus2 size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={handleSave}
        disabled={
          sceneBusy || (store.getSceneId() !== null && !sceneDirty)
        }
        title={
          sceneState.phase === "saving"
            ? "Saving scene..."
            : sceneState.phase === "loading"
              ? "Scene operation in progress"
              : store.getSceneId() !== null && !sceneDirty
                ? "Scene saved"
                : "Save (Ctrl+S)"
        }
      >
        <Save size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={handleSaveAs}
        disabled={sceneBusy}
        title={sceneState.phase === "saving" ? "Saving scene..." : "Save As..."}
      >
        <SaveAll size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={handleLoad}
        disabled={sceneBusy}
        title={
          sceneState.phase === "loading"
            ? "Loading scene..."
            : sceneState.lastError
              ? `Open Scene... (${sceneState.lastError})`
              : "Open Scene..."
        }
      >
        <FolderOpen size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={handleRenameScene}
        disabled={sceneBusy || store.getSceneId() === null}
        title={
          store.getSceneId() === null
            ? "Save the scene before renaming"
            : "Rename Scene..."
        }
      >
        <Pencil size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={handleDuplicateScene}
        disabled={sceneBusy}
        title="Duplicate Scene..."
      >
        <Copy size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarButton
        onClick={handleDeleteScene}
        disabled={sceneBusy}
        title="Delete Scene..."
      >
        <Trash2 size={14} strokeWidth={1.75} />
      </ToolbarButton>
    </div>
  );
}

export function ToolbarCenterGroup() {
  const { gizmo } = useEditor();
  const transformToolState = useTransformToolState();

  return (
    <TransformToolbarControls
      toolState={transformToolState}
      onModeChange={(mode) => gizmo.setMode(mode)}
      onToggleSpace={() => gizmo.toggleSpace()}
      onSnapChange={(mode, value) => gizmo.setSnap(mode, value)}
    />
  );
}

export function ToolbarRightGroup() {
  const { binding, controls } = useEditor();
  const { closeAssetInspector } = useAssetInspector();
  const selectedEntity = useSelectedEntity();
  const projectFolder = useProjectFolder();
  const { confirmSceneAction } = useSceneSaveActions();

  async function handleOpenProjectFolder() {
    if (
      projectFolder.isOpen &&
      !(await confirmSceneAction("switching project folders"))
    ) {
      return;
    }
    await projectFolder.open();
  }

  async function handleCloseProjectFolder() {
    if (!(await confirmSceneAction("closing the project folder"))) {
      return;
    }
    closeAssetInspector();
    projectFolder.close();
  }

  return (
    <div
      data-testid="toolbar-right"
      className="flex items-center justify-end gap-0.5"
    >
      <FocusSelectedToolbarButton
        canFocus={selectedEntity != null}
        onFocus={() => {
          if (selectedEntity == null) return;
          const obj = binding.get(selectedEntity);
          if (obj) controls.focusOnObject(obj);
        }}
      />
      <ToolbarSeparator />
      <ToolbarButton
        onClick={handleOpenProjectFolder}
        title={projectFolderTitle(projectFolder)}
        active={projectFolder.isOpen}
      >
        <FolderRoot size={14} strokeWidth={1.75} />
      </ToolbarButton>
      {projectFolder.isOpen && (
        <ToolbarButton
          onClick={handleCloseProjectFolder}
          title="Close Project Folder"
        >
          <FolderSync size={14} strokeWidth={1.75} />
        </ToolbarButton>
      )}
    </div>
  );
}

export function Toolbar() {
  return (
    <>
      <ToolbarLeftGroup />
      <ToolbarCenterGroup />
      <ToolbarRightGroup />
    </>
  );
}
