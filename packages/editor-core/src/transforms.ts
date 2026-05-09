import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";

type ComponentKey<R extends ComponentRegistry> = ComponentType<R>;

export type Vec3Data = [number, number, number];
export type QuatData = [number, number, number, number];

export type Transform3DLike = {
  position: Vec3Data;
  rotation: QuatData;
  scale: Vec3Data;
};

export type Transform3DSnapshot<R extends ComponentRegistry> = {
  type: ComponentKey<R>;
  previous: unknown;
  next: Transform3DLike;
};

const EPSILON = 1e-8;
export const identityTransform3D: Transform3DLike = {
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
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

export function isTransform3DLike(value: unknown): value is {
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

export function cloneTransform3D(value: {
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
  return [
    -q[0] / lengthSq,
    -q[1] / lengthSq,
    -q[2] / lengthSq,
    q[3] / lengthSq,
  ];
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

export function composeTransform3D(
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

export function localTransformForWorldTransform3D(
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

export function getTransform3DComponentType<R extends ComponentRegistry>(
  world: EcsWorld<R>
): ComponentKey<R> | null {
  return Object.prototype.hasOwnProperty.call(world.registry, "Transform3D")
    ? ("Transform3D" as ComponentKey<R>)
    : null;
}

export function getLocalTransform3D<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): Transform3DLike | null {
  const type = getTransform3DComponentType(world);
  if (!type || !world.hasComponent(entity, type)) {
    return null;
  }
  const value = world.getComponent(entity, type);
  return isTransform3DLike(value) ? cloneTransform3D(value) : null;
}

export function getWorldTransform3D<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number
): Transform3DLike {
  const local =
    getLocalTransform3D(world, entity) ?? cloneTransform3D(identityTransform3D);
  const parent = hierarchy.getParent(entity);
  if (parent === undefined || !world.isAlive(parent)) {
    return local;
  }
  return composeTransform3D(
    getWorldTransform3D(world, hierarchy, parent),
    local
  );
}

export function createPreserveWorldTransformSnapshot<
  R extends ComponentRegistry,
>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  nextParent: number | undefined
): Transform3DSnapshot<R> | null {
  const type = getTransform3DComponentType(world);
  if (!type || !world.hasComponent(entity, type)) {
    return null;
  }

  const previous = cloneValue(world.getComponent(entity, type));
  if (!isTransform3DLike(previous)) {
    return null;
  }

  const childWorld = getWorldTransform3D(world, hierarchy, entity);
  const parentWorld =
    nextParent === undefined
      ? cloneTransform3D(identityTransform3D)
      : getWorldTransform3D(world, hierarchy, nextParent);
  const next = localTransformForWorldTransform3D(parentWorld, childWorld);
  return { type, previous, next };
}
