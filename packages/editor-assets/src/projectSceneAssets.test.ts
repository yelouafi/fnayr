import { describe, expect, it } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { AssetManifestStore } from "./AssetManifestStore";
import { AssetUriResolver } from "./AssetUriResolver";
import type { ProjectFolder } from "./ProjectFolder";
import { normalizeProjectSceneAssetReferencesForSave } from "./projectSceneAssets";

function makeProjectFolder(): ProjectFolder {
  return {
    isOpen: true,
    getFile: async () => {
      throw new Error("not implemented");
    },
    writeTextFile: async () => undefined,
    createObjectURL: (path: string) => `/api/assets/file/${path}`,
    subscribe: () => () => undefined,
    getSnapshot: () => 0,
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
        id: "models-robot",
        type: "glb",
        uri: "models/Robot.glb",
        label: "Robot",
        tags: [],
        dependencies: [],
        meta: {},
      },
      {
        id: "textures-albedo",
        type: "texture",
        uri: "textures/albedo.png",
        label: "Albedo",
        tags: [],
        dependencies: [],
        meta: {},
      },
    ],
  });
  return store;
}

describe("project scene asset save normalization", () => {
  it("rewrites project-relative asset paths to stable manifest refs", () => {
    const store = makeStore();
    const scene = {
      version: 1,
      entities: [
        {
          id: 1,
          components: {
            ModelRenderer: {
              asset: {
                kind: "asset",
                type: "glb",
                uri: "models/Robot.glb",
                sub: "",
                options: {},
              },
            },
            MeshRenderer: {
              material: {
                kind: "standard",
                baseColorTexture: {
                  kind: "asset",
                  type: "texture",
                  uri: "textures/albedo.png",
                  sub: "",
                  options: {},
                },
              },
            },
          },
        },
      ],
    };

    const result = normalizeProjectSceneAssetReferencesForSave(scene, store);

    expect(result.changed).toBe(2);
    expect(result.issues).toEqual([]);
    expect(result.data.entities[0]?.components.ModelRenderer.asset.uri).toBe(
      "asset:models-robot"
    );
    expect(
      result.data.entities[0]?.components.MeshRenderer.material.baseColorTexture.uri
    ).toBe("asset:textures-albedo");
    expect(scene.entities[0]?.components.ModelRenderer.asset.uri).toBe(
      "models/Robot.glb"
    );
  });

  it("keeps stable and unknown project-relative refs while reporting temporary refs", () => {
    const result = normalizeProjectSceneAssetReferencesForSave(
      {
        model: { uri: "asset:models-robot" },
        legacyRelative: { uri: "models/legacy.glb" },
        previewBlob: { uri: "blob:http://localhost/123" },
        serverUrl: { uri: "/api/assets/file/textures/albedo.png" },
      },
      makeStore()
    );

    expect(result.data.model.uri).toBe("asset:models-robot");
    expect(result.data.legacyRelative.uri).toBe("models/legacy.glb");
    expect(result.changed).toBe(0);
    expect(result.issues).toMatchObject([
      {
        kind: "temporary-uri",
        path: "$.previewBlob.uri",
      },
      {
        kind: "temporary-uri",
        path: "$.serverUrl.uri",
      },
    ]);
  });
});
