import type { ComponentRegistry, ComponentType, EcsWorld } from "@fnayr/ecs";
import {
  EDITOR_LOCKED,
  EDITOR_HIDDEN,
  createCompositeCommand,
  createRemoveComponentCommand,
  createSetComponentCommand,
  isEditorHidden,
  isEditorLocked,
  type EditorCommand,
} from "@fnayr/editor-core";

const hasOwn = (value: object, key: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

function lockedComponentType<R extends ComponentRegistry>(
  world: EcsWorld<R>
): ComponentType<R> | null {
  return hasOwn(world.registry, EDITOR_LOCKED)
    ? (EDITOR_LOCKED as ComponentType<R>)
    : null;
}

function hiddenComponentType<R extends ComponentRegistry>(
  world: EcsWorld<R>
): ComponentType<R> | null {
  return hasOwn(world.registry, EDITOR_HIDDEN)
    ? (EDITOR_HIDDEN as ComponentType<R>)
    : null;
}

export function isEntityLocked<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): boolean {
  return isEditorLocked(world, entity);
}

export function isEntityHidden<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): boolean {
  return isEditorHidden(world, entity);
}

export function createSetEntityLockedCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
  locked: boolean,
  label = locked ? "Lock Entity" : "Unlock Entity"
): EditorCommand | null {
  const type = lockedComponentType(world);
  if (
    type === null ||
    !world.isAlive(entity) ||
    isEntityLocked(world, entity) === locked
  ) {
    return null;
  }
  return locked
    ? createSetComponentCommand(world, entity, type, true as never, label)
    : createRemoveComponentCommand(world, entity, type, label);
}

export function createSetEntitiesLockedCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entities: readonly number[],
  locked: boolean
): EditorCommand | null {
  const uniqueEntities = Array.from(new Set(entities)).filter((entity) =>
    world.isAlive(entity)
  );
  const label =
    uniqueEntities.length === 1
      ? locked
        ? "Lock Entity"
        : "Unlock Entity"
      : locked
        ? "Lock Entities"
        : "Unlock Entities";
  return createCompositeCommand(
    label,
    uniqueEntities.map((entity) =>
      createSetEntityLockedCommand(world, entity, locked, label)
    )
  );
}

export function createSetEntityHiddenCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
  hidden: boolean,
  label = hidden ? "Hide Entity" : "Show Entity"
): EditorCommand | null {
  const type = hiddenComponentType(world);
  if (
    type === null ||
    !world.isAlive(entity) ||
    isEntityHidden(world, entity) === hidden
  ) {
    return null;
  }
  return hidden
    ? createSetComponentCommand(world, entity, type, true as never, label)
    : createRemoveComponentCommand(world, entity, type, label);
}

export function createSetEntitiesHiddenCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entities: readonly number[],
  hidden: boolean
): EditorCommand | null {
  const uniqueEntities = Array.from(new Set(entities)).filter((entity) =>
    world.isAlive(entity)
  );
  const label =
    uniqueEntities.length === 1
      ? hidden
        ? "Hide Entity"
        : "Show Entity"
      : hidden
        ? "Hide Entities"
        : "Show Entities";
  return createCompositeCommand(
    label,
    uniqueEntities.map((entity) =>
      createSetEntityHiddenCommand(world, entity, hidden, label)
    )
  );
}
