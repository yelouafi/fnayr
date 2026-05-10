# @fnayr/editor-assets

`@fnayr/editor-assets` owns the editor-side project and asset authoring layer.

It does not render panels or depend on React. The demo app provides the UI shell, inspector, asset browser, thumbnails, and viewport gestures; editor-assets provides the reusable model for project files, asset manifests, imported assets, GLB indexing, material asset files, and editor asset system adapters.

## Use

```ts
import { AssetManager } from "@fnayr/assets";
import {
  AssetManifestStore,
  AssetUriResolver,
  createEditorAssetRequestSystem,
  type ProjectFolder,
  type SlotEntry,
  upsertImportedFileAsset,
} from "@fnayr/editor-assets";
import { ServerProjectStorage } from "@fnayr/editor-project";

const projectFolder: ProjectFolder = new ServerProjectStorage();
const assetManager = new AssetManager();
const resolver = new AssetUriResolver(projectFolder);
const manifest = new AssetManifestStore(projectFolder, assetManager, resolver);
const slots = new Map<string, SlotEntry>();

await projectFolder.restore();
await manifest.load();

const registry = {
  // your ECS component schemas
};
const assetRequestSystem = createEditorAssetRequestSystem(
  assetManager,
  slots,
  registry,
  {
    onLoadingStats(_world, stats) {
      console.log(stats.pending, stats.ready, stats.failed);
    },
  }
);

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
assetRequestSystem.retryFailed("texture::textures/missing.png");
```

## Boundary

This package owns:

- project file access contracts and object URL resolution
- editor asset manifest loading, normalization, saving, and warmup preloads
- editor asset request/resolve adapters over ECS asset-ref slots
- asset diagnostics over editor slots, asset cache entries, and manifest resolution
- thumbnail generation/cache invalidation for project textures and GLB files
- imported asset catalog entries and type inference
- GLB/GLTF sub-asset indexing metadata
- material asset file creation and default editor material seeding
- generated material snapshot, cleanup, and restore helpers

The demo app still owns React panels, thumbnail presentation, drag/drop gestures, viewport placement, inspector adapters, and scene-specific editor wiring.

Project persistence contracts and concrete backends live in `@fnayr/editor-project`.
Use `ServerProjectStorage` for the current `/api` backend or
`FileSystemProjectStorage` for a browser folder selected through the File
System Access API.
