import { useEffect, type ReactNode } from "react";
import {
  Save,
  SaveAll,
  FolderOpen,
  Focus,
  FolderRoot,
  FolderSync,
  Redo2,
  Undo2,
} from "lucide-react";
import {
  useCommandStackState,
  useEditor,
  useProjectFolder,
  useSceneControllerState,
  useSceneDirty,
  useSelectedEntity,
} from "./useEditor";
import { useAssetInspector } from "./AssetInspectorContext";
import { getUndoRedoShortcut } from "./editorShortcuts";

function ToolbarButton({
  onClick,
  disabled,
  title,
  active,
  testId,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  active?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`
        p-1.5 rounded text-secondary hover:text-primary hover:bg-surface
        disabled:opacity-30 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-secondary
        cursor-pointer
        ${active ? "bg-accent-dim text-accent ring-1 ring-accent/40" : ""}
      `}
    >
      {children}
    </button>
  );
}

function ToolbarSeparator() {
  return <div className="w-px h-4 bg-subtle mx-0.5" />;
}

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function Toolbar() {
  const { store, binding, controls, sceneController, commandStack } = useEditor();
  const { closeAssetInspector } = useAssetInspector();
  const selectedEntity = useSelectedEntity();
  const projectFolder = useProjectFolder();
  const sceneDirty = useSceneDirty();
  const sceneState = useSceneControllerState();
  const commandState = useCommandStackState();
  const sceneBusy = sceneState.phase !== "idle";

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isEditableShortcutTarget(e.target)) {
        return;
      }

      const shortcut = getUndoRedoShortcut(e);
      if (!shortcut) {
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
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [commandStack, commandState.canRedo, commandState.canUndo, sceneBusy]);

  async function handleSave() {
    try {
      const result = await sceneController.saveScene();
      if (result === "needs-name") {
        await handleSaveAs();
      }
    } catch (err) {
      console.error("Failed to save scene:", err);
    }
  }

  async function handleSaveAs() {
    const name = window.prompt("Scene name:", "Untitled Scene");
    if (!name) return;

    try {
      await sceneController.saveSceneAs(name);
    } catch (err) {
      console.error("Failed to save scene:", err);
    }
  }

  async function handleLoad() {
    try {
      const scenes = await sceneController.listScenes();
      if (scenes.length === 0) {
        window.alert("No saved scenes found.");
        return;
      }

      const listStr = scenes.map((s, i) => `${i + 1}. ${s.name}`).join("\n");
      const choice = window.prompt(`Pick a scene (1-${scenes.length}):\n${listStr}`);
      if (!choice) return;
      const idx = parseInt(choice, 10) - 1;
      if (isNaN(idx) || idx < 0 || idx >= scenes.length) return;

      closeAssetInspector();
      await sceneController.openScene(scenes[idx].id);
    } catch (err) {
      console.error("Failed to load scene:", err);
    }
  }

  return (
    <div className="flex items-center gap-0.5">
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
      <ToolbarSeparator />
      <ToolbarButton
        onClick={() => {
          if (selectedEntity == null) return;
          const obj = binding.get(selectedEntity);
          if (obj) controls.focusOnObject(obj);
        }}
        disabled={selectedEntity == null}
        title="Focus Selected (F)"
      >
        <Focus size={14} strokeWidth={1.75} />
      </ToolbarButton>
      <ToolbarSeparator />
      <ToolbarButton
        onClick={() => projectFolder.open()}
        title={projectFolder.isOpen ? `Project: ${projectFolder.name} (${projectFolder.assetRootName}/)` : "Connect to Server"}
        active={projectFolder.isOpen}
      >
        <FolderRoot size={14} strokeWidth={1.75} />
      </ToolbarButton>
      {projectFolder.isOpen && (
        <ToolbarButton
          onClick={() => {
            closeAssetInspector();
            projectFolder.close();
          }}
          title="Disconnect"
        >
          <FolderSync size={14} strokeWidth={1.75} />
        </ToolbarButton>
      )}
    </div>
  );
}
