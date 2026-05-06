# @fnayr/three-engine

`@fnayr/three-engine` is the first Three.js runtime package for fnayr.

The important idea is simple:

```txt
ECS data is the source of truth.
Three.js objects are runtime projections.
```

You author serializable components like `Transform3D`, `MeshRenderer`, `ModelRenderer`, cameras, and lights. The engine creates and updates `THREE.Object3D` instances from those components, then disposes them when the ECS data changes.

This package currently covers the first slices: primitive mesh rendering, model renderer data, standard material data with optional texture refs, serializable material refs, camera sync, renderer settings, render-surface helpers with WebGL/WebGPU backend selection, light and background sync, transform sync, hierarchy sync, glTF instantiation helpers, Three-specific asset loaders and handlers, and cleanup. Asset manifests, TSL material graphs, and physics come later.

## Install

Inside this monorepo, use it as a workspace package:

```ts
import {
  GltfAssetLoader,
  MaterialAssetLoader,
  RenderSurface,
  RenderRuntime,
  createBackgroundSyncSystem,
  createCameraSyncSystem,
  createRenderSurface,
  createLightSyncSystem,
  createRenderSyncSystem,
  createMaterialAssetDependencySystem,
  createMaterialHandler,
  createModelHandler,
  createTextureHandler,
  createTransformSyncSystem,
  threeEngineRegistry,
} from "@fnayr/three-engine";
```

## First Scene

Create an ECS world with the built-in Three engine registry:

```ts
import { CommandBuffer, createWorld } from "@fnayr/ecs";
import {
  RenderRuntime,
  createCameraSyncSystem,
  createRenderSurface,
  createRenderSyncSystem,
  createTransformSyncSystem,
  threeEngineRegistry,
} from "@fnayr/three-engine";

const world = createWorld(threeEngineRegistry);

const runtime = new RenderRuntime(world);
const surface = await createRenderSurface(runtime, {
  settings: {
    backend: "webgl",
    antialias: true,
    pixelRatio: { mode: "device" },
  },
});
const renderSync = createRenderSyncSystem(runtime);
const cameraSync = createCameraSyncSystem(runtime);
const transformSync = createTransformSyncSystem(runtime);
```

Now create an entity using serializable component data:

```ts
const cube = world.createEntity();

world.setComponent(cube, "Transform3D", {
  position: [0, 1, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});

world.setComponent(cube, "MeshRenderer", {
  geometry: { kind: "box", width: 1, height: 1, depth: 1 },
  material: {
    kind: "standard",
    color: [0.9, 0.15, 0.15, 1],
    roughness: 0.5,
    metalness: 0,
  },
  castShadow: false,
  receiveShadow: false,
});

const cameraEntity = world.createEntity();

world.setComponent(cameraEntity, "Transform3D", {
  position: [3, 3, 5],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});

world.setComponent(cameraEntity, "PerspectiveCamera", {
  fov: 60,
  near: 0.1,
  far: 100,
  zoom: 1,
});

world.setComponent(cameraEntity, "ActiveCamera");
```

Run the sync systems once per frame:

```ts
function frame(dt: number) {
  world.beginFrame();

  const commands = new CommandBuffer(world);
  renderSync(world, dt, commands);
  cameraSync(world, dt, commands);
  transformSync(world, dt, commands);
  commands.flush();

  world.endFrame();
  surface.render();
}
```

After `renderSync` runs, the runtime has created a `THREE.Mesh` for the entity:

```ts
const object = runtime.get(cube); // THREE.Mesh | undefined
```

That object is runtime state. Do not serialize it. Serialize the ECS world instead.

## Components

The built-in registry contains:

```ts
threeEngineRegistry = {
  Transform3D,
  MeshRenderer,
  ModelRenderer,
  DirectionalLight,
  AmbientLight,
  PointLight,
  SpotLight,
  Background,
  PerspectiveCamera,
  OrthographicCamera,
  ActiveCamera,
}
```

`Transform3D` stores local transform data:

```ts
Transform3D {
  position: [number, number, number],
  rotation: [number, number, number, number],
  scale: [number, number, number],
}
```

`MeshRenderer` stores primitive geometry and material data:

