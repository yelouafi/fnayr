import type {
  ComponentData,
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";
import type { EditorStore } from "./store";
import {
  createPreserveWorldTransformSnapshot,
  type Transform3DSnapshot,
} from "./transforms";
import { shouldPersistEditorComponent } from "./editor-state";

type ComponentKey<R extends ComponentRegistry> = ComponentType<R>;

export type EditorCommand = {
  label: string;
  execute: () => void;
  undo: () => void;
};

export type EditorCommandStackState = {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
};

type ComponentSnapshot<R extends ComponentRegistry> = {
  type: ComponentKey<R>;
  data: unknown;
};

export type ComponentValueSnapshot<
  R extends ComponentRegistry,
  K extends ComponentKey<R>,
> =
  | { exists: true; data: ComponentData<R, K> }
  | { exists: false };

export type ComponentSnapshotEdit<
  R extends ComponentRegistry,
  K extends ComponentKey<R> = ComponentKey<R>,
> = {
  entity: number;
  type: K;
  previous: ComponentValueSnapshot<R, K>;
  next: ComponentValueSnapshot<R, K>;
};

type EntitySnapshot<R extends ComponentRegistry> = {
  entity: number;
  parent: number | undefined;
  nextSibling: number | undefined;
  depth: number;
  components: ComponentSnapshot<R>[];
};

type EntitySiblingPosition = {
  parent: number | undefined;
  nextSibling: number | undefined;
};

export type EntityReorderPlacement = "before" | "after";

export type DuplicateEntityTreeComponentMapperInput<
  R extends ComponentRegistry,
> = {
  sourceRoot: number;
  sourceEntity: number;
  depth: number;
  type: ComponentKey<R>;
  data: unknown;
};

export type DuplicateEntityTreeCommandOptions<R extends ComponentRegistry> = {
  label?: string;
  parent?: number;
  mapComponent?: (
    input: DuplicateEntityTreeComponentMapperInput<R>
  ) => unknown;
};

function cloneValue<T>(value: T): T {
  if (value === undefined || value === null) {
    return value;
  }
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function getEntityComponentSnapshots<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): ComponentSnapshot<R>[] {
  const snapshots: ComponentSnapshot<R>[] = [];
  for (const type of Object.keys(world.registry) as ComponentKey<R>[]) {
    if (!shouldPersistEditorComponent(world.registry, type)) {
      continue;
    }
    if (!world.hasComponent(entity, type)) {
      continue;
    }
    snapshots.push({
      type,
      data: cloneValue(world.getComponent(entity, type)),
    });
  }
  return snapshots;
}

function restoreComponents<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
  components: readonly ComponentSnapshot<R>[]
): void {
  for (const snapshot of components) {
    world.setComponent(entity, snapshot.type, cloneValue(snapshot.data) as never);
  }
}

function getSiblingList<R extends ComponentRegistry>(
  hierarchy: Hierarchy<R>,
  parent: number | undefined
): readonly number[] {
  return parent === undefined
    ? hierarchy.getRoots()
    : hierarchy.getChildren(parent);
}

function getEntitySiblingPosition<R extends ComponentRegistry>(
  hierarchy: Hierarchy<R>,
  entity: number
): EntitySiblingPosition {
  const parent = hierarchy.getParent(entity);
  const siblings = getSiblingList(hierarchy, parent);
  const index = siblings.indexOf(entity);
  return {
    parent,
    nextSibling: index === -1 ? undefined : siblings[index + 1],
  };
}

function snapshotEntityTree<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  snapshots: EntitySnapshot<R>[] = [],
  depth = 0
): EntitySnapshot<R>[] {
  snapshots.push({
    entity,
    parent: hierarchy.getParent(entity),
    nextSibling: getEntitySiblingPosition(hierarchy, entity).nextSibling,
    depth,
    components: getEntityComponentSnapshots(world, entity),
  });

  for (const child of hierarchy.getChildren(entity)) {
    snapshotEntityTree(world, hierarchy, child, snapshots, depth + 1);
  }

  return snapshots;
}

