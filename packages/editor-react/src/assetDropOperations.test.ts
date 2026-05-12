import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { createWorld, Hierarchy, s } from "@fnayr/ecs";
import {
  AssetManifestStore,
  AssetUriResolver,
  type ProjectFolder,
} from "@fnayr/editor-assets";
import {
  EDITOR_HIDDEN,
  EDITOR_LOCKED,
  EDITOR_SELECTABLE,
  editorStateRegistry,
  type EditorCommand,
} from "@fnayr/editor-core";
import {
  MeshRenderer,
  ModelRenderer,
  Transform3D,
  type MaterialGraphData,
  type MeshRendererData,
  type ModelRendererData,
} from "@fnayr/three-engine";
import {
  createAssetDropCommand,
  createStandardMaterialForTextureDrop,
  executeAssetDropOperation,
  resolveAssetDropPreview,
  resolveAssetDropOperation,
} from "./assetDropOperations";

const registry = {
  ...editorStateRegistry,
  Meta: s.object({
    name: s.string({ default: "" }),
  }),
  Transform3D,
  MeshRenderer,
  ModelRenderer,
} as const;

const material: MaterialGraphData = {
  kind: "standard",
  color: [0.8, 0.8, 0.8, 1],
  roughness: 0.5,
  metalness: 0,
};

