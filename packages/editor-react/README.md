# @fnayr/editor-react

`@fnayr/editor-react` owns reusable React controls for editor UI.

It does not create the editor session, own scene selection, or define the app shell. The demo app still decides layout, toolbar behavior, entity selection, viewport behavior, and dock sizing; editor-react provides schema-driven fields, material slots, renderer inspectors, asset browser UI, asset inspector state, and asset diagnostic badges.

## Use

```tsx
import {
  AssetInspector,
  AssetInspectorProvider,
  AssetBrowser,
  EditorReactProvider,
  MeshRendererInspector,
  SchemaField,
} from "@fnayr/editor-react";

<EditorReactProvider
  value={{
    world,
    store,
    projectFolder,
    thumbnailCache,
    assetManifestStore,
    assetDiagnostics,
    reloadAsset,
  }}
>
  <AssetInspectorProvider>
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
- reusable asset browser folder/grid UI backed by editor asset services
- asset-ref and texture slot UI controls backed by editor asset services
- asset inspector selection state and material asset editing workflow
- material slot editing, assignment, and embedded-material extraction UI
- mesh/model renderer inspector controls
- reusable asset diagnostic status badges

The demo app still owns the dock layout, toolbar, entity tree, viewport canvas, asset browser dock sizing, and command-stack wiring.
