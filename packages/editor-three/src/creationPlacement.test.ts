import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  focusPointPlacement,
  viewportPointOnGroundPlane,
} from "./creationPlacement";

describe("creation placement", () => {
  it("turns a camera focus target into an authoring position", () => {
    expect(focusPointPlacement(new THREE.Vector3(1, 2, 3))).toEqual([
      1, 2, 3,
    ]);
  });

  it("projects viewport points onto a ground plane", () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 5, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const position = viewportPointOnGroundPlane({
      camera,
      bounds: { left: 0, top: 0, width: 100, height: 100 },
      clientX: 50,
      clientY: 50,
    });

    expect(position[0]).toBeCloseTo(0);
    expect(position[1]).toBeCloseTo(0);
    expect(position[2]).toBeCloseTo(0);
  });

  it("falls back when viewport bounds are empty", () => {
    expect(
      viewportPointOnGroundPlane({
        camera: new THREE.PerspectiveCamera(),
        bounds: { left: 0, top: 0, width: 0, height: 100 },
        clientX: 50,
        clientY: 50,
        fallback: [1, 2, 3],
      })
    ).toEqual([1, 2, 3]);
  });
});