function restoreEntityTree<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  snapshots: readonly EntitySnapshot<R>[]
): void {
  const restoredEntities = new Map<number, number>();

  for (const snapshot of snapshots) {
    const restored = world.isAlive(snapshot.entity)
      ? snapshot.entity
      : world.createEntity();
    restoredEntities.set(snapshot.entity, restored);
    restoreComponents(world, restored, snapshot.components);
  }

  for (const snapshot of snapshots) {
    const restored = restoredEntities.get(snapshot.entity);
    const restoredParent =
      snapshot.parent === undefined
        ? undefined
        : restoredEntities.get(snapshot.parent) ?? snapshot.parent;
    const restoredNextSibling =
      snapshot.nextSibling === undefined
        ? undefined
        : restoredEntities.get(snapshot.nextSibling) ?? snapshot.nextSibling;

    if (restored === undefined || !world.isAlive(restored)) {
      continue;
    }

    if (snapshot.depth === 0) {
      restoreSiblingPosition(world, hierarchy, restored, {
        parent: restoredParent,
        nextSibling: restoredNextSibling,
      });
    } else {
      moveToParentEnd(world, hierarchy, restored, restoredParent);
    }
  }
}

export class EditorCommandStack<R extends ComponentRegistry> {
  private readonly store: EditorStore<R>;
  private readonly commands: EditorCommand[] = [];
  private readonly listeners = new Set<() => void>();
  private index = 0;
  private cleanIndex = 0;
  private version = 0;

