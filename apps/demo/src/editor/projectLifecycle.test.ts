import { describe, expect, it, vi } from "vitest";
import {
  ProjectLifecycleController,
  projectLifecycleStatusLabel,
  type ProjectLifecycleState,
} from "./projectLifecycle";
import type { ProjectFolder } from "@fnayr/editor-assets";

function projectFolder(openResult = true): ProjectFolder {
  let open = false;
  return {
    get isOpen() {
      return open;
    },
    name: null,
    assetRootName: null,
    status: "closed",
    lastError: null,
    metadata: null,
    open: vi.fn(async () => {
      open = openResult;
      return openResult;
    }),
    restore: vi.fn(async () => {
      open = openResult;
      return openResult;
    }),
    close: vi.fn(() => {
      open = false;
    }),
    getFile: vi.fn(),
    deleteFile: vi.fn(),
    renameFile: vi.fn(),
    writeFile: vi.fn(),
    writeTextFile: vi.fn(),
    createObjectURL: vi.fn(),
    importFile: vi.fn(),
    listTree: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

describe("ProjectLifecycleController", () => {
  it("prepares assets and opens the last scene after opening a project", async () => {
    const folder = projectFolder();
    const loadAssetManifest = vi.fn(async () => undefined);
    const prepareEditorMaterials = vi.fn(async () => undefined);
    const openLastScene = vi.fn(async () => true);
    const lifecycle = new ProjectLifecycleController({
      projectFolder: folder,
      loadAssetManifest,
      prepareEditorMaterials,
      openLastScene,
    });

    await expect(lifecycle.openProjectFolder()).resolves.toBe(true);

    expect(folder.open).toHaveBeenCalledOnce();
    expect(loadAssetManifest).toHaveBeenCalledOnce();
    expect(prepareEditorMaterials).toHaveBeenCalledOnce();
    expect(openLastScene).toHaveBeenCalledOnce();
    expect(lifecycle.getState()).toEqual({
      phase: "idle",
      step: "ready",
      lastError: null,
      readyVersion: 1,
    });
  });

  it("keeps preparation errors visible", async () => {
    const folder = projectFolder();
    const lifecycle = new ProjectLifecycleController({
      projectFolder: folder,
      loadAssetManifest: vi.fn(async () => {
        throw new Error("Manifest failed");
      }),
      prepareEditorMaterials: vi.fn(async () => undefined),
      openLastScene: vi.fn(async () => true),
    });

    await expect(lifecycle.openProjectFolder()).resolves.toBe(false);

    expect(lifecycle.getState()).toEqual({
      phase: "idle",
      step: "loading-manifest",
      lastError: "Manifest failed",
      readyVersion: 0,
    });
  });

  it("publishes readable status labels for each lifecycle step", async () => {
    const folder = projectFolder();
    const states: ProjectLifecycleState[] = [];
    const lifecycle = new ProjectLifecycleController({
      projectFolder: folder,
      loadAssetManifest: vi.fn(async () => undefined),
      prepareEditorMaterials: vi.fn(async () => undefined),
      openLastScene: vi.fn(async () => true),
    });
    lifecycle.subscribe(() => {
      states.push(lifecycle.getState());
    });

    await expect(lifecycle.openProjectFolder()).resolves.toBe(true);

    expect(states.map(projectLifecycleStatusLabel)).toEqual([
      "Opening project folder...",
      "Loading asset manifest...",
      "Preparing editor materials...",
      "Opening last scene...",
      "Project ready",
    ]);
  });

  it("keeps the failed step and exposes the error as the status label", async () => {
    const folder = projectFolder();
    const lifecycle = new ProjectLifecycleController({
      projectFolder: folder,
      loadAssetManifest: vi.fn(async () => undefined),
      prepareEditorMaterials: vi.fn(async () => {
        throw new Error("Editor material catalog is invalid");
      }),
      openLastScene: vi.fn(async () => true),
    });

    await expect(lifecycle.openProjectFolder()).resolves.toBe(false);

    expect(lifecycle.getState()).toMatchObject({
      phase: "idle",
      step: "preparing-editor-materials",
      lastError: "Editor material catalog is invalid",
    });
    expect(projectLifecycleStatusLabel(lifecycle.getState())).toBe(
      "Editor material catalog is invalid"
    );
  });
});
