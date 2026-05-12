import { describe, expect, it } from "vitest";
import { createWorld, Hierarchy, s } from "@fnayr/ecs";
import {
  EDITOR_LOCKED,
  EDITOR_SELECTABLE,
  editorStateRegistry,
} from "@fnayr/editor-core";
import {
  createDeleteSelectedEntitiesCommand,
  createDuplicateSelectedEntitiesCommand,
  createEntityClipboard,
  createPasteEntityClipboardCommand,
  getTopLevelSelectedEntities,
} from "./selectionActions";

const vec3 = s.tuple([
  s.number({ finite: true }),
  s.number({ finite: true }),
  s.number({ finite: true }),
]);

const quat = s.tuple([
  s.number({ finite: true }),
  s.number({ finite: true }),
  s.number({ finite: true }),
  s.number({ finite: true }),
]);

const registry = {
  ...editorStateRegistry,
  Meta: s.object({
    name: s.string({ default: "" }),
  }),
  Transform3D: s.object({
    position: vec3,
    rotation: quat,
    scale: vec3,
  }),
} as const;

function createHarness() {
  const world = createWorld(registry);
  const hierarchy = new Hierarchy(world);

  function entity(name: string) {
    const id = world.createEntity();
    world.setComponent(id, "Meta", { name });
    world.setComponent(id, "Transform3D", {
      position: [id, id + 1, id + 2],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    return id;
  }

  return { world, hierarchy, entity };
}

function nameOf(
  world: ReturnType<typeof createWorld<typeof registry>>,
  entity: number,
) {
  return world.getComponent(entity, "Meta")?.name;
}

describe("selectionActions", () => {
  it("orders selected roots by hierarchy and omits descendants of selected entities", () => {
    const { world, hierarchy, entity } = createHarness();
    const rootA = entity("Root A");
    const childA = entity("Child A");
    const grandchildA = entity("Grandchild A");
    const rootB = entity("Root B");

    hierarchy.moveToParentEnd(childA, rootA);
    hierarchy.moveToParentEnd(grandchildA, childA);

    expect(
      getTopLevelSelectedEntities(world, hierarchy, [
        grandchildA,
        rootB,
        childA,
        rootA,
      ]),
    ).toEqual([rootA, rootB]);
  });

  it("duplicates selected entity trees as one command and selects the new roots", () => {
    const { world, hierarchy, entity } = createHarness();
    const parent = entity("Parent");
    const child = entity("Child");
    const grandchild = entity("Grandchild");
    const sibling = entity("Sibling");

    hierarchy.moveToParentEnd(child, parent);
    hierarchy.moveToParentEnd(grandchild, child);
    hierarchy.moveToParentEnd(sibling, parent);

    const command = createDuplicateSelectedEntitiesCommand(world, hierarchy, [
      grandchild,
      sibling,
      child,
    ]);
    expect(command).not.toBeNull();

    command?.execute();

    const duplicates = command?.getRootEntities() ?? [];
    expect(duplicates).toHaveLength(2);
    const [childCopy, siblingCopy] = duplicates;
    expect(hierarchy.getChildren(parent)).toEqual([
      child,
      sibling,
      childCopy,
      siblingCopy,
    ]);
    expect(nameOf(world, childCopy!)).toBe("Child Copy");
    expect(nameOf(world, siblingCopy!)).toBe("Sibling Copy");

    const [grandchildCopy] = hierarchy.getChildren(childCopy!);
    expect(nameOf(world, grandchildCopy!)).toBe("Grandchild");

    command?.undo();
    expect(world.isAlive(childCopy!)).toBe(false);
    expect(world.isAlive(siblingCopy!)).toBe(false);
    expect(hierarchy.getChildren(parent)).toEqual([child, sibling]);
  });

  it("copies and pastes entity trees under their original parent with sibling order preserved", () => {
    const { world, hierarchy, entity } = createHarness();
    const parent = entity("Parent");
    const childA = entity("Child A");
    const grandchildA = entity("Grandchild A");
    const childB = entity("Child B");

    hierarchy.moveToParentEnd(childA, parent);
    hierarchy.moveToParentEnd(grandchildA, childA);
    hierarchy.moveToParentEnd(childB, parent);

    const clipboard = createEntityClipboard(world, hierarchy, [childB, childA]);
    expect(clipboard).not.toBeNull();

    const command = createPasteEntityClipboardCommand(
      world,
      hierarchy,
      clipboard!,
    );
    expect(command).not.toBeNull();

    command?.execute();

    const pasted = command?.getRootEntities() ?? [];
    expect(pasted).toHaveLength(2);
    const [pastedA, pastedB] = pasted;
    expect(hierarchy.getChildren(parent)).toEqual([
      childA,
      childB,
      pastedA,
      pastedB,
    ]);
    expect(nameOf(world, pastedA!)).toBe("Child A");
    expect(nameOf(world, pastedB!)).toBe("Child B");

    const [pastedGrandchild] = hierarchy.getChildren(pastedA!);
    expect(nameOf(world, pastedGrandchild!)).toBe("Grandchild A");
    expect(world.getComponent(pastedA!, "Transform3D")).toEqual(
      world.getComponent(childA, "Transform3D"),
    );

    command?.undo();
    expect(world.isAlive(pastedA!)).toBe(false);
    expect(world.isAlive(pastedB!)).toBe(false);
    expect(hierarchy.getChildren(parent)).toEqual([childA, childB]);

    command?.execute();
    const repasted = command?.getRootEntities() ?? [];
    expect(repasted).toHaveLength(2);
    expect(repasted[0]).not.toBe(pastedA);
    expect(hierarchy.getChildren(parent).slice(-2)).toEqual(repasted);
  });

  it("pastes copied roots at scene root when their original parent no longer exists", () => {
    const { world, hierarchy, entity } = createHarness();
    const parent = entity("Parent");
    const child = entity("Child");
    const otherRoot = entity("Other Root");

    hierarchy.moveToParentEnd(child, parent);

    const clipboard = createEntityClipboard(world, hierarchy, [child]);
    world.destroyEntity(parent);

    const command = createPasteEntityClipboardCommand(
      world,
      hierarchy,
      clipboard!,
    );
    command?.execute();

    const [pasted] = command?.getRootEntities() ?? [];
    expect(hierarchy.getRoots()).toEqual([otherRoot, pasted]);
    expect(nameOf(world, pasted!)).toBe("Child");
  });

  it("deletes selected top-level entity trees as one undoable command", () => {
    const { world, hierarchy, entity } = createHarness();
    const parent = entity("Parent");
    const child = entity("Child");
    const sibling = entity("Sibling");

    hierarchy.moveToParentEnd(child, parent);
    hierarchy.moveToParentEnd(sibling, parent);

    const command = createDeleteSelectedEntitiesCommand(world, hierarchy, [
      child,
      sibling,
      parent,
    ]);
    command?.execute();

    expect(world.isAlive(parent)).toBe(false);
    expect(world.isAlive(child)).toBe(false);
    expect(world.isAlive(sibling)).toBe(false);

    command?.undo();
    const restored = Array.from(world.entities());
    const restoredParent = restored.find(
      (entity) => nameOf(world, entity) === "Parent",
    );
    const restoredChild = restored.find(
      (entity) => nameOf(world, entity) === "Child",
    );
    const restoredSibling = restored.find(
      (entity) => nameOf(world, entity) === "Sibling",
    );
    expect(restoredParent).toBeDefined();
    expect(restoredChild).toBeDefined();
    expect(restoredSibling).toBeDefined();
    expect(hierarchy.getChildren(restoredParent!)).toEqual([
      restoredChild,
      restoredSibling,
    ]);
  });

  it("does not create delete commands for locked entity trees", () => {
    const { world, hierarchy, entity } = createHarness();
    const parent = entity("Parent");
    const child = entity("Child");
    const sibling = entity("Sibling");
    hierarchy.moveToParentEnd(child, parent);
    hierarchy.moveToParentEnd(sibling, parent);

    world.setComponent(child, EDITOR_LOCKED);
    expect(
      createDeleteSelectedEntitiesCommand(world, hierarchy, [parent])
    ).toBeNull();

    world.removeComponent(child, EDITOR_LOCKED);
    world.setComponent(parent, EDITOR_LOCKED);
    expect(
      createDeleteSelectedEntitiesCommand(world, hierarchy, [child])
    ).toBeNull();

    world.removeComponent(parent, EDITOR_LOCKED);
    expect(
      createDeleteSelectedEntitiesCommand(world, hierarchy, [child])
    ).not.toBeNull();
  });

  it("does not create delete commands for uneditable entity trees", () => {
    const { world, hierarchy, entity } = createHarness();
    const parent = entity("Parent");
    const child = entity("Child");
    hierarchy.moveToParentEnd(child, parent);

    world.setComponent(child, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });
    expect(
      createDeleteSelectedEntitiesCommand(world, hierarchy, [parent])
    ).toBeNull();

    world.setComponent(child, EDITOR_SELECTABLE, {
      enabled: true,
      priority: 0,
    });
    expect(
      createDeleteSelectedEntitiesCommand(world, hierarchy, [parent])
    ).not.toBeNull();
  });
});
