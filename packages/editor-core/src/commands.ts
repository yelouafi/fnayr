import type {
  ComponentData,
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";
import type { EditorStore } from "./store";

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

type EntitySnapshot<R extends ComponentRegistry> = {
  entity: number;
  parent: number | undefined;
  depth: number;
  components: ComponentSnapshot<R>[];
};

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

type Vec3Data = [number, number, number];
type QuatData = [number, number, number, number];

type Transform3DLike = {
  position: Vec3Data;
  rotation: QuatData;
  scale: Vec3Data;
};

type Transform3DSnapshot<R extends ComponentRegistry> = {
  type: ComponentKey<R>;
  previous: unknown;
  next: Transform3DLike;
};

const EPSILON = 1e-8;
const identityTransform: Transform3DLike = {
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isVec3(value: unknown): value is readonly [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(isFiniteNumber)
  );
}

function isQuat(
  value: unknown
): value is readonly [number, number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every(isFiniteNumber)
  );
}

function isTransform3DLike(value: unknown): value is {
  position: readonly [number, number, number];
  rotation: readonly [number, number, number, number];
  scale: readonly [number, number, number];
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    isVec3(record.position) &&
    isQuat(record.rotation) &&
    isVec3(record.scale)
  );
}

function cloneVec3(value: readonly [number, number, number]): Vec3Data {
  return [value[0], value[1], value[2]];
}

function cloneQuat(
  value: readonly [number, number, number, number]
): QuatData {
  return [value[0], value[1], value[2], value[3]];
}

function cloneTransform3D(value: {
  position: readonly [number, number, number];
  rotation: readonly [number, number, number, number];
  scale: readonly [number, number, number];
}): Transform3DLike {
  return {
    position: cloneVec3(value.position),
    rotation: normalizeQuat(cloneQuat(value.rotation)),
    scale: cloneVec3(value.scale),
  };
}

function addVec3(a: Vec3Data, b: Vec3Data): Vec3Data {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function subVec3(a: Vec3Data, b: Vec3Data): Vec3Data {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function mulVec3(a: Vec3Data, b: Vec3Data): Vec3Data {
  return [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
}

function safeDivide(value: number, divisor: number, fallback: number): number {
  return Math.abs(divisor) <= EPSILON ? fallback : value / divisor;
}

function divVec3(
  a: Vec3Data,
  b: Vec3Data,
  fallback: Vec3Data
): Vec3Data {
  return [
    safeDivide(a[0], b[0], fallback[0]),
    safeDivide(a[1], b[1], fallback[1]),
    safeDivide(a[2], b[2], fallback[2]),
  ];
}

function normalizeQuat(q: QuatData): QuatData {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  if (length <= EPSILON) {
    return [0, 0, 0, 1];
  }
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

function multiplyQuat(a: QuatData, b: QuatData): QuatData {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  return normalizeQuat([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}

function inverseQuat(q: QuatData): QuatData {
  const lengthSq = q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
  if (lengthSq <= EPSILON) {
    return [0, 0, 0, 1];
  }
  return [-q[0] / lengthSq, -q[1] / lengthSq, -q[2] / lengthSq, q[3] / lengthSq];
}

function rotateVec3(q: QuatData, v: Vec3Data): Vec3Data {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const tx = 2 * (qy * v[2] - qz * v[1]);
  const ty = 2 * (qz * v[0] - qx * v[2]);
  const tz = 2 * (qx * v[1] - qy * v[0]);
  return [
    v[0] + qw * tx + qy * tz - qz * ty,
    v[1] + qw * ty + qz * tx - qx * tz,
    v[2] + qw * tz + qx * ty - qy * tx,
  ];
}

function composeTransform(
  parent: Transform3DLike,
  local: Transform3DLike
): Transform3DLike {
  return {
    position: addVec3(
      parent.position,
      rotateVec3(parent.rotation, mulVec3(parent.scale, local.position))
    ),
    rotation: multiplyQuat(parent.rotation, local.rotation),
    scale: mulVec3(parent.scale, local.scale),
  };
}

function localTransformForWorld(
  parentWorld: Transform3DLike,
  childWorld: Transform3DLike
): Transform3DLike {
  const inverseParentRotation = inverseQuat(parentWorld.rotation);
  return {
    position: divVec3(
      rotateVec3(
        inverseParentRotation,
        subVec3(childWorld.position, parentWorld.position)
      ),
      parentWorld.scale,
      [0, 0, 0]
    ),
    rotation: multiplyQuat(inverseParentRotation, childWorld.rotation),
    scale: divVec3(childWorld.scale, parentWorld.scale, childWorld.scale),
  };
}

function getTransformComponentType<R extends ComponentRegistry>(
  world: EcsWorld<R>
): ComponentKey<R> | null {
  return Object.prototype.hasOwnProperty.call(world.registry, "Transform3D")
    ? ("Transform3D" as ComponentKey<R>)
    : null;
}

function getLocalTransform<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): Transform3DLike | null {
  const type = getTransformComponentType(world);
  if (!type || !world.hasComponent(entity, type)) {
    return null;
  }
  const value = world.getComponent(entity, type);
  return isTransform3DLike(value) ? cloneTransform3D(value) : null;
}

function getWorldTransform<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number
): Transform3DLike {
  const local = getLocalTransform(world, entity) ?? cloneTransform3D(identityTransform);
  const parent = hierarchy.getParent(entity);
  if (parent === undefined || !world.isAlive(parent)) {
    return local;
  }
  return composeTransform(getWorldTransform(world, hierarchy, parent), local);
}

function createPreserveWorldTransformSnapshot<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  nextParent: number | undefined
): Transform3DSnapshot<R> | null {
  const type = getTransformComponentType(world);
  if (!type || !world.hasComponent(entity, type)) {
    return null;
  }

  const previous = cloneValue(world.getComponent(entity, type));
  if (!isTransform3DLike(previous)) {
    return null;
  }

  const childWorld = getWorldTransform(world, hierarchy, entity);
  const parentWorld =
    nextParent === undefined
      ? cloneTransform3D(identityTransform)
      : getWorldTransform(world, hierarchy, nextParent);
  const next = localTransformForWorld(parentWorld, childWorld);
  return { type, previous, next };
}

function getEntityComponentSnapshots<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): ComponentSnapshot<R>[] {
  const snapshots: ComponentSnapshot<R>[] = [];
  for (const type of Object.keys(world.registry) as ComponentKey<R>[]) {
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
    if (
      restored !== undefined &&
      snapshot.parent !== undefined &&
      restoredParent !== undefined &&
      world.isAlive(restoredParent) &&
      world.isAlive(restored)
    ) {
      hierarchy.setParent(restored, restoredParent);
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

function applyParent<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  child: number,
  parent: number | undefined
): void {
  if (!canSetParent(world, hierarchy, child, parent)) {
    return;
  }
  if (parent === undefined) {
    hierarchy.removeParent(child);
  } else {
    hierarchy.setParent(child, parent);
  }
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
    world.setComponent(child, transform.type, cloneValue(transformData) as never);
  }
  applyParent(world, hierarchy, child, parent);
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
      applyParentWithTransform(
        world,
        hierarchy,
        entity,
        previousParent,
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
      applyParent(world, hierarchy, entity, parent);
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
        applyParent(world, hierarchy, duplicate, duplicatedParent);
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
