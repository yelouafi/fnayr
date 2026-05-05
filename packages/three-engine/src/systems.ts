import * as THREE from "three";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import type {
  Commands,
  ComponentRegistry,
  ComponentType,
  System,
  World,
} from "@fnayr/ecs";
import type {
  GlbAssetRefData,
  MeshRendererData,
  PrimitiveGeometryData,
  StandardMaterialData,
  Transform3DData,
} from "./components";
import type { RenderRuntime } from "./runtime";

export type MeshRendererLike = {
  geometry?: PrimitiveGeometryData;
  material?: StandardMaterialData;
  castShadow?: boolean;
  receiveShadow?: boolean;
};

export type ModelRendererLike = {
  asset?: GlbAssetRefData;
};

export type PrimitiveRenderSystemOptions<R extends ComponentRegistry> = {
  meshComponent?: ComponentType<R>;
  transformComponent?: ComponentType<R>;
  toMeshRenderer?: (
    value: unknown,
    entity: number,
    world: World<R>
  ) => MeshRendererLike | undefined;
};

export type ModelRenderSystemOptions<R extends ComponentRegistry> = {
  modelComponent?: ComponentType<R>;
  transformComponent?: ComponentType<R>;
};

export type TransformSyncOptions = {
  shouldSkipTransform?: (entity: number) => boolean;
  hierarchy?: { getParent(entity: number): number | undefined };
};

export type GltfAsset = {
  gltf: { scene: THREE.Object3D };
};

export type InstantiateGltfModelOptions<R extends ComponentRegistry> = {
  entity: number;
  world: World<R>;
  runtime: RenderRuntime<R>;
  sub?: string;
  transformComponent?: ComponentType<R>;
};

const defaultGeometry: PrimitiveGeometryData = {
  kind: "box",
  width: 1,
  height: 1,
  depth: 1,
};

const defaultMaterial: StandardMaterialData = {
  kind: "standard",
  color: [0.8, 0.8, 0.8, 1],
  roughness: 0.5,
  metalness: 0,
};

export function createPrimitiveGeometry(
  geometry: PrimitiveGeometryData = defaultGeometry
): THREE.BufferGeometry {
  switch (geometry.kind) {
    case "box":
      return new THREE.BoxGeometry(
        geometry.width,
        geometry.height,
        geometry.depth
      );
    case "sphere":
      return new THREE.SphereGeometry(
        geometry.radius,
        geometry.widthSegments,
        geometry.heightSegments
      );
    case "plane":
      return new THREE.PlaneGeometry(geometry.width, geometry.height);
  }
}

export function createStandardMaterial(
  material: StandardMaterialData = defaultMaterial
): THREE.MeshStandardMaterial {
  const color = material.color;
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    opacity: color[3],
    transparent: color[3] < 1,
    roughness: material.roughness,
    metalness: material.metalness,
  });
}

export function applyStandardMaterial(
  target: THREE.Material | THREE.Material[],
  material: StandardMaterialData = defaultMaterial
): THREE.MeshStandardMaterial {
  if (Array.isArray(target)) {
    target.forEach((entry) => entry.dispose());
    return createStandardMaterial(material);
  }
  if (!(target instanceof THREE.MeshStandardMaterial)) {
    target.dispose();
    return createStandardMaterial(material);
  }
  const color = material.color;
  target.color.setRGB(color[0], color[1], color[2]);
  target.opacity = color[3];
  const nextTransparent = color[3] < 1;
  if (target.transparent !== nextTransparent) {
    target.transparent = nextTransparent;
    target.needsUpdate = true;
  }
  target.roughness = material.roughness;
  target.metalness = material.metalness;
  return target;
}

export function applyTransform(
  obj: THREE.Object3D,
  data: Transform3DData
): void {
  obj.position.set(data.position[0], data.position[1], data.position[2]);
  obj.quaternion.set(
    data.rotation[0],
    data.rotation[1],
    data.rotation[2],
    data.rotation[3]
  );
  obj.scale.set(data.scale[0], data.scale[1], data.scale[2]);
}

function applyModelSubSelection(
  clone: THREE.Object3D,
  sub: string | undefined,
  entity: number
): void {
  if (!sub) {
    return;
  }

  const subNode = clone.getObjectByName(sub);
  if (!subNode) {
    console.warn(
      `Sub-object "${sub}" not found in glTF scene for entity ${entity}; showing full clone.`
    );
    return;
  }

  clone.traverse((node) => {
    node.visible = false;
  });
  subNode.traverse((node) => {
    node.visible = true;
  });

  let parent = subNode.parent;
  while (parent) {
    parent.visible = true;
    parent = parent.parent;
  }
}

export function instantiateGltfModel<R extends ComponentRegistry>(
  gltfAsset: GltfAsset,
  options: InstantiateGltfModelOptions<R>
): THREE.Object3D {
  const transformComponent = (options.transformComponent ??
    "Transform3D") as ComponentType<R>;
  const clone = skeletonClone(gltfAsset.gltf.scene);
  applyModelSubSelection(clone, options.sub, options.entity);

  const transform = options.world.getComponent(
    options.entity,
    transformComponent
  ) as Transform3DData | undefined;
  if (transform) {
    applyTransform(clone, transform);
  }

  clone.userData.entityId = options.entity;
  options.runtime.set(options.entity, clone);
  options.runtime.scene.add(clone);
  return clone;
}

const identityMeshRenderer = (
  value: unknown
): MeshRendererLike | undefined => value as MeshRendererData | undefined;

