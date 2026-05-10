import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EditorContext } from "./EditorContext";
import type { EditorContextValue } from "./EditorContext";
import { createEditorSession, type EditorSession } from "./setup";
import { Viewport } from "./Viewport";
import {
  ToolbarCenterGroup,
  ToolbarLeftGroup,
  ToolbarRightGroup,
} from "./Toolbar";
import { AssetBrowser } from "./AssetBrowser";
import { ProjectPanel } from "./ProjectPanel";
import { ThemeTweakerButton, ThemeTweakerPanel } from "./ThemeTweaker";
import { useEditor, useSceneDirty, useSceneName } from "./useEditor";
import { Sun, Moon } from "lucide-react";
import { focusPointPlacement } from "@fnayr/editor-three";
import {
  AssetInspectorProvider,
  EntityInspector,
  EditorReactProvider,
  SceneHierarchy,
  type EditorReactContextValue,
} from "@fnayr/editor-react";

function SceneLabel() {
  const sceneName = useSceneName();
  const dirty = useSceneDirty();
  return (
    <span data-testid="scene-label" className="text-label text-muted">
      {sceneName ?? "Untitled"}
      {dirty ? " *" : ""}
    </span>
  );
}

function EditorReactBridge({ children }: { children: ReactNode }) {
  const {
    assetDiagnostics,
    assetManifestStore,
    commandStack,
    controls,
    hierarchy,
    projectFolder,
    reloadAsset,
    store,
    thumbnailCache,
    world,
    projectLifecycle,
  } = useEditor();
  const value = useMemo<EditorReactContextValue>(
    () => ({
      assetDiagnostics,
      assetManifestStore,
      commandStack,
      getCreationTransform: () => ({
        position: focusPointPlacement(controls.target),
      }),
      hierarchy,
      projectFolder,
      openProjectFolder: projectLifecycle.openProjectFolder,
      reconnectProjectFolder: projectLifecycle.reconnectProjectFolder,
      reloadAsset,
      store,
      thumbnailCache,
      world,
    }),
    [
      assetDiagnostics,
      assetManifestStore,
      commandStack,
      controls,
      hierarchy,
      projectFolder,
      projectLifecycle,
      reloadAsset,
      store,
      thumbnailCache,
      world,
    ]
  );

  return <EditorReactProvider value={value}>{children}</EditorReactProvider>;
}

type Theme = "dark" | "light";

function getInitialTheme(): Theme {
  const stored = localStorage.getItem("editor-theme");
  return stored === "light" ? "light" : "dark";
}

export function EditorApp() {
  const [session, setSession] = useState<EditorSession | null>(null);
  const [themePanelOpen, setThemePanelOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvasRef.current = canvas;
    let cancelled = false;
    let activeSession: EditorSession | null = null;

    createEditorSession(canvas)
      .then((s) => {
        if (cancelled) {
          s.dispose();
          return;
        }
        activeSession = s;
        setSession(s);
      })
      .catch((error) => {
        console.error("Failed to create editor session:", error);
      });

    return () => {
      cancelled = true;
      activeSession?.dispose();
    };
  }, []);

  useEffect(() => {
    if (theme === "light") {
      document.documentElement.dataset.theme = "light";
    } else {
      delete document.documentElement.dataset.theme;
    }
    localStorage.setItem("editor-theme", theme);
  }, [theme]);

  if (!session) return null;

  const ctx: EditorContextValue = {
    store: session.store,
    world: session.world,
    hierarchy: session.hierarchy,
    binding: session.binding,
    gizmo: session.gizmo,
    controls: session.controls,
    projectFolder: session.projectFolder,
    thumbnailCache: session.thumbnailCache,
    assetManifestStore: session.assetManifestStore,
    projectReady: session.projectReady,
    sceneController: session.sceneController,
    assetDiagnostics: session.assetDiagnostics,
    commandStack: session.commandStack,
    reloadAsset: session.reloadAsset,
    projectLifecycle: session.projectLifecycle,
  };

  return (
    <EditorContext.Provider value={ctx}>
      <EditorReactBridge>
        <AssetInspectorProvider>
        <div className="w-screen h-screen flex flex-col bg-editor-bg">
          {/* Title bar */}
          <div
            data-testid="editor-titlebar"
            className="h-titlebar shrink-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 bg-panel-alt border-b border-subtle px-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-[18px] h-[18px] rounded bg-accent/90 flex items-center justify-center">
                <span className="text-header font-semibold text-editor-bg tracking-tight">F</span>
              </div>
              <span className="text-body font-medium text-secondary tracking-wide">FNAYR</span>
              <SceneLabel />
              <div className="w-px h-4 bg-subtle mx-0.5" />
              <ThemeTweakerButton open={themePanelOpen} onToggle={() => setThemePanelOpen(!themePanelOpen)} />
              <button
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                className="p-1.5 rounded cursor-pointer text-secondary hover:text-primary hover:bg-surface"
              >
                {theme === "dark" ? <Sun size={14} strokeWidth={1.75} /> : <Moon size={14} strokeWidth={1.75} />}
              </button>
              <div className="w-px h-4 bg-subtle mx-0.5" />
              <ToolbarLeftGroup />
            </div>
            <ToolbarCenterGroup />
            <div className="flex items-center justify-end min-w-0">
              <ToolbarRightGroup />
            </div>
          </div>

          {/* Editor body */}
          <div className="flex-1 flex min-h-0">
            <ProjectPanel />

            <div className="min-w-0 flex-1 flex flex-col min-h-0">
              {/* Main content */}
              <div data-testid="editor-main" className="flex-1 flex min-h-0">
                {/* Theme panel — docked left of viewport */}
                {themePanelOpen && (
                  <ThemeTweakerPanel onClose={() => setThemePanelOpen(false)} activeTheme={theme} />
                )}

                <Viewport session={session} />
              </div>

              <AssetBrowser />
            </div>

            {/* Sidebar resize handle visual */}
            <div className="w-px bg-subtle shrink-0" />

            {/* Right sidebar */}
            <div
              data-testid="right-sidebar"
              className="w-sidebar shrink-0 flex flex-col bg-panel min-h-0"
            >
              <div className="shrink-0 overflow-y-auto border-b border-subtle" style={{ maxHeight: "34%" }}>
                <SceneHierarchy />
              </div>
              <div className="flex-1 overflow-y-auto min-h-0">
                <EntityInspector />
              </div>
            </div>
          </div>
        </div>
        </AssetInspectorProvider>
      </EditorReactBridge>
    </EditorContext.Provider>
  );
}