  constructor(store: EditorStore<R>) {
    this.store = store;
  }

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };

  getSnapshot = (): number => {
    return this.version;
  };

  getState(): EditorCommandStackState {
    return {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      undoLabel: this.commands[this.index - 1]?.label ?? null,
      redoLabel: this.commands[this.index]?.label ?? null,
    };
  }

  execute(command: EditorCommand | null | undefined): boolean {
    if (!command) {
      return false;
    }

    command.execute();
    this.commands.splice(this.index);
    this.commands.push(command);
    this.index = this.commands.length;
    this.syncDirtyState();
    this.store.notifyEntitiesChanged();
    this.notify();
    return true;
  }

  canUndo(): boolean {
    return this.index > 0;
  }

  canRedo(): boolean {
    return this.index < this.commands.length;
  }

  undo(): boolean {
    if (!this.canUndo()) {
      return false;
    }

    const command = this.commands[this.index - 1]!;
    command.undo();
    this.index--;
    this.syncDirtyState();
    this.store.notifyEntitiesChanged();
    this.notify();
    return true;
  }

  redo(): boolean {
    if (!this.canRedo()) {
      return false;
    }

    const command = this.commands[this.index]!;
    command.execute();
    this.index++;
    this.syncDirtyState();
    this.store.notifyEntitiesChanged();
    this.notify();
    return true;
  }

  markClean(): void {
    this.cleanIndex = this.index;
    this.store.markClean();
    this.notify();
  }

  reset(): void {
    this.commands.length = 0;
    this.index = 0;
    this.cleanIndex = 0;
    this.store.markClean();
    this.notify();
  }

  dispose(): void {
    this.listeners.clear();
  }

  private syncDirtyState(): void {
    if (this.index === this.cleanIndex) {
      this.store.markClean();
    } else {
      this.store.markDirty();
    }
  }

  private notify(): void {
    this.version++;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function createCompositeCommand(
  label: string,
  commands: readonly (EditorCommand | null | undefined)[]
): EditorCommand | null {
  const activeCommands = commands.filter(
    (command): command is EditorCommand => command != null
  );
  if (activeCommands.length === 0) {
    return null;
  }
  if (activeCommands.length === 1) {
    return {
      label,
      execute: activeCommands[0]!.execute,
      undo: activeCommands[0]!.undo,
    };
  }
  return {
    label,
    execute: () => {
      for (const command of activeCommands) {
        command.execute();
      }
    },
    undo: () => {
      for (let index = activeCommands.length - 1; index >= 0; index--) {
        activeCommands[index]!.undo();
      }
    },
  };
}

export function createSetComponentCommand<
  R extends ComponentRegistry,
  K extends ComponentKey<R>,
>(
  world: EcsWorld<R>,
  entity: number,
  type: K,
  data: ComponentData<R, K>,
  label = `Edit ${String(type)}`
): EditorCommand | null {
  if (!world.isAlive(entity)) {
    return null;
  }

  const hadPrevious = world.hasComponent(entity, type);
  const previous = hadPrevious
    ? cloneValue(world.getComponent(entity, type))
    : undefined;
  const next = cloneValue(data);

  if (hadPrevious && valuesEqual(previous, next)) {
    return null;
  }

  return {
    label,
    execute: () => {
      if (world.isAlive(entity)) {
        world.setComponent(entity, type, cloneValue(next) as never);
      }
    },
    undo: () => {
      if (!world.isAlive(entity)) {
        return;
      }
      if (hadPrevious) {
        world.setComponent(entity, type, cloneValue(previous) as never);
      } else {
        world.removeComponent(entity, type);
      }
    },
  };
}

export function createSetComponentSnapshotCommand<
  R extends ComponentRegistry,
  K extends ComponentKey<R>,
>(
  world: EcsWorld<R>,
  entity: number,
  type: K,
  previous: ComponentValueSnapshot<R, K>,
  next: ComponentValueSnapshot<R, K>,
  label = `Edit ${String(type)}`
): EditorCommand | null {
  if (!world.isAlive(entity)) {
    return null;
  }

  if (!previous.exists && !next.exists) {
    return null;
  }
  if (previous.exists && next.exists && valuesEqual(previous.data, next.data)) {
    return null;
  }

  const previousSnapshot = previous.exists
    ? ({ exists: true, data: cloneValue(previous.data) } as const)
    : ({ exists: false } as const);
  const nextSnapshot = next.exists
    ? ({ exists: true, data: cloneValue(next.data) } as const)
    : ({ exists: false } as const);

  function applySnapshot(snapshot: ComponentValueSnapshot<R, K>): void {
    if (!world.isAlive(entity)) {
      return;
    }
    if (snapshot.exists) {
      world.setComponent(entity, type, cloneValue(snapshot.data) as never);
    } else {
      world.removeComponent(entity, type);
    }
  }

  return {
    label,
    execute: () => applySnapshot(nextSnapshot),
    undo: () => applySnapshot(previousSnapshot),
  };
}

export function createSetComponentSnapshotsCommand<
  R extends ComponentRegistry,
>(
  world: EcsWorld<R>,
  edits: readonly ComponentSnapshotEdit<R>[],
  label = "Edit Components"
): EditorCommand | null {
  return createCompositeCommand(
    label,
    edits.map((edit) =>
      createSetComponentSnapshotCommand(
        world,
        edit.entity,
        edit.type,
        edit.previous,
        edit.next,
        label
      )
    )
  );
}

export function createRemoveComponentCommand<
  R extends ComponentRegistry,
  K extends ComponentKey<R>,
>(
  world: EcsWorld<R>,
  entity: number,
  type: K,
  label = `Remove ${String(type)}`
): EditorCommand | null {
  if (!world.isAlive(entity) || !world.hasComponent(entity, type)) {
    return null;
  }

  const previous = cloneValue(world.getComponent(entity, type));
  return {
    label,
    execute: () => {
      if (world.isAlive(entity)) {
        world.removeComponent(entity, type);
      }
    },
    undo: () => {
      if (world.isAlive(entity)) {
        world.setComponent(entity, type, cloneValue(previous) as never);
      }
    },
  };
}

export type EntityCommandInput<R extends ComponentRegistry> = {
  label?: string;
  components: Partial<{
    [K in ComponentKey<R>]: ComponentData<R, K>;
  }>;
};

export function createEntityCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  input: EntityCommandInput<R>
): EditorCommand & { getEntity: () => number | null } {
  let entity: number | null = null;
  const components = Object.entries(input.components).map(([type, data]) => ({
    type: type as ComponentKey<R>,
    data: cloneValue(data),
  }));

  return {
    label: input.label ?? "Create Entity",
    getEntity: () => entity,
    execute: () => {
      if (entity === null || !world.isAlive(entity)) {
        entity = world.createEntity();
      }

      restoreComponents(world, entity, components);
    },
    undo: () => {
      if (entity !== null && world.isAlive(entity)) {
        world.destroyEntity(entity);
      }
    },
  };
}

export function createDestroyEntityCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  label = "Delete Entity"
): EditorCommand | null {
  if (!world.isAlive(entity)) {
    return null;
  }

  const snapshots = snapshotEntityTree(world, hierarchy, entity);
  return {
    label,
    execute: () => {
      if (world.isAlive(entity)) {
        world.destroyEntity(entity);
      }
    },
    undo: () => {
      restoreEntityTree(world, hierarchy, snapshots);
    },
  };
}

