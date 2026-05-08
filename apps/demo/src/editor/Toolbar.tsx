import { useEffect, type ReactNode } from "react";
import {
  Axis3d,
  Save,
  SaveAll,
  FolderOpen,
  Focus,
  FolderRoot,
  FolderSync,
  Globe,
  Magnet,
  Move3d,
  Redo2,
  Rotate3d,
  Scale3d,
  Undo2,
} from "lucide-react";
import {
  useCommandStackState,
  useEditor,
  useProjectFolder,
  useSceneControllerState,
  useSceneDirty,
  useSelectedEntity,
  useTransformToolState,
} from "./useEditor";
import { useAssetInspector } from "./AssetInspectorContext";
import { getUndoRedoShortcut } from "./editorShortcuts";
import type { TransformMode } from "@fnayr/editor-three";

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
      type="button"
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={active}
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

const transformModes: Array<{
  mode: TransformMode;
  title: string;
  shortcut: string;
  icon: ReactNode;
}> = [
  {
    mode: "translate",
    title: "Translate",
    shortcut: "W",
    icon: <Move3d size={14} strokeWidth={1.75} />,
  },
  {
    mode: "rotate",
    title: "Rotate",
    shortcut: "E",
    icon: <Rotate3d size={14} strokeWidth={1.75} />,
  },
  {
    mode: "scale",
    title: "Scale",
    shortcut: "R",
    icon: <Scale3d size={14} strokeWidth={1.75} />,
  },
];

const snapOptions: Record<
  TransformMode,
  Array<{ value: string; label: string; numericValue: number | null }>
> = {
  translate: [
    { value: "off", label: "Snap off", numericValue: null },
    { value: "0.25", label: "0.25u", numericValue: 0.25 },
    { value: "0.5", label: "0.5u", numericValue: 0.5 },
    { value: "1", label: "1u", numericValue: 1 },
  ],
  rotate: [
    { value: "off", label: "Snap off", numericValue: null },
    { value: "5", label: "5deg", numericValue: 5 },
    { value: "15", label: "15deg", numericValue: 15 },
    { value: "45", label: "45deg", numericValue: 45 },
  ],
  scale: [
    { value: "off", label: "Snap off", numericValue: null },
    { value: "0.1", label: "0.1x", numericValue: 0.1 },
    { value: "0.25", label: "0.25x", numericValue: 0.25 },
    { value: "0.5", label: "0.5x", numericValue: 0.5 },
  ],
};

function snapValueForMode(mode: TransformMode, value: number | null): string {
  if (value === null) {
    return "off";
  }
  return String(value);
}

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function ToolbarLeftGroup() {
  const { store, sceneController, commandStack } = useEditor();
  const { closeAssetInspector } = useAssetInspector();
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
    </div>
  );
}

export function ToolbarCenterGroup() {
  const { gizmo } = useEditor();
  const transformToolState = useTransformToolState();
  const activeSnapOptions = snapOptions[transformToolState.mode];
  const activeSnapValue = snapValueForMode(
    transformToolState.mode,
    transformToolState.snap[transformToolState.mode]
  );

  return (
    <div
      data-testid="toolbar-center"
      className="flex items-center justify-center gap-0.5"
    >
      {transformModes.map((item) => (
        <ToolbarButton
          key={item.mode}
          onClick={() => gizmo.setMode(item.mode)}
          testId={`transform-mode-${item.mode}`}
          active={transformToolState.mode === item.mode}
          title={`${item.title} (${item.shortcut})`}
        >
          {item.icon}
        </ToolbarButton>
      ))}
      <ToolbarButton
        onClick={() => gizmo.toggleSpace()}
        testId="transform-space-toggle"
        active={transformToolState.space === "local"}
        title={
          transformToolState.space === "world"
            ? "Transform space: World"
            : "Transform space: Local"
        }
      >
        {transformToolState.space === "world" ? (
          <Globe size={14} strokeWidth={1.75} />
        ) : (
          <Axis3d size={14} strokeWidth={1.75} />
        )}
      </ToolbarButton>
      <label className="flex h-7 items-center gap-1 rounded px-1 text-secondary">
        <Magnet size={13} strokeWidth={1.75} />
        <select
          data-testid="transform-snap-select"
          value={activeSnapValue}
          title={`Snap for ${transformToolState.mode}`}
          onChange={(e) => {
            const selected = activeSnapOptions.find(
              (option) => option.value === e.target.value
            );
            gizmo.setSnap(
              transformToolState.mode,
              selected?.numericValue ?? null
            );
          }}
          className="h-6 w-[76px] bg-panel-alt text-label text-secondary border border-subtle rounded px-1 outline-none hover:border-border focus:border-focus cursor-pointer"
        >
          {activeSnapOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function ToolbarRightGroup() {
  const { binding, controls } = useEditor();
  const { closeAssetInspector } = useAssetInspector();
  const selectedEntity = useSelectedEntity();
  const projectFolder = useProjectFolder();

  return (
    <div
      data-testid="toolbar-right"
      className="flex items-center justify-end gap-0.5"
    >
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

export function Toolbar() {
  return (
    <>
      <ToolbarLeftGroup />
      <ToolbarCenterGroup />
      <ToolbarRightGroup />
    </>
  );
}
