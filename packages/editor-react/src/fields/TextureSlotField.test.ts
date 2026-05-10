import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { AssetManifestStore, AssetUriResolver } from "@fnayr/editor-assets";
import type { ProjectFolder } from "@fnayr/editor-assets";
import { getTextureAssetPickerOptions } from "./TextureSlotField";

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
  return new AssetManifestStore(
    folder,
    new AssetManager(),
    new AssetUriResolver(folder)
  );
}

describe("TextureSlotField helpers", () => {
  it("builds searchable texture-only picker options with stable refs", () => {
    const store = makeStore();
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
        {
          id: "textures-blue",
          type: "texture",
          uri: "textures/blue.png",
          label: "Blue Albedo",
          tags: [],
          dependencies: [],
          meta: {},
        },
        {
          id: "textures-red",
          type: "texture",
          uri: "textures/red.png",
          label: "Red Albedo",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });

    expect(getTextureAssetPickerOptions(store)).toEqual([
      {
        id: "textures-blue",
        label: "Blue Albedo",
        path: "textures/blue.png",
        stableUri: "asset:textures-blue",
        selected: false,
      },
      {
        id: "textures-red",
        label: "Red Albedo",
        path: "textures/red.png",
        stableUri: "asset:textures-red",
        selected: false,
      },
    ]);

    expect(
      getTextureAssetPickerOptions(store, "red", "asset:textures-red")
    ).toEqual([
      {
        id: "textures-red",
        label: "Red Albedo",
        path: "textures/red.png",
        stableUri: "asset:textures-red",
        selected: true,
      },
    ]);
  });
});
