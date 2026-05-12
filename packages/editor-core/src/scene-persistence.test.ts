import { describe, expect, it } from "vitest";
import { createWorld, Hierarchy, type EcsWorld } from "@fnayr/ecs";
import {
  replaceEditorScene,
  serializeEditorScene,
} from "./scene-persistence";
import { testRegistry, testResources } from "./test-registry.test-utils";
import {
  EDITOR_HOVERED,
  EDITOR_HIDDEN,
  EDITOR_LOCKED,
  EDITOR_SELECTED,
  EDITOR_SELECTION,
} from "./editor-state";

function findEntityByName(
  world: EcsWorld<typeof testRegistry>,
  name: string
): number | undefined {
  for (const entity of world.entities()) {
    const meta = world.getComponent(entity, "Meta");
    if (meta?.name === name) {
      return entity;
    }
  }
  return undefined;
}

describe("scene persistence", () => {
  it("serializes authored entities and hierarchy without runtime resources", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const hierarchy = new Hierarchy(world);
    world.setResource("LoadingState", {
      pending: 1,
      ready: 2,
      failed: 0,
      total: 3,
      blockGameplay: false,
    });

    const camera = world.createEntity();
    world.setComponent(camera, "Meta", { name: "Main Camera" });
    world.setComponent(camera, "Transform3D", {
      position: [0, 1.6, 5],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(camera, "PerspectiveCamera", {
      fov: 60,
      near: 0.1,
      far: 100,
      zoom: 1,
    });
    world.setComponent(camera, "ActiveCamera");

    const child = world.createEntity();
    world.setComponent(child, "Meta", { name: "Camera Child" });
    hierarchy.setParent(child, camera);

    const json = serializeEditorScene(testRegistry, world, hierarchy);

    expect(json.resources).toBeUndefined();
    expect(json.entities).toHaveLength(2);
    expect(json.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          components: expect.objectContaining({
            Meta: { name: "Main Camera" },
            PerspectiveCamera: {
              fov: 60,
              near: 0.1,
              far: 100,
              zoom: 1,
            },
            ActiveCamera: true,
          }),
        }),
        expect.objectContaining({
          parent: camera,
          components: expect.objectContaining({
            Meta: { name: "Camera Child" },
          }),
        }),
      ])
    );
  });

  it("strips session-only editor state from save and load", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const hierarchy = new Hierarchy(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Selected" });
    world.setComponent(entity, EDITOR_SELECTED);
    world.setComponent(entity, EDITOR_HOVERED);
    world.setResource(EDITOR_SELECTION, {
      primary: entity,
      order: [entity],
    });

    const json = serializeEditorScene(testRegistry, world, hierarchy);
    expect(json.resources).toBeUndefined();
    expect(json.entities[0]?.components).toEqual({
      Meta: { name: "Selected" },
    });

    const restoredWorld = createWorld(testRegistry, {
      resources: testResources,
    });
    const restoredHierarchy = new Hierarchy(restoredWorld);
    const result = replaceEditorScene(
      testRegistry,
      restoredWorld,
      restoredHierarchy,
      {
        version: 1,
        entities: [
          {
            id: 1,
            components: {
              Meta: { name: "Loaded" },
              EditorSelected: true,
              EditorHovered: true,
            },
          },
        ],
      }
    );

    expect(result.issues).toEqual([]);
    const restored = findEntityByName(restoredWorld, "Loaded");
    expect(restored).toBeDefined();
    expect(restoredWorld.hasComponent(restored!, EDITOR_SELECTED)).toBe(false);
    expect(restoredWorld.hasComponent(restored!, EDITOR_HOVERED)).toBe(false);
  });

  it("persists authoring editor lock state", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const hierarchy = new Hierarchy(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Locked" });
    world.setComponent(entity, EDITOR_LOCKED);

    const json = serializeEditorScene(testRegistry, world, hierarchy);
    expect(json.entities[0]?.components).toEqual({
      Meta: { name: "Locked" },
      EditorLocked: true,
    });

    const restoredWorld = createWorld(testRegistry, {
      resources: testResources,
    });
    const restoredHierarchy = new Hierarchy(restoredWorld);
    const result = replaceEditorScene(
      testRegistry,
      restoredWorld,
      restoredHierarchy,
      json
    );

    expect(result.issues).toEqual([]);
    const restored = findEntityByName(restoredWorld, "Locked");
    expect(restored).toBeDefined();
    expect(restoredWorld.hasComponent(restored!, EDITOR_LOCKED)).toBe(true);
  });

  it("persists authoring editor hidden state", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const hierarchy = new Hierarchy(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Hidden" });
    world.setComponent(entity, EDITOR_HIDDEN);

    const json = serializeEditorScene(testRegistry, world, hierarchy);
    expect(json.entities[0]?.components).toEqual({
      Meta: { name: "Hidden" },
      EditorHidden: true,
    });

    const restoredWorld = createWorld(testRegistry, {
      resources: testResources,
    });
    const restoredHierarchy = new Hierarchy(restoredWorld);
    const result = replaceEditorScene(
      testRegistry,
      restoredWorld,
      restoredHierarchy,
      json
    );

    expect(result.issues).toEqual([]);
    const restored = findEntityByName(restoredWorld, "Hidden");
    expect(restored).toBeDefined();
    expect(restoredWorld.hasComponent(restored!, EDITOR_HIDDEN)).toBe(true);
  });

  it("replaces the scene generically and restores component data with fresh ids", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const hierarchy = new Hierarchy(world);

    const stale = world.createEntity();
    world.setComponent(stale, "Meta", { name: "Old Entity" });

    const result = replaceEditorScene(testRegistry, world, hierarchy, {
      version: 1,
      resources: {
        LoadingState: {
          pending: 99,
        },
      },
      entities: [
        {
          id: 10,
          components: {
            Meta: { name: "Main Camera" },
            Transform3D: {
              position: [0, 1.6, 5],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            PerspectiveCamera: {
              fov: 70,
              near: 0.2,
              far: 500,
              zoom: 1,
            },
            ActiveCamera: {},
          },
        },
        {
          id: 11,
          parent: 10,
          components: {
            Meta: { name: "RobotMesh" },
            Transform3D: {
              position: [1, 0, 2],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            ModelRenderer: {
              asset: {
                kind: "asset",
                type: "glb",
                uri: "asset:models-robot",
                sub: "mesh/RobotMesh",
                options: {},
              },
            },
          },
        },
      ],
    });

    expect(result.issues).toEqual([]);
    expect(findEntityByName(world, "Old Entity")).toBeUndefined();

    const camera = findEntityByName(world, "Main Camera");
    const model = findEntityByName(world, "RobotMesh");
    expect(camera).toBeDefined();
    expect(model).toBeDefined();
    expect(camera).not.toBe(10);
    expect(model).not.toBe(11);
    expect(hierarchy.getParent(model!)).toBe(camera);
    expect(world.getComponent(camera!, "PerspectiveCamera")).toMatchObject({
      fov: 70,
      near: 0.2,
      far: 500,
    });
    expect(world.getComponent(model!, "ModelRenderer")).toMatchObject({
      asset: {
        uri: "asset:models-robot",
        sub: "mesh/RobotMesh",
      },
    });
  });

  it("round-trips hierarchy sibling order through editor scene JSON", () => {
    const world = createWorld(testRegistry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const root = world.createEntity();
    const childA = world.createEntity();
    const childB = world.createEntity();
    world.setComponent(parent, "Meta", { name: "Parent" });
    world.setComponent(root, "Meta", { name: "Root" });
    world.setComponent(childA, "Meta", { name: "Child A" });
    world.setComponent(childB, "Meta", { name: "Child B" });
    hierarchy.setParent(childA, parent);
    hierarchy.setParent(childB, parent);
    hierarchy.insertBefore(root, parent);
    hierarchy.insertBefore(childB, childA);

    const json = serializeEditorScene(testRegistry, world, hierarchy);
    expect(json.entities.map((entity) => entity.id)).toEqual([
      root,
      parent,
      childB,
      childA,
    ]);

    const restoredWorld = createWorld(testRegistry);
    const restoredHierarchy = new Hierarchy(restoredWorld);
    const result = replaceEditorScene(
      testRegistry,
      restoredWorld,
      restoredHierarchy,
      json
    );

    expect(result.issues).toEqual([]);
    const restoredRoot = result.entityMap.get(root)!;
    const restoredParent = result.entityMap.get(parent)!;
    const restoredChildA = result.entityMap.get(childA)!;
    const restoredChildB = result.entityMap.get(childB)!;
    expect(restoredHierarchy.getRoots()).toEqual([
      restoredRoot,
      restoredParent,
    ]);
    expect(restoredHierarchy.getChildren(restoredParent)).toEqual([
      restoredChildB,
      restoredChildA,
    ]);
  });
});
