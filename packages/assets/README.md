# @fnayr/assets

`@fnayr/assets` owns the generic asset lifecycle for fnayr.

It does not know how to render, decode GLBs, or load textures by itself. Instead, host packages register loaders and use ECS asset-ref schemas to request, cache, resolve, retry, and release external resources.

## Use

```ts
import {
  AssetManager,
  AssetResolver,
  createAssetRequestSystem,
  createAssetResolveSystem,
} from "@fnayr/assets";

const assetManager = new AssetManager();
assetManager.registerLoader("texture", textureLoader);

const slots = new Map();
const requestAssets = createAssetRequestSystem(assetManager, slots, registry);

const resolver = new AssetResolver();
resolver.register(textureHandler);
const resolveAssets = createAssetResolveSystem(
  assetManager,
  renderRuntime,
  slots,
  resolver
);
```

`createAssetRequestSystem` finds schema fields marked with `meta: { kind: "assetRef" }`, requests those assets, tracks per-entity-per-path slots, and releases cache references when components change, clear, or disappear.

`createAssetResolveSystem` watches pending slots and calls registered handlers when cached assets become ready or need to be cleared.

Slot map keys include the asset-ref path so one component can own several asset references:

```txt
12:MeshRenderer:material.baseColorTexture
12:MeshRenderer:material.normalTexture
```

Handlers receive the `SlotEntry`, including `slot.path` and `slot.pathKey`, so renderer packages can apply or clear exactly the texture channel that changed.

## Manifest

Direct asset refs remain the runtime path:

```ts
{ type: "texture", uri: "textures/base.png" }
```

For editor and import workflows, `@fnayr/assets` also exposes an optional manifest format:

```ts
import {
  collectAssetManifestDependencies,
  createManifestUriResolver,
  parseAssetManifest,
  preloadAssetGraph,
} from "@fnayr/assets";

const { manifest, issues } = parseAssetManifest({
  assets: [
    {
      id: "mat-painted-metal",
      type: "material",
      uri: "materials/painted-metal.json",
      label: "Painted Metal",
      dependencies: [
        { type: "texture", uri: "textures/painted-metal-base.png" },
        { type: "texture", uri: "textures/painted-metal-normal.png" },
      ],
    },
  ],
});

const deps = collectAssetManifestDependencies(
  manifest,
  "mat-painted-metal"
);

assetManager.uriResolver = createManifestUriResolver(manifest);

const warmup = preloadAssetGraph(
  assetManager,
  manifest,
  "mat-painted-metal",
  { uriMode: "stable" }
);

// Later, release the warmup refs when the editor/view no longer needs them.
warmup.release();
```

Manifest entries provide stable IDs, labels, tags, thumbnails, import metadata, and declared dependencies. Dependency refs can point at another manifest entry by `id`, or stay as direct `{ type, uri }` refs. This is a catalog layer for tools; it does not replace direct ECS asset refs or force a loading policy.

`createManifestUriResolver` lets ECS data use stable manifest IDs:

```ts
{ type: "material", uri: "asset:mat-painted-metal" }
```

The resolver maps `asset:mat-painted-metal` to the manifest entry URI before the loader runs. Raw URIs still pass through unchanged.

`preloadAssetGraph` is optional. It requests the selected manifest entry and its declared dependency graph through the normal `AssetManager`, so declared sibling assets begin loading immediately and still use normal cache de-duping, ref-counting, and release behavior. Use `uriMode: "stable"` when your runtime ECS refs are authored as `asset:<id>` so warmup and runtime requests share the same cache keys.

## Boundary

This package owns:

- asset loaders as an interface
- cache entries and ref-counting
- stale async settle protection
- slot lifecycle and retry behavior
- schema introspection for asset refs
- resolver callback dispatch
- optional manifest parsing and dependency discovery

Renderer-specific loaders and handlers belong in renderer packages or apps.
