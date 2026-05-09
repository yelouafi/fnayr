# @fnayr/editor-react

`@fnayr/editor-react` owns reusable React controls for editor UI.

It does not create the editor session or define the app shell. The demo app still decides layout, app-specific toolbar commands, viewport behavior, scene lifecycle, and dock sizing; editor-react provides schema-driven fields, material slots, renderer inspectors, scene hierarchy UI, entity/asset inspector UI, asset browser UI, reusable toolbar controls, asset inspector state, and asset diagnostic badges.

## Use

```tsx
import {
  AssetInspector,
  AssetInspectorProvider,
  AssetBrowser,
  EntityInspector,
  EditorReactProvider,
  TransformToolbarControls,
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
    <TransformToolbarControls
      toolState={toolState}
      onModeChange={setMode}
      onToggleSpace={toggleSpace}
      onSnapChange={setSnap}
    />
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
- reusable toolbar buttons, separators, transform controls, snap controls, and focus-selected button
- asset-ref and texture slot UI controls backed by editor asset services
- asset inspector selection state and material asset editing workflow
- material slot editing, assignment, and embedded-material extraction UI
- mesh/model renderer inspector controls
- reusable asset diagnostic status badges

The demo app still owns the dock layout, toolbar composition, scene/project toolbar commands, viewport canvas, scene lifecycle, asset browser dock sizing, and command-stack/session wiring.
