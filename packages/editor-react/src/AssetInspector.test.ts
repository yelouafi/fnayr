import { describe, expect, it } from "vitest";
import type { AssetDiagnostic } from "@fnayr/editor-assets";
import type { AssetUsage } from "@fnayr/editor-core";
import {
  diagnosticsForUsage,
  getGltfInspectorSummary,
  materialAssetRefForSelection,
  usageQueryForAsset,
} from "./AssetInspector";

function diagnostic(
  input: Partial<AssetDiagnostic> = {}
): AssetDiagnostic {
  return {
    entity: 1,
    componentType: "ModelRenderer",
    path: ["asset"],
    pathKey: "asset",
    label: "asset",
    key: "glb::models/Soldier.glb",
    type: "glb",
    uri: "asset:models-soldier",
    resolvedUri: "models/Soldier.glb",
    status: "ready",
    slotStatus: "active",
    cacheStatus: "ready",
    refCount: 1,
    error: null,
    ...input,
  };
}

const usage: AssetUsage = {
  entity: 1,
  entityName: "Soldier",
  componentType: "ModelRenderer",
  path: ["asset"],
  pathKey: "asset",
  uri: "asset:models-soldier",
};

describe("AssetInspector helpers", () => {
  it("summarizes GLB metadata for the model inspector", () => {
    expect(
      getGltfInspectorSummary({
        counts: {
          scene: 1,
          node: 3,
          mesh: 2,
          material: 4,
          animation: 1,
        },
      })
    ).toEqual({
      indexed: true,
      sceneCount: 1,
      nodeCount: 3,
      meshCount: 2,
      materialCount: 4,
      animationCount: 1,
    });

    expect(
      getGltfInspectorSummary({
        subAssets: [
          { kind: "mesh" },
          { kind: "mesh" },
          { kind: "material" },
        ],
      })
    ).toMatchObject({
      indexed: true,
      meshCount: 2,
      materialCount: 1,
      animationCount: 0,
    });
  });

  it("builds a material asset ref from the inspected material file", () => {
    expect(
      materialAssetRefForSelection({
        kind: "file",
        path: "materials/painted.material.json",
        name: "painted.material.json",
        assetType: "material",
        stableUri: "asset:materials-painted-material",
      })
    ).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:materials-painted-material",
    });

    expect(
      materialAssetRefForSelection({
        kind: "file",
        path: "textures/albedo.png",
        name: "albedo.png",
        assetType: "texture",
        stableUri: "asset:textures-albedo",
      })
    ).toBeNull();
  });

  it("builds usage queries for file and subasset selections", () => {
    expect(
      usageQueryForAsset({
        kind: "file",
        path: "models/Soldier.glb",
        name: "Soldier.glb",
        assetType: "glb",
        stableUri: "asset:models-soldier",
      })
    ).toEqual({
      uris: ["models/Soldier.glb", "asset:models-soldier"],
    });

    expect(
      usageQueryForAsset({
        kind: "subasset",
        path: "models/Soldier.glb/mesh/Body",
        name: "Body",
        parentPath: "models/Soldier.glb",
        parentName: "Soldier.glb",
        stableUri: "asset:models-soldier",
        subId: "mesh/Body",
        subKind: "mesh",
        detail: "Cloth",
      })
    ).toEqual({
      uris: ["models/Soldier.glb", "asset:models-soldier"],
      sub: "mesh/Body",
    });

    expect(
      usageQueryForAsset({
        kind: "folder",
        path: "models",
        name: "models",
        fileCount: 1,
        itemCount: 1,
      })
    ).toBeNull();
  });

  it("matches diagnostics to usages by entity, component, uri, resolved uri, and sub asset", () => {
    const matching = diagnostic();
    const matchingResolved = diagnostic({
      uri: "models/Soldier.glb",
      resolvedUri: "asset:models-soldier",
    });
    const wrongEntity = diagnostic({ entity: 2 });
    const wrongComponent = diagnostic({ componentType: "MeshRenderer" });
    const wrongSub = diagnostic({ sub: "mesh/Rifle" });

    expect(
      diagnosticsForUsage(
        [matching, matchingResolved, wrongEntity, wrongComponent, wrongSub],
        usage
      )
    ).toEqual([matching, matchingResolved]);

    expect(
      diagnosticsForUsage(
        [
          diagnostic({ sub: "mesh/Body" }),
          diagnostic({ sub: "mesh/Rifle" }),
        ],
        { ...usage, sub: "mesh/Body" }
      )
    ).toEqual([diagnostic({ sub: "mesh/Body" })]);
  });
});
