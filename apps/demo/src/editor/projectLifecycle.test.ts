import { describe, expect, it, vi } from "vitest";
import { ProjectLifecycleController } from "./projectLifecycle";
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
    const prepareProject = vi.fn(async () => undefined);
    const openLastScene = vi.fn(async () => true);
    const lifecycle = new ProjectLifecycleController({
      projectFolder: folder,
      prepareProject,
      openLastScene,
    });

    await expect(lifecycle.openProjectFolder()).resolves.toBe(true);

    expect(folder.open).toHaveBeenCalledOnce();
    expect(prepareProject).toHaveBeenCalledOnce();
    expect(openLastScene).toHaveBeenCalledOnce();
    expect(lifecycle.getState()).toEqual({ phase: "idle", lastError: null });
  });

  it("keeps preparation errors visible", async () => {
    const folder = projectFolder();
    const lifecycle = new ProjectLifecycleController({
      projectFolder: folder,
      prepareProject: vi.fn(async () => {
        throw new Error("Manifest failed");
      }),
      openLastScene: vi.fn(async () => true),
    });

    await expect(lifecycle.openProjectFolder()).resolves.toBe(false);

    expect(lifecycle.getState()).toEqual({
      phase: "idle",
      lastError: "Manifest failed",
    });
  });
});
