import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { AssetManifestStore, AssetUriResolver } from "@fnayr/editor-assets";
import type { ProjectFolder } from "@fnayr/editor-assets";
import { getAssetPickerOptions } from "./AssetRefField";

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

describe("AssetRefField helpers", () => {
  it("builds searchable asset-type picker options with stable refs", () => {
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
          id: "models-robot",
          type: "glb",
          uri: "models/robot.glb",
          label: "Robot",
          tags: [],
          dependencies: [],
          meta: {},
        },
        {
          id: "models-soldier",
          type: "glb",
          uri: "models/soldier.glb",
          label: "Soldier",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });

    expect(getAssetPickerOptions(store, "glb")).toEqual([
      {
        id: "models-robot",
        label: "Robot",
        path: "models/robot.glb",
        stableUri: "asset:models-robot",
        selected: false,
      },
      {
        id: "models-soldier",
        label: "Soldier",
        path: "models/soldier.glb",
        stableUri: "asset:models-soldier",
        selected: false,
      },
    ]);

    expect(getAssetPickerOptions(store, "glb", "sold", "models/soldier.glb"))
      .toEqual([
        {
          id: "models-soldier",
          label: "Soldier",
          path: "models/soldier.glb",
          stableUri: "asset:models-soldier",
          selected: true,
        },
      ]);
  });
});
