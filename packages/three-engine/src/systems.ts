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
  MaterialGraphData,
  MeshAssetRefData,
  MeshGeometryData,
  MeshRendererData,
  PrimitiveGeometryData,
  StandardMaterialData,
  TextureAssetRefData,
  Transform3DData,
} from "./components";
import {
  applyMaterial,
  clearStandardMaterialTexture,
  createMaterial,
  createStandardMaterial,
  resolveMaterialGraphIfAvailable,
  standardMaterialTextureSlots,
  type StandardMaterialTextureMaterialKey,
  type MaterialResolver,
} from "./materials";
import type { RenderRuntime } from "./runtime";

export {
  applyMaterial,
  applyStandardMaterial,
  cloneStandardMaterialData,
  createMaterial,
  createStandardMaterial,
  defaultStandardMaterial,
  isMaterialAssetRefData,
  isStandardMaterialData,
  resolveMaterialGraph,
  resolveMaterialGraphIfAvailable,
} from "./materials";
export type { MaterialResolver } from "./materials";

export type MeshRendererLike = {
  geometry?: MeshGeometryData;
  material?: MaterialGraphData;
  castShadow?: boolean;
  receiveShadow?: boolean;
};

export type ModelRendererLike = {
  asset?: GlbAssetRefData;
  castShadow?: boolean;
  receiveShadow?: boolean;
};

export type PrimitiveRenderSystemOptions<R extends ComponentRegistry> = {
  meshComponent?: ComponentType<R>;
  transformComponent?: ComponentType<R>;
  toMeshRenderer?: (
    value: unknown,
    entity: number,
    world: World<R>
  ) => MeshRendererLike | undefined;
  materialResolver?: MaterialResolver;
};

export type ModelRenderSystemOptions<R extends ComponentRegistry> = {
  modelComponent?: ComponentType<R>;
  transformComponent?: ComponentType<R>;
  materialResolver?: MaterialResolver;
};

export type TransformSyncOptions = {
  shouldSkipTransform?: (entity: number) => boolean;
  hierarchy?: { getParent(entity: number): number | undefined };
};

export type GltfAsset = {
  gltf: { scene: THREE.Object3D };
};

export type TextureResolver =
  | ((ref: TextureAssetRefData) => THREE.Texture | undefined)
  | {
      resolveTexture(ref: TextureAssetRefData): THREE.Texture | undefined;
    }
  | {
      getTexture(ref: TextureAssetRefData): THREE.Texture | undefined;
    }
  | {
      get(uri: string, sub?: string): THREE.Texture | undefined;
    };

export type InstantiateGltfModelOptions<R extends ComponentRegistry> = {
  entity: number;
  world: World<R>;
  runtime: RenderRuntime<R>;
  sub?: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
  materialOverrides?: Record<string, MaterialGraphData>;
  materialResolver?: MaterialResolver;
  textureResolver?: TextureResolver;
  transformComponent?: ComponentType<R>;
};

const defaultGeometry: PrimitiveGeometryData = {
  kind: "box",
  width: 1,
  height: 1,
  depth: 1,
};

export function isMeshAssetGeometry(
  geometry: MeshGeometryData | PrimitiveGeometryData | undefined
): geometry is MeshAssetRefData {
  return geometry?.kind === "asset";
}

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

