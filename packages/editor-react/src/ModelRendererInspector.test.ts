import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { AssetUriResolver } from "@fnayr/editor-assets";
import { AssetManifestStore } from "@fnayr/editor-assets";
import type { ProjectFolder } from "@fnayr/editor-assets";
import {
  getModelMaterialOverrides,
  getModelMaterialSlots,
  getModelRendererSummary,
  nextModelRendererWithMaterialOverride,
} from "./ModelRendererInspector";
import type { ModelRendererData } from "@fnayr/three-engine";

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

describe("ModelRendererInspector", () => {
  it("summarizes model asset metadata and override counts", () => {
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
          id: "models-soldier",
          type: "glb",
          uri: "models/Soldier.glb",
          label: "Soldier",
          tags: [],
          dependencies: [],
          meta: {
            gltf: {
              version: 1,
              subAssets: [
                {
                  id: "node/Root",
                  kind: "node",
                  index: 0,
                  label: "Root",
                  mesh: 0,
                },
                {
                  id: "mesh/Body",
                  kind: "mesh",
                  index: 0,
                  label: "Body",
                  materialIndices: [0],
                },
                {
                  id: "mesh/Rifle",
                  kind: "mesh",
                  index: 1,
                  label: "Rifle",
                  materialIndices: [1],
                },
                {
                  id: "material/Cloth",
                  kind: "material",
                  index: 0,
                  label: "Cloth",
                },
                {
                  id: "material/Metal",
                  kind: "material",
                  index: 1,
                  label: "Metal",
                },
              ],
            },
          },
        },
      ],
    });
    const modelRenderer: ModelRendererData = {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "asset:models-soldier",
        sub: "node/Root",
        options: {
          materialOverrides: {
            "mesh/Body": {
              kind: "material",
              type: "material",
              uri: "asset:materials-painted",
            },
          },
        },
      },
    };

    expect(getModelRendererSummary(modelRenderer, store)).toEqual({
      label: "Soldier",
      uri: "asset:models-soldier",
      resolvedUri: "models/Soldier.glb",
      source: "models/Soldier.glb",
      sub: "node/Root",
      subLabel: "Root",
      meshCount: 2,
      materialCount: 2,
      overrideCount: 1,
      overrideTargetCount: 2,
    });

    expect(getModelMaterialSlots(modelRenderer, store)).toEqual([
      { id: "mesh/Body", label: "Body", sourceLabel: "Cloth" },
      { id: "mesh/Rifle", label: "Rifle", sourceLabel: "Metal" },
    ]);
  });

  it("sets and clears model material overrides without losing other asset options", () => {
    const modelRenderer: ModelRendererData = {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "asset:models-soldier",
        options: {
          materialOverrides: {
            "mesh/Body": {
              kind: "standard",
              color: [0.8, 0.8, 0.8, 1],
              roughness: 0.5,
              metalness: 0,
            },
          },
          variant: "winter",
        } as ModelRendererData["asset"]["options"],
      },
    };

    const next = nextModelRendererWithMaterialOverride(
      modelRenderer,
      "mesh/Rifle",
      {
        kind: "material",
        type: "material",
        uri: "asset:materials-rifle",
      }
    );

    expect(getModelMaterialOverrides(next)).toMatchObject({
      "mesh/Body": { kind: "standard" },
      "mesh/Rifle": {
        kind: "material",
        uri: "asset:materials-rifle",
      },
    });
    expect((next.asset.options as Record<string, unknown>).variant).toBe(
      "winter"
    );

    const clearedOne = nextModelRendererWithMaterialOverride(
      next,
      "mesh/Body",
      undefined
    );
    expect(Object.keys(getModelMaterialOverrides(clearedOne))).toEqual([
      "mesh/Rifle",
    ]);

    const clearedAll = nextModelRendererWithMaterialOverride(
      clearedOne,
      "mesh/Rifle",
      undefined
    );
    expect(getModelMaterialOverrides(clearedAll)).toEqual({});
    expect(clearedAll.asset.options).toEqual({ variant: "winter" });
  });

  it("removes empty model asset options after clearing the last override", () => {
    const modelRenderer: ModelRendererData = {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "asset:models-soldier",
        options: {
          materialOverrides: {
            "mesh/Body": {
              kind: "material",
              type: "material",
              uri: "asset:materials-body",
            },
          },
        },
      },
    };

    const cleared = nextModelRendererWithMaterialOverride(
      modelRenderer,
      "mesh/Body",
      undefined
    );

    expect(cleared.asset.options).toBeUndefined();
  });
});
