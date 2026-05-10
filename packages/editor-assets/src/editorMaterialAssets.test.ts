import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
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

  it("falls back to embedded material data when the catalog entry is missing", () => {
    const folder = makeProjectFolder();
    const store = makeStore(folder);

    const graph = getEditorMaterialGraph(store, "default", true);

    expect(graph).toMatchObject({
      kind: "standard",
      color: [0.8, 0.8, 0.8, 1],
    });
  });

  it("can return bootstrap fallback stable refs before the catalog is ready", () => {
    const folder = makeProjectFolder();
    const store = makeStore(folder);

    const graph = getEditorMaterialGraph(store, "default", true, {
      allowMissingCatalogRef: true,
    });

    expect(graph).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:materials-default-material",
    });
  });

  it("resolves default editor materials by stable id after their files move", () => {
    const folder = makeProjectFolder();
    const store = makeStore(folder);
    store.setRaw({
      assets: [
        {
          id: "materials-box-material",
          type: "material",
          uri: "materials/red",
          label: "Red",
        },
      ],
    });

    const graph = getEditorMaterialGraph(store, "box", true);

    expect(graph).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:materials-box-material",
    });
  });

  it("does not recreate a moved default editor material at its original path", async () => {
    const existingFiles = new Set([
      "materials/red",
      editorMaterialAssetSpecs.ground.path,
      editorMaterialAssetSpecs.default.path,
    ]);
    const folder = makeProjectFolder(existingFiles);
    const store = makeStore(folder);
    store.setRaw({
      assets: [
        {
          id: "materials-box-material",
          type: "material",
          uri: "materials/red",
          label: "Red",
        },
        {
          id: "materials-ground-material",
          type: "material",
          uri: editorMaterialAssetSpecs.ground.path,
          label: "Ground Material",
        },
        {
          id: "materials-default-material",
          type: "material",
          uri: editorMaterialAssetSpecs.default.path,
          label: "Default Material",
        },
      ],
    });

    const graphs = await ensureEditorMaterialAssets(folder, store);

    expect(graphs.box).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:materials-box-material",
    });
    expect(store.getEntry("materials-box-material")).toMatchObject({
      uri: "materials/red",
      label: "Red",
    });
    expect(
      store.getEntryByUri(editorMaterialAssetSpecs.box.path)
    ).toBeUndefined();
    expect(folder.writeTextFile).not.toHaveBeenCalled();
  });

  it("restores a moved default editor material at its manifest path", async () => {
    const existingFiles = new Set([
      editorMaterialAssetSpecs.ground.path,
      editorMaterialAssetSpecs.default.path,
    ]);
    const folder = makeProjectFolder(existingFiles);
    const store = makeStore(folder);
    store.setRaw({
      assets: [
        {
          id: "materials-box-material",
          type: "material",
          uri: "materials/red",
          label: "Red",
        },
        {
          id: "materials-ground-material",
          type: "material",
          uri: editorMaterialAssetSpecs.ground.path,
          label: "Ground Material",
        },
        {
          id: "materials-default-material",
          type: "material",
          uri: editorMaterialAssetSpecs.default.path,
          label: "Default Material",
        },
      ],
    });

    await ensureEditorMaterialAssets(folder, store);

    expect(folder.writeTextFile).toHaveBeenCalledWith(
      "materials/red",
      expect.stringContaining('"color": ['),
      "application/json"
    );
    expect(folder.writeTextFile).not.toHaveBeenCalledWith(
      editorMaterialAssetSpecs.box.path,
      expect.any(String),
      expect.any(String)
    );
  });
});
