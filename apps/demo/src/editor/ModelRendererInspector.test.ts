import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "../engine/assets";
import { AssetUriResolver } from "./AssetUriResolver";
import { AssetManifestStore } from "./AssetManifestStore";
import type { ProjectFolder } from "./ProjectFolder";
import { getModelRendererSummary } from "./ModelRendererInspector";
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
                { id: "mesh/Body", kind: "mesh", index: 0, label: "Body" },
                { id: "mesh/Rifle", kind: "mesh", index: 1, label: "Rifle" },
                {
                  id: "material/Cloth",
                  kind: "material",
                  index: 0,
                  label: "Cloth",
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
      sub: "node/Root",
      meshCount: 2,
      materialCount: 1,
      overrideCount: 1,
      overrideTargetCount: 2,
    });
  });
});