function createInitialMeshGeometry(
  geometry: MeshGeometryData | undefined
): THREE.BufferGeometry {
  return isMeshAssetGeometry(geometry)
    ? createPrimitiveGeometry(defaultGeometry)
    : createPrimitiveGeometry(geometry);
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

function parseSubAssetIndex(
  sub: string,
  kind: "node" | "mesh"
): number | undefined {
  const prefix = `${kind}/`;
  if (!sub.startsWith(prefix)) {
    return undefined;
  }
  const raw = sub.slice(prefix.length);
  if (!/^\d+$/.test(raw)) {
    return undefined;
  }
  return Number(raw);
}

function decodeSubAssetName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseSubAssetName(
  sub: string,
  kind: "node" | "mesh"
):
  | { exactName: string; duplicateName?: string; occurrence?: number }
  | undefined {
  const prefix = `${kind}/`;
  if (!sub.startsWith(prefix)) {
    return undefined;
  }

  const raw = sub.slice(prefix.length);
  if (/^\d+$/.test(raw)) {
    return undefined;
  }

  const decoded = decodeSubAssetName(raw);
  const duplicateMatch = /^(.*)-([2-9]\d*)$/.exec(decoded);
  if (duplicateMatch) {
    return {
      exactName: decoded,
      duplicateName: duplicateMatch[1],
      occurrence: Number(duplicateMatch[2]),
    };
  }
  return { exactName: decoded };
}

function collectCandidateNodes(
  clone: THREE.Object3D,
  kind: "node" | "mesh"
): THREE.Object3D[] {
  const nodes: THREE.Object3D[] = [];
  clone.traverse((node) => {
    if (kind === "node") {
      if (node !== clone) {
        nodes.push(node);
      }
      return;
    }

    if ((node as THREE.Mesh).isMesh) {
      nodes.push(node);
    }
  });
  return nodes;
}

function findSubAssetByName(
  clone: THREE.Object3D,
  kind: "node" | "mesh",
  sub: string
): THREE.Object3D | undefined {
  const parsed = parseSubAssetName(sub, kind);
  if (!parsed) {
    return undefined;
  }

  const candidates = collectCandidateNodes(clone, kind);
  const exactMatch = candidates.find((node) => node.name === parsed.exactName);
  if (exactMatch || parsed.occurrence === undefined || !parsed.duplicateName) {
    return exactMatch;
  }

  let seen = 0;
  for (const node of candidates) {
    if (node.name === parsed.duplicateName) {
      seen++;
      if (seen === parsed.occurrence) {
        return node;
      }
    }
  }
  return undefined;
}

function findModelSubNode(
  clone: THREE.Object3D,
  sub: string
): THREE.Object3D | undefined {
  const nodeIndex = parseSubAssetIndex(sub, "node");
  if (nodeIndex !== undefined) {
    return collectCandidateNodes(clone, "node")[nodeIndex];
  }

  const meshIndex = parseSubAssetIndex(sub, "mesh");
  if (meshIndex !== undefined) {
    return collectCandidateNodes(clone, "mesh")[meshIndex];
  }

  const nodeByStableName = findSubAssetByName(clone, "node", sub);
  if (nodeByStableName) {
    return nodeByStableName;
  }

  const meshByStableName = findSubAssetByName(clone, "mesh", sub);
  if (meshByStableName) {
    return meshByStableName;
  }

  return clone.getObjectByName(sub);
}

function findModelSubMesh(
  clone: THREE.Object3D,
  sub: string
): THREE.Mesh | undefined {
  const meshIndex = parseSubAssetIndex(sub, "mesh");
  if (meshIndex !== undefined) {
    const mesh = collectCandidateNodes(clone, "mesh")[meshIndex];
    return (mesh as THREE.Mesh | undefined)?.isMesh
      ? (mesh as THREE.Mesh)
      : undefined;
  }

  const meshByStableName = findSubAssetByName(clone, "mesh", sub);
  if ((meshByStableName as THREE.Mesh | undefined)?.isMesh) {
    return meshByStableName as THREE.Mesh;
  }

  const legacy = clone.getObjectByName(sub);
  return (legacy as THREE.Mesh | undefined)?.isMesh
    ? (legacy as THREE.Mesh)
    : undefined;
}

export function cloneGltfMeshGeometry(
  gltfAsset: GltfAsset,
  sub: string | undefined
): THREE.BufferGeometry | undefined {
  let mesh: THREE.Mesh | undefined;
  if (sub) {
    mesh = findModelSubMesh(gltfAsset.gltf.scene, sub);
  } else {
    mesh = collectCandidateNodes(gltfAsset.gltf.scene, "mesh").find(
      (node): node is THREE.Mesh => (node as THREE.Mesh).isMesh
    );
  }

  return mesh?.geometry?.clone();
}

const originalMaterialKey = "__fnayrOriginalMaterial";
const overrideMaterialKey = "__fnayrOverrideMaterial";

function callTextureResolver(
  resolver: TextureResolver | undefined,
  ref: TextureAssetRefData
): THREE.Texture | undefined {
  if (!resolver) {
    return undefined;
  }
  if (typeof resolver === "function") {
    return resolver(ref);
  }
  if ("resolveTexture" in resolver) {
    return resolver.resolveTexture(ref);
  }
  if ("getTexture" in resolver) {
    return resolver.getTexture(ref);
  }
  return resolver.get(ref.uri, ref.sub);
}

function getTextureSlotByDataKey(
  dataKey: string
):
  | {
      dataKey: string;
      materialKey: StandardMaterialTextureMaterialKey;
    }
  | undefined {
  return Object.values(standardMaterialTextureSlots).find(
    (slot) => slot.dataKey === dataKey
  );
}

function applyTextureToStandardMaterial(
  material: THREE.MeshStandardMaterial,
  dataKey: string,
  texture: THREE.Texture
): void {
  const slot = getTextureSlotByDataKey(dataKey);
  if (!slot) {
    return;
  }

  clearStandardMaterialTexture(material, slot.materialKey);
  material[slot.materialKey] = texture.clone();
  material.needsUpdate = true;
}

function applyResolvedMaterialTextures(
  material: THREE.MeshStandardMaterial,
  data: StandardMaterialData,
  textureResolver?: TextureResolver
): void {
  for (const { dataKey } of Object.values(standardMaterialTextureSlots)) {
    const textureRef = data[dataKey];
    if (!textureRef) {
      continue;
    }

    const texture = callTextureResolver(textureResolver, textureRef);
    if (texture) {
      applyTextureToStandardMaterial(material, dataKey, texture);
    }
  }
}

function disposeStandardMaterialTextures(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardMaterial)) {
    return;
  }

  for (const { materialKey } of Object.values(standardMaterialTextureSlots)) {
    clearStandardMaterialTexture(material, materialKey);
  }
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    material.forEach((entry) => {
      disposeStandardMaterialTextures(entry);
      entry.dispose();
    });
    return;
  }
  disposeStandardMaterialTextures(material);
  material.dispose();
}