```ts
MeshRenderer {
  geometry:
    | { kind: "box", width, height, depth }
    | { kind: "sphere", radius, widthSegments, heightSegments }
    | { kind: "plane", width, height },
  material:
    | {
        kind: "standard",
        color: [r, g, b, a],
        roughness,
        metalness,
        baseColorTexture?: { kind: "asset", type: "texture", uri },
        normalTexture?: { kind: "asset", type: "texture", uri },
        roughnessTexture?: { kind: "asset", type: "texture", uri },
        metalnessTexture?: { kind: "asset", type: "texture", uri },
        emissiveTexture?: { kind: "asset", type: "texture", uri },
      }
    | {
        kind: "material",
        type: "material",
        uri,
        sub?,
        options?,
      },
  castShadow,
  receiveShadow,
}
```

`ModelRenderer` stores a GLB asset reference:

```ts
ModelRenderer {
  asset: {
    kind: "asset",
    type: "glb",
    uri,
    sub?,
    options?: {
      materialOverrides?: {
        [meshSubAssetId: string]:
          | {
              kind: "standard",
              color: [r, g, b, a],
              roughness,
              metalness,
              baseColorTexture?: { kind: "asset", type: "texture", uri },
              normalTexture?: { kind: "asset", type: "texture", uri },
              roughnessTexture?: { kind: "asset", type: "texture", uri },
              metalnessTexture?: { kind: "asset", type: "texture", uri },
              emissiveTexture?: { kind: "asset", type: "texture", uri },
            }
          | {
              kind: "material",
              type: "material",
              uri,
              sub?,
              options?,
            },
      },
      [loaderOrHostOption: string]: unknown,
    },
  },
}
```

Light components store serializable light data:

```ts
DirectionalLight {
  color: [r, g, b, a],
  intensity,
}

PointLight {
  color: [r, g, b, a],
  intensity,
  distance,
  decay,
}

SpotLight {
  color: [r, g, b, a],
  intensity,
  distance,
  angle,
  penumbra,
  decay,
  castShadow,
  showHelper,
}

AmbientLight {
  color: [r, g, b, a],
  intensity,
}

Background {
  color: [r, g, b],
  intensity,
  blurriness,
}

PerspectiveCamera {
  fov,
  near,
  far,
  zoom,
}

OrthographicCamera {
  left,
  right,
  top,
  bottom,
  near,
  far,
  zoom,
}
```

`ActiveCamera` is a tag component. These are plain schema-defined values, so they can be validated, edited in an inspector, and serialized through `@fnayr/ecs`.

## Runtime Boundary

`RenderRuntime` owns runtime-only Three.js state:

```ts
const runtime = new RenderRuntime(world);

runtime.scene;      // THREE.Scene
runtime.get(entity);
runtime.getActiveCamera();
runtime.setActiveCamera(entity);
runtime.set(entity, object);
runtime.delete(entity);
runtime.dispose();
```

When an entity is destroyed, `RenderRuntime` removes and disposes its tracked `THREE.Object3D`.

When a `MeshRenderer` is removed, the primitive render system deletes the matching object.

When a `ModelRenderer` is added, the render sync system creates a placeholder `THREE.Group`. When the referenced GLB is ready, the package asset handler can replace that placeholder with a cloned glTF scene.

When a mesh geometry changes, the old geometry is disposed before the new one is attached.

## Updating Data

Change ECS data; let systems update Three:

```ts
const transform = world.getMut(cube, "Transform3D");
if (transform) {
  transform.position = [2, 1, 0];
}

const mesh = world.getMut(cube, "MeshRenderer");
if (mesh) {
  mesh.geometry = {
    kind: "sphere",
    radius: 0.5,
    widthSegments: 32,
    heightSegments: 16,
  };
  if (mesh.material.kind === "standard") {
    mesh.material.color = [0.2, 0.5, 1, 1];
    mesh.material.baseColorTexture = {
      kind: "asset",
      type: "texture",
      uri: "textures/checker.png",
    };
  }
}
```

On the next frame:

- `createTransformSyncSystem` copies `Transform3D` into the `Object3D`.
- `createPrimitiveRenderSystem` rebuilds primitive geometry and updates material fields.
- `createCameraSyncSystem` creates and updates Three.js camera objects.
- `createLightSyncSystem` creates and updates Three.js light objects.
- `createBackgroundSyncSystem` applies scene background color, intensity, and blurriness.
- A host asset pipeline can resolve material texture refs and assign runtime `THREE.Texture` maps.

## Cameras And Surfaces

`PerspectiveCamera` and `OrthographicCamera` are authored as ECS data. `createCameraSyncSystem` projects them into runtime `THREE.Camera` objects and uses the `ActiveCamera` tag to choose the active camera:

```ts
const cameraSync = createCameraSyncSystem(runtime);

world.setComponent(cameraEntity, "PerspectiveCamera", {
  fov: 60,
  near: 0.1,
  far: 100,
  zoom: 1,
});
world.setComponent(cameraEntity, "ActiveCamera");
```

