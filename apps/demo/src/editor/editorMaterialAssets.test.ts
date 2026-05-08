import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "../engine/assets";
import { AssetManifestStore } from "./AssetManifestStore";
import { AssetUriResolver } from "./AssetUriResolver";
import {
  editorMaterialAssetSpecs,
  ensureEditorMaterialAssets,
  getEditorMaterialGraph,
} from "./editorMaterialAssets";
import type { ProjectFolder } from "./ProjectFolder";

function makeProjectFolder(existingFiles = new Set<string>()): ProjectFolder {
  return {
    isOpen: true,
    getFile: vi.fn(async (path: string) => {
      if (!existingFiles.has(path)) {
        throw new Error("Not found");
      }
      return new File(["{}"], path, { type: "application/json" });
    }),
    writeTextFile: vi.fn(async () => {}),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeStore(folder: ProjectFolder): AssetManifestStore {
  return new AssetManifestStore(
    folder,
    new AssetManager(),
    new AssetUriResolver(folder)
  );
}

describe("editor material assets", () => {
  it("seeds default editor material files and manifest entries", async () => {
    const folder = makeProjectFolder();
    const store = makeStore(folder);

    const graphs = await ensureEditorMaterialAssets(folder, store);

    expect(graphs.box).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:materials-box-material",
    });
    expect(graphs.ground).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:materials-ground-material",
    });
    expect(folder.writeTextFile).toHaveBeenCalledWith(
      editorMaterialAssetSpecs.box.path,
      expect.stringContaining('"color": ['),
      "application/json"
    );
    expect(folder.writeTextFile).toHaveBeenCalledWith(
      "assets/asset-manifest.json",
      expect.any(String),
      "application/json"
    );
    expect(store.getEntryByUri(editorMaterialAssetSpecs.default.path))
      .toMatchObject({
        label: "Default Material",
        type: "material",
        meta: {
          editorGenerated: true,
          owner: "default-scene",
          protected: true,
        },
      });
  });

  it("does not overwrite existing material files while restoring manifest refs", async () => {
    const existingFiles = new Set(
      Object.values(editorMaterialAssetSpecs).map((spec) => spec.path)
    );
    const folder = makeProjectFolder(existingFiles);
    const store = makeStore(folder);

    await ensureEditorMaterialAssets(folder, store);

    expect(folder.writeTextFile).toHaveBeenCalledTimes(1);
    expect(folder.writeTextFile).toHaveBeenCalledWith(
      "assets/asset-manifest.json",
      expect.any(String),
      "application/json"
    );
  });

  it("falls back to embedded material data when the project is closed", () => {
    const folder = {
      ...makeProjectFolder(),
      isOpen: false,
    } as unknown as ProjectFolder;
    const store = makeStore(folder);

    const graph = getEditorMaterialGraph(store, "default", false);

    expect(graph).toMatchObject({
      kind: "standard",
      color: [0.8, 0.8, 0.8, 1],
    });
  });
});
