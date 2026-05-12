import { describe, expect, it, vi } from "vitest";
import { createWorld, Hierarchy } from "@fnayr/ecs";
import { EditorStore } from "./store";
import {
  EditorCommandStack,
  createCompositeCommand,
  createChildEntityCommand,
  createDestroyEntityCommand,
  createDuplicateEntityTreeCommand,
  createEntityCommand,
  createReparentEntityCommand,
  createReorderEntityCommand,
  createRemoveComponentCommand,
  createSetComponentCommand,
  createSetComponentSnapshotCommand,
  createSetComponentSnapshotsCommand,
} from "./commands";
import { testRegistry } from "./test-registry.test-utils";
import { EDITOR_SELECTED } from "./editor-state";

function createHarness() {
  const world = createWorld(testRegistry);
  const hierarchy = new Hierarchy(world);
  const store = new EditorStore(world);
  const commandStack = new EditorCommandStack(store);
  return { world, hierarchy, store, commandStack };
}

describe("EditorCommandStack", () => {
  it("executes, undoes, redoes, and tracks the clean save point", () => {
    const { world, store, commandStack } = createHarness();
    const entity = world.createEntity();
    store.runWithoutDirty(() => {
      world.setComponent(entity, "Meta", { name: "Before" });
    });
    commandStack.markClean();

    const listener = vi.fn();
    const unsubscribe = commandStack.subscribe(listener);
    commandStack.execute(
      createSetComponentCommand(world, entity, "Meta", { name: "After" })
    );

    expect(world.getComponent(entity, "Meta")).toEqual({ name: "After" });
    expect(commandStack.getState()).toMatchObject({
      canUndo: true,
      canRedo: false,
      undoLabel: "Edit Meta",
    });
    expect(store.isSceneDirty()).toBe(true);

    commandStack.markClean();
    expect(store.isSceneDirty()).toBe(false);

    commandStack.undo();
    expect(world.getComponent(entity, "Meta")).toEqual({ name: "Before" });
    expect(store.isSceneDirty()).toBe(true);
    expect(commandStack.getState()).toMatchObject({
      canUndo: false,
      canRedo: true,
      redoLabel: "Edit Meta",
    });

    commandStack.redo();
    expect(world.getComponent(entity, "Meta")).toEqual({ name: "After" });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalled();

    unsubscribe();
  });

  it("undoes component add and remove commands", () => {
    const { world, commandStack } = createHarness();
    const entity = world.createEntity();
    commandStack.markClean();

    commandStack.execute(
      createSetComponentCommand(world, entity, "Transform3D", {
        position: [1, 2, 3],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      })
    );
    expect(world.hasComponent(entity, "Transform3D")).toBe(true);

    commandStack.undo();
    expect(world.hasComponent(entity, "Transform3D")).toBe(false);

    commandStack.redo();
    expect(world.getComponent(entity, "Transform3D")?.position).toEqual([
      1, 2, 3,
    ]);

    commandStack.execute(
      createRemoveComponentCommand(world, entity, "Transform3D")
    );
    expect(world.hasComponent(entity, "Transform3D")).toBe(false);

    commandStack.undo();
    expect(world.getComponent(entity, "Transform3D")?.position).toEqual([
      1, 2, 3,
    ]);
  });

  it("undoes a component snapshot command after a live viewport mutation", () => {
    const { world, store, commandStack } = createHarness();
    const entity = world.createEntity();
    const before = {
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const after = {
      position: [2, 0, -1] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    world.setComponent(entity, "Transform3D", before);
    commandStack.markClean();

    store.runWithoutDirty(() => {
      world.setComponent(entity, "Transform3D", after);
    });
    expect(store.isSceneDirty()).toBe(false);

    commandStack.execute(
      createSetComponentSnapshotCommand(
        world,
        entity,
        "Transform3D",
        { exists: true, data: before },
        { exists: true, data: after },
        "Move Entity"
      )
    );

    expect(commandStack.getState().undoLabel).toBe("Move Entity");
    expect(store.isSceneDirty()).toBe(true);

    commandStack.undo();
    expect(world.getComponent(entity, "Transform3D")).toEqual(before);
    expect(store.isSceneDirty()).toBe(false);

    commandStack.redo();
    expect(world.getComponent(entity, "Transform3D")).toEqual(after);
    expect(store.isSceneDirty()).toBe(true);
  });

  it("groups multiple component snapshot edits into one undo step", () => {
    const { world, commandStack } = createHarness();
    const first = world.createEntity();
    const second = world.createEntity();
    const firstBefore = {
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const secondBefore = {
      position: [10, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    };
    const firstAfter = { ...firstBefore, position: [1, 0, 0] as [number, number, number] };
    const secondAfter = { ...secondBefore, position: [11, 0, 0] as [number, number, number] };
    world.setComponent(first, "Transform3D", firstBefore);
    world.setComponent(second, "Transform3D", secondBefore);
    commandStack.markClean();

    commandStack.execute(
      createSetComponentSnapshotsCommand(
        world,
        [
          {
            entity: first,
            type: "Transform3D",
            previous: { exists: true, data: firstBefore },
            next: { exists: true, data: firstAfter },
          },
          {
            entity: second,
            type: "Transform3D",
            previous: { exists: true, data: secondBefore },
            next: { exists: true, data: secondAfter },
          },
        ],
        "Move Entities"
      )
    );

    expect(commandStack.getState().undoLabel).toBe("Move Entities");
    expect(world.getComponent(first, "Transform3D")?.position).toEqual([1, 0, 0]);
    expect(world.getComponent(second, "Transform3D")?.position).toEqual([11, 0, 0]);

    commandStack.undo();
    expect(world.getComponent(first, "Transform3D")?.position).toEqual([0, 0, 0]);
    expect(world.getComponent(second, "Transform3D")?.position).toEqual([10, 0, 0]);
  });

  it("composes multiple commands into one undo step", () => {
    const { world, commandStack } = createHarness();
    const first = world.createEntity();
    const second = world.createEntity();
    world.setComponent(first, "Meta", { name: "First" });
    world.setComponent(second, "Meta", { name: "Second" });
    commandStack.markClean();

    commandStack.execute(
      createCompositeCommand("Rename Entities", [
        createSetComponentCommand(world, first, "Meta", { name: "A" }),
        createSetComponentCommand(world, second, "Meta", { name: "B" }),
      ])
    );

    expect(commandStack.getState().undoLabel).toBe("Rename Entities");
    expect(world.getComponent(first, "Meta")).toEqual({ name: "A" });
    expect(world.getComponent(second, "Meta")).toEqual({ name: "B" });

    commandStack.undo();
    expect(world.getComponent(first, "Meta")).toEqual({ name: "First" });
    expect(world.getComponent(second, "Meta")).toEqual({ name: "Second" });
  });

  it("undoes and redoes entity creation", () => {
    const { world, commandStack } = createHarness();
    commandStack.markClean();

    const command = createEntityCommand(world, {
      label: "Create Cube",
      components: {
        Meta: { name: "Cube" },
        Transform3D: {
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    });

    commandStack.execute(command);
    const entity = command.getEntity();
    expect(entity).not.toBeNull();
    expect(world.getComponent(entity!, "Meta")).toEqual({ name: "Cube" });

    commandStack.undo();
    expect(world.isAlive(entity!)).toBe(false);

    commandStack.redo();
    const redoneEntity = command.getEntity();
    expect(redoneEntity).not.toBeNull();
    expect(world.isAlive(redoneEntity!)).toBe(true);
    expect(world.getComponent(redoneEntity!, "Meta")).toEqual({ name: "Cube" });
  });

  it("undoes entity deletion and restores child hierarchy", () => {
    const { world, hierarchy, commandStack } = createHarness();
    const before = world.createEntity();
    const parent = world.createEntity();
    const after = world.createEntity();
    const child = world.createEntity();
    world.setComponent(before, "Meta", { name: "Before" });
    world.setComponent(parent, "Meta", { name: "Parent" });
    world.setComponent(after, "Meta", { name: "After" });
    world.setComponent(child, "Meta", { name: "Child" });
    hierarchy.setParent(child, parent);
    commandStack.markClean();

    commandStack.execute(
      createDestroyEntityCommand(world, hierarchy, parent, "Delete Parent")
    );
    expect(world.isAlive(parent)).toBe(false);
    expect(world.isAlive(child)).toBe(false);

    commandStack.undo();
    const restored = Array.from(world.entities());
    const restoredParent = restored.find(
      (entity) => world.getComponent(entity, "Meta")?.name === "Parent"
    );
    const restoredChild = restored.find(
      (entity) => world.getComponent(entity, "Meta")?.name === "Child"
    );
    expect(restoredParent).toBeDefined();
    expect(restoredChild).toBeDefined();
    expect(hierarchy.getParent(restoredChild!)).toBe(restoredParent);
    expect(hierarchy.getRoots()).toEqual([before, restoredParent, after]);
  });

  it("undoes and redoes entity reparenting", () => {
    const { world, hierarchy, store, commandStack } = createHarness();
    const oldParent = world.createEntity();
    const newParent = world.createEntity();
    const sibling = world.createEntity();
    const child = world.createEntity();
    const trailingSibling = world.createEntity();
    hierarchy.setParent(sibling, oldParent);
    hierarchy.setParent(child, oldParent);
    hierarchy.setParent(trailingSibling, oldParent);
    commandStack.markClean();

    const entityListener = vi.fn();
    const unsubscribe = store.subscribeEntities(entityListener);

    commandStack.execute(
      createReparentEntityCommand(world, hierarchy, child, newParent)
    );
    expect(hierarchy.getParent(child)).toBe(newParent);
    expect(store.isSceneDirty()).toBe(true);
    expect(entityListener).toHaveBeenCalled();

    commandStack.undo();
    expect(hierarchy.getParent(child)).toBe(oldParent);
    expect(hierarchy.getChildren(oldParent)).toEqual([
      sibling,
      child,
      trailingSibling,
    ]);
    expect(store.isSceneDirty()).toBe(false);

    commandStack.redo();
    expect(hierarchy.getParent(child)).toBe(newParent);

    commandStack.execute(
      createReparentEntityCommand(
        world,
        hierarchy,
        child,
        undefined,
        "Move Child to Root"
      )
    );
    expect(hierarchy.getParent(child)).toBeUndefined();

    commandStack.undo();
    expect(hierarchy.getParent(child)).toBe(newParent);

    expect(
      createReparentEntityCommand(world, hierarchy, newParent, child)
    ).toBeNull();

    unsubscribe();
  });

  it("preserves world transform when reparenting transform entities", () => {
    const { world, hierarchy, commandStack } = createHarness();
    const oldParent = world.createEntity();
    const newParent = world.createEntity();
    const child = world.createEntity();
    world.setComponent(oldParent, "Transform3D", {
      position: [10, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(newParent, "Transform3D", {
      position: [-5, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(child, "Transform3D", {
      position: [2, 3, 4],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    hierarchy.setParent(child, oldParent);
    commandStack.markClean();

    commandStack.execute(
      createReparentEntityCommand(world, hierarchy, child, newParent)
    );

    expect(hierarchy.getParent(child)).toBe(newParent);
    expect(world.getComponent(child, "Transform3D")?.position).toEqual([
      17, 3, 4,
    ]);

    commandStack.undo();
    expect(hierarchy.getParent(child)).toBe(oldParent);
    expect(world.getComponent(child, "Transform3D")?.position).toEqual([
      2, 3, 4,
    ]);

    commandStack.execute(
      createReparentEntityCommand(
        world,
        hierarchy,
        child,
        undefined,
        "Move Child to Root"
      )
    );

    expect(hierarchy.getParent(child)).toBeUndefined();
    expect(world.getComponent(child, "Transform3D")?.position).toEqual([
      12, 3, 4,
    ]);
  });

  it("undoes and redoes sibling reordering", () => {
    const { world, hierarchy, commandStack } = createHarness();
    const parent = world.createEntity();
    const child1 = world.createEntity();
    const child2 = world.createEntity();
    const child3 = world.createEntity();
    hierarchy.setParent(child1, parent);
    hierarchy.setParent(child2, parent);
    hierarchy.setParent(child3, parent);
    commandStack.markClean();

    commandStack.execute(
      createReorderEntityCommand(
        world,
        hierarchy,
        child3,
        child1,
        "before"
      )
    );
    expect(hierarchy.getChildren(parent)).toEqual([child3, child1, child2]);

    commandStack.undo();
    expect(hierarchy.getChildren(parent)).toEqual([child1, child2, child3]);

    commandStack.redo();
    expect(hierarchy.getChildren(parent)).toEqual([child3, child1, child2]);

    expect(
      createReorderEntityCommand(world, hierarchy, child3, child1, "before")
    ).toBeNull();
  });

  it("preserves world transform when reordering across parents", () => {
    const { world, hierarchy, commandStack } = createHarness();
    const oldParent = world.createEntity();
    const newParent = world.createEntity();
    const child = world.createEntity();
    const target = world.createEntity();
    world.setComponent(oldParent, "Transform3D", {
      position: [10, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(newParent, "Transform3D", {
      position: [-5, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(child, "Transform3D", {
      position: [2, 3, 4],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    hierarchy.setParent(child, oldParent);
    hierarchy.setParent(target, newParent);
    commandStack.markClean();

    commandStack.execute(
      createReorderEntityCommand(world, hierarchy, child, target, "before")
    );

    expect(hierarchy.getParent(child)).toBe(newParent);
    expect(hierarchy.getChildren(newParent)).toEqual([child, target]);
    expect(world.getComponent(child, "Transform3D")?.position).toEqual([
      17, 3, 4,
    ]);

    commandStack.undo();
    expect(hierarchy.getParent(child)).toBe(oldParent);
    expect(hierarchy.getChildren(oldParent)).toEqual([child]);
    expect(world.getComponent(child, "Transform3D")?.position).toEqual([
      2, 3, 4,
    ]);
  });

  it("duplicates entity trees with cloned components and hierarchy", () => {
    const { world, hierarchy, commandStack } = createHarness();
    const targetParent = world.createEntity();
    const parent = world.createEntity();
    const child = world.createEntity();
    const grandchild = world.createEntity();
    world.setComponent(targetParent, "Meta", { name: "Target" });
    world.setComponent(parent, "Meta", { name: "Parent" });
    world.setComponent(parent, EDITOR_SELECTED);
    world.setComponent(parent, "Transform3D", {
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(child, "Meta", { name: "Child" });
    world.setComponent(grandchild, "Meta", { name: "Grandchild" });
    hierarchy.setParent(child, parent);
    hierarchy.setParent(grandchild, child);
    commandStack.markClean();

    const command = createDuplicateEntityTreeCommand(world, hierarchy, parent, {
      parent: targetParent,
      label: "Duplicate Parent",
      mapComponent: ({ depth, type, data }) =>
        depth === 0 &&
        type === "Meta" &&
        typeof data === "object" &&
        data !== null
          ? { ...(data as Record<string, unknown>), name: "Parent Copy" }
          : data,
    });
    expect(command).not.toBeNull();

    commandStack.execute(command);
    const duplicateParent = command!.getRootEntity();
    const entityMap = command!.getEntityMap();
    const duplicateChild = entityMap.get(child);
    const duplicateGrandchild = entityMap.get(grandchild);

    expect(duplicateParent).not.toBeNull();
    expect(duplicateParent).not.toBe(parent);
    expect(duplicateChild).toBeDefined();
    expect(duplicateGrandchild).toBeDefined();
    expect(hierarchy.getParent(duplicateParent!)).toBe(targetParent);
    expect(hierarchy.getParent(duplicateChild!)).toBe(duplicateParent);
    expect(hierarchy.getParent(duplicateGrandchild!)).toBe(duplicateChild);
    expect(world.getComponent(duplicateParent!, "Meta")).toEqual({
      name: "Parent Copy",
    });
    expect(world.getComponent(duplicateChild!, "Meta")).toEqual({
      name: "Child",
    });
    expect(world.getComponent(duplicateParent!, "Transform3D")).toEqual(
      world.getComponent(parent, "Transform3D")
    );
    expect(world.hasComponent(duplicateParent!, EDITOR_SELECTED)).toBe(false);

    const duplicateTransform = world.getMut(duplicateParent!, "Transform3D");
    (duplicateTransform!.position as unknown as number[])[0] = 9;
    expect(world.getComponent(parent, "Transform3D")?.position[0]).toBe(1);

    commandStack.undo();
    expect(world.isAlive(duplicateParent!)).toBe(false);
    expect(world.isAlive(duplicateChild!)).toBe(false);
    expect(world.isAlive(duplicateGrandchild!)).toBe(false);

    commandStack.redo();
    const redoneParent = command!.getRootEntity();
    expect(redoneParent).not.toBeNull();
    expect(world.isAlive(redoneParent!)).toBe(true);
    expect(world.getComponent(redoneParent!, "Meta")).toEqual({
      name: "Parent Copy",
    });
  });

  it("undoes and redoes child entity creation", () => {
    const { world, hierarchy, commandStack } = createHarness();
    const parent = world.createEntity();
    world.setComponent(parent, "Meta", { name: "Parent" });
    commandStack.markClean();

    const command = createChildEntityCommand(world, hierarchy, parent, {
      label: "Create Child",
      components: {
        Meta: { name: "Child" },
        Transform3D: {
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    });
    expect(command).not.toBeNull();

    commandStack.execute(command);
    const child = command!.getEntity();
    expect(child).not.toBeNull();
    expect(world.getComponent(child!, "Meta")).toEqual({ name: "Child" });
    expect(hierarchy.getParent(child!)).toBe(parent);

    commandStack.undo();
    expect(world.isAlive(child!)).toBe(false);

    commandStack.redo();
    const redoneChild = command!.getEntity();
    expect(redoneChild).not.toBeNull();
    expect(world.isAlive(redoneChild!)).toBe(true);
    expect(world.getComponent(redoneChild!, "Meta")).toEqual({
      name: "Child",
    });
    expect(hierarchy.getParent(redoneChild!)).toBe(parent);
  });

  it("does not create a child command for a dead parent", () => {
    const { world, hierarchy } = createHarness();
    const parent = world.createEntity();
    world.destroyEntity(parent);

    expect(
      createChildEntityCommand(world, hierarchy, parent, {
        components: { Meta: { name: "Child" } },
      })
    ).toBeNull();
  });
});
