# @fnayr/three-engine

`@fnayr/three-engine` is the first Three.js runtime package for fnayr.

The important idea is simple:

```txt
ECS data is the source of truth.
Three.js objects are runtime projections.
```

You author serializable components like `Transform3D`, `MeshRenderer`, and `ModelRenderer`. The engine creates and updates `THREE.Object3D` instances from those components, then disposes them when the ECS data changes.

This package currently covers the first slices: primitive mesh rendering, model renderer data, standard material data with optional base-color texture refs, transform sync, hierarchy sync, glTF instantiation helpers, and cleanup. Asset manifests, TSL material graphs, physics, cameras, and lights come later.

## Install

Inside this monorepo, use it as a workspace package:

```ts
import {
  RenderRuntime,
  createRenderSyncSystem,
  createTransformSyncSystem,
  threeEngineRegistry,
} from "@fnayr/three-engine";
```

## First Scene

Create an ECS world with the built-in Three engine registry:

```ts
import * as THREE from "three";
import { CommandBuffer, createWorld } from "@fnayr/ecs";
import {
  RenderRuntime,
  createRenderSyncSystem,
  createTransformSyncSystem,
  threeEngineRegistry,
} from "@fnayr/three-engine";

const world = createWorld(threeEngineRegistry);

const renderer = new THREE.WebGLRenderer({ antialias: true });
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
camera.position.set(3, 3, 5);
camera.lookAt(0, 0, 0);

const runtime = new RenderRuntime(world);
const renderSync = createRenderSyncSystem(runtime);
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
```

Run the sync systems once per frame:

```ts
function frame(dt: number) {
  world.beginFrame();

  const commands = new CommandBuffer(world);
  renderSync(world, dt, commands);
  transformSync(world, dt, commands);
  commands.flush();

  world.endFrame();
  renderer.render(runtime.scene, camera);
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
  material: {
    kind: "standard",
    color: [r, g, b, a],
    roughness,
    metalness,
    baseColorTexture?: { kind: "asset", type: "texture", uri },
  },
  castShadow,
  receiveShadow,
}
```

`ModelRenderer` stores a GLB asset reference:

```ts
ModelRenderer {
  asset: { kind: "asset", type: "glb", uri, sub?, options? },
}
```

These are plain schema-defined values, so they can be validated, edited in an inspector, and serialized through `@fnayr/ecs`.

## Runtime Boundary

`RenderRuntime` owns runtime-only Three.js state:

```ts
const runtime = new RenderRuntime(world);

runtime.scene;      // THREE.Scene
runtime.get(entity);
runtime.set(entity, object);
runtime.delete(entity);
runtime.dispose();
```

When an entity is destroyed, `RenderRuntime` removes and disposes its tracked `THREE.Object3D`.

When a `MeshRenderer` is removed, the primitive render system deletes the matching object.

When a `ModelRenderer` is added, the render sync system creates a placeholder `THREE.Group`. When the referenced GLB is ready, a host asset pipeline can replace that placeholder with a cloned glTF scene by calling `instantiateGltfModel`.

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
  mesh.material.color = [0.2, 0.5, 1, 1];
  mesh.material.baseColorTexture = {
    kind: "asset",
    type: "texture",
    uri: "textures/checker.png",
  };
}
```

On the next frame:

- `createTransformSyncSystem` copies `Transform3D` into the `Object3D`.
- `createPrimitiveRenderSystem` rebuilds primitive geometry and updates material fields.
- A host asset pipeline can resolve `baseColorTexture` and assign the runtime `THREE.Texture`.

## GLB Assets

`ModelRenderer` deliberately stores only serializable asset data. The package does not fetch files by itself; the host app owns loading, caching, retries, and URI resolution.

When a GLB asset is ready, project it into the runtime:

```ts
import { instantiateGltfModel } from "@fnayr/three-engine";

instantiateGltfModel(gltfAsset, {
  entity,
  world,
  runtime,
  sub: slot.sub,
});
```

The helper clones the glTF scene, applies optional sub-object visibility, applies `Transform3D` if present, and stores the clone in `RenderRuntime`.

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

- GLB file loading, caching, or asset manifests
- TSL / NodeMaterial graph compilation
- full material asset graphs beyond `baseColorTexture`
- WebGPU renderer setup
- physics bodies and colliders
- cameras and lights
- editor commands or undo/redo

Those should be built as later vertical slices using the same rule: authored ECS data first, runtime objects second.
