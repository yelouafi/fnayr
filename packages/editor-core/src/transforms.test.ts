import { describe, expect, it } from "vitest";
import { createWorld, Hierarchy } from "@fnayr/ecs";
import { testRegistry } from "./test-registry.test-utils";
import {
  cloneTransform3D,
  getWorldTransform3D,
  isTransform3DLike,
  localTransformForWorldTransform3D,
  type Transform3DLike,
} from "./transforms";

describe("Transform3D utilities", () => {
  it("recognizes and clones transform data without sharing mutable arrays", () => {
    const value: Transform3DLike = {
      position: [1, 2, 3],
      rotation: [0, 0, 0, 2],
      scale: [4, 5, 6],
    };

    expect(isTransform3DLike(value)).toBe(true);
    expect(isTransform3DLike({ position: [1, 2, 3] })).toBe(false);

    const cloned = cloneTransform3D(value);
    expect(cloned).toEqual({
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      scale: [4, 5, 6],
    });
    expect(cloned.position).not.toBe(value.position);
    expect(cloned.rotation).not.toBe(value.rotation);
    expect(cloned.scale).not.toBe(value.scale);
  });

  it("composes world transforms through hierarchy parents", () => {
    const world = createWorld(testRegistry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    world.setComponent(parent, "Transform3D", {
      position: [10, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [2, 1, 1],
    });
    world.setComponent(child, "Transform3D", {
      position: [3, 4, 5],
      rotation: [0, 0, 0, 1],
      scale: [0.5, 2, 3],
    });
    hierarchy.setParent(child, parent);

    expect(getWorldTransform3D(world, hierarchy, child)).toEqual({
      position: [16, 4, 5],
      rotation: [0, 0, 0, 1],
      scale: [1, 2, 3],
    });
  });

  it("derives the local transform needed to keep a world transform", () => {
    const local = localTransformForWorldTransform3D(
      {
        position: [10, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [2, 1, 1],
      },
      {
        position: [16, 4, 5],
        rotation: [0, 0, 0, 1],
        scale: [1, 2, 3],
      }
    );

    expect(local).toEqual({
      position: [3, 4, 5],
      rotation: [0, 0, 0, 1],
      scale: [0.5, 2, 3],
    });
  });
});
