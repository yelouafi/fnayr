import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { AssetUriResolver } from "@fnayr/editor-assets";
import { AssetManifestStore } from "@fnayr/editor-assets";
import {
  defaultMaterialGraph,
  describeMaterialGraph,
  getMaterialAssetPickerOptions,
} from "./MaterialSlotEditor";
import type { ProjectFolder } from "@fnayr/editor-assets";

function makeProjectFolder(): ProjectFolder {
  return {
    isOpen: true,
    getFile: vi.fn(),
    writeTextFile: vi.fn(),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeStore(): AssetManifestStore {
  const folder = makeProjectFolder();
  const store = new AssetManifestStore(
    folder,
    new AssetManager(),
    new AssetUriResolver(folder)
  );
  store.setManifest({
    version: 1,
    assets: [
      {
        id: "materials-painted",
        type: "material",
        uri: "materials/painted.material.json",
        label: "Painted Metal",
        tags: [],
        dependencies: [],
        meta: {},
      },
    ],
  });
  return store;
}

describe("MaterialSlotEditor helpers", () => {
  it("creates the fallback standard material graph for required mesh slots", () => {
    expect(defaultMaterialGraph()).toMatchObject({
      kind: "standard",
      roughness: 0.5,
      metalness: 0,
    });
  });

  it("describes embedded standard materials by texture usage", () => {
    const store = makeStore();

    expect(
      describeMaterialGraph(
        {
          kind: "standard",
          color: [0.8, 0.8, 0.8, 1],
          roughness: 0.5,
          metalness: 0,
        },
        store
      )
    ).toBe("Embedded standard");

    expect(
      describeMaterialGraph(
        {
          kind: "standard",
          color: [0.8, 0.8, 0.8, 1],
          roughness: 0.5,
          metalness: 0,
          baseColorTexture: {
            kind: "asset",
            type: "texture",
            uri: "textures/albedo.png",
          },
          normalTexture: {
            kind: "asset",
            type: "texture",
            uri: "textures/normal.png",
          },
        },
        store
      )
    ).toBe("Embedded standard, 2 textures");
  });

  it("describes material asset refs using catalog labels", () => {
    const store = makeStore();

    expect(
      describeMaterialGraph(
        {
          kind: "material",
          type: "material",
          uri: "asset:materials-painted",
        },
        store
      )
    ).toBe("Material asset, Painted Metal");
  });

  it("describes missing material asset refs without exposing stable ids", () => {
    const store = makeStore();

    expect(
      describeMaterialGraph(
        {
          kind: "material",
          type: "material",
          uri: "asset:materials-missing",
        },
        store
      )
    ).toBe("Material asset, Missing material");
  });

  it("describes material asset refs with the renamed generated label", () => {
    const store = makeStore();
    store.setManifest({
      version: 1,
      assets: [
        {
          id: "materials-box-material",
          type: "material",
          uri: "materials/box.material.json",
          label: "Box Material",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });

    store.renameUri(
      "materials/box.material.json",
      "materials/red-box.material.json"
    );

    expect(
      describeMaterialGraph(
        {
          kind: "material",
          type: "material",
          uri: "asset:materials-box-material",
        },
        store
      )
    ).toBe("Material asset, Red Box Material");
  });

  it("builds searchable material-only picker options with stable refs", () => {
    const store = makeStore();
    store.setManifest({
      version: 1,
      assets: [
        {
          id: "textures-albedo",
          type: "texture",
          uri: "textures/albedo.png",
          label: "albedo",
          tags: [],
          dependencies: [],
          meta: {},
        },
        {
          id: "materials-blue",
          type: "material",
          uri: "materials/blue.material.json",
          label: "Blue Paint",
          tags: [],
          dependencies: [],
          meta: {},
        },
        {
          id: "materials-red",
          type: "material",
          uri: "materials/red.material.json",
          label: "Red Paint",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });

    expect(getMaterialAssetPickerOptions(store)).toEqual([
      {
        id: "materials-blue",
        label: "Blue Paint",
        path: "materials/blue.material.json",
        stableUri: "asset:materials-blue",
        selected: false,
      },
      {
        id: "materials-red",
        label: "Red Paint",
        path: "materials/red.material.json",
        stableUri: "asset:materials-red",
        selected: false,
      },
    ]);

    expect(
      getMaterialAssetPickerOptions(store, "red", "materials/red.material.json")
    ).toEqual([
      {
        id: "materials-red",
        label: "Red Paint",
        path: "materials/red.material.json",
        stableUri: "asset:materials-red",
        selected: true,
      },
    ]);
  });
});
