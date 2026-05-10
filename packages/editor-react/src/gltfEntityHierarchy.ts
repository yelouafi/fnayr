import type { AssetManifestEntry } from "@fnayr/assets";
import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";
import type { EditorCommand } from "@fnayr/editor-core";
import type {
  AssetManifestStore,
  GltfManifestIndex,
  GltfSubAsset,
} from "@fnayr/editor-assets";
import type { MaterialGraphData, MeshRendererData } from "@fnayr/three-engine";
import type {
  EntityTemplateTransform,
  ModelAssetTemplateInput,
} from "./entityTemplates";

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

type Transform3DInput = {
  position: Vec3;
  rotation: Quat;
  scale: Vec3;
};

export type GltfEntityHierarchyNode = {
  name: string;
  transform: Transform3DInput;
  mesh?: {
    uri: string;
    sub: string;
  };
  children: GltfEntityHierarchyNode[];
};

export type GltfEntityHierarchyCommandContext = {
  assetManifestStore: AssetManifestStore;
  material: MaterialGraphData;
  transform?: EntityTemplateTransform;
};

export type GltfEntityHierarchyCommandOptions = {
  parent?: number;
  label?: string;
};

export type GltfEntityHierarchyCommand = EditorCommand & {
  getEntity: () => number | null;
};

function cloneValue<T>(value: T): T {
  return typeof structuredClone === "function"
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function componentType<R extends ComponentRegistry>(
  type: string
): ComponentType<R> {
  return type as ComponentType<R>;
}

function setKnownComponent<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
  type: string,
  data: unknown
): void {
  world.setComponent(entity, componentType<R>(type), cloneValue(data) as never);
}

function vec3(value: Vec3 | undefined, fallback: Vec3): Vec3 {
  return value ? [...value] : [...fallback];
}

function quat(value: Quat | undefined, fallback: Quat): Quat {
  return value ? [...value] : [...fallback];
}

function transformFromTemplate(
  transform: EntityTemplateTransform = {}
): Transform3DInput {
  return {
    position: vec3(transform.position, [0, 0, 0]),
    rotation: quat(transform.rotation, [0, 0, 0, 1]),
    scale: vec3(transform.scale, [1, 1, 1]),
  };
}

function transformFromNode(node: GltfSubAsset): Transform3DInput {
  return {
    position: vec3(node.translation, [0, 0, 0]),
    rotation: quat(node.rotation, [0, 0, 0, 1]),
    scale: vec3(node.scale, [1, 1, 1]),
  };
}

function isGltfManifestIndex(value: unknown): value is GltfManifestIndex {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Array.isArray((value as { subAssets?: unknown }).subAssets)
  );
}

function modelEntryForInput(
  assetManifestStore: AssetManifestStore,
  input: ModelAssetTemplateInput
): AssetManifestEntry | undefined {
  if (input.uri.startsWith("asset:")) {
    const entry = assetManifestStore.getEntry(input.uri.slice("asset:".length));
    if (entry) {
      return entry;
    }
  }

  const resolvedUri = assetManifestStore.resolveCatalogUri(input.uri);
  return (
    assetManifestStore.getEntryByUri(resolvedUri) ??
    assetManifestStore.getEntryByUri(input.uri)
  );
}

function subAssetsByKind(
  gltf: GltfManifestIndex,
  kind: GltfSubAsset["kind"]
): GltfSubAsset[] {
  return gltf.subAssets.filter((asset) => asset.kind === kind);
}

function topLevelNodeIndices(nodes: GltfSubAsset[]): number[] {
  const childIndices = new Set<number>();
  for (const node of nodes) {
    for (const child of node.children ?? []) {
      childIndices.add(child);
    }
  }

  const roots = nodes
    .map((node) => node.index)
    .filter((index) => !childIndices.has(index));
  return roots.length > 0 ? roots : nodes.map((node) => node.index);
}

function meshUriForSubAsset(
  assetManifestStore: AssetManifestStore,
  sourceUri: string,
  mesh: GltfSubAsset
): string {
  const logicalMeshUri = `${sourceUri}#${mesh.id}`;
  const entry = assetManifestStore.getEntryByUri(logicalMeshUri);
  return entry ? assetManifestStore.stableUriForEntry(entry) : logicalMeshUri;
}

function meshRefForSubAsset(
  assetManifestStore: AssetManifestStore,
  sourceUri: string,
  mesh: GltfSubAsset
): NonNullable<GltfEntityHierarchyNode["mesh"]> {
  return {
    uri: meshUriForSubAsset(assetManifestStore, sourceUri, mesh),
    sub: mesh.id,
  };
}

function rootNodeIndicesForSelection(
  gltf: GltfManifestIndex,
  nodes: GltfSubAsset[],
  sub: string | undefined
): number[] | null {
  if (sub) {
    const selected = gltf.subAssets.find((asset) => asset.id === sub);
    if (!selected) {
      return null;
    }
    if (selected.kind === "node") {
      return [selected.index];
    }
    if (selected.kind === "scene") {
      return selected.nodes ?? [];
    }
    return null;
  }

  const scenes = subAssetsByKind(gltf, "scene");
  const defaultScene = scenes.find((scene) => scene.index === gltf.defaultScene);
  const scene = defaultScene ?? scenes[0];
  return scene?.nodes ?? topLevelNodeIndices(nodes);
}

