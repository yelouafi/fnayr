import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { CommandBuffer, createWorld } from "@fnayr/ecs";
import type { SlotEntry } from "@fnayr/assets";
import { createModelHandler, createTextureHandler } from "./asset-handlers";
import type { TextureAsset } from "./loaders";
import { threeEngineRegistry } from "./components";
import { RenderRuntime } from "./runtime";
import { createPrimitiveRenderSystem } from "./systems";

function createSlot(overrides: Partial<SlotEntry> = {}): SlotEntry {
  return {
    key: "texture::asset",
    componentType: "MeshRenderer",
    path: ["material", "baseColorTexture"],
    pathKey: "material.baseColorTexture",
    type: "texture",
    uri: "asset",
    version: 0,
    status: "pending",
    clearOnPending: false,
    ...overrides,
  };
}

function createRenderedMesh() {
  const world = createWorld(threeEngineRegistry);
  const runtime = new RenderRuntime(world);
  const renderSync = createPrimitiveRenderSystem(runtime);
  const entity = world.createEntity();

  world.beginFrame();
  world.setComponent(entity, "MeshRenderer", {
    geometry: { kind: "plane", width: 1, height: 1 },
    material: {
      kind: "standard",
      color: [1, 1, 1, 1],
      roughness: 0.5,
      metalness: 0,
      baseColorTexture: {
        kind: "asset",
        type: "texture",
        uri: "base-color.png",
      },
    },
    castShadow: false,
    receiveShadow: false,
  });
  const commands = new CommandBuffer(world);
  renderSync(world, 0, commands);
  commands.flush();
  world.endFrame();

  const mesh = runtime.get(entity) as THREE.Mesh;
  const material = mesh.material as THREE.MeshStandardMaterial;
  return { world, runtime, entity, mesh, material };
}

describe("three-engine asset handlers", () => {
  it("instantiates ready glTF assets into the render runtime", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const entity = world.createEntity();
    const source = new THREE.Group();
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
    );
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
    );
    arm.name = "arm";
    head.name = "head";
    source.add(arm, head);

    world.setComponent(entity, "Transform3D", {
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      scale: [2, 2, 2],
    });

    const handler = createModelHandler<typeof threeEngineRegistry>();
    handler.onReady(
      entity,
      { gltf: { scene: source } },
      createSlot({
        key: "glb::robot.glb",
        type: "glb",
        uri: "robot.glb",
        sub: "arm",
      }),
      world,
      runtime,
    );

    const clone = runtime.get(entity)!;
    expect(clone).not.toBe(source);
    expect(clone.position.toArray()).toEqual([1, 2, 3]);
    expect(clone.scale.toArray()).toEqual([2, 2, 2]);
    expect(clone.getObjectByName("arm")?.visible).toBe(true);
    expect(clone.getObjectByName("head")?.visible).toBe(false);

    handler.onClear?.(entity, world, runtime);
    expect(runtime.get(entity)).toBeUndefined();
  });

  it("applies and clears texture assets on standard materials", () => {
    const { world, runtime, entity, material } = createRenderedMesh();
    const handler = createTextureHandler<typeof threeEngineRegistry>();
    const texture = new THREE.Texture();
    texture.name = "base-color";

    handler.onReady(
      entity,
      { texture } satisfies TextureAsset,
      createSlot({ uri: "base-color.png" }),
      world,
      runtime,
    );

    expect(material.map).toBeInstanceOf(THREE.Texture);
    expect(material.map).not.toBe(texture);
    expect(material.map?.name).toBe("base-color");

    const appliedTexture = material.map!;
    const dispose = vi.spyOn(appliedTexture, "dispose");
    const meshRenderer = world.getMut(entity, "MeshRenderer")!;
    if (meshRenderer.material.kind !== "standard") {
      throw new Error("Expected an inline standard material");
    }
    meshRenderer.material.color = [0.25, 0.5, 0.75, 0.4];
    meshRenderer.material.roughness = 0.8;
    meshRenderer.material.metalness = 0.2;

    handler.onUpdated?.(entity, world, runtime);

    expect(material.map).toBe(appliedTexture);
    expect(material.color.r).toBe(0.25);
    expect(material.color.g).toBe(0.5);
    expect(material.color.b).toBe(0.75);
    expect(material.opacity).toBe(0.4);
    expect(material.transparent).toBe(true);
    expect(material.roughness).toBe(0.8);
    expect(material.metalness).toBe(0.2);

    handler.onClear?.(entity, world, runtime);

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(material.map).toBeNull();
  });
});