function makeProjectFolder(isOpen = true): ProjectFolder {
  return {
    isOpen,
    getFile: vi.fn(),
    writeTextFile: vi.fn(),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeAssetManifestStore(isOpen = true): AssetManifestStore {
  const folder = makeProjectFolder(isOpen);
  return new AssetManifestStore(
    folder,
    new AssetManager(),
    new AssetUriResolver(folder)
  );
}

function createHarness() {
  const world = createWorld(registry);
  const hierarchy = new Hierarchy(world);
  return { world, hierarchy };
}

function meshRenderer(
  materialValue: MaterialGraphData = material
): MeshRendererData {
  return {
    geometry: { kind: "box", width: 1, height: 1, depth: 1 },
    material: materialValue,
    castShadow: true,
    receiveShadow: false,
  };
}

function modelRenderer(uri: string): ModelRendererData {
  return {
    asset: {
      kind: "asset",
      type: "glb",
      uri,
      sub: "",
      options: {},
    },
    castShadow: true,
    receiveShadow: false,
  };
}

describe("asset drop operations", () => {
  it("previews drop intent from asset type alone", () => {
    const { world } = createHarness();
    const modelEntity = world.createEntity();
    const meshEntity = world.createEntity();
    const plainEntity = world.createEntity();
    world.setComponent(modelEntity, "ModelRenderer", modelRenderer("asset:old"));
    world.setComponent(meshEntity, "MeshRenderer", meshRenderer());

    expect(
      resolveAssetDropPreview(world, { type: "glb" }, {
        kind: "entity",
        entity: modelEntity,
      })
    ).toEqual({
      kind: "assign-model-asset",
      effect: "assign",
      label: "Assign model",
    });
    expect(
      resolveAssetDropPreview(world, { type: "glb" }, {
        kind: "entity",
        entity: plainEntity,
        fallbackParent: plainEntity,
      })
    ).toEqual({
      kind: "create-model-entity",
      effect: "create",
      label: "Create child model",
    });
    expect(
      resolveAssetDropPreview(world, { type: "texture" }, {
        kind: "entity",
        entity: meshEntity,
      })
    ).toEqual({
      kind: "assign-texture-material",
      effect: "assign",
      label: "Assign texture",
    });
    expect(
      resolveAssetDropPreview(world, { type: "material" }, {
        kind: "entity",
        entity: plainEntity,
      })
    ).toBeNull();
    expect(
      resolveAssetDropPreview(world, { type: "material" }, { kind: "root" })
    ).toBeNull();
  });

  it("resolves compatible entity drops as assignments", () => {
    const { world } = createHarness();
    const modelEntity = world.createEntity();
    const meshEntity = world.createEntity();
    world.setComponent(modelEntity, "ModelRenderer", modelRenderer("asset:old"));
    world.setComponent(meshEntity, "MeshRenderer", meshRenderer());

    expect(
      resolveAssetDropOperation(
        world,
        { path: "models/robot.glb", uri: "asset:robot", type: "glb" },
        { kind: "entity", entity: modelEntity }
      )
    ).toMatchObject({
      kind: "assign-model-asset",
      entity: modelEntity,
      model: { uri: "asset:robot" },
    });

    expect(
      resolveAssetDropOperation(
        world,
        {
          path: "materials/brass.material.json",
          uri: "asset:brass",
          type: "material",
        },
        { kind: "entity", entity: meshEntity }
      )
    ).toEqual({
      kind: "assign-material",
      entity: meshEntity,
      material: { kind: "material", type: "material", uri: "asset:brass" },
    });

    expect(
      resolveAssetDropOperation(
        world,
        { path: "textures/albedo.png", uri: "asset:albedo", type: "texture" },
        { kind: "entity", entity: meshEntity }
      )
    ).toMatchObject({
      kind: "assign-texture-material",
      entity: meshEntity,
      texture: { uri: "asset:albedo" },
      name: "albedo",
    });
  });

  it("does not preview or execute assignment drops on locked entities", () => {
    const { world, hierarchy } = createHarness();
    const meshEntity = world.createEntity();
    world.setComponent(meshEntity, "MeshRenderer", meshRenderer());
    world.setComponent(meshEntity, EDITOR_LOCKED);

    expect(
      resolveAssetDropPreview(world, { type: "material" }, {
        kind: "entity",
        entity: meshEntity,
      })
    ).toBeNull();

    const operation = resolveAssetDropOperation(
      world,
      {
        path: "materials/brass.material.json",
        uri: "asset:brass",
        type: "material",
      },
      { kind: "entity", entity: meshEntity }
    );

    expect(operation).toMatchObject({
      kind: "assign-material",
      entity: meshEntity,
    });
    expect(
      operation
        ? createAssetDropCommand(world, hierarchy, operation, {
            material,
            registry,
          })
        : null
    ).toBeNull();
  });

  it("uses editor editability for entity asset drops", () => {
    const { world, hierarchy } = createHarness();
    const hiddenMesh = world.createEntity();
    const unselectableMesh = world.createEntity();
    world.setComponent(hiddenMesh, "MeshRenderer", meshRenderer());
    world.setComponent(hiddenMesh, EDITOR_HIDDEN);
    world.setComponent(unselectableMesh, "MeshRenderer", meshRenderer());
    world.setComponent(unselectableMesh, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });

    expect(
      resolveAssetDropPreview(world, { type: "material" }, {
        kind: "entity",
        entity: hiddenMesh,
      })
    ).toEqual({
      kind: "assign-material",
      effect: "assign",
      label: "Assign material",
    });

    const hiddenOperation = resolveAssetDropOperation(
      world,
      {
        path: "materials/hidden.material.json",
        uri: "asset:hidden",
        type: "material",
      },
      { kind: "entity", entity: hiddenMesh }
    );
    const hiddenCommand = hiddenOperation
      ? createAssetDropCommand(world, hierarchy, hiddenOperation, {
          material,
          registry,
        })
      : null;
    expect(hiddenCommand).not.toBeNull();

    expect(
      resolveAssetDropPreview(world, { type: "material" }, {
        kind: "entity",
        entity: unselectableMesh,
      })
    ).toBeNull();
    const unselectableOperation = resolveAssetDropOperation(
      world,
      {
        path: "materials/locked-out.material.json",
        uri: "asset:locked-out",
        type: "material",
      },
      { kind: "entity", entity: unselectableMesh }
    );
    expect(
      unselectableOperation
        ? createAssetDropCommand(world, hierarchy, unselectableOperation, {
            material,
            registry,
          })
        : null
    ).toBeNull();
  });

  it("falls back to model entity creation when a glb is dropped on a non-model target", () => {
    const { world } = createHarness();
    const parent = world.createEntity();

    expect(
      resolveAssetDropOperation(
        world,
        {
          path: "models/robot.glb",
          uri: "asset:robot",
          label: "Robot",
          type: "glb",
        },
        {
          kind: "entity",
          entity: parent,
          fallbackParent: parent,
          transform: { position: [1, 2, 3] },
        }
      )
    ).toEqual({
      kind: "create-model-entity",
      model: { uri: "asset:robot", sub: "", name: "Robot" },
      parent,
      transform: { position: [1, 2, 3] },
    });
  });

  it("does not create model children under locked parents", () => {
    const { world, hierarchy } = createHarness();
    const parent = world.createEntity();
    world.setComponent(parent, EDITOR_LOCKED);
    const operation = resolveAssetDropOperation(
      world,
      {
        path: "models/robot.glb",
        uri: "asset:robot",
        label: "Robot",
        type: "glb",
      },
      {
        kind: "entity",
        entity: parent,
        fallbackParent: parent,
      }
    );

    expect(operation).toMatchObject({
      kind: "create-model-entity",
      parent,
    });
    expect(
      operation
        ? createAssetDropCommand(world, hierarchy, operation, {
            material,
            registry,
          })
        : null
    ).toBeNull();
  });

  it("creates model entities through a command", () => {
    const { world, hierarchy } = createHarness();
    const parent = world.createEntity();
    const operation = resolveAssetDropOperation(
      world,
      {
        path: "models/robot.glb",
        uri: "asset:robot",
        label: "Robot",
        type: "glb",
      },
      { kind: "entity", entity: parent, fallbackParent: parent }
    );

    expect(operation?.kind).toBe("create-model-entity");
    const command = createAssetDropCommand(world, hierarchy, operation!, {
      material,
      registry,
    });
    command?.execute();

    const entity = command?.getEntity();
    expect(entity).not.toBeNull();
    expect(hierarchy.getParent(entity!)).toBe(parent);
    expect(world.getComponent(entity!, "Meta")).toEqual({ name: "Robot" });
    expect(world.getComponent(entity!, "ModelRenderer")).toMatchObject({
      asset: { uri: "asset:robot" },
    });

    command?.undo();
    expect(world.isAlive(entity!)).toBe(false);
  });

  it("creates GLB drops as an entity hierarchy when manifest metadata is available", () => {
    const { world, hierarchy } = createHarness();
    const assetManifestStore = makeAssetManifestStore();
    assetManifestStore.setManifest({
      version: 1,
      assets: [
        {
          id: "models-robot",
          type: "glb",
          uri: "models/robot.glb",
          label: "Robot",
          tags: [],
          dependencies: [],
          meta: {
            gltf: {
              version: 1,
              source: "glb",
              asset: {},
              defaultScene: 0,
              counts: {
                scene: 1,
                node: 4,
                mesh: 2,
                material: 0,
                animation: 0,
                camera: 0,
                skin: 0,
                texture: 0,
                image: 0,
              },
              subAssets: [
                {
                  id: "scene/Main",
                  kind: "scene",
                  index: 0,
                  label: "Main",
                  nodes: [0],
                },
                {
                  id: "node/Root",
                  kind: "node",
                  index: 0,
                  label: "Root",
                  children: [1, 2],
                  translation: [0, 1, 0],
                },
                {
                  id: "node/Body",
                  kind: "node",
                  index: 1,
                  label: "Body",
                  mesh: 0,
                  translation: [1, 0, 0],
                },
                {
                  id: "node/WeaponMount",
                  kind: "node",
                  index: 2,
                  label: "WeaponMount",
                  children: [3],
                },
                {
                  id: "node/Weapon",
                  kind: "node",
                  index: 3,
                  label: "Weapon",
                  mesh: 1,
                  scale: [0.5, 0.5, 0.5],
                },
                {
                  id: "mesh/BodyMesh",
                  kind: "mesh",
                  index: 0,
                  label: "BodyMesh",
                },
                {
                  id: "mesh/WeaponMesh",
                  kind: "mesh",
                  index: 1,
                  label: "WeaponMesh",
                },
              ],
            },
          },
        },
        {
          id: "models-robot-body-mesh",
          type: "mesh",
          uri: "models/robot.glb#mesh/BodyMesh",
          sub: "mesh/BodyMesh",
          label: "BodyMesh",
          tags: [],
          dependencies: [],
          meta: {},
        },
        {
          id: "models-robot-weapon-mesh",
          type: "mesh",
          uri: "models/robot.glb#mesh/WeaponMesh",
          sub: "mesh/WeaponMesh",
          label: "WeaponMesh",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });
    const parent = world.createEntity();
    const operation = resolveAssetDropOperation(
      world,
      {
        path: "models/robot.glb",
        uri: "asset:models-robot",
        label: "Robot",
        type: "glb",
      },
      {
        kind: "entity",
        entity: parent,
        fallbackParent: parent,
        transform: { position: [1, 2, 3] },
      }
    );

    const command = createAssetDropCommand(world, hierarchy, operation!, {
      material,
      registry,
      assetManifestStore,
    });
    command?.execute();

    const root = command?.getEntity();
    expect(root).not.toBeNull();
    expect(hierarchy.getParent(root!)).toBe(parent);
    expect(world.getComponent(root!, "Meta")).toEqual({ name: "Robot" });
    expect(world.getComponent(root!, "Transform3D")).toMatchObject({
      position: [1, 2, 3],
    });
    expect(world.hasComponent(root!, "ModelRenderer")).toBe(false);

    const [gltfRoot] = hierarchy.getChildren(root!);
    expect(world.getComponent(gltfRoot!, "Meta")).toEqual({ name: "Root" });
    expect(world.getComponent(gltfRoot!, "Transform3D")).toMatchObject({
      position: [0, 1, 0],
    });

    const [body, weaponMount] = hierarchy.getChildren(gltfRoot!);
    expect(world.getComponent(body!, "MeshRenderer")).toMatchObject({
      geometry: {
        kind: "asset",
        type: "mesh",
        uri: "asset:models-robot-body-mesh",
        sub: "mesh/BodyMesh",
      },
      material,
    });

    const [weapon] = hierarchy.getChildren(weaponMount!);
    expect(world.getComponent(weapon!, "Transform3D")).toMatchObject({
      scale: [0.5, 0.5, 0.5],
    });
    expect(world.getComponent(weapon!, "MeshRenderer")).toMatchObject({
      geometry: {
        uri: "asset:models-robot-weapon-mesh",
        sub: "mesh/WeaponMesh",
      },
    });

    command?.undo();
    expect(world.isAlive(root!)).toBe(false);
    expect(world.isAlive(gltfRoot!)).toBe(false);
    expect(world.isAlive(body!)).toBe(false);
    expect(world.isAlive(weapon!)).toBe(false);
  });

  it("assigns renderer assets through undoable component edits", () => {
    const { world, hierarchy } = createHarness();
    const modelEntity = world.createEntity();
    const meshEntity = world.createEntity();
    world.setComponent(modelEntity, "ModelRenderer", modelRenderer("asset:old"));
    world.setComponent(meshEntity, "MeshRenderer", meshRenderer());

    const modelOperation = resolveAssetDropOperation(
      world,
      { path: "models/new.glb", uri: "asset:new", type: "glb" },
      { kind: "entity", entity: modelEntity }
    );
    const modelCommand = createAssetDropCommand(
      world,
      hierarchy,
      modelOperation!,
      { material, registry }
    );
    modelCommand?.execute();
    expect(world.getComponent(modelEntity, "ModelRenderer")).toMatchObject({
      asset: { uri: "asset:new" },
      castShadow: true,
    });
    modelCommand?.undo();
    expect(world.getComponent(modelEntity, "ModelRenderer")).toMatchObject({
      asset: { uri: "asset:old" },
    });

    const materialOperation = resolveAssetDropOperation(
      world,
      {
        path: "materials/paint.material.json",
        uri: "asset:paint",
        type: "material",
      },
      { kind: "entity", entity: meshEntity }
    );
    const materialCommand = createAssetDropCommand(
      world,
      hierarchy,
      materialOperation!,
      { material, registry }
    );
    materialCommand?.execute();
    expect(world.getComponent(meshEntity, "MeshRenderer")?.material).toEqual({
      kind: "material",
      type: "material",
      uri: "asset:paint",
    });
    materialCommand?.undo();
    expect(world.getComponent(meshEntity, "MeshRenderer")?.material).toEqual(
      material
    );
  });

  it("assigns texture drops as generated standard materials", () => {
    const { world, hierarchy } = createHarness();
    const meshEntity = world.createEntity();
    world.setComponent(meshEntity, "MeshRenderer", meshRenderer());

    const operation = resolveAssetDropOperation(
      world,
      { path: "textures/checker.png", uri: "asset:checker", type: "texture" },
      { kind: "entity", entity: meshEntity }
    );
    expect(operation?.kind).toBe("assign-texture-material");

    const textureMaterial =
      operation?.kind === "assign-texture-material"
        ? createStandardMaterialForTextureDrop(operation.texture)
        : undefined;
    const command = createAssetDropCommand(world, hierarchy, operation!, {
      material,
      registry,
      textureMaterial,
    });
    command?.execute();
    expect(world.getComponent(meshEntity, "MeshRenderer")?.material).toEqual({
      kind: "standard",
      color: [1, 1, 1, 1],
      roughness: 0.5,
      metalness: 0,
      baseColorTexture: {
        kind: "asset",
        type: "texture",
        uri: "asset:checker",
        sub: "",
        options: {},
      },
    });
    command?.undo();
    expect(world.getComponent(meshEntity, "MeshRenderer")?.material).toEqual(
      material
    );
  });

  it("executes asset drop operations through a shared command wrapper", async () => {
    const { world, hierarchy } = createHarness();
    const meshEntity = world.createEntity();
    world.setComponent(meshEntity, "MeshRenderer", meshRenderer());
    const operation = resolveAssetDropOperation(
      world,
      { path: "textures/checker.png", uri: "asset:checker", type: "texture" },
      { kind: "entity", entity: meshEntity }
    );
    const executeCommand = vi.fn((command: EditorCommand) => {
      command.execute();
      return true;
    });
    const selectEntity = vi.fn();

    await expect(
      executeAssetDropOperation(world, hierarchy, operation, {
        projectFolder: makeProjectFolder(false),
        assetManifestStore: makeAssetManifestStore(false),
        registry,
        executeCommand,
        selectEntity,
      })
    ).resolves.toBe(true);

    expect(executeCommand).toHaveBeenCalledOnce();
    expect(selectEntity).toHaveBeenCalledWith(meshEntity);
    expect(world.getComponent(meshEntity, "MeshRenderer")?.material).toEqual({
      kind: "standard",
      color: [1, 1, 1, 1],
      roughness: 0.5,
      metalness: 0,
      baseColorTexture: {
        kind: "asset",
        type: "texture",
        uri: "asset:checker",
        sub: "",
        options: {},
      },
    });
  });
});