function canSetParent<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  child: number,
  parent: number | undefined
): boolean {
  if (!world.isAlive(child)) {
    return false;
  }
  if (parent === undefined) {
    return true;
  }
  return (
    world.isAlive(parent) &&
    child !== parent &&
    !hierarchy.isDescendantOf(parent, child)
  );
}

function canReorderRelativeToTarget<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  target: number
): boolean {
  if (!world.isAlive(entity) || !world.isAlive(target) || entity === target) {
    return false;
  }

  const targetParent = hierarchy.getParent(target);
  return (
    targetParent === undefined ||
    (entity !== targetParent && !hierarchy.isDescendantOf(targetParent, entity))
  );
}

function moveToParentEnd<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  child: number,
  parent: number | undefined
): void {
  if (!canSetParent(world, hierarchy, child, parent)) {
    return;
  }
  hierarchy.moveToParentEnd(child, parent);
}

function restoreSiblingPosition<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  position: EntitySiblingPosition
): void {
  if (!canSetParent(world, hierarchy, entity, position.parent)) {
    return;
  }

  if (
    position.nextSibling !== undefined &&
    world.isAlive(position.nextSibling) &&
    hierarchy.getParent(position.nextSibling) === position.parent &&
    canReorderRelativeToTarget(world, hierarchy, entity, position.nextSibling)
  ) {
    hierarchy.insertBefore(entity, position.nextSibling);
    return;
  }

  moveToParentEnd(world, hierarchy, entity, position.parent);
}

function applySiblingPositionWithTransform<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  position: EntitySiblingPosition,
  transform: Transform3DSnapshot<R> | null,
  transformData: unknown
): void {
  if (!canSetParent(world, hierarchy, entity, position.parent)) {
    return;
  }
  if (transform && world.isAlive(entity)) {
    world.setComponent(
      entity,
      transform.type,
      cloneValue(transformData) as never
    );
  }
  restoreSiblingPosition(world, hierarchy, entity, position);
}

function applyParentWithTransform<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  child: number,
  parent: number | undefined,
  transform: Transform3DSnapshot<R> | null,
  transformData: unknown
): void {
  if (!canSetParent(world, hierarchy, child, parent)) {
    return;
  }
  if (transform) {
    world.setComponent(
      child,
      transform.type,
      cloneValue(transformData) as never
    );
  }
  moveToParentEnd(world, hierarchy, child, parent);
}

function applyReorderWithTransform<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  target: number,
  placement: EntityReorderPlacement,
  transform: Transform3DSnapshot<R> | null,
  transformData: unknown
): void {
  if (!canReorderRelativeToTarget(world, hierarchy, entity, target)) {
    return;
  }
  if (transform && world.isAlive(entity)) {
    world.setComponent(
      entity,
      transform.type,
      cloneValue(transformData) as never
    );
  }
  if (placement === "before") {
    hierarchy.insertBefore(entity, target);
  } else {
    hierarchy.insertAfter(entity, target);
  }
}

export function createReparentEntityCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  parent: number | undefined,
  label = parent === undefined ? "Move Entity to Root" : "Reparent Entity"
): EditorCommand | null {
  if (!canSetParent(world, hierarchy, entity, parent)) {
    return null;
  }

  const previousParent = hierarchy.getParent(entity);
  if (previousParent === parent) {
    return null;
  }
  const previousPosition = getEntitySiblingPosition(hierarchy, entity);
  const transform = createPreserveWorldTransformSnapshot(
    world,
    hierarchy,
    entity,
    parent
  );

  return {
    label,
    execute: () =>
      applyParentWithTransform(
        world,
        hierarchy,
        entity,
        parent,
        transform,
        transform?.next
      ),
    undo: () =>
      applySiblingPositionWithTransform(
        world,
        hierarchy,
        entity,
        previousPosition,
        transform,
        transform?.previous
      ),
  };
}

