import { describe, expect, it, vi } from "vitest";
import {
  AssetManager,
  assetSlotKey,
  createAssetRequestSystem,
  type SlotEntry,
} from "@fnayr/assets";
import {
  CommandBuffer,
  createWorld,
} from "@fnayr/ecs";
import type { AssetLoader } from "@fnayr/assets";
import {
  createMaterialAssetDependencySystem,
  createModelMaterialOverrideDependencySystem,
} from "./asset-dependencies";
import { threeEngineRegistry } from "./components";
import type { MaterialAsset } from "./materials";
import type { TextureAsset } from "./loaders";

function createMockLoader<T>() {
  const pending = new Map<string, { resolve: (asset: T) => void }>();
  const disposed: T[] = [];
  const loader: AssetLoader<T> = {
    load: vi.fn(
      (uri: string) =>
        new Promise<T>((resolve) => {
          pending.set(uri, { resolve });
        })
    ),
    dispose: vi.fn((asset: T) => {
      disposed.push(asset);
    }),
  };

  return {
    loader,
    disposed,
    resolve(uri: string, asset: T) {
      const entry = pending.get(uri);
      if (entry) {
        entry.resolve(asset);
        pending.delete(uri);
      }
    },
  };
}

const materialSlotKey = (entity: number) =>
  assetSlotKey(entity, "MeshRenderer", ["material"]);
const meshGeometrySlotKey = (entity: number) =>
  assetSlotKey(entity, "MeshRenderer", ["geometry"]);
const materialAssetTextureSlotKey = (entity: number, textureName: string) =>
  assetSlotKey(entity, "MeshRenderer", ["materialAsset", textureName]);
const modelMaterialOverrideSlotKey = (entity: number, target: string) =>
  assetSlotKey(entity, "ModelRenderer", [
    "asset",
    "options",
    "materialOverrides",
    target,
  ]);
const modelMaterialOverrideTextureSlotKey = (
  entity: number,
  target: string,
  dataKey: string
) =>
  assetSlotKey(entity, "ModelRenderer", [
    "asset",
    "options",
    "materialOverrides",
    target,
    dataKey,
  ]);

