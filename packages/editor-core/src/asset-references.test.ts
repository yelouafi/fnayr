import { describe, expect, it } from "vitest";
import { createWorld } from "@fnayr/ecs";
import {
  clearAssetReferencesInValue,
  createClearAssetReferencesCommand,
  createReplaceAssetReferencesCommand,
  findAssetUsageNames,
  findAssetUsages,
  replaceAssetReferencesInValue,
} from "./asset-references";
import { testRegistry } from "./test-registry.test-utils";

describe("asset references", () => {
  it("finds URI references across components, nested material graphs, and sub-assets", () => {
    const world = createWorld(testRegistry);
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

  it("replaces and clears matching references in nested values", () => {
    const value = {
      material: {
        kind: "standard",
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "asset:textures-old",
          sub: "image/0",
        },
        normalTexture: {
          kind: "asset",
          type: "texture",
          uri: "asset:textures-other",
        },
      },
    };

    expect(
      replaceAssetReferencesInValue(
        value,
        { uris: ["asset:textures-old"], sub: "image/0" },
        { uri: "asset:textures-new" }
      )
    ).toEqual({
      count: 1,
      value: {
        material: {
          kind: "standard",
          baseColorTexture: {
            kind: "asset",
            type: "texture",
            uri: "asset:textures-new",
          },
          normalTexture: {
            kind: "asset",
            type: "texture",
            uri: "asset:textures-other",
          },
        },
      },
    });

    expect(
      clearAssetReferencesInValue(value, { uris: ["asset:textures-old"] })
    ).toEqual({
      count: 1,
      value: {
        material: {
          kind: "standard",
          baseColorTexture: {
            kind: "asset",
            type: "texture",
            uri: "",
          },
          normalTexture: {
            kind: "asset",
            type: "texture",
            uri: "asset:textures-other",
          },
        },
      },
    });
  });

  it("creates undoable commands for asset reference maintenance", () => {
    const world = createWorld(testRegistry);
    const box = world.createEntity();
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
          uri: "asset:textures-old",
        },
      },
      castShadow: false,
      receiveShadow: false,
    });

    const replace = createReplaceAssetReferencesCommand(
      world,
      { uris: ["asset:textures-old"] },
      { uri: "asset:textures-new" }
    );
    expect(replace).not.toBeNull();
    replace!.execute();
    expect(
      findAssetUsages(world, { uris: ["asset:textures-new"] })
    ).toHaveLength(1);

    replace!.undo();
    expect(
      findAssetUsages(world, { uris: ["asset:textures-old"] })
    ).toHaveLength(1);

    const clear = createClearAssetReferencesCommand(world, {
      uris: ["asset:textures-old"],
    });
    expect(clear).not.toBeNull();
    clear!.execute();
    expect(
      findAssetUsages(world, { uris: ["asset:textures-old"] })
    ).toHaveLength(0);

    clear!.undo();
    expect(
      findAssetUsages(world, { uris: ["asset:textures-old"] })
    ).toHaveLength(1);
  });
});
