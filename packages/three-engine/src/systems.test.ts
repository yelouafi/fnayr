import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createWorld, CommandBuffer, Hierarchy } from "@fnayr/ecs";
import {
  MeshRenderer,
  ModelRenderer,
  threeEngineRegistry,
  Transform3D,
} from "./components";
import { RenderRuntime } from "./runtime";
import {
  applyGltfMaterialOverrides,
  createPrimitiveRenderSystem,
  createRenderSyncSystem,
  createTransformSyncSystem,
  instantiateGltfModel,
} from "./systems";
import type { MaterialResolver } from "./materials";

function setup(options: { materialResolver?: MaterialResolver } = {}) {
  const world = createWorld(threeEngineRegistry);
  const runtime = new RenderRuntime(world);
  const renderSync = createPrimitiveRenderSystem(runtime, {
    materialResolver: options.materialResolver,
  });
  const transformSync = createTransformSyncSystem(runtime);

  function frame(fn?: () => void) {
    world.beginFrame();
    fn?.();
    const commands = new CommandBuffer(world);
    renderSync(world, 0, commands);
    transformSync(world, 0, commands);
    commands.flush();
    world.endFrame();
  }

  return { world, runtime, frame };
}

describe("three-engine primitive rendering", () => {
  it("keeps render schemas serializable data, not Three.js objects", () => {
    expect(Transform3D.type).toBe("object");
    expect(MeshRenderer.type).toBe("object");
    expect(ModelRenderer.type).toBe("object");
    expect(ModelRenderer.properties.asset.meta?.kind).toBe("assetRef");
    expect(MeshRenderer.properties.geometry.type).toBe("taggedUnion");
    expect(MeshRenderer.properties.geometry.variants.asset.meta?.kind).toBe(
      "assetRef"
    );
    expect(MeshRenderer.properties.material.type).toBe("taggedUnion");
    expect(MeshRenderer.properties.material.variants.material.meta?.kind).toBe(
      "assetRef"
    );
    expect(
      MeshRenderer.properties.material.variants.standard.properties
        .baseColorTexture.type
    ).toBe("optional");
    expect(
      MeshRenderer.properties.material.variants.standard.properties
        .baseColorTexture.inner.meta?.kind
    ).toBe("assetRef");
    expect(
      MeshRenderer.properties.material.variants.standard.properties.normalTexture
        .inner.meta?.kind
    ).toBe("assetRef");
  });

  it("creates a Three mesh from MeshRenderer data", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer", {
        geometry: { kind: "box", width: 2, height: 3, depth: 4 },
        material: {
          kind: "standard",
          color: [1, 0, 0, 1],
          roughness: 0.25,
          metalness: 0.75,
        },
        castShadow: true,
        receiveShadow: true,
      });
    });

    const obj = runtime.get(entity);
    expect(obj).toBeInstanceOf(THREE.Mesh);
    expect(runtime.scene.children).toEqual([obj]);

    const mesh = obj as THREE.Mesh;
    expect(mesh.geometry).toBeInstanceOf(THREE.BoxGeometry);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);

    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.color.r).toBe(1);
    expect(material.color.g).toBe(0);
    expect(material.color.b).toBe(0);
    expect(material.roughness).toBe(0.25);
    expect(material.metalness).toBe(0.75);
  });

  it("resolves material refs through primitive render system options", () => {
    const materialResolver = vi.fn((ref) =>
      ref.uri === "materials/blue"
        ? {
            kind: "standard" as const,
            color: [0.1, 0.2, 0.9, 0.7] as [number, number, number, number],
            roughness: 0.8,
            metalness: 0.3,
          }
        : undefined
    );
    const { world, runtime, frame } = setup({ materialResolver });
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer", {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material: { kind: "material", type: "material", uri: "materials/blue" },
        castShadow: false,
        receiveShadow: false,
      });
    });

    expect(materialResolver).toHaveBeenCalledWith({
      kind: "material",
      type: "material",
      uri: "materials/blue",
    });

    const mesh = runtime.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.color.r).toBe(0.1);
    expect(material.color.g).toBe(0.2);
    expect(material.color.b).toBe(0.9);
    expect(material.opacity).toBe(0.7);
    expect(material.transparent).toBe(true);
    expect(material.roughness).toBe(0.8);
    expect(material.metalness).toBe(0.3);
  });

  it("falls back to the default material for unresolved material refs", () => {
    const { world, runtime, frame } = setup({ materialResolver: () => undefined });
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer", {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material: {
          kind: "material",
          type: "material",
          uri: "materials/missing",
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    const mesh = runtime.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.color.r).toBe(0.8);
    expect(material.color.g).toBe(0.8);
    expect(material.color.b).toBe(0.8);
    expect(material.roughness).toBe(0.5);
    expect(material.metalness).toBe(0);
  });

  it("applies Transform3D when the mesh is created and when it changes", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "Transform3D", {
        position: [1, 2, 3],
        rotation: [0, 0, 0, 1],
        scale: [2, 2, 2],
      });
      world.setComponent(entity, "MeshRenderer");
    });

    const obj = runtime.get(entity)!;
    expect(obj.position.toArray()).toEqual([1, 2, 3]);
    expect(obj.scale.toArray()).toEqual([2, 2, 2]);

    frame(() => {
      const transform = world.getMut(entity, "Transform3D")!;
      transform.position = [4, 5, 6];
      transform.scale = [0.5, 0.5, 0.5];
    });

    expect(obj.position.toArray()).toEqual([4, 5, 6]);
    expect(obj.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
  });

  it("updates geometry and material in place while disposing replaced geometry", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer", {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material: {
          kind: "standard",
          color: [1, 0, 0, 1],
          roughness: 0.5,
          metalness: 0,
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    const mesh = runtime.get(entity) as THREE.Mesh;
    const oldGeometry = mesh.geometry;
    const disposeSpy = vi.spyOn(oldGeometry, "dispose");
    const material = mesh.material as THREE.MeshStandardMaterial;

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer")!;
      renderer.geometry = {
        kind: "sphere",
        radius: 3,
        widthSegments: 16,
        heightSegments: 8,
      };
      if (renderer.material.kind !== "standard") {
        throw new Error("Expected an inline standard material");
      }
      renderer.material.color = [0, 1, 0, 0.5];
      renderer.material.roughness = 0.9;
      renderer.material.metalness = 0.1;
      renderer.castShadow = true;
    });

    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(mesh.geometry).not.toBe(oldGeometry);
    expect(mesh.geometry).toBeInstanceOf(THREE.SphereGeometry);
    expect(mesh.material).toBe(material);
    expect(material.color.g).toBe(1);
    expect(material.opacity).toBe(0.5);
    expect(material.transparent).toBe(true);
    expect(material.roughness).toBe(0.9);
    expect(material.metalness).toBe(0.1);
    expect(mesh.castShadow).toBe(true);
  });

  it("removing MeshRenderer deletes the object and disposes GPU resources", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer");
    });

    const mesh = runtime.get(entity) as THREE.Mesh;
    const geometryDispose = vi.spyOn(mesh.geometry, "dispose");
    const materialDispose = vi.spyOn(mesh.material as THREE.Material, "dispose");

    frame(() => {
      world.removeComponent(entity, "MeshRenderer");
    });

    expect(runtime.get(entity)).toBeUndefined();
    expect(runtime.scene.children).toHaveLength(0);
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
  });

  it("destroying an entity cleans up the runtime object immediately", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer");
    });

    const mesh = runtime.get(entity) as THREE.Mesh;
    const geometryDispose = vi.spyOn(mesh.geometry, "dispose");

    world.destroyEntity(entity);

    expect(runtime.get(entity)).toBeUndefined();
    expect(runtime.scene.children).toHaveLength(0);
    expect(geometryDispose).toHaveBeenCalledTimes(1);
  });

  it("syncs ECS hierarchy into Three object parenting", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const hierarchy = new Hierarchy(world);
    const renderSync = createPrimitiveRenderSystem(runtime);
    const transformSync = createTransformSyncSystem(runtime, { hierarchy });

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      renderSync(world, 0, commands);
      transformSync(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    const parent = world.createEntity();
    const child = world.createEntity();

    frame(() => {
      world.setComponent(parent, "MeshRenderer");
      world.setComponent(child, "MeshRenderer");
      hierarchy.setParent(child, parent);
    });

    const parentObj = runtime.get(parent)!;
    const childObj = runtime.get(child)!;

    expect(parentObj.parent).toBe(runtime.scene);
    expect(childObj.parent).toBe(parentObj);
    expect(runtime.scene.children).toEqual([parentObj]);
    expect(parentObj.children).toEqual([childObj]);
  });

  it("destroying a parent does not double-dispose tracked child objects", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const hierarchy = new Hierarchy(world);
    const renderSync = createPrimitiveRenderSystem(runtime);
    const transformSync = createTransformSyncSystem(runtime, { hierarchy });

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      renderSync(world, 0, commands);
      transformSync(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    const parent = world.createEntity();
    const child = world.createEntity();

    frame(() => {
      world.setComponent(parent, "MeshRenderer");
      world.setComponent(child, "MeshRenderer");
      hierarchy.setParent(child, parent);
    });

    const parentMesh = runtime.get(parent) as THREE.Mesh;
    const childMesh = runtime.get(child) as THREE.Mesh;
    const parentDispose = vi.spyOn(parentMesh.geometry, "dispose");
    const childDispose = vi.spyOn(childMesh.geometry, "dispose");

    world.destroyEntity(parent);

    expect(runtime.get(parent)).toBeUndefined();
    expect(runtime.get(child)).toBeUndefined();
    expect(parentDispose).toHaveBeenCalledTimes(1);
    expect(childDispose).toHaveBeenCalledTimes(1);
  });

  it("disposing the runtime removes all tracked objects", () => {
    const { world, runtime, frame } = setup();
    const first = world.createEntity();
    const second = world.createEntity();

    frame(() => {
      world.setComponent(first, "MeshRenderer");
      world.setComponent(second, "MeshRenderer");
    });

    const firstMesh = runtime.get(first) as THREE.Mesh;
    const firstDispose = vi.spyOn(firstMesh.geometry, "dispose");

    runtime.dispose();

    expect(runtime.get(first)).toBeUndefined();
    expect(runtime.get(second)).toBeUndefined();
    expect(runtime.scene.children).toHaveLength(0);
    expect(firstDispose).toHaveBeenCalledTimes(1);
  });

  it("creates model placeholders and preserves mesh/model variant transitions", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const renderSync = createRenderSyncSystem(runtime);

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();
      const commands = new CommandBuffer(world);
      renderSync(world, 0, commands);
      commands.flush();
      world.endFrame();
    }

    const entity = world.createEntity();
    frame(() => {
      world.setComponent(entity, "MeshRenderer");
    });
    expect(runtime.get(entity)).toBeInstanceOf(THREE.Mesh);

    frame(() => {
      world.removeComponent(entity, "MeshRenderer");
      world.setComponent(entity, "ModelRenderer", {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    expect(runtime.get(entity)).toBeInstanceOf(THREE.Group);
    expect(runtime.get(entity)).not.toBeInstanceOf(THREE.Mesh);

    frame(() => {
      world.removeComponent(entity, "ModelRenderer");
      world.setComponent(entity, "MeshRenderer");
    });
    expect(runtime.get(entity)).toBeInstanceOf(THREE.Mesh);
  });

  it("instantiates glTF clones with sub-selection and transform data", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const entity = world.createEntity();
    const source = new THREE.Group();
    source.name = "root";
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    arm.name = "arm";
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    head.name = "head";
    source.add(arm, head);

    world.setComponent(entity, "Transform3D", {
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      scale: [2, 2, 2],
    });

    const clone = instantiateGltfModel(
      { gltf: { scene: source } },
      { entity, world, runtime, sub: "arm" }
    );

    expect(clone).not.toBe(source);
    expect(runtime.get(entity)).toBe(clone);
    expect(clone.position.toArray()).toEqual([1, 2, 3]);
    expect(clone.scale.toArray()).toEqual([2, 2, 2]);
    expect(clone.getObjectByName("arm")?.visible).toBe(true);
    expect(clone.getObjectByName("head")?.visible).toBe(false);
  });

  it("instantiates glTF clones with indexed node and mesh sub-selections", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const source = new THREE.Group();
    const arm = new THREE.Group();
    arm.name = "arm";
    const hand = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    hand.name = "hand";
    arm.add(hand);
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    head.name = "head";
    source.add(arm, head);

    const nodeEntity = world.createEntity();
    const nodeClone = instantiateGltfModel(
      { gltf: { scene: source } },
      { entity: nodeEntity, world, runtime, sub: "node/0" }
    );

    expect(nodeClone.getObjectByName("arm")?.visible).toBe(true);
    expect(nodeClone.getObjectByName("hand")?.visible).toBe(true);
    expect(nodeClone.getObjectByName("head")?.visible).toBe(false);

    const meshEntity = world.createEntity();
    const meshClone = instantiateGltfModel(
      { gltf: { scene: source } },
      { entity: meshEntity, world, runtime, sub: "mesh/1" }
    );

    expect(meshClone.getObjectByName("arm")?.visible).toBe(false);
    expect(meshClone.getObjectByName("hand")?.visible).toBe(false);
    expect(meshClone.getObjectByName("head")?.visible).toBe(true);
  });

  it("instantiates glTF clones with name-based node and mesh sub-selections", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const source = new THREE.Group();
    const firstArm = new THREE.Group();
    firstArm.name = "Arm";
    const firstHand = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    firstHand.name = "Hand Mesh";
    firstArm.add(firstHand);
    const secondArm = new THREE.Group();
    secondArm.name = "Arm";
    const secondHand = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    secondHand.name = "Second Hand";
    secondArm.add(secondHand);
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    head.name = "Head";
    source.add(firstArm, secondArm, head);

    const nodeEntity = world.createEntity();
    const nodeClone = instantiateGltfModel(
      { gltf: { scene: source } },
      { entity: nodeEntity, world, runtime, sub: "node/Arm-2" }
    );
    const [clonedFirstArm, clonedSecondArm, clonedHead] = nodeClone.children;

    expect(clonedFirstArm.visible).toBe(false);
    expect(clonedSecondArm.visible).toBe(true);
    expect(clonedSecondArm.children[0]?.visible).toBe(true);
    expect(clonedHead.visible).toBe(false);

    const meshEntity = world.createEntity();
    const meshClone = instantiateGltfModel(
      { gltf: { scene: source } },
      { entity: meshEntity, world, runtime, sub: "mesh/Hand%20Mesh" }
    );
    const [meshCloneFirstArm, meshCloneSecondArm, meshCloneHead] =
      meshClone.children;

    expect(meshCloneFirstArm.visible).toBe(true);
    expect(meshCloneFirstArm.children[0]?.visible).toBe(true);
    expect(meshCloneSecondArm.visible).toBe(false);
    expect(meshCloneHead.visible).toBe(false);
  });

  it("prefers exact sub-asset names before duplicate suffix fallback", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const source = new THREE.Group();
    const firstArm = new THREE.Group();
    firstArm.name = "Arm";
    const secondArm = new THREE.Group();
    secondArm.name = "Arm-2";
    source.add(firstArm, secondArm);

    const entity = world.createEntity();
    const clone = instantiateGltfModel(
      { gltf: { scene: source } },
      { entity, world, runtime, sub: "node/Arm-2" }
    );
    const [clonedFirstArm, clonedSecondArm] = clone.children;

    expect(clonedFirstArm.visible).toBe(false);
    expect(clonedSecondArm.visible).toBe(true);
  });

  it("applies glTF material overrides to named, duplicate, and indexed mesh targets", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const source = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    body.name = "Body Mesh";
    const firstWheel = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    firstWheel.name = "Wheel";
    const secondWheel = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    secondWheel.name = "Wheel";
    source.add(body, firstWheel, secondWheel);
    const texture = new THREE.Texture();
    texture.name = "body-albedo";

    const clone = instantiateGltfModel(
      { gltf: { scene: source } },
      {
        entity: world.createEntity(),
        world,
        runtime,
        materialOverrides: {
          "mesh/Body%20Mesh": {
            kind: "standard",
            color: [0.2, 0.4, 0.6, 1],
            roughness: 0.25,
            metalness: 0.75,
            baseColorTexture: {
              kind: "asset",
              type: "texture",
              uri: "textures/body.png",
            },
          },
          "mesh/Wheel-2": {
            kind: "standard",
            color: [0.8, 0.1, 0.1, 1],
            roughness: 0.5,
            metalness: 0,
          },
        },
        textureResolver: (ref) =>
          ref.uri === "textures/body.png" ? texture : undefined,
      }
    );
    const [clonedBody, clonedFirstWheel, clonedSecondWheel] =
      clone.children as THREE.Mesh[];

    expect(clonedBody.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((clonedBody.material as THREE.MeshStandardMaterial).metalness).toBe(
      0.75
    );
    expect((clonedBody.material as THREE.MeshStandardMaterial).color.b).toBeCloseTo(
      0.6
    );
    expect((clonedBody.material as THREE.MeshStandardMaterial).map).toBeInstanceOf(
      THREE.Texture
    );
    expect((clonedBody.material as THREE.MeshStandardMaterial).map).not.toBe(
      texture
    );
    expect((clonedBody.material as THREE.MeshStandardMaterial).map?.name).toBe(
      "body-albedo"
    );
    expect(clonedFirstWheel.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(clonedSecondWheel.material).toBeInstanceOf(
      THREE.MeshStandardMaterial
    );

    const indexedClone = instantiateGltfModel(
      { gltf: { scene: source } },
      {
        entity: world.createEntity(),
        world,
        runtime,
        materialOverrides: {
          "mesh/0": {
            kind: "standard",
            color: [0.1, 0.9, 0.1, 1],
            roughness: 0.4,
            metalness: 0.2,
          },
        },
      }
    );
    const indexedBody = indexedClone.children[0] as THREE.Mesh;
    expect(indexedBody.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((indexedBody.material as THREE.MeshStandardMaterial).color.g).toBeCloseTo(
      0.9
    );
  });

  it("applies model shadow settings to cloned glTF meshes", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const source = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    const child = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    body.name = "Body";
    child.name = "Child";
    body.add(child);
    source.add(body);

    const clone = instantiateGltfModel(
      { gltf: { scene: source } },
      {
        entity: world.createEntity(),
        world,
        runtime,
        castShadow: true,
        receiveShadow: true,
      }
    );
    const clonedMeshes: THREE.Mesh[] = [];
    clone.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        clonedMeshes.push(node as THREE.Mesh);
      }
    });

    expect(clonedMeshes).toHaveLength(2);
    expect(clonedMeshes.every((mesh) => mesh.castShadow)).toBe(true);
    expect(clonedMeshes.every((mesh) => mesh.receiveShadow)).toBe(true);
  });

  it("applies and clears glTF material overrides in place", () => {
    const source = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    mesh.name = "Panel";
    source.add(mesh);
    const clone = source.clone(true);
    const clonedMesh = clone.getObjectByName("Panel") as THREE.Mesh;
    const originalMaterial = clonedMesh.material;

    applyGltfMaterialOverrides(clone, {
      "mesh/Panel": {
        kind: "standard",
        color: [0.1, 0.2, 0.3, 1],
        roughness: 0.7,
        metalness: 0.1,
      },
    });
    expect(clonedMesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(clonedMesh.material).not.toBe(originalMaterial);

    applyGltfMaterialOverrides(clone, undefined);
    expect(clonedMesh.material).toBe(originalMaterial);
  });

  it("resolves glTF material overrides through material asset refs", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const source = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    mesh.name = "Panel";
    source.add(mesh);

    const clone = instantiateGltfModel(
      { gltf: { scene: source } },
      {
        entity: world.createEntity(),
        world,
        runtime,
        materialResolver: (ref) =>
          ref.uri === "materials/painted"
            ? {
                kind: "standard",
                color: [0.7, 0.6, 0.5, 1],
                roughness: 0.15,
                metalness: 0.85,
              }
            : undefined,
        materialOverrides: {
          "mesh/Panel": {
            kind: "material",
            type: "material",
            uri: "materials/painted",
          },
        },
      }
    );
    const clonedMesh = clone.getObjectByName("Panel") as THREE.Mesh;

    expect(clonedMesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((clonedMesh.material as THREE.MeshStandardMaterial).metalness).toBe(
      0.85
    );
  });
});