describe("material asset dependency system", () => {
  it("requests mesh geometry asset refs from MeshRenderer geometry", () => {
    const world = createWorld(threeEngineRegistry);
    const assetManager = new AssetManager();
    const meshLoader = createMockLoader<unknown>();
    assetManager.registerLoader("mesh", meshLoader.loader);
    const slots = new Map<string, SlotEntry>();
    const request = createAssetRequestSystem<typeof threeEngineRegistry>(
      assetManager,
      slots,
      threeEngineRegistry
    );
    const entity = world.createEntity();

    world.beginFrame();
    world.setComponent(entity, "MeshRenderer", {
      geometry: {
        kind: "asset",
        type: "mesh",
        uri: "asset:models-robot-mesh",
        sub: "mesh/RobotMesh",
      },
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
      },
      castShadow: false,
      receiveShadow: false,
    });
    const commands = new CommandBuffer(world);
    request(world, 0, commands);
    commands.flush();
    world.endFrame();

    expect(slots.get(meshGeometrySlotKey(entity))).toMatchObject({
      componentType: "MeshRenderer",
      path: ["geometry"],
      pathKey: "geometry",
      type: "mesh",
      uri: "asset:models-robot-mesh",
      sub: "mesh/RobotMesh",
      status: "pending",
    });
  });

  it("projects loaded material texture refs into synthetic texture slots", async () => {
    const world = createWorld(threeEngineRegistry);
    const assetManager = new AssetManager();
    const materialLoader = createMockLoader<MaterialAsset>();
    const textureLoader = createMockLoader<TextureAsset>();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);
    const slots = new Map<string, SlotEntry>();
    const request = createAssetRequestSystem<typeof threeEngineRegistry>(
      assetManager,
      slots,
      threeEngineRegistry
    );
    const dependencies = createMaterialAssetDependencySystem<
      typeof threeEngineRegistry
    >(
      assetManager,
      slots
    );
    const entity = world.createEntity();

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      request(world, 0, commands);
      dependencies(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    frame(() => {
      world.setComponent(entity, "MeshRenderer", {
        geometry: { kind: "plane", width: 1, height: 1 },
        material: {
          kind: "material",
          type: "material",
          uri: "materials/paint.json",
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    materialLoader.resolve("materials/paint.json", {
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "textures/albedo.png",
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    frame();

    const textureSlot = slots.get(
      materialAssetTextureSlotKey(entity, "baseColorTexture")
    );
    expect(slots.get(materialSlotKey(entity))?.status).toBe("pending");
    expect(textureSlot).toMatchObject({
      componentType: "MeshRenderer",
      path: ["materialAsset", "baseColorTexture"],
      pathKey: "material.baseColorTexture",
      type: "texture",
      uri: "textures/albedo.png",
      status: "pending",
    });
    expect(
      assetManager.peek(
        AssetManager.cacheKey("texture", "textures/albedo.png")
      )?.refCount
    ).toBe(1);

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer");
      if (renderer) {
        renderer.castShadow = true;
      }
    });

    expect(
      assetManager.peek(
        AssetManager.cacheKey("texture", "textures/albedo.png")
      )?.refCount
    ).toBe(1);
    expect(
      slots.get(materialAssetTextureSlotKey(entity, "baseColorTexture"))
        ?.status
    ).toBe("pending");
  });

  it("clears material asset texture slots when the material ref is replaced", async () => {
    const world = createWorld(threeEngineRegistry);
    const assetManager = new AssetManager();
    const materialLoader = createMockLoader<MaterialAsset>();
    const textureLoader = createMockLoader<TextureAsset>();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);
    const slots = new Map<string, SlotEntry>();
    const request = createAssetRequestSystem<typeof threeEngineRegistry>(
      assetManager,
      slots,
      threeEngineRegistry
    );
    const dependencies = createMaterialAssetDependencySystem<
      typeof threeEngineRegistry
    >(
      assetManager,
      slots
    );
    const entity = world.createEntity();

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      request(world, 0, commands);
      dependencies(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    frame(() => {
      world.setComponent(entity, "MeshRenderer", {
        geometry: { kind: "plane", width: 1, height: 1 },
        material: {
          kind: "material",
          type: "material",
          uri: "materials/paint.json",
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    materialLoader.resolve("materials/paint.json", {
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "textures/albedo.png",
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    frame();

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer");
      if (renderer) {
        renderer.material = {
          kind: "standard",
          color: [0.2, 0.3, 0.4, 1],
          roughness: 0.25,
          metalness: 0.35,
        };
      }
    });

    const textureSlot = slots.get(
      materialAssetTextureSlotKey(entity, "baseColorTexture")
    );
    expect(textureSlot?.status).toBe("cleared");
    expect(
      assetManager.peek(
        AssetManager.cacheKey("texture", "textures/albedo.png")
      )
    ).toBeUndefined();
  });
});

describe("model material override dependency system", () => {
  it("requests and clears material asset refs from glTF material overrides", () => {
    const world = createWorld(threeEngineRegistry);
    const assetManager = new AssetManager();
    const materialLoader = createMockLoader<MaterialAsset>();
    assetManager.registerLoader("material", materialLoader.loader);
    const slots = new Map<string, SlotEntry>();
    const dependencies = createModelMaterialOverrideDependencySystem<
      typeof threeEngineRegistry
    >(assetManager, slots);
    const entity = world.createEntity();
    const slotKey = modelMaterialOverrideSlotKey(entity, "mesh/RobotMesh");

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      dependencies(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    frame(() => {
      world.setComponent(entity, "ModelRenderer", {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "models/robot.glb",
          options: {
            materialOverrides: {
              "mesh/RobotMesh": {
                kind: "material",
                type: "material",
                uri: "materials/paint.json",
              },
            },
          },
        },
      });
    });

    expect(slots.get(slotKey)).toMatchObject({
      componentType: "ModelRenderer",
      path: [
        "asset",
        "options",
        "materialOverrides",
        "mesh/RobotMesh",
      ],
      type: "material",
      uri: "materials/paint.json",
      status: "pending",
    });
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "materials/paint.json"))
        ?.refCount
    ).toBe(1);

    frame(() => {
      const renderer = world.getMut(entity, "ModelRenderer");
      if (renderer) {
        renderer.asset.options = {
          materialOverrides: {
            "mesh/RobotMesh": {
              kind: "standard",
              color: [0.2, 0.3, 0.4, 1],
              roughness: 0.5,
              metalness: 0,
            },
          },
        };
      }
    });

    expect(slots.get(slotKey)?.status).toBe("cleared");
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "materials/paint.json"))
    ).toBeUndefined();
  });

  it("requests texture refs from inline and material-asset glTF overrides", async () => {
    const world = createWorld(threeEngineRegistry);
    const assetManager = new AssetManager();
    const materialLoader = createMockLoader<MaterialAsset>();
    const textureLoader = createMockLoader<TextureAsset>();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);
    const slots = new Map<string, SlotEntry>();
    const dependencies = createModelMaterialOverrideDependencySystem<
      typeof threeEngineRegistry
    >(assetManager, slots);
    const entity = world.createEntity();
    const textureSlotKey = modelMaterialOverrideTextureSlotKey(
      entity,
      "mesh/RobotMesh",
      "baseColorTexture"
    );

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      dependencies(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    frame(() => {
      world.setComponent(entity, "ModelRenderer", {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "models/robot.glb",
          options: {
            materialOverrides: {
              "mesh/RobotMesh": {
                kind: "standard",
                color: [0.2, 0.3, 0.4, 1],
                roughness: 0.5,
                metalness: 0,
                baseColorTexture: {
                  kind: "asset",
                  type: "texture",
                  uri: "textures/inline.png",
                },
              },
            },
          },
        },
      });
    });

    expect(slots.get(textureSlotKey)).toMatchObject({
      componentType: "ModelRenderer",
      path: [
        "asset",
        "options",
        "materialOverrides",
        "mesh/RobotMesh",
        "baseColorTexture",
      ],
      type: "texture",
      uri: "textures/inline.png",
      status: "pending",
    });
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "textures/inline.png"))
        ?.refCount
    ).toBe(1);

    frame(() => {
      const renderer = world.getMut(entity, "ModelRenderer");
      if (renderer) {
        renderer.asset.options = {
          materialOverrides: {
            "mesh/RobotMesh": {
              kind: "material",
              type: "material",
              uri: "materials/paint.json",
            },
          },
        };
      }
    });

    expect(slots.get(textureSlotKey)?.status).toBe("cleared");
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "textures/inline.png"))
    ).toBeUndefined();

    materialLoader.resolve("materials/paint.json", {
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "textures/from-material.png",
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    frame();

    expect(slots.get(textureSlotKey)).toMatchObject({
      type: "texture",
      uri: "textures/from-material.png",
      status: "pending",
    });
    expect(
      assetManager.peek(
        AssetManager.cacheKey("texture", "textures/from-material.png")
      )?.refCount
    ).toBe(1);
  });
});