export function buildGltfEntityHierarchy(
  input: ModelAssetTemplateInput,
  context: GltfEntityHierarchyCommandContext
): GltfEntityHierarchyNode | null {
  const entry = modelEntryForInput(context.assetManifestStore, input);
  const gltf = entry && isGltfManifestIndex(entry.meta.gltf)
    ? entry.meta.gltf
    : null;
  if (!entry || !gltf) {
    return null;
  }

  const nodes = subAssetsByKind(gltf, "node");
  const meshes = subAssetsByKind(gltf, "mesh");
  const nodeByIndex = new Map(nodes.map((node) => [node.index, node]));
  const meshByIndex = new Map(meshes.map((mesh) => [mesh.index, mesh]));
  const rootName = input.name?.trim() || entry.label || "Model";

  const selectedMesh = input.sub
    ? gltf.subAssets.find(
        (asset) => asset.kind === "mesh" && asset.id === input.sub
      )
    : undefined;
  if (selectedMesh) {
    const mesh = meshRefForSubAsset(
      context.assetManifestStore,
      entry.uri,
      selectedMesh
    );
    return {
      name: rootName,
      transform: transformFromTemplate(context.transform),
      mesh,
      children: [],
    };
  }

  const visitNode = (
    nodeIndex: number,
    ancestors: ReadonlySet<number>
  ): GltfEntityHierarchyNode | null => {
    const node = nodeByIndex.get(nodeIndex);
    if (!node || ancestors.has(nodeIndex)) {
      return null;
    }

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(nodeIndex);
    const mesh = node.mesh === undefined ? undefined : meshByIndex.get(node.mesh);
    const meshRef = mesh
      ? meshRefForSubAsset(context.assetManifestStore, entry.uri, mesh)
      : undefined;
    return {
      name: node.label,
      transform: transformFromNode(node),
      ...(meshRef ? { mesh: meshRef } : {}),
      children: (node.children ?? [])
        .map((child) => visitNode(child, nextAncestors))
        .filter((child): child is GltfEntityHierarchyNode => child !== null),
    };
  };

  const rootNodeIndices = rootNodeIndicesForSelection(gltf, nodes, input.sub);
  if (rootNodeIndices === null) {
    return null;
  }

  const children = rootNodeIndices
    .map((nodeIndex) => visitNode(nodeIndex, new Set()))
    .filter((node): node is GltfEntityHierarchyNode => node !== null);

  if (children.length === 0 && meshes.length === 0) {
    return null;
  }

  return {
    name: rootName,
    transform: transformFromTemplate(context.transform),
    children:
      children.length > 0
        ? children
        : meshes.map((mesh) => ({
            name: mesh.label,
            transform: transformFromTemplate(),
            mesh: meshRefForSubAsset(context.assetManifestStore, entry.uri, mesh),
            children: [],
          })),
  };
}

function meshRendererFromNode(
  node: GltfEntityHierarchyNode,
  material: MaterialGraphData
): MeshRendererData | null {
  if (!node.mesh) {
    return null;
  }

  return {
    geometry: {
      kind: "asset",
      type: "mesh",
      uri: node.mesh.uri,
      sub: node.mesh.sub,
      options: {},
    },
    material: cloneValue(material),
    castShadow: false,
    receiveShadow: false,
  };
}

export function createGltfEntityHierarchyCommand<
  R extends ComponentRegistry,
>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  input: ModelAssetTemplateInput,
  context: GltfEntityHierarchyCommandContext,
  options: GltfEntityHierarchyCommandOptions = {}
): GltfEntityHierarchyCommand | null {
  const spec = buildGltfEntityHierarchy(input, context);
  if (!spec) {
    return null;
  }

  let rootEntity: number | null = null;
  const label = options.label ?? `Create ${input.name ?? "Model"}`;

  const createNode = (
    node: GltfEntityHierarchyNode,
    parent: number | undefined
  ): number => {
    const entity = world.createEntity();
    setKnownComponent(world, entity, "Meta", { name: node.name });
    setKnownComponent(world, entity, "Transform3D", node.transform);
    const meshRenderer = meshRendererFromNode(node, context.material);
    if (meshRenderer) {
      setKnownComponent(world, entity, "MeshRenderer", meshRenderer);
    }
    if (parent !== undefined) {
      hierarchy.moveToParentEnd(entity, parent);
    }
    for (const child of node.children) {
      createNode(child, entity);
    }
    return entity;
  };

  return {
    label,
    getEntity: () => rootEntity,
    execute: () => {
      if (rootEntity !== null && world.isAlive(rootEntity)) {
        return;
      }
      if (options.parent !== undefined && !world.isAlive(options.parent)) {
        return;
      }
      rootEntity = createNode(spec, options.parent);
    },
    undo: () => {
      if (rootEntity !== null && world.isAlive(rootEntity)) {
        world.destroyEntity(rootEntity);
      }
    },
  };
}
