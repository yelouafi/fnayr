import { describe, it, expect, vi } from "vitest";
import * as THREE from "three";
import { createWorld } from "../ecs/world";
import { CommandBuffer } from "../ecs/commands";
import { renderingRegistry, renderingResources } from "./components";
import { ThreeBinding } from "./binding";
import { defineSchema, s } from "../schema";
import { assetRefSchema } from "../asset";
import {
  createRenderSyncSystem,
  createTransformSyncSystem,
  createAssetRequestSystem,
  createAssetResolveSystem,
  AssetResolver,
  createMaterialAssetDependencySystem,
  createMaterialHandler,
  createModelHandler,
  createTextureHandler,
  findAssetRefPaths,
} from "./systems";
import type { SlotEntry } from "./systems";
import { createLightSyncSystem } from "./lights";
import { AssetManager } from "@fnayr/assets";
import type { AssetLoader } from "@fnayr/assets";

/* ------------------------------------------------------------------ */
/*  Mock helpers                                                       */
/* ------------------------------------------------------------------ */

function createMockGltf(name = "root", childNames: string[] = []) {
  const scene = new THREE.Group();
  scene.name = name;
  for (const cn of childNames) {
    const child = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    child.name = cn;
    scene.add(child);
  }
  return { gltf: { scene } };
}

function createMockSkinnedGltf() {
  const scene = new THREE.Group();
  scene.name = "skinned-root";

  const rootBone = new THREE.Bone();
  rootBone.name = "rootBone";
  const childBone = new THREE.Bone();
  childBone.name = "childBone";
  rootBone.add(childBone);

  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.name = "skinnedMesh";
  skinnedMesh.add(rootBone);
  skinnedMesh.bind(new THREE.Skeleton([rootBone, childBone]));

  scene.add(skinnedMesh);
  return { gltf: { scene } };
}

function createMockTexture(name = "texture") {
  const texture = new THREE.Texture();
  texture.name = name;
  return { texture };
}

function getFirstSkinnedMesh(
  obj: THREE.Object3D
): THREE.SkinnedMesh | undefined {
  let result: THREE.SkinnedMesh | undefined;
  obj.traverse((node) => {
    if (!result && node instanceof THREE.SkinnedMesh) {
      result = node;
    }
  });
  return result;
}

