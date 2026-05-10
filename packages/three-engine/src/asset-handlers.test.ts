import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { CommandBuffer, createWorld } from "@fnayr/ecs";
import type { SlotEntry } from "@fnayr/assets";
import {
  createMaterialHandler,
  createMeshAssetHandler,
  createModelHandler,
  createModelMaterialOverrideHandler,
  createModelMaterialOverrideTextureHandler,
  createTextureHandler,
} from "./asset-handlers";
import type { TextureAsset } from "./loaders";
import {
  threeEngineRegistry,
  type StandardMaterialData,
  type TextureAssetRefData,
} from "./components";
import { RenderRuntime } from "./runtime";
import { createPrimitiveRenderSystem } from "./systems";
import type { MaterialAsset } from "./materials";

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

function textureRef(uri: string): TextureAssetRefData {
  return { kind: "asset", type: "texture", uri };
}

function textureAsset(name: string): TextureAsset {
  const texture = new THREE.Texture();
  texture.name = name;
  return { texture };
}

function materialAsset(
  color: [number, number, number, number],
  overrides: Partial<StandardMaterialData> = {}
): MaterialAsset {
  return {
    material: {
      kind: "standard",
      color,
      roughness: 0.4,
      metalness: 0.2,
      ...overrides,
    },
  };
}

function materialSlot(overrides: Partial<SlotEntry> = {}): SlotEntry {
  return createSlot({
    key: "material::paint",
    path: ["material"],
    pathKey: "material",
    type: "material",
    uri: "materials/paint",
    ...overrides,
  });
}