export function createReorderEntityCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  target: number,
  placement: EntityReorderPlacement,
  label = placement === "before" ? "Move Entity Before" : "Move Entity After"
): EditorCommand | null {
  if (!canReorderRelativeToTarget(world, hierarchy, entity, target)) {
    return null;
  }

  const previousPosition = getEntitySiblingPosition(hierarchy, entity);
  const targetParent = hierarchy.getParent(target);
  const targetSiblings = getSiblingList(hierarchy, targetParent);
  const entityIndex = targetSiblings.indexOf(entity);
  const targetIndex = targetSiblings.indexOf(target);
  if (
    entityIndex !== -1 &&
    previousPosition.parent === targetParent &&
    ((placement === "before" && entityIndex === targetIndex - 1) ||
      (placement === "after" && entityIndex === targetIndex + 1))
  ) {
    return null;
  }

  const transform =
    previousPosition.parent === targetParent
      ? null
      : createPreserveWorldTransformSnapshot(
          world,
          hierarchy,
          entity,
          targetParent
        );

  return {
    label,
    execute: () =>
      applyReorderWithTransform(
        world,
        hierarchy,
        entity,
        target,
        placement,
        transform,
        transform?.next
      ),
    undo: () =>
      applySiblingPositionWithTransform(
        world,
        hierarchy,
        entity,
        previousPosition,
        transform,
        transform?.previous
      ),
  };
}

export function createChildEntityCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  parent: number,
  input: EntityCommandInput<R>
): (EditorCommand & { getEntity: () => number | null }) | null {
  if (!world.isAlive(parent)) {
    return null;
  }

  let entity: number | null = null;
  const components = Object.entries(input.components).map(([type, data]) => ({
    type: type as ComponentKey<R>,
    data: cloneValue(data),
  }));

  return {
    label: input.label ?? "Create Child Entity",
    getEntity: () => entity,
    execute: () => {
      if (!world.isAlive(parent)) {
        return;
      }
      if (entity === null || !world.isAlive(entity)) {
        entity = world.createEntity();
      }

      restoreComponents(world, entity, components);
      moveToParentEnd(world, hierarchy, entity, parent);
    },
    undo: () => {
      if (entity !== null && world.isAlive(entity)) {
        world.destroyEntity(entity);
      }
    },
  };
}

export function createDuplicateEntityTreeCommand<
  R extends ComponentRegistry,
>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  options: DuplicateEntityTreeCommandOptions<R> = {}
): (EditorCommand & {
  getRootEntity: () => number | null;
  getEntityMap: () => ReadonlyMap<number, number>;
}) | null {
  if (!world.isAlive(entity)) {
    return null;
  }
  if (options.parent !== undefined && !world.isAlive(options.parent)) {
    return null;
  }

  const snapshots = snapshotEntityTree(world, hierarchy, entity);
  const entityMap = new Map<number, number>();
  let rootEntity: number | null = null;

  function createDuplicateTree(): void {
    entityMap.clear();
    rootEntity = null;

    for (const snapshot of snapshots) {
      const duplicate = world.createEntity();
      entityMap.set(snapshot.entity, duplicate);
      if (snapshot.entity === entity) {
        rootEntity = duplicate;
      }

      for (const component of snapshot.components) {
        const data =
          options.mapComponent?.({
            sourceRoot: entity,
            sourceEntity: snapshot.entity,
            depth: snapshot.depth,
            type: component.type,
            data: cloneValue(component.data),
          }) ?? component.data;
        world.setComponent(
          duplicate,
          component.type,
          cloneValue(data) as never
        );
      }
    }

    for (const snapshot of snapshots) {
      const duplicate = entityMap.get(snapshot.entity);
      if (duplicate === undefined) {
        continue;
      }
      const duplicatedParent =
        snapshot.entity === entity
          ? options.parent
          : snapshot.parent === undefined
            ? undefined
            : entityMap.get(snapshot.parent);
      if (duplicatedParent !== undefined) {
        moveToParentEnd(world, hierarchy, duplicate, duplicatedParent);
      }
    }
  }

  return {
    label: options.label ?? "Duplicate Entity",
    getRootEntity: () => rootEntity,
    getEntityMap: () => new Map(entityMap),
    execute: createDuplicateTree,
    undo: () => {
      if (rootEntity !== null && world.isAlive(rootEntity)) {
        world.destroyEntity(rootEntity);
      }
      rootEntity = null;
      entityMap.clear();
    },
  };
}