function ensureOriginalMaterial(mesh: THREE.Mesh): void {
  if (!(originalMaterialKey in mesh.userData)) {
    mesh.userData[originalMaterialKey] = mesh.material;
  }
}

function restoreOriginalMaterial(mesh: THREE.Mesh): void {
  const override = mesh.userData[overrideMaterialKey] as
    | THREE.Material
    | THREE.Material[]
    | undefined;
  if (override) {
    disposeMaterial(override);
    delete mesh.userData[overrideMaterialKey];
  }

  if (originalMaterialKey in mesh.userData) {
    mesh.material = mesh.userData[originalMaterialKey] as
      | THREE.Material
      | THREE.Material[];
  }
}

export function applyGltfMaterialOverrides(
  clone: THREE.Object3D,
  materialOverrides: Record<string, MaterialGraphData> | undefined,
  materialResolver?: MaterialResolver,
  textureResolver?: TextureResolver
): void {
  clone.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) {
      restoreOriginalMaterial(node as THREE.Mesh);
    }
  });

  if (!materialOverrides) {
    return;
  }

  for (const [target, material] of Object.entries(materialOverrides)) {
    const mesh = findModelSubMesh(clone, target);
    if (!mesh) {
      console.warn(`Material override target "${target}" not found in glTF scene.`);
      continue;
    }

    const resolved = resolveMaterialGraphIfAvailable(material, materialResolver);
    if (!resolved) {
      continue;
    }

    ensureOriginalMaterial(mesh);
    const overrideMaterial = createStandardMaterial(resolved);
    applyResolvedMaterialTextures(
      overrideMaterial,
      resolved,
      textureResolver
    );
    mesh.material = overrideMaterial;
    mesh.userData[overrideMaterialKey] = overrideMaterial;
  }
}

export function applyGltfShadowSettings(
  clone: THREE.Object3D,
  options: { castShadow?: boolean; receiveShadow?: boolean } = {}
): void {
  const castShadow = options.castShadow ?? false;
  const receiveShadow = options.receiveShadow ?? false;
  clone.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) {
      return;
    }
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
  });
}

export function applyGltfMaterialOverrideTexture(
  clone: THREE.Object3D,
  target: string,
  dataKey: string,
  texture: THREE.Texture
): void {
  const mesh = findModelSubMesh(clone, target);
  const material = mesh?.material;
  if (!(material instanceof THREE.MeshStandardMaterial)) {
    return;
  }

  applyTextureToStandardMaterial(material, dataKey, texture);
}

export function clearGltfMaterialOverrideTexture(
  clone: THREE.Object3D,
  target: string,
  dataKey: string
): void {
  const mesh = findModelSubMesh(clone, target);
  const material = mesh?.material;
  const slot = getTextureSlotByDataKey(dataKey);
  if (!(material instanceof THREE.MeshStandardMaterial) || !slot) {
    return;
  }

  clearStandardMaterialTexture(material, slot.materialKey);
}

function applyModelSubSelection(
  clone: THREE.Object3D,
  sub: string | undefined,
  entity: number
): void {
  if (!sub) {
    return;
  }

  const subNode = findModelSubNode(clone, sub);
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
  applyGltfShadowSettings(clone, {
    castShadow: options.castShadow,
    receiveShadow: options.receiveShadow,
  });
  applyGltfMaterialOverrides(
    clone,
    options.materialOverrides,
    options.materialResolver,
    options.textureResolver
  );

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
  transformComponent: ComponentType<R>,
  materialResolver?: MaterialResolver
): void {
  const mesh = new THREE.Mesh(
    createInitialMeshGeometry(data.geometry),
    createMaterial(data.material, materialResolver)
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
  const materialResolver = options.materialResolver;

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
      createMeshObject(
        data,
        entity,
        world,
        runtime,
        transformComponent,
        materialResolver
      );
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
        createMeshObject(
          data,
          entity,
          world,
          runtime,
          transformComponent,
          materialResolver
        );
        continue;
      }

      if (!isMeshAssetGeometry(data.geometry)) {
        obj.geometry.dispose();
        obj.geometry = createPrimitiveGeometry(data.geometry);
      }
      obj.material = applyMaterial(obj.material, data.material, materialResolver);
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