function createMeshObject<R extends ComponentRegistry>(
  data: MeshRendererLike,
  entity: number,
  world: World<R>,
  runtime: RenderRuntime<R>,
  transformComponent: ComponentType<R>
): void {
  const mesh = new THREE.Mesh(
    createPrimitiveGeometry(data.geometry),
    createStandardMaterial(data.material)
  );
  mesh.userData.entityId = entity;
  mesh.castShadow = data.castShadow ?? false;
  mesh.receiveShadow = data.receiveShadow ?? false;

  const transform = world.getComponent(entity, transformComponent) as
    | Transform3DData
    | undefined;
  if (transform) {
    applyTransform(mesh, transform);
  }

  runtime.set(entity, mesh);
  runtime.scene.add(mesh);
}

export function createPrimitiveRenderSystem<R extends ComponentRegistry>(
  runtime: RenderRuntime<R>,
  options: PrimitiveRenderSystemOptions<R> = {}
): System<R> {
  const meshComponent = (options.meshComponent ??
    "MeshRenderer") as ComponentType<R>;
  const transformComponent = (options.transformComponent ??
    "Transform3D") as ComponentType<R>;
  const toMeshRenderer = options.toMeshRenderer ?? identityMeshRenderer;

  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    for (const entity of world.getRemoved(meshComponent)) {
      runtime.delete(entity);
    }

    for (const entity of world.getAdded(meshComponent)) {
      const value = world.getComponent(entity, meshComponent);
      const data = toMeshRenderer(value, entity, world);
      if (!data) {
        continue;
      }
      createMeshObject(data, entity, world, runtime, transformComponent);
    }

    for (const entity of world.getUpdated(meshComponent)) {
      const value = world.getComponent(entity, meshComponent);
      const data = toMeshRenderer(value, entity, world);
      if (!data) {
        runtime.delete(entity);
        continue;
      }

      const obj = runtime.get(entity);
      if (!(obj instanceof THREE.Mesh)) {
        createMeshObject(data, entity, world, runtime, transformComponent);
        continue;
      }

      obj.geometry.dispose();
      obj.geometry = createPrimitiveGeometry(data.geometry);
      obj.material = applyStandardMaterial(obj.material, data.material);
      obj.castShadow = data.castShadow ?? false;
      obj.receiveShadow = data.receiveShadow ?? false;
    }
  };
}

function createModelPlaceholder<R extends ComponentRegistry>(
  entity: number,
  world: World<R>,
  runtime: RenderRuntime<R>,
  transformComponent: ComponentType<R>
): void {
  const placeholder = new THREE.Group();
  placeholder.userData.entityId = entity;
  const transform = world.getComponent(entity, transformComponent) as
    | Transform3DData
    | undefined;
  if (transform) {
    applyTransform(placeholder, transform);
  }
  runtime.set(entity, placeholder);
  runtime.scene.add(placeholder);
}

export function createModelRenderSystem<R extends ComponentRegistry>(
  runtime: RenderRuntime<R>,
  options: ModelRenderSystemOptions<R> = {}
): System<R> {
  const modelComponent = (options.modelComponent ??
    "ModelRenderer") as ComponentType<R>;
  const transformComponent = (options.transformComponent ??
    "Transform3D") as ComponentType<R>;

  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    for (const entity of world.getRemoved(modelComponent)) {
      runtime.delete(entity);
    }

    for (const entity of world.getAdded(modelComponent)) {
      createModelPlaceholder(entity, world, runtime, transformComponent);
    }
  };
}

export function createRenderSyncSystem<R extends ComponentRegistry>(
  runtime: RenderRuntime<R>
): System<R> {
  const primitiveSync = createPrimitiveRenderSystem(runtime);
  const transformComponent = "Transform3D" as ComponentType<R>;
  const modelComponent = "ModelRenderer" as ComponentType<R>;

  return (world: World<R>, dt: number, commands: Commands<R>) => {
    for (const entity of world.getRemoved(modelComponent)) {
      runtime.delete(entity);
    }

    primitiveSync(world, dt, commands);

    for (const entity of world.getAdded(modelComponent)) {
      createModelPlaceholder(entity, world, runtime, transformComponent);
    }
  };
}

export function createTransformSyncSystem<R extends ComponentRegistry>(
  runtime: RenderRuntime<R>,
  options: TransformSyncOptions = {}
): System<R> {
  const transformComponent = "Transform3D" as ComponentType<R>;
  const shouldSkipTransform = options.shouldSkipTransform;
  const hierarchy = options.hierarchy;

  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    for (const entity of world.getAdded(transformComponent)) {
      if (shouldSkipTransform?.(entity)) {
        continue;
      }
      const obj = runtime.get(entity);
      if (!obj) {
        continue;
      }
      const transform = world.getComponent(entity, transformComponent) as
        | Transform3DData
        | undefined;
      if (transform) {
        applyTransform(obj, transform);
      }
    }

    for (const entity of world.getUpdated(transformComponent)) {
      if (shouldSkipTransform?.(entity)) {
        continue;
      }
      const obj = runtime.get(entity);
      if (!obj) {
        continue;
      }
      const transform = world.getComponent(entity, transformComponent) as
        | Transform3DData
        | undefined;
      if (transform) {
        applyTransform(obj, transform);
      }
    }

    if (hierarchy) {
      runtime.forEach((entity, obj) => {
        const parent = hierarchy.getParent(entity);
        if (parent !== undefined) {
          const parentObj = runtime.get(parent);
          if (parentObj && obj.parent !== parentObj) {
            parentObj.add(obj);
          }
          return;
        }
        if (obj.parent !== runtime.scene) {
          runtime.scene.add(obj);
        }
      });
    }
  };
}
