import { describe, expect, it } from "vitest";
import { createWorld, Hierarchy, s } from "@fnayr/ecs";
import {
  EDITOR_HIDDEN,
  EDITOR_LOCKED,
  EDITOR_SELECTABLE,
  editorStateRegistry,
} from "@fnayr/editor-core";
import type { MaterialGraphData } from "@fnayr/three-engine";
import {
  EMPTY_SCENE_ENTITY_PRESET,
  SCENE_ENTITY_PRESETS,
  canMutateHierarchyEntityTree,
  canReparentEntity,
  canReorderEntity,
  createSceneEntityComponents,
  getDuplicateEntityParent,
  getDuplicateEntityName,
  getEntityDisplayName,
  getHierarchyEntityOrder,
  getHierarchyEntityRange,
  getRootEntities,
  getTopLevelEntities,
  parseDraggedEntityId,
} from "./SceneHierarchy";

const registry = {
  ...editorStateRegistry,
  Meta: s.object({
    name: s.string({ default: "" }),
  }),
  Transform3D: s.object({
    position: s.tuple([s.number(), s.number(), s.number()]),
    rotation: s.tuple([s.number(), s.number(), s.number(), s.number()]),
    scale: s.tuple([s.number(), s.number(), s.number()]),
  }),
} as const;

describe("SceneHierarchy helpers", () => {
  it("derives root entities and display names from the world hierarchy", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    const root = world.createEntity();
    world.setComponent(parent, "Meta", { name: "Parent" });
    world.setComponent(root, "Meta", { name: "Root" });
    hierarchy.setParent(child, parent);

    expect(getRootEntities(world, hierarchy)).toEqual([parent, root]);
    expect(getEntityDisplayName(world, parent)).toBe("Parent");
    expect(getEntityDisplayName(world, child)).toBe("Entity");
  });

  it("creates preset entity component payloads with shared transform defaults", () => {
    const material: MaterialGraphData = {
      kind: "material",
      type: "material",
      uri: "asset:materials-default",
    };
    const mesh = SCENE_ENTITY_PRESETS.find((preset) => preset.label === "Mesh");
    const model = SCENE_ENTITY_PRESETS.find(
      (preset) => preset.label === "Model"
    );

    expect(mesh).toBeDefined();
    expect(model).toBeDefined();
    expect(createSceneEntityComponents(mesh!, material)).toMatchObject({
      Meta: { name: "Mesh" },
      Transform3D: {
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      MeshRenderer: {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material,
        castShadow: false,
        receiveShadow: false,
      },
    });
    expect(createSceneEntityComponents(model!, material)).toMatchObject({
      Meta: { name: "Model" },
      ModelRenderer: {
        asset: { kind: "asset", type: "glb", uri: "" },
      },
    });
    expect(
      createSceneEntityComponents(EMPTY_SCENE_ENTITY_PRESET, material)
    ).toEqual({
      Meta: { name: "Entity" },
      Transform3D: {
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    });
  });

  it("validates reparent targets and duplicate display names", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    const grandchild = world.createEntity();
    const other = world.createEntity();
    hierarchy.setParent(child, parent);
    hierarchy.setParent(grandchild, child);

    expect(canReparentEntity(world, hierarchy, child, other)).toBe(true);
    expect(canReparentEntity(world, hierarchy, child, parent)).toBe(false);
    expect(canReparentEntity(world, hierarchy, child, child)).toBe(false);
    expect(canReparentEntity(world, hierarchy, parent, grandchild)).toBe(false);
    expect(canReparentEntity(world, hierarchy, child, undefined)).toBe(true);
    expect(canReparentEntity(world, hierarchy, parent, undefined)).toBe(false);
    expect(canReorderEntity(world, hierarchy, child, other)).toBe(true);
    expect(canReorderEntity(world, hierarchy, parent, grandchild)).toBe(false);
    expect(canReorderEntity(world, hierarchy, child, child)).toBe(false);
    expect(getDuplicateEntityParent(hierarchy, child)).toBe(parent);
    expect(getDuplicateEntityParent(hierarchy, parent)).toBeUndefined();
    expect(getDuplicateEntityName("Player")).toBe("Player Copy");
    expect(getDuplicateEntityName("")).toBe("Entity Copy");
  });

  it("blocks hierarchy mutations involving locked entities", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    const grandchild = world.createEntity();
    const sibling = world.createEntity();
    const lockedTarget = world.createEntity();
    hierarchy.setParent(child, parent);
    hierarchy.setParent(grandchild, child);

    world.setComponent(child, EDITOR_LOCKED);
    expect(canMutateHierarchyEntityTree(world, hierarchy, child)).toBe(false);
    expect(canReparentEntity(world, hierarchy, child, sibling)).toBe(false);
    expect(canReorderEntity(world, hierarchy, child, sibling)).toBe(false);
    expect(canMutateHierarchyEntityTree(world, hierarchy, parent)).toBe(false);

    world.removeComponent(child, EDITOR_LOCKED);
    world.setComponent(parent, EDITOR_LOCKED);
    expect(canReparentEntity(world, hierarchy, child, undefined)).toBe(false);

    world.removeComponent(parent, EDITOR_LOCKED);
    world.setComponent(lockedTarget, EDITOR_LOCKED);
    expect(canReparentEntity(world, hierarchy, child, lockedTarget)).toBe(false);
    expect(canReorderEntity(world, hierarchy, child, lockedTarget)).toBe(false);
  });

  it("uses editor editability for hierarchy mutations", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    const sibling = world.createEntity();
    hierarchy.setParent(child, parent);

    world.setComponent(child, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });
    expect(canMutateHierarchyEntityTree(world, hierarchy, child)).toBe(false);
    expect(canReparentEntity(world, hierarchy, child, sibling)).toBe(false);
    expect(canReorderEntity(world, hierarchy, child, sibling)).toBe(false);

    world.setComponent(child, EDITOR_SELECTABLE, {
      enabled: true,
      priority: 0,
    });
    world.setComponent(child, EDITOR_HIDDEN);
    expect(canMutateHierarchyEntityTree(world, hierarchy, child)).toBe(true);
    expect(canReparentEntity(world, hierarchy, child, sibling)).toBe(true);
    expect(canReorderEntity(world, hierarchy, child, sibling)).toBe(true);
  });

  it("parses dragged entity ids without treating empty payloads as entity zero", () => {
    expect(parseDraggedEntityId("0")).toBe(0);
    expect(parseDraggedEntityId(" 12 ")).toBe(12);
    expect(parseDraggedEntityId("")).toBeNull();
    expect(parseDraggedEntityId("not-an-entity")).toBeNull();
    expect(parseDraggedEntityId("-1")).toBeNull();
  });

  it("derives hierarchy ranges and top-level selected entities", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    const grandchild = world.createEntity();
    const sibling = world.createEntity();
    const root = world.createEntity();
    hierarchy.setParent(child, parent);
    hierarchy.setParent(grandchild, child);
    hierarchy.setParent(sibling, parent);

    expect(getHierarchyEntityOrder(hierarchy)).toEqual([
      parent,
      child,
      grandchild,
      sibling,
      root,
    ]);
    expect(getHierarchyEntityRange(hierarchy, child, root)).toEqual([
      child,
      grandchild,
      sibling,
      root,
    ]);
    expect(getTopLevelEntities(hierarchy, [parent, child, root])).toEqual([
      parent,
      root,
    ]);
  });
});
