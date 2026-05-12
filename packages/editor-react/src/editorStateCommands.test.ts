import { describe, expect, it } from "vitest";
import { createWorld, s } from "@fnayr/ecs";
import {
  EDITOR_HIDDEN,
  EDITOR_LOCKED,
  editorStateRegistry,
} from "@fnayr/editor-core";
import {
  createSetEntitiesHiddenCommand,
  createSetEntitiesLockedCommand,
  createSetEntityHiddenCommand,
  createSetEntityLockedCommand,
  isEntityHidden,
  isEntityLocked,
} from "./editorStateCommands";

const registry = {
  ...editorStateRegistry,
  Meta: s.object({
    name: s.string({ default: "" }),
  }),
} as const;

describe("editor state commands", () => {
  it("locks and unlocks an entity with undo support", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    const lock = createSetEntityLockedCommand(world, entity, true);

    expect(lock).not.toBeNull();
    lock?.execute();
    expect(isEntityLocked(world, entity)).toBe(true);
    expect(world.hasComponent(entity, EDITOR_LOCKED)).toBe(true);

    lock?.undo();
    expect(isEntityLocked(world, entity)).toBe(false);
    expect(world.hasComponent(entity, EDITOR_LOCKED)).toBe(false);

    lock?.execute();
    const unlock = createSetEntityLockedCommand(world, entity, false);
    unlock?.execute();
    expect(isEntityLocked(world, entity)).toBe(false);

    unlock?.undo();
    expect(isEntityLocked(world, entity)).toBe(true);
  });

  it("creates one composite command for mixed multi-entity lock states", () => {
    const world = createWorld(registry);
    const first = world.createEntity();
    const second = world.createEntity();
    world.setComponent(first, EDITOR_LOCKED);

    const lock = createSetEntitiesLockedCommand(world, [first, second], true);
    expect(lock?.label).toBe("Lock Entities");

    lock?.execute();
    expect(isEntityLocked(world, first)).toBe(true);
    expect(isEntityLocked(world, second)).toBe(true);

    lock?.undo();
    expect(isEntityLocked(world, first)).toBe(true);
    expect(isEntityLocked(world, second)).toBe(false);
  });

  it("hides and shows an entity with undo support", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    const hide = createSetEntityHiddenCommand(world, entity, true);

    expect(hide).not.toBeNull();
    hide?.execute();
    expect(isEntityHidden(world, entity)).toBe(true);
    expect(world.hasComponent(entity, EDITOR_HIDDEN)).toBe(true);

    hide?.undo();
    expect(isEntityHidden(world, entity)).toBe(false);

    hide?.execute();
    const show = createSetEntityHiddenCommand(world, entity, false);
    show?.execute();
    expect(isEntityHidden(world, entity)).toBe(false);

    show?.undo();
    expect(isEntityHidden(world, entity)).toBe(true);
  });

  it("creates one composite command for mixed multi-entity hidden states", () => {
    const world = createWorld(registry);
    const first = world.createEntity();
    const second = world.createEntity();
    world.setComponent(first, EDITOR_HIDDEN);

    const hide = createSetEntitiesHiddenCommand(world, [first, second], true);
    expect(hide?.label).toBe("Hide Entities");

    hide?.execute();
    expect(isEntityHidden(world, first)).toBe(true);
    expect(isEntityHidden(world, second)).toBe(true);

    hide?.undo();
    expect(isEntityHidden(world, first)).toBe(true);
    expect(isEntityHidden(world, second)).toBe(false);
  });
});
