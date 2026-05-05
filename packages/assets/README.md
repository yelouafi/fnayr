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

## Boundary

This package owns:

- asset loaders as an interface
- cache entries and ref-counting
- stale async settle protection
- slot lifecycle and retry behavior
- schema introspection for asset refs
- resolver callback dispatch

Renderer-specific loaders and handlers belong in renderer packages or apps.
