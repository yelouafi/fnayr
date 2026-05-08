# @fnayr/editor-assets

`@fnayr/editor-assets` owns the editor-side project and asset authoring layer.

It does not render panels or depend on React. The demo app provides the UI shell, inspector, asset browser, thumbnails, and viewport gestures; editor-assets provides the reusable model for project files, asset manifests, imported assets, GLB indexing, and material asset files.

## Use

```ts
import { AssetManager } from "@fnayr/assets";
import {
  AssetManifestStore,
  AssetUriResolver,
  ProjectFolder,
  upsertImportedFileAsset,
} from "@fnayr/editor-assets";

const projectFolder = new ProjectFolder();
const assetManager = new AssetManager();
const resolver = new AssetUriResolver(projectFolder);
const manifest = new AssetManifestStore(projectFolder, assetManager, resolver);

await projectFolder.restore();
await manifest.load();

const file = new File(["{}"], "example.material.json", {
  type: "application/json",
});
const entry = await upsertImportedFileAsset(
  manifest,
  "materials/example.material.json",
  file,
  "material"
);

console.log(manifest.stableUriForEntry(entry));
```

## Boundary

This package owns:

- project folder API access and object URL resolution
- editor asset manifest loading, normalization, saving, and warmup preloads
- asset diagnostics over editor slots, asset cache entries, and manifest resolution
- thumbnail generation/cache invalidation for project textures and GLB files
- imported asset catalog entries and type inference
- GLB/GLTF sub-asset indexing metadata
- material asset file creation and default editor material seeding
- generated material snapshot, cleanup, and restore helpers

The demo app still owns React panels, thumbnail presentation, drag/drop gestures, viewport placement, inspector adapters, and scene-specific editor wiring.
