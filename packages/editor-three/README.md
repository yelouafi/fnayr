# @fnayr/editor-three

`@fnayr/editor-three` owns the Three.js viewport authoring helpers used by the editor.

It does not render React panels or define the demo scene. The demo app provides the UI shell, registry composition, asset browser, inspector, and session setup; editor-three provides reusable viewport controls, gizmos, selection bounds, ray picking, and drag/drop payload helpers.

## Use

```ts
import {
  EDITOR_LAYER,
  EditorCameraControls,
  GizmoManager,
  SelectionBounds,
  pickEntity,
} from "@fnayr/editor-three";

camera.layers.enable(EDITOR_LAYER);

const controls = new EditorCameraControls(camera, canvas);
controls.attach();

const gizmo = new GizmoManager(
  world,
  threeRuntime,
  editorStore,
  commandStack,
  camera,
  canvas
);

const bounds = new SelectionBounds(threeRuntime, editorStore);
const entity = pickEntity(pointerEvent, canvas, camera, threeRuntime);
```

## Boundary

This package owns:

- editor camera orbit, pan, zoom, keyboard movement, and focus behavior
- TransformControls gizmo wiring and transform undo/redo snapshots
- editor-only selection bounds over renderable Three objects
- viewport raycast selection helpers
- dragged asset payload parsing and entity naming helpers
- the shared editor-only Three layer constant

The demo app still owns React components, toolbar layout, session orchestration, project/asset stores, inspector adapters, and app-specific default scene contents.
