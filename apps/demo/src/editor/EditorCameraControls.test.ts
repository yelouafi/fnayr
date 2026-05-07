import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { EditorCameraControls } from "./EditorCameraControls";

function createControls(): EditorCameraControls {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  return new EditorCameraControls(camera, {} as HTMLCanvasElement);
}

describe("EditorCameraControls", () => {
  it("focuses renderable geometry without hidden or editor-only descendants", () => {
    const controls = createControls();
    const root = new THREE.Group();
    const visibleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshBasicMaterial()
    );
    visibleMesh.position.x = 3;
    root.add(visibleMesh);

    const hiddenGroup = new THREE.Group();
    hiddenGroup.visible = false;
    hiddenGroup.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(100, 100, 100),
        new THREE.MeshBasicMaterial()
      )
    );
    root.add(hiddenGroup);

    const editorOnlyGroup = new THREE.Group();
    editorOnlyGroup.userData.editorOnly = true;
    editorOnlyGroup.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(200, 200, 200),
        new THREE.MeshBasicMaterial()
      )
    );
    root.add(editorOnlyGroup);

    controls.focusOnObject(root);

    expect(controls.target.toArray()).toEqual([3, 0, 0]);
  });

  it("focuses the object origin when no renderable geometry exists", () => {
    const controls = createControls();
    const obj = new THREE.Object3D();
    obj.position.set(4, 5, 6);

    controls.focusOnObject(obj);

    expect(controls.target.toArray()).toEqual([4, 5, 6]);
  });
});