function createMockLoader() {
  const pending = new Map<
    string,
    { resolve: (v: any) => void; reject: (e: any) => void }
  >();
  const disposed: unknown[] = [];

  const loader: AssetLoader<any> = {
    load(uri: string) {
      return new Promise((resolve, reject) => {
        pending.set(uri, { resolve, reject });
      });
    },
    dispose(asset: any) {
      disposed.push(asset);
    },
  };

  return {
    loader,
    pending,
    disposed,
    resolve(uri: string, asset: any) {
      const p = pending.get(uri);
      if (p) {
        p.resolve(asset);
        pending.delete(uri);
      }
    },
    reject(uri: string, error: Error) {
      const p = pending.get(uri);
      if (p) {
        p.reject(error);
        pending.delete(uri);
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Setup helper                                                       */
/* ------------------------------------------------------------------ */

function setup() {
  const world = createWorld(renderingRegistry, {
    resources: renderingResources,
  });
  const binding = new ThreeBinding(world);
  const scene = binding.scene;
  const assetManager = new AssetManager();
  const slots = new Map<string, SlotEntry>();
  const mock = createMockLoader();
  assetManager.registerLoader("glb", mock.loader);

  const lightSync = createLightSyncSystem(scene, binding);
  const assetRequest = createAssetRequestSystem(
    assetManager,
    slots,
    renderingRegistry
  );
  const resolver = new AssetResolver();
  resolver.register(createModelHandler() as any);
  const modelResolve = createAssetResolveSystem(assetManager, binding as any, slots, resolver as any);
  const renderSync = createRenderSyncSystem(binding);
  const transformSync = createTransformSyncSystem(binding);

  function frame(fn?: () => void) {
    world.beginFrame();
    fn?.();

    const cmds1 = new CommandBuffer(world);
    lightSync(world, 0, cmds1);
    cmds1.flush();

    const cmds2 = new CommandBuffer(world);
    assetRequest(world as any, 0, cmds2 as any);
    cmds2.flush();

    const cmds3 = new CommandBuffer(world);
    modelResolve(world as any, 0, cmds3 as any);
    cmds3.flush();

    const cmds4 = new CommandBuffer(world);
    renderSync(world, 0, cmds4);
    cmds4.flush();

    const cmds5 = new CommandBuffer(world);
    transformSync(world, 0, cmds5);
    cmds5.flush();

    world.endFrame();
  }

  return {
    world,
    binding,
    scene,
    assetManager,
    slots,
    mock,
    frame,
    assetRequest,
  };
}

function setupTextureMaterials() {
  const world = createWorld(renderingRegistry, {
    resources: renderingResources,
  });
  const binding = new ThreeBinding(world);
  const assetManager = new AssetManager();
  const slots = new Map<string, SlotEntry>();
  const textureMock = createMockLoader();
  const materialMock = createMockLoader();
  assetManager.registerLoader("texture", textureMock.loader);
  assetManager.registerLoader("material", materialMock.loader);

  const renderSync = createRenderSyncSystem(binding);
  const assetRequest = createAssetRequestSystem(
    assetManager,
    slots,
    renderingRegistry
  );
  const materialDependencies = createMaterialAssetDependencySystem(
    assetManager,
    slots
  );
  const resolver = new AssetResolver();
  resolver.register(createMaterialHandler() as any);
  resolver.register(createTextureHandler() as any);
  const textureResolve = createAssetResolveSystem(
    assetManager,
    binding as any,
    slots,
    resolver as any
  );
  const transformSync = createTransformSyncSystem(binding);

  function frame(fn?: () => void) {
    world.beginFrame();
    fn?.();

    const renderCommands = new CommandBuffer(world);
    renderSync(world, 0, renderCommands);
    renderCommands.flush();

    const requestCommands = new CommandBuffer(world);
    assetRequest(world as any, 0, requestCommands as any);
    requestCommands.flush();

    const materialDependencyCommands = new CommandBuffer(world);
    materialDependencies(
      world as any,
      0,
      materialDependencyCommands as any
    );
    materialDependencyCommands.flush();

    const resolveCommands = new CommandBuffer(world);
    textureResolve(world as any, 0, resolveCommands as any);
    resolveCommands.flush();

    const transformCommands = new CommandBuffer(world);
    transformSync(world, 0, transformCommands);
    transformCommands.flush();

    world.endFrame();
  }

  return { world, binding, assetManager, slots, materialMock, textureMock, frame };
}

function meshRendererWithTexture(uri: string) {
  return {
    geometry: { kind: "plane", width: 1, height: 1 },
    material: {
      kind: "standard",
      color: [1, 1, 1, 1],
      roughness: 0.5,
      metalness: 0,
      baseColorTexture: {
        kind: "asset",
        type: "texture",
        uri,
      },
    },
    castShadow: false,
    receiveShadow: false,
  };
}

async function tick() {
  await new Promise((r) => setTimeout(r, 0));
}

const modelSlotKey = (entity: number) => `${entity}:ModelRenderer:asset`;
const meshTextureSlotKey = (entity: number) =>
  `${entity}:MeshRenderer:material.baseColorTexture`;
const meshMaterialTextureSlotKey = (entity: number, textureName: string) =>
  `${entity}:MeshRenderer:material.${textureName}`;
const meshMaterialAssetTextureSlotKey = (entity: number, textureName: string) =>
  `${entity}:MeshRenderer:materialAsset.${textureName}`;
const meshMaterialSlotKey = (entity: number) => `${entity}:MeshRenderer:material`;

/* ------------------------------------------------------------------ */
/*  Tests                                                              */
/* ------------------------------------------------------------------ */

describe("Asset sync", () => {
  // ---- 1. Basic async flow: Path A ----
  it("pending load instantiates after completion (Path A)", async () => {
    const { world, binding, scene, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    // Slot is pending, placeholder Group exists in binding
    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("pending");
    expect(binding.has(entity)).toBe(true);
    expect(binding.get(entity)).toBeInstanceOf(THREE.Group);

    // Resolve the mock loader
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();

    // Run another frame → model clone replaces placeholder
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);
    const obj = binding.get(entity)!;
    expect(obj).toBeInstanceOf(THREE.Group);
    expect(obj.name).toBe("robot");
    expect(scene.children).toContain(obj);
  });

  // ---- 2. Cached hit instantiates same frame (Path B) ----
  it("cached hit instantiates same frame (Path B)", async () => {
    const { world, binding, slots, mock, frame } = setup();

    // Pre-load an asset
    const e1 = world.createEntity();
    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame(); // e1 now active

    expect(slots.get(modelSlotKey(e1))?.status).toBe("active");

    // Add a SECOND entity with the same URI
    const e2 = world.createEntity();
    frame(() => {
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    // Path B cache hit: should be active in the same frame
    expect(slots.get(modelSlotKey(e2))?.status).toBe("active");
    expect(binding.has(e2)).toBe(true);
  });

  // ---- 3. Remove ModelRenderer detaches bound object and releases ref ----
  it("remove ModelRenderer detaches bound object and releases ref", async () => {
    const { world, binding, scene, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame(); // Model bound

    expect(binding.has(entity)).toBe(true);
    const sk = modelSlotKey(entity);
    expect(slots.has(sk)).toBe(true);

    // Remove the component
    frame(() => {
      world.removeComponent(entity, "ModelRenderer" as any);
    });

    expect(binding.has(entity)).toBe(false);
    expect(slots.has(sk)).toBe(false);
    // Scene should not contain the model anymore
    const modelChildren = scene.children.filter(
      (c) => c.userData.entityId === entity
    );
    expect(modelChildren).toHaveLength(0);
  });

  // ---- 4. Entity destroyed while loading: no leak, release once ----
  it("entity destroyed while loading: no leak, release once", async () => {
    const { world, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    const sk = modelSlotKey(entity);
    expect(slots.has(sk)).toBe(true);

    // Destroy entity
    frame(() => {
      world.destroyEntity(entity);
    });

    // Slot cleaned up (dead-entity prune)
    expect(slots.has(sk)).toBe(false);

    // Resolve the mock → tick → no leak
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();

    // Another frame: no crash
    frame();
  });

  // ---- 5. Update new URI: old released, new requested ----
  it("update new URI: old released, new requested, old model cleared immediately", async () => {
    const { world, binding, slots, mock, frame } = setup();
    const entity = world.createEntity();

    // Add model with a.glb
    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "a.glb" },
      });
    });
    mock.resolve("a.glb", createMockGltf("modelA"));
    await tick();
    frame(); // active

    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);

    // Update asset to b.glb
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "b.glb" };
    });

    // Old model removed, slot pending
    expect(slots.get(sk)?.status).toBe("pending");

    // Resolve b.glb
    mock.resolve("b.glb", createMockGltf("modelB"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);
    const obj = binding.get(entity)!;
    expect(obj.name).toBe("modelB");
  });

  // ---- 6. Update same URI+same sub: no-op, no ref leak ----
  it("update same URI+same sub: no-op, no ref leak", async () => {
    const { world, binding, slots, mock, frame, assetManager } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame(); // active

    const sk = modelSlotKey(entity);
    const slotBefore = { ...slots.get(sk)! };
    expect(slotBefore.status).toBe("active");

    // Touch the component with the same data
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "robot.glb" };
    });

    // Still active, same version (no extra request or release)
    const slotAfter = slots.get(sk)!;
    expect(slotAfter.status).toBe("active");
    expect(binding.has(entity)).toBe(true);
  });

  // ---- 7. Update same URI+different sub: no new load, old clone replaced ----
  it("update same URI+different sub: no new load, old clone replaced", async () => {
    const { world, binding, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve(
      "robot.glb",
      createMockGltf("root", ["arm", "head"])
    );
    await tick();
    frame(); // active, full clone

    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("active");

    // Update sub to "arm"
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "robot.glb", sub: "arm" };
    });

    // The sub change triggers pending+clearOnPending, then Path B cache hit resolves it
    // After the frame, status should be active with new clone
    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);

    // The new clone should have "arm" visible
    const obj = binding.get(entity)!;
    const armChild = obj.getObjectByName("arm");
    expect(armChild).toBeDefined();
    expect(armChild!.visible).toBe(true);
  });

  // ---- 8. Sub selection uses recursive visibility ----
  it("sub selection uses recursive visibility", async () => {
    const { world, binding, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          sub: "arm",
        },
      });
    });
    mock.resolve(
      "robot.glb",
      createMockGltf("root", ["arm", "head"])
    );
    await tick();
    frame();

    const obj = binding.get(entity)!;
    const armChild = obj.getObjectByName("arm")!;
    const headChild = obj.getObjectByName("head")!;

    expect(armChild.visible).toBe(true);
    expect(headChild.visible).toBe(false);
    // Root (ancestor of arm) should be visible
    expect(obj.visible).toBe(true);
  });

  // ---- 9. Missing sub name falls back to root clone (warn) ----
  it("missing sub name falls back to root clone (warn)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, binding, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          sub: "nonexistent",
        },
      });
    });
    mock.resolve("robot.glb", createMockGltf("root"));
    await tick();
    frame();

    expect(warnSpy).toHaveBeenCalled();
    // Full clone should be visible
    const obj = binding.get(entity)!;
    expect(obj).toBeDefined();
    expect(obj.visible).toBe(true);

    warnSpy.mockRestore();
  });

  // ---- 10. Empty URI on add: skipped, no slot created ----
  it("empty URI on add: skipped, no slot created", () => {
    const { world, binding, slots, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "" },
      });
    });

    const sk = modelSlotKey(entity);
    expect(slots.has(sk)).toBe(false);
    // Placeholder Group still created by renderSync for ModelRenderer
    expect(binding.has(entity)).toBe(true);
    expect(binding.get(entity)).toBeInstanceOf(THREE.Group);
  });

  // ---- 11. Empty URI on add then non-empty URI on update ----
  it("empty URI on add then non-empty URI on update", async () => {
    const { world, binding, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "" },
      });
    });

    const sk = modelSlotKey(entity);
    expect(slots.has(sk)).toBe(false);

    // Update to a real URI
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "robot.glb" };
    });

    expect(slots.has(sk)).toBe(true);
    expect(slots.get(sk)?.status).toBe("pending");

    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);
  });

  // ---- 12. URI updated from non-empty to empty ----
  it("URI updated from non-empty to empty", async () => {
    const { world, binding, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame(); // active

    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);

    // Update to empty URI
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "" };
    });

    expect(slots.has(sk)).toBe(false);
    expect(binding.has(entity)).toBe(false);
  });

  // ---- 13. Unsupported asset type: slot created as failed, no throw ----
  it("unsupported asset type: slot created as failed, no throw", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });

    const sk = modelSlotKey(entity);
    expect(slots.has(sk)).toBe(true);
    expect(slots.get(sk)?.status).toBe("failed");
    expect(warnSpy).toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  // ---- 14. Unsupported asset type slot counted in LoadingState.failed ----
  it("unsupported asset type slot counted in LoadingState.failed", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });

    const loadingState = (world as any).getResource("LoadingState");
    expect(loadingState).toBeDefined();
    expect(loadingState.failed).toBe(1);

    warnSpy.mockRestore();
  });

  // ---- 15. LoadingState pending/ready/failed totals ----
  it("LoadingState pending/ready/failed totals computed from slot map", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, mock, frame } = setup();

    // Entity 1: glb that will resolve
    const e1 = world.createEntity();
    // Entity 2: glb that stays pending
    const e2 = world.createEntity();
    // Entity 3: unsupported type (failed)
    const e3 = world.createEntity();

    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "a.glb" },
      });
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "b.glb" },
      });
      world.setComponent(e3, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "tex.png" },
      });
    });

    let ls = (world as any).getResource("LoadingState");
    expect(ls.pending).toBe(2);
    expect(ls.failed).toBe(1);
    expect(ls.ready).toBe(0);
    expect(ls.total).toBe(3);

    // Resolve e1
    mock.resolve("a.glb", createMockGltf("a"));
    await tick();
    frame();
    // modelResolve updated slot to "active", but assetRequest already computed
    // LoadingState before modelResolve ran. Run one more frame so assetRequest
    // picks up the updated slot status.
    frame();

    ls = (world as any).getResource("LoadingState");
    expect(ls.ready).toBe(1);
    expect(ls.pending).toBe(1);
    expect(ls.failed).toBe(1);
    expect(ls.total).toBe(3);

    warnSpy.mockRestore();
  });

  it("MeshRenderer baseColorTexture requests a texture and applies it when ready", async () => {
    const { world, binding, slots, textureMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(
        entity,
        "MeshRenderer" as any,
        meshRendererWithTexture("diffuse.png") as any
      );
    });

    const sk = meshTextureSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.uri).toBe("diffuse.png");
    expect(textureMock.pending.has("diffuse.png")).toBe(true);

    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.map).toBeNull();

    const textureAsset = createMockTexture("diffuse");
    textureMock.resolve("diffuse.png", textureAsset);
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(material.map).toBeInstanceOf(THREE.Texture);
    expect(material.map).not.toBe(textureAsset.texture);
    expect(material.map?.name).toBe("diffuse");
  });

  it("MeshRenderer multiple texture refs request and update independent material slots", async () => {
    const { world, binding, slots, textureMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();

    frame(() => {
      const renderer = meshRendererWithTexture("base.png") as any;
      renderer.material.normalTexture = {
        kind: "asset",
        type: "texture",
        uri: "normal-a.png",
      };
      world.setComponent(entity, "MeshRenderer" as any, renderer);
    });

    const baseSlot = meshTextureSlotKey(entity);
    const normalSlot = meshMaterialTextureSlotKey(entity, "normalTexture");
    expect(slots.get(baseSlot)?.uri).toBe("base.png");
    expect(slots.get(normalSlot)?.uri).toBe("normal-a.png");

    textureMock.resolve("base.png", createMockTexture("base"));
    textureMock.resolve("normal-a.png", createMockTexture("normal-a"));
    await tick();
    frame();

    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const baseMap = material.map!;
    expect(baseMap.name).toBe("base");
    expect(material.normalMap?.name).toBe("normal-a");

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.material.normalTexture = {
        kind: "asset",
        type: "texture",
        uri: "normal-b.png",
      };
    });

    expect(slots.get(baseSlot)?.status).toBe("active");
    expect(slots.get(normalSlot)?.status).toBe("pending");
    expect(material.map).toBe(baseMap);
    expect(material.normalMap).toBeNull();

    textureMock.resolve("normal-b.png", createMockTexture("normal-b"));
    await tick();
    frame();

    expect(material.map).toBe(baseMap);
    expect(material.normalMap?.name).toBe("normal-b");
  });

  it("MeshRenderer material asset refs request and apply standard material assets", async () => {
    const { world, binding, slots, materialMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer" as any, {
        geometry: { kind: "plane", width: 1, height: 1 },
        material: {
          kind: "material",
          type: "material",
          uri: "mat-a",
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    const sk = meshMaterialSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.uri).toBe("mat-a");

    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    materialMock.resolve("mat-a", {
      material: {
        kind: "standard",
        color: [0.9, 0.1, 0.2, 1],
        roughness: 0.2,
        metalness: 0.7,
      },
    });
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(material.color.r).toBe(0.9);
    expect(material.color.g).toBe(0.1);
    expect(material.roughness).toBe(0.2);
    expect(material.metalness).toBe(0.7);

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.material = {
        kind: "material",
        type: "material",
        uri: "mat-b",
      };
    });

    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.uri).toBe("mat-b");
    expect(material.color.r).toBe(0.8);
    expect(material.roughness).toBe(0.5);

    materialMock.resolve("mat-b", {
      material: {
        kind: "standard",
        color: [0.1, 0.8, 0.3, 1],
        roughness: 0.9,
        metalness: 0.1,
      },
    });
    await tick();
    frame();

    expect(material.color.r).toBe(0.1);
    expect(material.color.g).toBe(0.8);
    expect(material.roughness).toBe(0.9);

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.material = {
        kind: "standard",
        color: [0.2, 0.3, 0.4, 1],
        roughness: 0.25,
        metalness: 0.35,
      };
    });

    expect(slots.has(sk)).toBe(false);
    expect(material.color.r).toBe(0.2);
    expect(material.color.g).toBe(0.3);
    expect(material.color.b).toBe(0.4);
    expect(material.roughness).toBe(0.25);
    expect(material.metalness).toBe(0.35);
  });

  it("MeshRenderer material asset texture refs request and apply texture dependencies", async () => {
    const { world, binding, assetManager, slots, materialMock, textureMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer" as any, {
        geometry: { kind: "plane", width: 1, height: 1 },
        material: {
          kind: "material",
          type: "material",
          uri: "mat-textured",
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    materialMock.resolve("mat-textured", {
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.4,
        metalness: 0.2,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "albedo-a.png",
        },
        normalTexture: {
          kind: "asset",
          type: "texture",
          uri: "normal-a.png",
        },
      },
    });
    await tick();
    frame();

    const baseSlot = meshMaterialAssetTextureSlotKey(
      entity,
      "baseColorTexture"
    );
    const normalSlot = meshMaterialAssetTextureSlotKey(entity, "normalTexture");

    expect(slots.get(meshMaterialSlotKey(entity))?.status).toBe("active");
    expect(slots.get(baseSlot)).toMatchObject({
      path: ["materialAsset", "baseColorTexture"],
      pathKey: "material.baseColorTexture",
      status: "pending",
      uri: "albedo-a.png",
    });
    expect(slots.get(normalSlot)).toMatchObject({
      path: ["materialAsset", "normalTexture"],
      pathKey: "material.normalTexture",
      status: "pending",
      uri: "normal-a.png",
    });

    textureMock.resolve("albedo-a.png", createMockTexture("albedo-a"));
    textureMock.resolve("normal-a.png", createMockTexture("normal-a"));
    await tick();
    frame();

    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const baseMap = material.map;
    expect(baseMap?.name).toBe("albedo-a");
    expect(material.normalMap?.name).toBe("normal-a");
    expect(slots.get(baseSlot)?.status).toBe("active");
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "albedo-a.png"))
        ?.refCount
    ).toBe(1);

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.castShadow = true;
    });

    expect(slots.get(baseSlot)?.status).toBe("active");
    expect(material.map).toBe(baseMap);
  });

  it("MeshRenderer material asset texture refs release when material assets change", async () => {
    const { world, binding, assetManager, slots, materialMock, textureMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer" as any, {
        geometry: { kind: "plane", width: 1, height: 1 },
        material: {
          kind: "material",
          type: "material",
          uri: "mat-a",
        },
        castShadow: false,
        receiveShadow: false,
      });
    });

    materialMock.resolve("mat-a", {
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "albedo-a.png",
        },
      },
    });
    await tick();
    frame();
    textureMock.resolve("albedo-a.png", createMockTexture("albedo-a"));
    await tick();
    frame();

    const baseSlot = meshMaterialAssetTextureSlotKey(
      entity,
      "baseColorTexture"
    );
    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    expect(material.map?.name).toBe("albedo-a");
    expect(slots.get(baseSlot)?.status).toBe("active");

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.material = {
        kind: "material",
        type: "material",
        uri: "mat-b",
      };
    });

    expect(slots.has(baseSlot)).toBe(false);
    expect(material.map).toBeNull();
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "albedo-a.png"))
    ).toBeUndefined();

    materialMock.resolve("mat-b", {
      material: {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.2,
        metalness: 0.1,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "albedo-b.png",
        },
      },
    });
    await tick();
    frame();

    expect(slots.get(baseSlot)?.uri).toBe("albedo-b.png");
    textureMock.resolve("albedo-b.png", createMockTexture("albedo-b"));
    await tick();
    frame();

    expect(material.map?.name).toBe("albedo-b");

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.material = {
        kind: "standard",
        color: [0.2, 0.3, 0.4, 1],
        roughness: 0.25,
        metalness: 0.35,
      };
    });

    expect(slots.has(baseSlot)).toBe(false);
    expect(material.map).toBeNull();
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "albedo-b.png"))
    ).toBeUndefined();
  });

  it("MeshRenderer baseColorTexture URI changes clear the old map while the new texture is pending", async () => {
    const { world, binding, slots, textureMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(
        entity,
        "MeshRenderer" as any,
        meshRendererWithTexture("a.png") as any
      );
    });
    textureMock.resolve("a.png", createMockTexture("a"));
    await tick();
    frame();

    const sk = meshTextureSlotKey(entity);
    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const oldMap = material.map!;
    const oldMapDispose = vi.spyOn(oldMap, "dispose");

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      renderer.material.baseColorTexture = {
        kind: "asset",
        type: "texture",
        uri: "b.png",
      };
    });

    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.uri).toBe("b.png");
    expect(oldMapDispose).toHaveBeenCalledTimes(1);
    expect(material.map).toBeNull();

    textureMock.resolve("b.png", createMockTexture("b"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(material.map).toBeInstanceOf(THREE.Texture);
    expect(material.map).not.toBe(oldMap);
    expect(material.map?.name).toBe("b");
  });

  it("removing MeshRenderer baseColorTexture releases the slot and clears the runtime map", async () => {
    const { world, binding, slots, textureMock, frame } =
      setupTextureMaterials();
    const entity = world.createEntity();
    const textureAsset = createMockTexture("diffuse");

    frame(() => {
      world.setComponent(
        entity,
        "MeshRenderer" as any,
        meshRendererWithTexture("diffuse.png") as any
      );
    });
    textureMock.resolve("diffuse.png", textureAsset);
    await tick();
    frame();

    const sk = meshTextureSlotKey(entity);
    const mesh = binding.get(entity) as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const oldMap = material.map!;
    const oldMapDispose = vi.spyOn(oldMap, "dispose");

    frame(() => {
      const renderer = world.getMut(entity, "MeshRenderer" as any) as any;
      delete renderer.material.baseColorTexture;
    });

    expect(slots.has(sk)).toBe(false);
    expect(oldMapDispose).toHaveBeenCalledTimes(1);
    expect(material.map).toBeNull();
    expect(textureMock.disposed).toContain(textureAsset);
  });

  // ---- 16. Variant transition: mesh→model via remove MeshRenderer + add ModelRenderer ----
  it("variant transition mesh→model: model replaces mesh after resolve", async () => {
    const { world, binding, scene, mock, frame } = setup();
    const entity = world.createEntity();

    // Start with MeshRenderer
    frame(() => {
      world.setComponent(entity, "MeshRenderer" as any);
    });

    expect(binding.has(entity)).toBe(true);
    expect(binding.get(entity)).toBeInstanceOf(THREE.Mesh);

    // Switch to ModelRenderer: remove MeshRenderer, add ModelRenderer
    frame(() => {
      world.removeComponent(entity, "MeshRenderer" as any);
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    // Mesh removed, placeholder Group created
    expect(binding.has(entity)).toBe(true);
    expect(binding.get(entity)).toBeInstanceOf(THREE.Group);

    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    // After model resolves, binding should have the named model clone (Group)
    expect(binding.has(entity)).toBe(true);
    const obj = binding.get(entity)!;
    expect(obj).toBeInstanceOf(THREE.Group);
    expect(obj.name).toBe("robot");
  });

  // ---- 17. Setting ModelRenderer on add creates placeholder Group, not a mesh ----
  it("setting ModelRenderer on add creates placeholder Group, not a mesh", () => {
    const { world, binding, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    // ModelRenderer: renderSync creates a placeholder Group (not a Mesh)
    const obj = binding.get(entity);
    expect(obj).toBeInstanceOf(THREE.Group);
    expect(obj).not.toBeInstanceOf(THREE.Mesh);
  });

  // ---- 18. Light entity + model entity coexist in scene ----
  it("light entity + model entity coexist in scene", async () => {
    const { world, binding, scene, mock, frame } = setup();
    const lightEntity = world.createEntity();
    const modelEntity = world.createEntity();

    frame(() => {
      world.setComponent(lightEntity, "DirectionalLight" as any, {
        color: [1, 1, 1, 1],
        intensity: 1,
      });
      world.setComponent(modelEntity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    // Model in binding
    expect(binding.has(modelEntity)).toBe(true);
    const obj = binding.get(modelEntity)!;
    expect(obj).toBeInstanceOf(THREE.Group);

    // Light in scene and binding
    expect(binding.has(lightEntity)).toBe(true);
    expect(binding.get(lightEntity)).toBeInstanceOf(THREE.DirectionalLight);
    const lights = scene.children.filter(
      (c) => c instanceof THREE.DirectionalLight
    );
    expect(lights.length).toBeGreaterThanOrEqual(1);
  });

  // ---- 19. Failed load sets slot failed ----
  it("failed load sets slot failed", async () => {
    const { world, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });

    mock.reject("bad.glb", new Error("404 not found"));
    await tick();
    frame();

    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("failed");
  });

  // ---- 20. Failed slot removed releases exactly once ----
  it("failed slot removed releases exactly once", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, frame } = setup();
    const entity = world.createEntity();

    // Unsupported type → slot immediately failed with key=""
    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "tex.png" },
      });
    });

    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("failed");

    // Remove component, frame → no crash
    frame(() => {
      world.removeComponent(entity, "ModelRenderer" as any);
    });

    expect(slots.has(sk)).toBe(false);

    warnSpy.mockRestore();
  });

  // ---- 21. Transform applied to instantiated model ----
  it("transform applied to instantiated model", async () => {
    const { world, binding, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "Transform3D" as any, {
        position: [5, 10, 15],
        rotation: [0, 0, 0, 1],
        scale: [2, 2, 2],
      });
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    const obj = binding.get(entity)!;
    expect(obj).toBeDefined();
    expect(obj.position.x).toBe(5);
    expect(obj.position.y).toBe(10);
    expect(obj.position.z).toBe(15);
    expect(obj.scale.x).toBe(2);
    expect(obj.scale.y).toBe(2);
    expect(obj.scale.z).toBe(2);
  });

  // ---- 22. Component-presence gate prevents stale instantiation ----
  it("component-presence gate prevents stale instantiation", async () => {
    const { world, binding, slots, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    const sk = modelSlotKey(entity);
    expect(slots.has(sk)).toBe(true);

    // Remove ModelRenderer before resolve
    frame(() => {
      world.removeComponent(entity, "ModelRenderer" as any);
    });

    // Slot should be cleaned up by the removed handler
    expect(slots.has(sk)).toBe(false);

    // Now resolve the mock
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    // Model should NOT be instantiated (gate fails)
    expect(binding.has(entity)).toBe(false);
  });

  // ---- 23. Retry should invalidate error and trigger a new load ----
  it("retryFailed invalidates error and triggers a fresh load", async () => {
    const { world, slots, mock, frame, assetRequest } = setup();
    const entity = world.createEntity();
    const loadSpy = vi.spyOn(mock.loader, "load");
    const sk = modelSlotKey(entity);
    const key = AssetManager.cacheKey("glb", "bad.glb");

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });

    expect(loadSpy).toHaveBeenCalledTimes(1);

    mock.reject("bad.glb", new Error("first failure"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("failed");

    assetRequest.retryFailed(key);

    // Expected behavior: invalidate + fresh request should call loader again.
    expect(loadSpy).toHaveBeenCalledTimes(2);
  });

  // ---- 24. Key-switch from active model should clear old binding immediately ----
  it("URI key switch clears active model binding before new asset is ready", async () => {
    const { world, binding, scene, slots, mock, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "a.glb" },
      });
    });
    mock.resolve("a.glb", createMockGltf("modelA"));
    await tick();
    frame();

    const firstObj = binding.get(entity)!;
    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "b.glb" };
    });

    // Expected behavior: active->pending key switch pre-clears old object.
    expect(slots.get(sk)?.status).toBe("pending");
    expect(binding.has(entity)).toBe(false);
    expect(scene.children.includes(firstObj)).toBe(false);
  });

  // ---- 25. Variant transition mesh→model should not leave stale mesh in scene ----
  it("variant transition mesh→model leaves exactly one scene object for the entity", async () => {
    const { world, binding, scene, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "MeshRenderer" as any);
    });
    expect(binding.get(entity)).toBeInstanceOf(THREE.Mesh);

    frame(() => {
      world.removeComponent(entity, "MeshRenderer" as any);
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    const objectsForEntity = scene.children.filter(
      (obj) => obj.userData.entityId === entity
    );

    expect(objectsForEntity).toHaveLength(1);
    expect(objectsForEntity[0]).toBeInstanceOf(THREE.Group);
  });

  // ---- 26. Failed slot should not become pending on sub-only updates ----
  it("failed slot remains failed when only sub changes", async () => {
    const { world, slots, mock, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });

    mock.reject("bad.glb", new Error("load failed"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("failed");

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = {
        kind: "asset",
        type: "glb",
        uri: "bad.glb",
        sub: "arm",
      };
    });

    expect(slots.get(sk)?.status).toBe("failed");
  });

  // ---- 27b. Pending slot sub change should advance generation ----
  it("pending slot sub change advances generation", () => {
    const { world, slots, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          sub: "arm",
        },
      });
    });

    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.version).toBe(0);

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
        sub: "head",
      };
    });

    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.version).toBe(1);
  });

  // ---- 27c. Failed slot sub change should advance generation ----
  it("failed slot sub change advances generation", async () => {
    const { world, slots, mock, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb", sub: "arm" },
      });
    });
    mock.reject("bad.glb", new Error("load failed"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("failed");
    expect(slots.get(sk)?.version).toBe(0);

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = {
        kind: "asset",
        type: "glb",
        uri: "bad.glb",
        sub: "head",
      };
    });

    expect(slots.get(sk)?.status).toBe("failed");
    expect(slots.get(sk)?.version).toBe(1);
  });

  // ---- 27. retryFailed should handle unsupported-type failed slots ----
  it("retryFailed re-requests unsupported-type slot after loader registration", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, assetManager, assetRequest, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });

    expect(slots.get(sk)?.status).toBe("failed");
    expect(slots.get(sk)?.key).toBe("");

    const textureLoad = vi.fn(() => Promise.resolve({ tex: "ok" }));
    assetManager.registerLoader("texture", {
      load: textureLoad,
      dispose: vi.fn(),
    });

    assetRequest.retryFailed(AssetManager.cacheKey("texture", "diffuse.png"));

    expect(textureLoad).toHaveBeenCalledTimes(1);
    expect(slots.get(sk)?.status).toBe("pending");
    expect(slots.get(sk)?.key).toBe(
      AssetManager.cacheKey("texture", "diffuse.png")
    );

    warnSpy.mockRestore();
  });

  // ---- 28. Skinned models should have independent skeleton clones ----
  it("same cached skinned model creates independent skeletons per entity", async () => {
    const { world, binding, mock, frame } = setup();
    const e1 = world.createEntity();
    const e2 = world.createEntity();

    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "rig.glb" },
      });
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "rig.glb" },
      });
    });

    mock.resolve("rig.glb", createMockSkinnedGltf());
    await tick();
    frame();

    const obj1 = binding.get(e1)!;
    const obj2 = binding.get(e2)!;
    const skinned1 = getFirstSkinnedMesh(obj1);
    const skinned2 = getFirstSkinnedMesh(obj2);
    expect(skinned1).toBeDefined();
    expect(skinned2).toBeDefined();

    expect(skinned1!.skeleton.bones[0]).not.toBe(skinned2!.skeleton.bones[0]);
    expect(
      obj1.getObjectByProperty("uuid", skinned1!.skeleton.bones[0].uuid)
    ).toBeDefined();
    expect(
      obj2.getObjectByProperty("uuid", skinned2!.skeleton.bones[0].uuid)
    ).toBeDefined();
  });

  // ---- 29. Variant transition model→mesh restores mesh binding ----
  it("variant transition model→mesh creates mesh binding after model was active", async () => {
    const { world, binding, scene, slots, mock, frame } = setup();
    const entity = world.createEntity();

    // Start with ModelRenderer
    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    expect(binding.get(entity)).toBeInstanceOf(THREE.Group);

    // Switch to MeshRenderer: remove ModelRenderer, add MeshRenderer
    frame(() => {
      world.removeComponent(entity, "ModelRenderer" as any);
      world.setComponent(entity, "MeshRenderer" as any);
    });

    // Slot should be cleaned up (ModelRenderer removed)
    expect(slots.has(modelSlotKey(entity))).toBe(false);
    // Binding should be a mesh now
    expect(binding.has(entity)).toBe(true);
    expect(binding.get(entity)).toBeInstanceOf(THREE.Mesh);
  });

  // ---- 30. Existing cached error should fail new slots (not remain pending) ----
  it("requesting a key already cached as error does not leave new slot pending", async () => {
    const { world, slots, mock, frame } = setup();
    const e1 = world.createEntity();

    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });
    mock.reject("bad.glb", new Error("load failed"));
    await tick();
    frame();

    expect(slots.get(modelSlotKey(e1))?.status).toBe("failed");

    const e2 = world.createEntity();
    frame(() => {
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });
    frame();

    expect(slots.get(modelSlotKey(e2))?.status).toBe("failed");
  });

  // ---- 30b. Active model should clear when switching to URI already cached as error ----
  it("switching active model to cached-error URI clears stale binding immediately", async () => {
    const { world, binding, slots, mock, frame } = setup();

    const badEntity = world.createEntity();
    frame(() => {
      world.setComponent(badEntity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });
    mock.reject("bad.glb", new Error("load failed"));
    await tick();
    frame();

    const entity = world.createEntity();
    const sk = modelSlotKey(entity);
    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "good.glb" },
      });
    });
    mock.resolve("good.glb", createMockGltf("good"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "bad.glb" };
    });

    expect(binding.has(entity)).toBe(false);
  });

  // ---- 31. Two entities same URI: one load, two independent clones ----
  it("two entities same URI: one load, two independent clones", async () => {
    const { world, binding, mock, frame } = setup();
    const loadSpy = vi.spyOn(mock.loader, "load");
    const e1 = world.createEntity();
    const e2 = world.createEntity();

    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    // Dedup: loader.load called only once
    expect(loadSpy).toHaveBeenCalledTimes(1);

    mock.resolve("robot.glb", createMockGltf("robot", ["arm", "head"]));
    await tick();
    frame();

    // Two independent clones
    const obj1 = binding.get(e1)!;
    const obj2 = binding.get(e2)!;
    expect(obj1).toBeDefined();
    expect(obj2).toBeDefined();
    expect(obj1).not.toBe(obj2);
  });

  // ---- 32. Remove + destroy same frame → releases exactly once ----
  it("remove + destroy same frame releases exactly once", async () => {
    const { world, slots, mock, frame, assetManager } = setup();
    const entity = world.createEntity();
    const key = AssetManager.cacheKey("glb", "robot.glb");

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame(); // active

    expect(assetManager.peek(key)?.refCount).toBe(1);

    // Remove component and destroy entity in same frame
    frame(() => {
      world.removeComponent(entity, "ModelRenderer" as any);
      world.destroyEntity(entity);
    });

    // No double-release: entry cleaned up once
    expect(assetManager.peek(key)).toBeUndefined();
    expect(slots.has(modelSlotKey(entity))).toBe(false);
  });

  // ---- 33. Multiple writes same frame coalesce to one effective transition ----
  it("multiple writes same frame coalesce to one effective transition", async () => {
    const { world, slots, mock, frame } = setup();
    const entity = world.createEntity();
    const loadSpy = vi.spyOn(mock.loader, "load");

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "a.glb" },
      });
    });
    mock.resolve("a.glb", createMockGltf("modelA"));
    await tick();
    frame(); // active with a.glb

    loadSpy.mockClear();

    // Two writes in one frame: uri a→b→c
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "glb", uri: "b.glb" };
      const mr2 = world.getMut(entity, "ModelRenderer" as any) as any;
      mr2.asset = { kind: "asset", type: "glb", uri: "c.glb" };
    });

    const sk = modelSlotKey(entity);
    // System sees only the final value (c.glb), not intermediate (b.glb)
    expect(slots.get(sk)?.uri).toBe("c.glb");
    expect(slots.get(sk)?.status).toBe("pending");
    // Only c.glb was requested, not b.glb
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(loadSpy).toHaveBeenCalledWith("c.glb", undefined);
  });

  // ---- 34. Deep nesting: intermediate siblings hidden ----
  it("deep nesting sub selection hides intermediate siblings", async () => {
    const { world, binding, mock, frame } = setup();
    const entity = world.createEntity();

    // Build nested hierarchy: root > body > [arm > hand, leg], head
    const root = new THREE.Group();
    root.name = "root";
    const body = new THREE.Group();
    body.name = "body";
    root.add(body);
    const arm = new THREE.Group();
    arm.name = "arm";
    body.add(arm);
    const hand = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    hand.name = "hand";
    arm.add(hand);
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    leg.name = "leg";
    body.add(leg);
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial()
    );
    head.name = "head";
    root.add(head);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "char.glb", sub: "arm" },
      });
    });
    mock.resolve("char.glb", { gltf: { scene: root } });
    await tick();
    frame();

    const obj = binding.get(entity)!;
    // Target and descendants visible
    expect(obj.getObjectByName("arm")!.visible).toBe(true);
    expect(obj.getObjectByName("hand")!.visible).toBe(true);
    // Ancestors visible
    expect(obj.getObjectByName("body")!.visible).toBe(true);
    expect(obj.visible).toBe(true);
    // Siblings hidden
    expect(obj.getObjectByName("leg")!.visible).toBe(false);
    expect(obj.getObjectByName("head")!.visible).toBe(false);
  });

  // ---- 35. Unsupported failed slots tracked with zero manager refs ----
  it("unsupported failed slots are tracked with zero manager refs", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, assetManager, frame } = setup();
    const entity = world.createEntity();
    const key = AssetManager.cacheKey("texture", "diffuse.png");

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });

    const sk = modelSlotKey(entity);
    expect(slots.get(sk)?.status).toBe("failed");
    expect(slots.get(sk)?.key).toBe("");
    // No entry in asset manager (no loader, so no request was made)
    expect(assetManager.peek(key)).toBeUndefined();

    warnSpy.mockRestore();
  });

  // ---- 36. Loader registered later + component touch → recovers to pending ----
  it("unsupported-type slot recovers to pending on component touch after loader registered", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, assetManager, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });
    expect(slots.get(sk)?.status).toBe("failed");

    // Register loader
    assetManager.registerLoader("texture", {
      load: vi.fn(() => Promise.resolve({ tex: "ok" })),
      dispose: vi.fn(),
    });

    // Loader registration alone does not trigger recovery
    frame();
    expect(slots.get(sk)?.status).toBe("failed");

    // Touch the component (triggers update event)
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "texture", uri: "diffuse.png" };
    });

    expect(slots.get(sk)?.status).toBe("pending");

    warnSpy.mockRestore();
  });

  // ---- 37. Touch without loader: no-op for unsupported type ----
  it("touch unsupported-type slot without loader is a no-op", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });
    expect(slots.get(sk)?.status).toBe("failed");

    // Touch without registering loader → no recovery
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "texture", uri: "diffuse.png" };
    });

    expect(slots.get(sk)?.status).toBe("failed");

    warnSpy.mockRestore();
  });

  // ---- 37b. Unsupported slot URI change still updates tracked slot metadata ----
  it("unsupported-type URI change updates slot uri and version even without loader", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, slots, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "a.png" },
      });
    });

    const first = slots.get(sk);
    expect(first?.status).toBe("failed");
    expect(first?.uri).toBe("a.png");
    expect(first?.version).toBe(0);

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "texture", uri: "b.png" };
    });

    const second = slots.get(sk);
    expect(second?.status).toBe("failed");
    expect(second?.uri).toBe("b.png");
    expect(second?.version).toBe(1);

    warnSpy.mockRestore();
  });

  // ---- 38. Multiple retryFailed(key) coalesced per slot ----
  it("multiple retryFailed(key) in one frame are coalesced per slot", async () => {
    const { world, slots, mock, frame, assetRequest } = setup();
    const entity = world.createEntity();
    const loadSpy = vi.spyOn(mock.loader, "load");
    const key = AssetManager.cacheKey("glb", "bad.glb");

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "bad.glb" },
      });
    });
    mock.reject("bad.glb", new Error("fail"));
    await tick();
    frame();

    expect(slots.get(modelSlotKey(entity))?.status).toBe("failed");
    loadSpy.mockClear();

    // Call retryFailed twice — should produce at most one new request
    assetRequest.retryFailed(key);
    assetRequest.retryFailed(key);

    expect(loadSpy).toHaveBeenCalledTimes(1);
  });

  // ---- 39. Divergent options warning at integration level ----
  it("divergent options warning emits at most once per load attempt", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, frame } = setup();
    const e1 = world.createEntity();
    const e2 = world.createEntity();
    const e3 = world.createEntity();

    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          options: { quality: "high" },
        },
      });
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          options: { quality: "low" },
        },
      });
      world.setComponent(e3, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          options: { quality: "medium" },
        },
      });
    });

    const divergentWarns = warnSpy.mock.calls.filter((args) =>
      String(args[0]).includes("Divergent options")
    );
    expect(divergentWarns.length).toBe(1);

    warnSpy.mockRestore();
  });

  // ---- 40. Unsupported-type warning at most once per slot-generation ----
  it("unsupported-type warning emits at most once per slot-generation", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "texture", uri: "diffuse.png" },
      });
    });

    const warnCount1 = warnSpy.mock.calls.filter((args) =>
      String(args[0]).includes("No loader registered")
    ).length;
    expect(warnCount1).toBe(1);

    // Touch component with same data — should NOT warn again
    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "texture", uri: "diffuse.png" };
    });

    const warnCount2 = warnSpy.mock.calls.filter((args) =>
      String(args[0]).includes("No loader registered")
    ).length;
    expect(warnCount2).toBe(1);

    warnSpy.mockRestore();
  });

  // ---- 41. Missing sub fallback warning at most once per slot-generation ----
  it("missing sub fallback warning emits at most once per slot-generation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "robot.glb",
          sub: "nonexistent",
        },
      });
    });
    mock.resolve("robot.glb", createMockGltf("root"));
    await tick();
    frame();

    const subWarns = warnSpy.mock.calls.filter((args) =>
      String(args[0]).includes("not found in glTF")
    );
    expect(subWarns.length).toBe(1);

    warnSpy.mockRestore();
  });

  // ---- 42. Schema walker supports multiple AssetRef fields per component ----
  it("schema walker supports multiple AssetRef fields per component", () => {
    const { assetManager } = setup();
    const multiRegistry = {
      MultiAsset: {
        type: "object" as const,
        properties: {
          asset1: {
            type: "object" as const,
            properties: {},
            meta: { kind: "assetRef" },
          },
          asset2: {
            type: "object" as const,
            properties: {},
            meta: { kind: "assetRef" },
          },
        },
      },
    };

    expect(findAssetRefPaths(multiRegistry).get("MultiAsset")).toEqual([
      ["asset1"],
      ["asset2"],
    ]);
    expect(() =>
      createAssetRequestSystem(assetManager, new Map(), multiRegistry)
    ).not.toThrow();
  });

  // ---- 43. Per-entity clone independence; source disposed only at zero refCount ----
  it("per-entity clone independence and source disposed only at zero refCount", async () => {
    const { world, binding, mock, frame, assetManager } = setup();
    const e1 = world.createEntity();
    const e2 = world.createEntity();
    const key = AssetManager.cacheKey("glb", "robot.glb");

    frame(() => {
      world.setComponent(e1, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
      world.setComponent(e2, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });

    const sourceAsset = createMockGltf("robot");
    mock.resolve("robot.glb", sourceAsset);
    await tick();
    frame();

    // Two independent clones (different object identities)
    const obj1 = binding.get(e1)!;
    const obj2 = binding.get(e2)!;
    expect(obj1).not.toBe(obj2);

    // RefCount is 2
    expect(assetManager.peek(key)?.refCount).toBe(2);

    // Remove first entity's component — source NOT disposed
    frame(() => {
      world.removeComponent(e1, "ModelRenderer" as any);
    });
    expect(assetManager.peek(key)?.refCount).toBe(1);
    expect(assetManager.peek(key)?.status).toBe("ready");
    expect(mock.disposed).toHaveLength(0);

    // Remove second entity's component — source disposed at zero refCount
    frame(() => {
      world.removeComponent(e2, "ModelRenderer" as any);
    });
    expect(assetManager.peek(key)).toBeUndefined();
    expect(mock.disposed).toContain(sourceAsset);
  });

  // ---- 44. Variant transition model→mesh via remove+add creates mesh in same frame ----
  it("switching active model to mesh creates mesh binding in same frame", async () => {
    const { world, binding, mock, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();
    expect(binding.get(entity)).toBeInstanceOf(THREE.Group);

    // Switch to MeshRenderer
    frame(() => {
      world.removeComponent(entity, "ModelRenderer" as any);
      world.setComponent(entity, "MeshRenderer" as any);
    });

    expect(world.hasComponent(entity, "MeshRenderer" as any)).toBe(true);
    expect(binding.has(entity)).toBe(true);
    expect(binding.get(entity)).toBeInstanceOf(THREE.Mesh);
  });

  // ---- 45. Active->unsupported transition should clear stale binding ----
  it("switching an active model to an unsupported type clears the old binding immediately", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { world, binding, slots, mock, frame } = setup();
    const entity = world.createEntity();
    const sk = modelSlotKey(entity);

    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
    });
    mock.resolve("robot.glb", createMockGltf("robot"));
    await tick();
    frame();

    expect(slots.get(sk)?.status).toBe("active");
    expect(binding.has(entity)).toBe(true);

    frame(() => {
      const mr = world.getMut(entity, "ModelRenderer" as any) as any;
      mr.asset = { kind: "asset", type: "texture", uri: "diffuse.png" };
    });

    expect(slots.get(sk)?.status).toBe("failed");
    expect(binding.has(entity)).toBe(false);
    warnSpy.mockRestore();
  });

  // ---- 46. Non-ModelRenderer asset slots must not be resolved as glTF models ----
  it("model resolver ignores ready slots that do not belong to ModelRenderer", async () => {
    const AudioAsset = defineSchema(
      s.object({
        asset: assetRefSchema,
      }),
    );
    const registry = {
      ...renderingRegistry,
      AudioAsset,
    } as const;

    const world = createWorld(registry, {
      resources: renderingResources,
    });
    const binding = new ThreeBinding(world as any);
    const scene = binding.scene;
    const assetManager = new AssetManager();
    const slots = new Map<string, SlotEntry>();

    const glbLoader: AssetLoader<unknown> = {
      load: vi.fn(() => new Promise(() => {})),
      dispose: vi.fn(),
    };
    const audioLoader: AssetLoader<unknown> = {
      load: vi.fn(() => Promise.resolve({ bytes: new Uint8Array([1, 2, 3]) })),
      dispose: vi.fn(),
    };

    assetManager.registerLoader("glb", glbLoader);
    assetManager.registerLoader("audioClip", audioLoader);

    const lightSync = createLightSyncSystem(scene, binding);
    const assetRequest = createAssetRequestSystem(assetManager, slots, registry as any);
    const resolver2 = new AssetResolver();
    resolver2.register(createModelHandler() as any);
    const modelResolve = createAssetResolveSystem(assetManager, binding as any, slots, resolver2 as any);
    const renderSync = createRenderSyncSystem(binding as any);
    const transformSync = createTransformSyncSystem(binding as any);

    function frame(fn?: () => void) {
      world.beginFrame();
      fn?.();

      const cmds1 = new CommandBuffer(world as any);
      lightSync(world as any, 0, cmds1 as any);
      cmds1.flush();

      const cmds2 = new CommandBuffer(world as any);
      assetRequest(world as any, 0, cmds2 as any);
      cmds2.flush();

      const cmds3 = new CommandBuffer(world as any);
      modelResolve(world as any, 0, cmds3 as any);
      cmds3.flush();

      const cmds4 = new CommandBuffer(world as any);
      renderSync(world as any, 0, cmds4 as any);
      cmds4.flush();

      const cmds5 = new CommandBuffer(world as any);
      transformSync(world as any, 0, cmds5 as any);
      cmds5.flush();

      world.endFrame();
    }

    const entity = world.createEntity();
    frame(() => {
      world.setComponent(entity, "ModelRenderer" as any, {
        asset: { kind: "asset", type: "glb", uri: "robot.glb" },
      });
      world.setComponent(entity, "AudioAsset" as any, {
        asset: { kind: "asset", type: "audioClip", uri: "theme.ogg" },
      });
    });

    await tick();

    expect(() => frame()).not.toThrow();
  });
});
