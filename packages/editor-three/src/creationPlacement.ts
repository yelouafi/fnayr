import * as THREE from "three";

export type Vec3Tuple = [number, number, number];

export type ViewportBoundsLike = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type ViewportGroundPlacementInput = {
  camera: THREE.Camera;
  bounds: ViewportBoundsLike;
  clientX: number;
  clientY: number;
  groundY?: number;
  fallback?: Vec3Tuple;
};

const placementRaycaster = new THREE.Raycaster();
const placementPointer = new THREE.Vector2();
const placementPlaneNormal = new THREE.Vector3(0, 1, 0);
const placementPlane = new THREE.Plane(placementPlaneNormal, 0);
const placementPoint = new THREE.Vector3();

export function vector3ToTuple(value: THREE.Vector3): Vec3Tuple {
  return [value.x, value.y, value.z];
}

export function focusPointPlacement(target: THREE.Vector3): Vec3Tuple {
  return vector3ToTuple(target);
}

export function viewportPointOnGroundPlane({
  camera,
  bounds,
  clientX,
  clientY,
  groundY = 0,
  fallback = [0, 0, 0],
}: ViewportGroundPlacementInput): Vec3Tuple {
  if (bounds.width <= 0 || bounds.height <= 0) {
    return [...fallback];
  }

  placementPointer.x = ((clientX - bounds.left) / bounds.width) * 2 - 1;
  placementPointer.y = -((clientY - bounds.top) / bounds.height) * 2 + 1;
  placementRaycaster.setFromCamera(placementPointer, camera);
  placementPlane.set(placementPlaneNormal, -groundY);

  const hit = placementRaycaster.ray.intersectPlane(
    placementPlane,
    placementPoint
  );
  if (!hit) {
    return [...fallback];
  }

  return vector3ToTuple(placementPoint);
}
