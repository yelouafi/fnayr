import { describe, expect, it } from "vitest";
import { createWorld } from "../engine/ecs/world";
import { renderingRegistry } from "../engine/rendering/components";
import { findAssetUsageNames, findAssetUsages } from "./AssetReferences";

describe("AssetReferences", () => {
  it("finds URI references across components, nested material graphs, and sub-assets", () => {
    const world = createWorld(renderingRegistry);
    const box = world.createEntity();
    const robot = world.createEntity();

    world.setComponent(box, "Meta", { name: "Box" });
    world.setComponent(box, "MeshRenderer", {
      geometry: {
        kind: "box",
        width: 1,
        height: 1,
        depth: 1,
      },
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "asset:textures-albedo",
        },
      },
      castShadow: false,
      receiveShadow: false,
    });

    world.setComponent(robot, "Meta", { name: "Robot" });
    world.setComponent(robot, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "asset:models-robot",
        sub: "node/RobotRoot",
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
    });

    expect(
      findAssetUsages(world, { uris: ["asset:textures-albedo"] })
    ).toMatchObject([
      {
        entity: box,
        entityName: "Box",
        componentType: "MeshRenderer",
        pathKey: "material.baseColorTexture",
      },
    ]);

    expect(
      findAssetUsages(world, {
        uris: ["asset:models-robot"],
        sub: "node/RobotRoot",
      })
    ).toMatchObject([
      {
        entity: robot,
        entityName: "Robot",
        componentType: "ModelRenderer",
        pathKey: "asset",
      },
    ]);

    expect(
      findAssetUsages(world, {
        uris: ["asset:models-robot"],
        sub: "mesh/RobotMesh",
      })
    ).toEqual([]);

    expect(
      findAssetUsageNames(world, { uris: ["asset:materials-painted"] })
    ).toEqual(["Robot"]);
  });
});