`RendererSettings` is resource-shaped schema data for backend and output choices:

```ts
RendererSettings {
  backend: "webgl" | "webgpu",
  antialias,
  alpha,
  depth,
  stencil,
  powerPreference,
  shadows,
  shadowMapType,
  outputColorSpace,
  toneMapping,
  toneMappingExposure,
  pixelRatio: { mode: "device" | "fixed" | "none", value },
  fallbackToWebGL,
}
```

Use `createRenderSurface` to build a configured surface:

```ts
const surface = await createRenderSurface(runtime, {
  canvas,
  settings: {
    backend: "webgpu",
    fallbackToWebGL: true,
    shadows: true,
    toneMapping: "aces",
  },
});

surface.resize(width, height);
surface.render();
```

`RenderSurface` remains renderer-agnostic. The factory creates a WebGL renderer now, can create and initialize a WebGPU renderer when available, and falls back to WebGL when `fallbackToWebGL` is true.

## Lights And Background

Use the light systems alongside the mesh/model systems:

```ts
const lightSync = createLightSyncSystem(runtime.scene, runtime, {
  helperLayer: 1,
});
const backgroundSync = createBackgroundSyncSystem(runtime.scene);

function frame(dt: number) {
  world.beginFrame();

  const commands = new CommandBuffer(world);
  renderSync(world, dt, commands);
  lightSync(world, dt, commands);
  backgroundSync(world, dt, commands);
  transformSync(world, dt, commands);
  commands.flush();

  world.endFrame();
}
```

Directional and point lights always get helpers. Spot lights get helpers when `showHelper` is true. The optional `helperLayer` lets an editor put those helper objects on a camera layer without the package knowing about editor-specific constants.

## GLB Assets

`ModelRenderer` deliberately stores only serializable asset data. The package includes a Three-specific `GltfAssetLoader` and `createModelHandler`, but the host app still owns the `@fnayr/assets` manager, cache lifetime, retries, and URI resolution.

Register the loader and handler with the generic asset pipeline:

```ts
import {
  AssetManager,
  AssetResolver,
  createAssetResolveSystem,
} from "@fnayr/assets";
import {
  GltfAssetLoader,
  createModelHandler,
} from "@fnayr/three-engine";

const assets = new AssetManager();
assets.registerLoader("glb", new GltfAssetLoader());

const resolver = new AssetResolver();
resolver.register(createModelHandler());

const assetResolve = createAssetResolveSystem(assets, runtime, slots, resolver);
```

Under the hood, the handler calls `instantiateGltfModel`. The helper clones the glTF scene, applies optional sub-object visibility, applies `Transform3D` if present, and stores the clone in `RenderRuntime`.

### GLB Material Overrides

`ModelRenderer.asset.options.materialOverrides` lets authored ECS data replace a GLB mesh material without mutating the source GLB asset:

```ts
world.setComponent(robot, "ModelRenderer", {
  asset: {
    kind: "asset",
    type: "glb",
    uri: "asset:models-robot",
    options: {
      materialOverrides: {
        "mesh/RobotBody": {
          kind: "standard",
          color: [0.2, 0.4, 0.9, 1],
          roughness: 0.35,
          metalness: 0.1,
          baseColorTexture: {
            kind: "asset",
            type: "texture",
            uri: "asset:textures-robot-body",
          },
        },
        "mesh/RobotTrim": {
          kind: "material",
          type: "material",
          uri: "asset:materials-painted-metal",
        },
      },
    },
  },
});
```

Override keys are GLB mesh subasset ids from the manifest, such as `mesh/RobotBody` or duplicate-safe ids like `mesh/Wheel-2`. The runtime also accepts legacy index-style ids for older manifests.

Inline standard overrides and material asset refs can both contain texture refs. Register `createModelMaterialOverrideDependencySystem`, `createModelMaterialOverrideHandler`, and `createModelMaterialOverrideTextureHandler` with the host asset pipeline so material refs and their texture dependencies preload through the normal cache before the model handler applies them.

For programmatic libraries or tests, `createModelHandler` also accepts `materialResolver` and `textureResolver` callbacks. The authored override data stays serializable either way.

## Texture Assets

`MeshRenderer.material` texture refs are also serializable ECS data. Use `TextureAssetLoader` to load the runtime `THREE.Texture`, and `createTextureHandler` to clone it onto the matching mesh material map when the asset is ready:

