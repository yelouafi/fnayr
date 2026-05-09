# @fnayr/editor-react

`@fnayr/editor-react` owns reusable React controls for editor UI.

It does not create the editor session or define the app shell. The demo app still decides layout, toolbar behavior, viewport behavior, scene lifecycle, and dock sizing; editor-react provides schema-driven fields, material slots, renderer inspectors, scene hierarchy UI, entity/asset inspector UI, asset browser UI, asset inspector state, and asset diagnostic badges.

## Use

```tsx
import {
  AssetInspector,
  AssetInspectorProvider,
  AssetBrowser,
  EntityInspector,
  EditorReactProvider,
  MeshRendererInspector,
  SceneHierarchy,
  SchemaField,
} from "@fnayr/editor-react";

<EditorReactProvider
  value={{
    world,
    hierarchy,
    store,
    commandStack,
    projectFolder,
    thumbnailCache,
    assetManifestStore,
    assetDiagnostics,
    reloadAsset,
  }}
>
  <AssetInspectorProvider>
    <SceneHierarchy />
    <EntityInspector />
    <AssetBrowser collapsed={false} onCollapsedChange={() => {}} />
    <AssetInspector />
    <MeshRendererInspector value={meshRenderer} onChange={setMeshRenderer} />
    <SchemaField value={value} schema={schema} onChange={setValue} />
  </AssetInspectorProvider>
</EditorReactProvider>;
```

## Boundary

This package owns:

- schema-driven React fields for ECS schema values
- reusable scene hierarchy UI for entity selection, creation, deletion, and renaming
- reusable entity inspector UI for component editing, add/remove flows, and asset diagnostics
- reusable asset browser folder/grid UI backed by editor asset services
- asset-ref and texture slot UI controls backed by editor asset services
- asset inspector selection state and material asset editing workflow
- material slot editing, assignment, and embedded-material extraction UI
- mesh/model renderer inspector controls
- reusable asset diagnostic status badges

The demo app still owns the dock layout, toolbar, viewport canvas, scene lifecycle, asset browser dock sizing, and command-stack/session wiring.
