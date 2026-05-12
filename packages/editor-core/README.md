# @fnayr/editor-core

`@fnayr/editor-core` owns renderer-agnostic editor state and scene authoring helpers.

It does not render panels or depend on React. The demo app provides the UI shell, registry, viewport, project folder, and server integration; editor-core provides the reusable editor model underneath those surfaces.

## Use

```ts
import {
  EditorCommandStack,
  EditorStore,
  createSetComponentCommand,
  replaceEditorScene,
  serializeEditorScene,
} from "@fnayr/editor-core";
import { createWorld, Hierarchy } from "@fnayr/ecs";
import { editorRegistry } from "./editorRegistry";

const world = createWorld(editorRegistry);
const hierarchy = new Hierarchy(world);
const store = new EditorStore(world);
const commands = new EditorCommandStack(store);

const entity = world.createEntity();
commands.execute(
  createSetComponentCommand(world, entity, "Meta", { name: "Box" })
);

const saved = serializeEditorScene(editorRegistry, world, hierarchy);
replaceEditorScene(editorRegistry, world, hierarchy, saved);
```

## Boundary

This package owns:

- editor selection and dirty-state store
- undo/redo command stack
- component/entity command helpers
- scene save/load orchestration against injected project and fetch APIs
- scene serialization and replacement helpers
- asset usage discovery across component data

The demo app still owns React components, dock layout, viewport interaction, project-folder APIs, asset authoring UI, and server fetch flows.

## Editor Session State

Editor UI state lives in the same ECS world as the scene, but it is marked with explicit editor metadata so persistence can treat it differently from authored scene data.

Entity state:

| Type | Persistence | Purpose |
|---|---:|---|
| `EditorSelected` | session | mirrored tag on currently selected entities |
| `EditorHovered` | session | mirrored tag on the currently hovered entity |
| `EditorSelectable` | authoring | opt-in/opt-out selection policy for scene objects |
| `EditorLocked` | authoring | prevents viewport transforms and inspector edits |
| `EditorHidden` | authoring | hides an entity in editor/runtime visibility helpers |

Resource state:

| Resource | Purpose |
|---|---|
| `EditorSelection` | primary selection and ordered selected entity list |
| `EditorInspectorFocus` | focused entity/component pair inside the inspector |
| `EditorInspectorPanels` | expanded inspector component panels |
| `EditorToolState` | transform mode, coordinate space, and snap values |
| `EditorInspectionTarget` | current entity/file/folder/subasset shown by the inspector |
| `EditorDragIntent` | active drag source plus normalized drop target |
| `EditorAssetBrowser` | asset browser navigation state |

Use ECS session state when multiple editor surfaces need to observe the value, the value should survive React component remounts, or the value feeds shared command, focus, selection, drag/drop, or viewport logic. Keep purely local UI state in the owning widget when it is an input draft, picker query/open flag, one-button busy flag, field-local warning, rename draft, or short-lived toast.

`EditorStore` observes both component changes and resource changes from the ECS world. Direct writes such as `world.setResource("EditorToolState", next)` update store subscribers, while store-owned writes suppress that listener path so each authoring action notifies React once.

Only authoring editor components are part of saved scene semantics. Session resources and session tags are runtime/editor bookkeeping and are stripped during scene serialization.
