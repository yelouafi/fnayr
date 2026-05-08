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
