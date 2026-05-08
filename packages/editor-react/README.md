# @fnayr/editor-react

`@fnayr/editor-react` owns reusable React controls for editor UI.

It does not create the editor session, own scene selection, or define the app shell. The demo app still decides layout, toolbar behavior, entity selection, and asset inspector state; editor-react provides schema-driven fields, material slots, renderer inspectors, and asset diagnostic badges.

## Use

```tsx
import {
  EditorReactProvider,
  MeshRendererInspector,
  SchemaField,
} from "@fnayr/editor-react";

<EditorReactProvider
  value={{
    projectFolder,
    thumbnailCache,
    assetManifestStore,
    reloadAsset,
    openMaterialAsset,
  }}
>
  <MeshRendererInspector value={meshRenderer} onChange={setMeshRenderer} />
  <SchemaField value={value} schema={schema} onChange={setValue} />
</EditorReactProvider>;
```

## Boundary

This package owns:

- schema-driven React fields for ECS schema values
- asset-ref and texture slot UI controls backed by editor asset services
- material slot editing, assignment, and embedded-material extraction UI
- mesh/model renderer inspector controls
- reusable asset diagnostic status badges

The demo app still owns the dock layout, toolbar, entity tree, viewport canvas, selected asset state, and command-stack wiring.
