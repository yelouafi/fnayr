# Engine North Star

This document is the compass for the engine we want to build. It is intentionally not a detailed spec. The details can evolve as we build; the architectural direction should stay stable.

## The Bet

The engine is a schema-driven ECS engine with a Three.js runtime.

The authored world is plain data. Rendering, physics, animation, assets, editor handles, GPU resources, loaders, and engine caches are runtime projections of that data.

```txt
Serializable ECS scene
  -> Three.js / WebGPU render world
  -> physics world
  -> editor UI
  -> asset pipeline
```

The ECS scene is the source of truth. Three.js objects are not.

## Design Principles

- **Serializable first**: scenes, prefabs, materials, physics setup, and editor state should round-trip through JSON.
- **Editable by construction**: component schemas should be enough to generate useful editor controls, validation, defaults, and undoable changes.
- **Runtime objects are derived**: `THREE.Object3D`, materials, geometries, GPU resources, physics bodies, loaders, and caches live in resources and sidecar maps.
- **Assets are referenced, not embedded**: scenes reference assets and sub-assets by stable IDs.
- **Authoring and play mode are distinct**: the editor changes data directly; play mode lets systems and physics own parts of the data.
- **No hidden scene graph truth**: if something matters to save/load, inspect, diff, undo, or network sync, it belongs in ECS data.

## Package Shape

The core should grow into something like:

```txt
packages/ecs
packages/three-engine
  components/
  render/
  materials/
  assets/
  physics/
  animation/
  serialization/
apps/editor
apps/demo
```

`packages/ecs` remains renderer-agnostic. `packages/three-engine` builds a Three.js/WebGPU runtime on top of it.

The current Three.js binding in `apps/demo` was a spike. It can inform the shape of the real engine, but it should not become the foundation by inertia.

## Scene Data

The scene format is ECS JSON.

Typical components:

- `Name`
- `Transform3D`
- `Parent` / hierarchy
- `MeshRenderer`
- `ModelRenderer`
- `Camera`
- `Light`
- `Material`
- `RigidBody`
- `Collider`
- `AnimationPlayer`
- `ScriptRef`

The scene should not serialize Three.js objects, Rapier objects, GPU buffers, promises, loaders, object URLs, or JS shader functions.

## Rendering

Rendering is a projection from ECS data into a Three.js scene.

`Transform3D` drives `Object3D` transforms. Render components describe what should exist. Render systems create, update, and delete Three.js objects as needed.

Runtime render state lives outside component data:

```ts
type RenderRuntime = {
  renderer: unknown;
  scene: unknown;
  objectByEntity: Map<number, unknown>;
  geometryCache: unknown;
  materialCache: unknown;
};
```

The renderer should target Three's WebGPU renderer path, while staying honest about fallback/support as Three evolves.

## Materials

Materials are authored as engine data, not Three instances.

Simple materials can be stored as parameter objects:

```ts
Material {
  kind: "standard",
  baseColor,
  roughness,
  metallic,
  textures
}
```

Advanced materials should be stored as a stable node graph format owned by the engine, then compiled to Three TSL / NodeMaterial at runtime.

We should not serialize TSL JS closures. We serialize a graph spec. The runtime compiles it.

## GLBs

GLBs are asset containers, not the engine's scene format.

A GLB can provide meshes, materials, textures, skeletons, animations, cameras, lights, and node hierarchy. The engine scene references those sub-assets by stable IDs.

There are two intended workflows:

### Referenced Model

Use `ModelRenderer` when the editor should treat the GLB mostly as one placed object:

```ts
ModelRenderer {
  asset: "assets/models/robot.glb",
  rootNode?: "Armature",
  materialOverrides?: Record<string, MaterialRef>,
  nodeOverrides?: Record<string, NodeOverride>
}
```

Runtime loads the GLB, clones or instances it, applies overrides, and attaches it under the entity's transform.

### Unpacked Model

Use an import/unpack flow when the user wants to edit parts of the model:

```txt
Robot entity
  Arm entity
    MeshRenderer { mesh: "robot.glb#mesh/Arm:0", material: "mat/paint" }
  Head entity
    MeshRenderer { mesh: "robot.glb#mesh/Head:0", material: "mat/glass" }
```

The original GLB remains the asset. The ECS scene stores authored entity structure and references to GLB sub-assets.

## Assets

The asset pipeline should produce a manifest for every imported asset:

```ts
AssetManifest {
  id,
  uri,
  version,
  type,
  subAssets,
  bounds,
  thumbnails,
  derivedFiles
}
```

Derived files are cacheable outputs: optimized GLBs, compressed textures, generated thumbnails, bounds, collider meshes, and metadata. They are useful, but not the authoring truth.

## Physics

Physics is another projection of ECS data.

`RigidBody`, `Collider`, `Joint`, and `PhysicsMaterial` describe what should exist. A physics system creates runtime bodies/colliders and keeps them synchronized.

In editor mode, transforms are author-owned. In play mode, dynamic physics bodies can own transforms.

Render meshes should not automatically become colliders. The editor should support explicit choices:

- primitive colliders for most dynamic objects
- compound colliders for characters/props
- convex hulls when useful
- triangle meshes mostly for static environment

## Editor

The editor edits ECS data and asset/material graph data.

It should not directly edit Three.js objects as source of truth. Direct manipulation tools can temporarily move runtime objects for interaction, but committed changes must land back in ECS components.

Schema metadata should drive most inspectors. Specialized editors can exist for materials, animation, physics, and assets, but their output should still be serializable data.

Undo/redo should operate on scene data changes, not imperative runtime mutations.

## Open Questions

These are intentionally left open:

- exact component names and registry boundaries
- prefab format
- material graph schema
- animation blending model
- asset manifest format
- physics engine choice and fixed-step policy
- editor command/undo architecture

The important thing is the direction: authored data stays clean, serializable, inspectable, and editor-friendly; runtime systems build the fast mutable worlds needed by Three.js, WebGPU, TSL, and physics.