function createRenderedMesh(
  materialOverrides: Partial<StandardMaterialData> = {}
) {
  const world = createWorld(threeEngineRegistry);
  const runtime = new RenderRuntime(world);
  const renderSync = createPrimitiveRenderSystem(runtime);
  const entity = world.createEntity();
  const materialData = {
    kind: "standard",
    color: [1, 1, 1, 1],
    roughness: 0.5,
    metalness: 0,
    baseColorTexture: textureRef("base-color.png"),
    ...materialOverrides,
  } satisfies StandardMaterialData;

  world.beginFrame();
  world.setComponent(entity, "MeshRenderer", {
    geometry: { kind: "plane", width: 1, height: 1 },
    material: materialData,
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
  it("applies ready mesh assets to MeshRenderer geometry", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const renderSync = createPrimitiveRenderSystem(runtime);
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
    renderSync(world, 0, commands);
    commands.flush();
    world.endFrame();

    const runtimeMesh = runtime.get(entity) as THREE.Mesh;
    const placeholderGeometry = runtimeMesh.geometry;
    const sourceGeometry = new THREE.SphereGeometry(2);
    const source = new THREE.Group();
    const sourceMesh = new THREE.Mesh(
      sourceGeometry,
      new THREE.MeshBasicMaterial()
    );
    sourceMesh.name = "RobotMesh";
    source.add(sourceMesh);

    createMeshAssetHandler<typeof threeEngineRegistry>().onReady(
      entity,
      { gltf: { scene: source } },
      createSlot({
        key: "mesh::asset:models-robot-mesh",
        path: ["geometry"],
        pathKey: "geometry",
        type: "mesh",
        uri: "asset:models-robot-mesh",
        sub: "mesh/RobotMesh",
      }),
      world,
      runtime
    );

    expect(runtimeMesh.geometry).not.toBe(placeholderGeometry);
    expect(runtimeMesh.geometry).not.toBe(sourceGeometry);
    expect(runtimeMesh.geometry.type).toBe("SphereGeometry");
  });

  it("keeps primitive geometry when a stale mesh asset slot clears after variant switch", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const renderSync = createPrimitiveRenderSystem(runtime);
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
    let commands = new CommandBuffer(world);
    renderSync(world, 0, commands);
    commands.flush();
    world.endFrame();

    world.beginFrame();
    const renderer = world.getMut(entity, "MeshRenderer")!;
    renderer.geometry = { kind: "plane", width: 3, height: 4 };
    commands = new CommandBuffer(world);
    renderSync(world, 0, commands);
    commands.flush();

    createMeshAssetHandler<typeof threeEngineRegistry>().onClear?.(
      entity,
      world,
      runtime,
      createSlot({
        key: "mesh::asset:models-robot-mesh",
        path: ["geometry"],
        pathKey: "geometry",
        type: "mesh",
        uri: "asset:models-robot-mesh",
        sub: "mesh/RobotMesh",
      })
    );
    world.endFrame();

    const runtimeMesh = runtime.get(entity) as THREE.Mesh;
    expect(runtimeMesh.geometry).toBeInstanceOf(THREE.PlaneGeometry);
  });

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

  it("applies and updates model shadow settings for ready glTF assets", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const entity = world.createEntity();
    const source = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    mesh.name = "Body";
    source.add(mesh);
    world.setComponent(entity, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
      },
      castShadow: false,
      receiveShadow: true,
    });

    const handler = createModelHandler<typeof threeEngineRegistry>();
    handler.onReady(
      entity,
      { gltf: { scene: source } },
      createSlot({
        key: "glb::robot.glb",
        componentType: "ModelRenderer",
        path: ["asset"],
        pathKey: "asset",
        type: "glb",
        uri: "robot.glb",
      }),
      world,
      runtime
    );

    const clonedMesh = runtime.get(entity)!.getObjectByName("Body") as THREE.Mesh;
    expect(clonedMesh.castShadow).toBe(false);
    expect(clonedMesh.receiveShadow).toBe(true);

    world.setComponent(entity, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
      },
      castShadow: true,
      receiveShadow: false,
    });
    handler.onUpdated?.(entity, world, runtime);

    expect(clonedMesh.castShadow).toBe(true);
    expect(clonedMesh.receiveShadow).toBe(false);
  });

  it("reapplies glTF material overrides when material assets become ready", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const entity = world.createEntity();
    const source = new THREE.Group();
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    panel.name = "Panel";
    source.add(panel);

    let resolvedMaterial: StandardMaterialData | undefined;
    const materialResolver = vi.fn(() => resolvedMaterial);
    world.setComponent(entity, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
        options: {
          materialOverrides: {
            "mesh/Panel": {
              kind: "material",
              type: "material",
              uri: "materials/paint",
            },
          },
        },
      },
    });

    createModelHandler<typeof threeEngineRegistry>({
      materialResolver,
    }).onReady(
      entity,
      { gltf: { scene: source } },
      createSlot({
        key: "glb::robot.glb",
        componentType: "ModelRenderer",
        path: ["asset"],
        pathKey: "asset",
        type: "glb",
        uri: "robot.glb",
      }),
      world,
      runtime
    );
    const clone = runtime.get(entity)!;
    const clonedPanel = clone.getObjectByName("Panel") as THREE.Mesh;
    expect(clonedPanel.material).toBeInstanceOf(THREE.MeshBasicMaterial);

    resolvedMaterial = {
      kind: "standard",
      color: [0.3, 0.4, 0.5, 1],
      roughness: 0.2,
      metalness: 0.9,
    };
    createModelMaterialOverrideHandler<typeof threeEngineRegistry>({
      materialResolver,
    }).onReady(
      entity,
      materialAsset([0.3, 0.4, 0.5, 1], {
        roughness: 0.2,
        metalness: 0.9,
      }),
      createSlot({
        key: "material::materials/paint",
        componentType: "ModelRenderer",
        path: [
          "asset",
          "options",
          "materialOverrides",
          "mesh/Panel",
        ],
        pathKey: "asset.options.materialOverrides.mesh/Panel",
        type: "material",
        uri: "materials/paint",
      }),
      world,
      runtime
    );

    expect(clonedPanel.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((clonedPanel.material as THREE.MeshStandardMaterial).metalness).toBe(
      0.9
    );
  });

  it("applies and clears glTF material override texture slots", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const entity = world.createEntity();
    const source = new THREE.Group();
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    panel.name = "Panel";
    source.add(panel);

    world.setComponent(entity, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
        options: {
          materialOverrides: {
            "mesh/Panel": {
              kind: "standard",
              color: [0.3, 0.4, 0.5, 1],
              roughness: 0.2,
              metalness: 0.9,
              baseColorTexture: {
                kind: "asset",
                type: "texture",
                uri: "textures/panel.png",
              },
            },
          },
        },
      },
    });

    createModelHandler<typeof threeEngineRegistry>().onReady(
      entity,
      { gltf: { scene: source } },
      createSlot({
        key: "glb::robot.glb",
        componentType: "ModelRenderer",
        path: ["asset"],
        pathKey: "asset",
        type: "glb",
        uri: "robot.glb",
      }),
      world,
      runtime
    );
    const clone = runtime.get(entity)!;
    const clonedPanel = clone.getObjectByName("Panel") as THREE.Mesh;
    const handler =
      createModelMaterialOverrideTextureHandler<typeof threeEngineRegistry>();
    const slot = createSlot({
      key: "texture::textures/panel.png",
      componentType: "ModelRenderer",
      path: [
        "asset",
        "options",
        "materialOverrides",
        "mesh/Panel",
        "baseColorTexture",
      ],
      pathKey:
        "asset.options.materialOverrides.mesh/Panel.baseColorTexture",
      type: "texture",
      uri: "textures/panel.png",
    });

    handler.onReady(
      entity,
      textureAsset("panel-albedo"),
      slot,
      world,
      runtime
    );

    const material = clonedPanel.material as THREE.MeshStandardMaterial;
    expect(material.map).toBeInstanceOf(THREE.Texture);
    expect(material.map?.name).toBe("panel-albedo");

    handler.onClear?.(entity, world, runtime, slot);
    expect(material.map).toBeNull();
  });

  it("applies and clears texture assets on standard materials", () => {
    const { world, runtime, entity, material } = createRenderedMesh();
    const handler = createTextureHandler<typeof threeEngineRegistry>();
    const asset = textureAsset("base-color");

    handler.onReady(
      entity,
      asset,
      createSlot({ uri: "base-color.png" }),
      world,
      runtime,
    );

    expect(material.map).toBeInstanceOf(THREE.Texture);
    expect(material.map).not.toBe(asset.texture);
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

  it("routes texture slots to their matching standard material maps", () => {
    const { world, runtime, entity, material } = createRenderedMesh({
      normalTexture: textureRef("normal.png"),
      roughnessTexture: textureRef("roughness.png"),
      metalnessTexture: textureRef("metalness.png"),
      emissiveTexture: textureRef("emissive.png"),
    });
    const handler = createTextureHandler<typeof threeEngineRegistry>();

    handler.onReady(
      entity,
      textureAsset("base"),
      createSlot({ pathKey: "material.baseColorTexture", uri: "base.png" }),
      world,
      runtime,
    );
    handler.onReady(
      entity,
      textureAsset("normal"),
      createSlot({
        path: ["material", "normalTexture"],
        pathKey: "material.normalTexture",
        uri: "normal.png",
      }),
      world,
      runtime,
    );
    handler.onReady(
      entity,
      textureAsset("roughness"),
      createSlot({
        path: ["material", "roughnessTexture"],
        pathKey: "material.roughnessTexture",
        uri: "roughness.png",
      }),
      world,
      runtime,
    );
    handler.onReady(
      entity,
      textureAsset("metalness"),
      createSlot({
        path: ["material", "metalnessTexture"],
        pathKey: "material.metalnessTexture",
        uri: "metalness.png",
      }),
      world,
      runtime,
    );
    handler.onReady(
      entity,
      textureAsset("emissive"),
      createSlot({
        path: ["material", "emissiveTexture"],
        pathKey: "material.emissiveTexture",
        uri: "emissive.png",
      }),
      world,
      runtime,
    );

    expect(material.map?.name).toBe("base");
    expect(material.normalMap?.name).toBe("normal");
    expect(material.roughnessMap?.name).toBe("roughness");
    expect(material.metalnessMap?.name).toBe("metalness");
    expect(material.emissiveMap?.name).toBe("emissive");
  });

  it("clears and replaces only the texture channel named by the slot", () => {
    const { world, runtime, entity, material } = createRenderedMesh({
      normalTexture: textureRef("normal.png"),
    });
    const handler = createTextureHandler<typeof threeEngineRegistry>();

    handler.onReady(
      entity,
      textureAsset("base-a"),
      createSlot({ pathKey: "material.baseColorTexture", uri: "base-a.png" }),
      world,
      runtime,
    );
    handler.onReady(
      entity,
      textureAsset("normal"),
      createSlot({
        path: ["material", "normalTexture"],
        pathKey: "material.normalTexture",
        uri: "normal.png",
      }),
      world,
      runtime,
    );

    const oldBase = material.map!;
    const normal = material.normalMap!;
    const oldBaseDispose = vi.spyOn(oldBase, "dispose");
    const normalDispose = vi.spyOn(normal, "dispose");

    handler.onReady(
      entity,
      textureAsset("base-b"),
      createSlot({ pathKey: "material.baseColorTexture", uri: "base-b.png" }),
      world,
      runtime,
    );

    expect(oldBaseDispose).toHaveBeenCalledTimes(1);
    expect(normalDispose).not.toHaveBeenCalled();
    expect(material.map?.name).toBe("base-b");
    expect(material.normalMap).toBe(normal);

    handler.onClear?.(
      entity,
      world,
      runtime,
      createSlot({
        path: ["material", "normalTexture"],
        pathKey: "material.normalTexture",
        uri: "normal.png",
      }),
    );

    expect(material.map?.name).toBe("base-b");
    expect(material.normalMap).toBeNull();
    expect(normalDispose).toHaveBeenCalledTimes(1);
  });

  it("material field sync clears texture maps only when authored refs are removed", () => {
    const { world, runtime, entity, material } = createRenderedMesh({
      normalTexture: textureRef("normal.png"),
    });
    const handler = createTextureHandler<typeof threeEngineRegistry>();

    handler.onReady(
      entity,
      textureAsset("base"),
      createSlot({ pathKey: "material.baseColorTexture", uri: "base.png" }),
      world,
      runtime,
    );
    handler.onReady(
      entity,
      textureAsset("normal"),
      createSlot({
        path: ["material", "normalTexture"],
        pathKey: "material.normalTexture",
        uri: "normal.png",
      }),
      world,
      runtime,
    );

    const base = material.map!;
    const normal = material.normalMap!;
    const baseDispose = vi.spyOn(base, "dispose");
    const normalDispose = vi.spyOn(normal, "dispose");
    const meshRenderer = world.getMut(entity, "MeshRenderer")!;
    if (meshRenderer.material.kind !== "standard") {
      throw new Error("Expected an inline standard material");
    }
    delete meshRenderer.material.normalTexture;

    handler.onUpdated?.(entity, world, runtime);

    expect(material.map).toBe(base);
    expect(baseDispose).not.toHaveBeenCalled();
    expect(material.normalMap).toBeNull();
    expect(normalDispose).toHaveBeenCalledTimes(1);
  });

  it("applies and clears material assets on mesh renderers", () => {
    const { world, runtime, entity, material } = createRenderedMesh();
    const handler = createMaterialHandler<typeof threeEngineRegistry>();

    handler.onReady(
      entity,
      materialAsset([0.1, 0.2, 0.3, 0.6], {
        roughness: 0.8,
        metalness: 0.9,
      }),
      materialSlot(),
      world,
      runtime,
    );

    expect(material.color.r).toBe(0.1);
    expect(material.color.g).toBe(0.2);
    expect(material.color.b).toBe(0.3);
    expect(material.opacity).toBe(0.6);
    expect(material.transparent).toBe(true);
    expect(material.roughness).toBe(0.8);
    expect(material.metalness).toBe(0.9);

    const meshRenderer = world.getMut(entity, "MeshRenderer")!;
    meshRenderer.material = {
      kind: "material",
      type: "material",
      uri: "materials/paint",
    };
    handler.onClear?.(entity, world, runtime, materialSlot());

    expect(material.color.r).toBe(0.8);
    expect(material.color.g).toBe(0.8);
    expect(material.color.b).toBe(0.8);
    expect(material.opacity).toBe(1);
    expect(material.transparent).toBe(false);
    expect(material.roughness).toBe(0.5);
    expect(material.metalness).toBe(0);
  });

  it("material handler does not clear when the component switched back inline", () => {
    const { world, runtime, entity, material } = createRenderedMesh();
    const handler = createMaterialHandler<typeof threeEngineRegistry>();

    handler.onReady(
      entity,
      materialAsset([0.1, 0.2, 0.3, 1]),
      materialSlot(),
      world,
      runtime,
    );

    const meshRenderer = world.getMut(entity, "MeshRenderer")!;
    meshRenderer.material = {
      kind: "standard",
      color: [0.7, 0.6, 0.5, 1],
      roughness: 0.2,
      metalness: 0.1,
    };
    material.color.setRGB(0.7, 0.6, 0.5);
    material.roughness = 0.2;
    material.metalness = 0.1;

    handler.onClear?.(entity, world, runtime, materialSlot());

    expect(material.color.r).toBe(0.7);
    expect(material.color.g).toBe(0.6);
    expect(material.color.b).toBe(0.5);
    expect(material.roughness).toBe(0.2);
    expect(material.metalness).toBe(0.1);
  });

  it("material handler ignores texture slots and invalid assets", () => {
    const { world, runtime, entity, material } = createRenderedMesh();
    const handler = createMaterialHandler<typeof threeEngineRegistry>();

    expect(handler.slotFilter?.(createSlot(), entity, world)).toBe(false);
    expect(handler.slotFilter?.(materialSlot(), entity, world)).toBe(true);

    handler.onReady(entity, textureAsset("wrong"), materialSlot(), world, runtime);

    expect(material.color.r).toBe(1);
    expect(material.roughness).toBe(0.5);
  });
});