```ts
import { TextureAssetLoader, createTextureHandler } from "@fnayr/three-engine";

assets.registerLoader("texture", new TextureAssetLoader());
resolver.register(createTextureHandler());
```

The texture handler currently maps:

```txt
baseColorTexture -> material.map
normalTexture    -> material.normalMap
roughnessTexture -> material.roughnessMap
metalnessTexture -> material.metalnessMap
emissiveTexture  -> material.emissiveMap
```

The texture handler updates only runtime material state. The authored material color, roughness, metalness, and texture refs remain ordinary ECS data.

## Material Refs

`MeshRenderer.material` can also point at a serializable material asset:

```ts
world.setComponent(cube, "MeshRenderer", {
  geometry: { kind: "box", width: 1, height: 1, depth: 1 },
  material: {
    kind: "material",
    type: "material",
    uri: "materials/painted-metal",
    sub: "blue",
  },
  castShadow: false,
  receiveShadow: false,
});
```

Material refs use the same generic asset request system as model and texture refs. Register `MaterialAssetLoader` with `@fnayr/assets`, run the material dependency system after asset requests, then register the Three material handler so the loaded asset can update the runtime mesh material:

```ts
import {
  MaterialAssetLoader,
  createMaterialAssetDependencySystem,
  createMaterialHandler,
} from "@fnayr/three-engine";

assets.registerLoader("material", new MaterialAssetLoader());

const materialDependencies = createMaterialAssetDependencySystem(assets, slots);
resolver.register(createMaterialHandler());
```

`MaterialAssetLoader` reads JSON. The asset shape is deliberately small today:

```ts
{
  material: {
    kind: "standard",
    color: [0.2, 0.4, 0.9, 1],
    roughness: 0.35,
    metalness: 0.1,
    baseColorTexture: {
      kind: "asset",
      type: "texture",
      uri: "textures/painted-metal-base.png",
    },
  },
}
```

The package exports `MaterialAssetSchema`, `createDefaultMaterialAsset`, `materializeMaterialAsset`, and `stringifyMaterialAsset` so editors can create and validate the same JSON shape that the runtime loader consumes.

The dependency system projects texture refs from the loaded material asset into texture slots owned by that material asset. Those slots still resolve through `createTextureHandler`, so material assets and inline materials share the same runtime map application and cleanup path.

The handler applies that standard material to the `THREE.MeshStandardMaterial` projection. The authored ref stays ECS data, so changing `uri`, `sub`, or `options` goes back through the asset slot lifecycle and releases old material-owned texture dependencies.

`materialResolver` is still available on the render sync system for direct in-memory libraries or tests:

```ts
const renderSync = createPrimitiveRenderSystem(runtime, {
  materialResolver: (ref) => materialLibrary.get(ref.uri, ref.sub),
});
```

The asset-backed path is the default lifecycle path. Later slices can let that same authored ref resolve to richer material graphs and TSL-compiled runtime materials without changing the `MeshRenderer` shape.

## Hierarchy

The transform sync system can mirror an ECS hierarchy into the Three scene graph:

```ts
import { Hierarchy } from "@fnayr/ecs";

const hierarchy = new Hierarchy(world);
const transformSync = createTransformSyncSystem(runtime, { hierarchy });

hierarchy.setParent(childEntity, parentEntity);
```

The ECS hierarchy remains the authored truth. Three parenting is derived.

## Adapting Existing Components

The primitive renderer defaults to the canonical `MeshRenderer` component. During a migration, you can also point it at another component shape and normalize that data before Three.js objects are created:

```ts
const renderSync = createPrimitiveRenderSystem(runtime, {
  meshComponent: "LegacyMesh",
  transformComponent: "Transform3D",
  materialResolver: (ref) => materialLibrary.get(ref.uri, ref.sub),
  toMeshRenderer(value) {
    const legacyMesh = value as {
      geometry: unknown;
      color: [number, number, number, number];
    };

    return {
      geometry: legacyMesh.geometry,
      material: {
        kind: "standard",
        color: legacyMesh.color,
        roughness: 0.5,
        metalness: 0,
      },
    };
  },
});
```

Prefer authoring `MeshRenderer` directly once the migration has landed.

## What This Package Does Not Do Yet

This package does not yet own:

- asset manifests, URI resolution, retry policy, or editor import workflows
- TSL / NodeMaterial graph compilation
- material asset import, editor UX, and graph serialization beyond standard material assets
- physics bodies and colliders
- editor commands or undo/redo

Those should be built as later vertical slices using the same rule: authored ECS data first, runtime objects second.
