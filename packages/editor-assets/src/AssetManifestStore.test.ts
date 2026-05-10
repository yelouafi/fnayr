import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import type { AssetLoader } from "@fnayr/assets";
import { AssetUriResolver } from "./AssetUriResolver";
import {
  AssetManifestStore,
  DEFAULT_ASSET_MANIFEST_PATH,
} from "./AssetManifestStore";
import { normalizeProjectSceneAssetReferencesForSave } from "./projectSceneAssets";
import type { ProjectFolder } from "./ProjectFolder";

function makeProjectFolder(files: Record<string, string> = {}): ProjectFolder {
  const data = new Map(Object.entries(files));
  return {
    isOpen: true,
    getFile: vi.fn(async (path: string) => {
      const value = data.get(path);
      if (value === undefined) {
        throw new Error(`Failed to get file: ${path}`);
      }
      return {
        text: async () => value,
      } as File;
    }),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      data.set(path, text);
    }),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeMutableProjectFolder(
  files: Record<string, string> = {},
  initialOpen = false
): { folder: ProjectFolder; setOpen: (isOpen: boolean) => void } {
  const data = new Map(Object.entries(files));
  const listeners = new Set<() => void>();
  let isOpen = initialOpen;
  const folder = {
    get isOpen() {
      return isOpen;
    },
    getFile: vi.fn(async (path: string) => {
      const value = data.get(path);
      if (value === undefined) {
        throw new Error(`Failed to get file: ${path}`);
      }
      return {
        text: async () => value,
      } as File;
    }),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      data.set(path, text);
    }),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;

  return {
    folder,
    setOpen: (nextOpen: boolean) => {
      isOpen = nextOpen;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

function deferredLoader() {
  const loader: AssetLoader<unknown> = {
    load: vi.fn(() => new Promise(() => {})),
    dispose: vi.fn(),
  };
  return loader;
}

describe("AssetManifestStore", () => {
  it("loads and parses the project asset manifest", async () => {
    const folder = makeProjectFolder({
      [DEFAULT_ASSET_MANIFEST_PATH]: JSON.stringify({
        assets: [
          {
            id: "mat",
            type: "material",
            uri: "materials/mat.json",
          },
        ],
      }),
    });
    const assetManager = new AssetManager();
    const projectResolver = new AssetUriResolver(folder);
    const store = new AssetManifestStore(folder, assetManager, projectResolver);

    await expect(store.load()).resolves.toBe(true);

    expect(store.issues).toEqual([]);
    expect(store.manifest.assets[0]).toMatchObject({
      id: "mat",
      label: "mat",
      type: "material",
      uri: "materials/mat.json",
    });
  });

  it("loads the project asset manifest when the project folder opens", async () => {
    const { folder, setOpen } = makeMutableProjectFolder({
      [DEFAULT_ASSET_MANIFEST_PATH]: JSON.stringify({
        assets: [
          {
            id: "mat",
            type: "material",
            uri: "materials/mat.json",
          },
        ],
      }),
    });
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    setOpen(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(store.manifest.assets[0]).toMatchObject({
      id: "mat",
      uri: "materials/mat.json",
    });
  });

  it("keeps stable scene asset refs resolvable after project folder reopen", async () => {
    const { folder, setOpen } = makeMutableProjectFolder({
      [DEFAULT_ASSET_MANIFEST_PATH]: JSON.stringify({
        version: 1,
        assets: [
          {
            id: "models-robot",
            type: "glb",
            uri: "models/Robot.glb",
            label: "Robot",
            tags: [],
            dependencies: [],
            meta: {},
          },
        ],
      }),
    });
    const assetManager = new AssetManager();
    const store = new AssetManifestStore(
      folder,
      assetManager,
      new AssetUriResolver(folder)
    );

    setOpen(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const scene = normalizeProjectSceneAssetReferencesForSave(
      {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "models/Robot.glb",
        },
      },
      store
    ).data;

    expect(scene.asset.uri).toBe("asset:models-robot");

    setOpen(false);
    expect(store.resolveCatalogUri("asset:models-robot")).toBe(
      "asset:models-robot"
    );

    setOpen(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(store.resolveCatalogUri(scene.asset.uri)).toBe("models/Robot.glb");
    await expect(
      assetManager.uriResolver?.(scene.asset.uri, { type: "glb" })
    ).resolves.toBe("/api/assets/file/models/Robot.glb");
  });

  it("keeps an empty manifest when the project manifest is missing", async () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    await expect(store.load()).resolves.toBe(false);

    expect(store.manifest).toEqual({ version: 1, assets: [] });
    expect(store.issues).toEqual([]);
  });

  it("records invalid JSON as a manifest issue", async () => {
    const folder = makeProjectFolder({
      [DEFAULT_ASSET_MANIFEST_PATH]: "{ nope",
    });
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    await expect(store.load()).resolves.toBe(false);

    expect(store.manifest).toEqual({ version: 1, assets: [] });
    expect(store.issues[0]).toMatchObject({
      path: "$",
    });
    expect(store.issues[0].message).toContain("Invalid asset manifest JSON");
  });

  it("saves the normalized manifest JSON through the project folder", async () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });
    await store.save();

    expect(folder.writeTextFile).toHaveBeenCalledWith(
      DEFAULT_ASSET_MANIFEST_PATH,
      expect.stringContaining('"id": "mat"'),
      "application/json"
    );
  });

  it("creates stable catalog entries for imported project assets", async () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    const entry = store.upsertImportedAsset({
      uri: "models/Robot.glb",
      type: "glb",
    });
    await store.save();

    expect(entry).toMatchObject({
      id: "models-robot",
      label: "Robot",
      type: "glb",
      uri: "models/Robot.glb",
      dependencies: [],
      meta: {},
    });
    expect(store.getStableUriForPath("models/Robot.glb")).toBe(
      "asset:models-robot"
    );
    expect(store.resolveCatalogUri("asset:models-robot")).toBe(
      "models/Robot.glb"
    );
    expect(folder.writeTextFile).toHaveBeenCalledWith(
      DEFAULT_ASSET_MANIFEST_PATH,
      expect.stringContaining('"id": "models-robot"'),
      "application/json"
    );
  });

  it("stores imported asset metadata on catalog entries", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    const entry = store.upsertImportedAsset({
      uri: "models/Robot.glb",
      type: "glb",
      meta: {
        gltf: {
          version: 1,
          counts: { mesh: 1 },
        },
      },
    });

    expect(entry.meta).toEqual({
      gltf: {
        version: 1,
        counts: { mesh: 1 },
      },
    });
  });

  it("updates imported assets by uri without duplicating entries", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    store.upsertImportedAsset({
      uri: "textures/base.png",
      type: "texture",
      label: "Base",
    });
    const updated = store.upsertImportedAsset({
      uri: "textures/base.png",
      type: "texture",
    });

    expect(updated.id).toBe("textures-base");
    expect(updated.label).toBe("Base");
    expect(store.getEntriesByUri("textures/base.png")).toHaveLength(1);
  });

  it("deduplicates generated ids when paths produce the same slug", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    const first = store.upsertImportedAsset({
      uri: "foo-bar.png",
      type: "texture",
    });
    const second = store.upsertImportedAsset({
      uri: "foo/bar.png",
      type: "texture",
    });

    expect(first.id).toBe("foo-bar");
    expect(second.id).toBe("foo-bar-2");
  });

  it("finds manifest references to a project asset uri", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ id: "base" }],
        },
        {
          id: "base",
          type: "texture",
          uri: "textures/base.png",
        },
      ],
    });

    expect(
      store
        .findReferencesToUri("textures/base.png")
        .map((ref) => `${ref.entry.id}:${ref.kind}`)
    ).toEqual(["mat:dependency", "base:entry"]);
  });

  it("removes manifest entries owned by a project asset uri", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ id: "base" }],
        },
        {
          id: "base",
          type: "texture",
          uri: "textures/base.png",
        },
      ],
    });

    expect(store.removeEntriesByUri("textures/base.png")).toHaveLength(1);

    expect(store.getEntry("base")).toBeUndefined();
    expect(store.hasIssues).toBe(true);
    expect(store.issues[0].message).toContain(
      'Unknown asset dependency id "base"'
    );
  });

  it("renames manifest entry uris while preserving stable ids", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ uri: "textures/base.png" }],
        },
        {
          id: "base",
          type: "texture",
          uri: "textures/base.png",
          label: "base",
        },
      ],
    });

    expect(
      store.renameUri("textures/base.png", "textures/renamed.png")
    ).toMatchObject([{ id: "base", uri: "textures/renamed.png" }]);
    expect(store.getEntry("base")).toMatchObject({
      id: "base",
      uri: "textures/renamed.png",
      label: "renamed",
    });
    expect(store.getEntry("mat")?.dependencies).toEqual([
      { uri: "textures/renamed.png" },
    ]);
    expect(store.resolveCatalogUri("asset:base")).toBe("textures/renamed.png");
  });

  it("updates generated material labels when renamed", () => {
    const folder = makeProjectFolder();
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "materials-box-material",
          type: "material",
          uri: "materials/box.material.json",
          label: "Box Material",
        },
        {
          id: "materials-painted-metal",
          type: "material",
          uri: "materials/painted-metal.material.json",
          label: "Painted Metal",
        },
        {
          id: "materials-custom",
          type: "material",
          uri: "materials/custom.material.json",
          label: "Hand Authored Label",
        },
      ],
    });

    store.renameUri(
      "materials/box.material.json",
      "materials/red-box.material.json"
    );
    store.renameUri(
      "materials/painted-metal.material.json",
      "materials/blue-metal.material.json"
    );
    store.renameUri(
      "materials/custom.material.json",
      "materials/renamed-custom.material.json"
    );

    expect(store.getEntry("materials-box-material")).toMatchObject({
      uri: "materials/red-box.material.json",
      label: "Red Box Material",
    });
    expect(store.getEntry("materials-painted-metal")).toMatchObject({
      uri: "materials/blue-metal.material.json",
      label: "Blue Metal",
    });
    expect(store.getEntry("materials-custom")).toMatchObject({
      uri: "materials/renamed-custom.material.json",
      label: "Hand Authored Label",
    });
  });

  it("composes stable manifest URIs with the project folder resolver", async () => {
    const folder = makeProjectFolder();
    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader);
    const store = new AssetManifestStore(
      folder,
      assetManager,
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });

    assetManager.request("material", "asset:mat");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(materialLoader.load).toHaveBeenCalledWith(
      "/api/assets/file/materials/mat.json",
      undefined
    );
  });

  it("preloads stable graph refs and releases tracked warmups on dispose", () => {
    const folder = makeProjectFolder();
    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    const textureLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader);
    assetManager.registerLoader("texture", textureLoader);
    const store = new AssetManifestStore(
      folder,
      assetManager,
      new AssetUriResolver(folder)
    );

    store.setRaw({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ id: "base" }],
        },
        {
          id: "base",
          type: "texture",
          uri: "textures/base.png",
        },
      ],
    });

    const warmup = store.preload("mat");

    expect(warmup.requested.map((request) => request.key)).toEqual([
      "material::asset:mat",
      "texture::asset:base",
    ]);
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "asset:mat"))
        ?.refCount
    ).toBe(1);

    store.dispose();

    expect(
      assetManager.peek(AssetManager.cacheKey("material", "asset:mat"))
    ).toBeUndefined();
  });
});
