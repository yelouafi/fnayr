import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";
import {
  createSetComponentCommand,
  isEditorEditable,
  type EditorCommand,
} from "@fnayr/editor-core";
import {
  cleanupEditorGeneratedMaterialAsset,
  createMaterialAssetFile,
  draggedAssetPayloadType,
  draggedAssetPayloadUri,
  droppedAssetEntityName,
  editorGeneratedMaterialMeta,
  getEditorMaterialGraph,
  isTypeCompatible,
  type AssetManifestStore,
  type DraggedAssetPayload,
  type EditorGeneratedMaterialAssetSnapshot,
  type ProjectFolder,
  restoreEditorGeneratedMaterialAsset,
  type ThumbnailInvalidator,
} from "@fnayr/editor-assets";
import type {
  MaterialAssetRefData,
  MaterialGraphData,
  MeshRendererData,
  ModelRendererData,
  StandardMaterialData,
  TextureAssetRefData,
} from "@fnayr/three-engine";
import {
  createEntityTemplateCommand,
  createModelAssetEntityTemplate,
  modelAssetTemplateInputFromDraggedAsset,
  type EntityTemplateContext,
  type EntityTemplateTransform,
  type ModelAssetTemplateInput,
} from "./entityTemplates";
import { createGltfEntityHierarchyCommand } from "./gltfEntityHierarchy";

export type AssetDropTarget =
  | {
      kind: "root";
      transform?: EntityTemplateTransform;
    }
  | {
      kind: "entity";
      entity: number;
      fallbackParent?: number;
      transform?: EntityTemplateTransform;
    };

export type CreateModelEntityDropOperation = {
  kind: "create-model-entity";
  model: ModelAssetTemplateInput;
  parent?: number;
  transform?: EntityTemplateTransform;
};

export type AssignModelAssetDropOperation = {
  kind: "assign-model-asset";
  entity: number;
  model: ModelAssetTemplateInput;
};

export type AssignMaterialDropOperation = {
  kind: "assign-material";
  entity: number;
  material: MaterialAssetRefData;
};

export type AssignTextureMaterialDropOperation = {
  kind: "assign-texture-material";
  entity: number;
  texture: TextureAssetRefData;
  name: string;
};

export type AssetDropOperation =
  | CreateModelEntityDropOperation
  | AssignModelAssetDropOperation
  | AssignMaterialDropOperation
  | AssignTextureMaterialDropOperation;

export type AssetDropCommand = EditorCommand & {
  getEntity: () => number | null;
};

export type AssetDropPreview = {
  kind: AssetDropOperation["kind"];
  effect: "assign" | "create";
  label: string;
};

export type PreparedTextureDropMaterial = {
  material: MaterialGraphData;
  generatedMaterialSnapshot: EditorGeneratedMaterialAssetSnapshot | null;
};

export type AssetDropCommandContext<R extends ComponentRegistry> =
  EntityTemplateContext<R> & {
    assetManifestStore?: AssetManifestStore;
    textureMaterial?: MaterialGraphData;
  };

export type ExecuteAssetDropOperationContext<
  R extends ComponentRegistry,
> = {
  projectFolder: ProjectFolder;
  assetManifestStore: AssetManifestStore;
  thumbnailCache?: ThumbnailInvalidator;
  registry?: R;
  material?: MaterialGraphData;
  executeCommand: (command: EditorCommand) => boolean;
  selectEntity?: (entity: number) => void;
};

const modelRendererType = "ModelRenderer";
const meshRendererType = "MeshRenderer";

function componentType<R extends ComponentRegistry>(
  type: string
): ComponentType<R> {
  return type as ComponentType<R>;
}

function hasComponent<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
  type: string
): boolean {
  return world.hasComponent(entity, componentType<R>(type));
}

function getComponent<R extends ComponentRegistry, T>(
  world: EcsWorld<R>,
  entity: number,
  type: string
): T | undefined {
  return world.getComponent(entity, componentType<R>(type)) as T | undefined;
}

function createSetKnownComponentCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
  type: string,
  data: unknown,
  label: string
): EditorCommand | null {
  return createSetComponentCommand(
    world,
    entity,
    componentType<R>(type),
    data as never,
    label
  );
}

function draggedAssetType(payload: DraggedAssetPayload): string | null {
  return draggedAssetPayloadType(payload);
}

function draggedAssetUri(payload: DraggedAssetPayload): string | null {
  const uri = draggedAssetPayloadUri(payload);
  return uri || null;
}

function materialAssetFromDraggedAsset(
  payload: DraggedAssetPayload
): MaterialAssetRefData | null {
  if (draggedAssetType(payload) !== "material") {
    return null;
  }
  const uri = draggedAssetUri(payload);
  if (!uri) {
    return null;
  }
  return {
    kind: "material",
    type: "material",
    uri,
  };
}

function textureAssetFromDraggedAsset(
  payload: DraggedAssetPayload
): TextureAssetRefData | null {
  if (draggedAssetType(payload) !== "texture") {
    return null;
  }
  const uri = draggedAssetUri(payload);
  if (!uri) {
    return null;
  }
  return {
    kind: "asset",
    type: "texture",
    uri,
    sub: payload.sub ?? "",
    options: {},
  };
}

function modelAssetRefFromInput(
  input: ModelAssetTemplateInput
): ModelRendererData["asset"] {
  return {
    kind: "asset",
    type: "glb",
    uri: input.uri,
    sub: input.sub ?? "",
    options: {},
  };
}

export function previewAssetDropOperation(
  operation: Pick<CreateModelEntityDropOperation, "kind" | "parent"> |
    AssignModelAssetDropOperation |
    AssignMaterialDropOperation |
    AssignTextureMaterialDropOperation
): AssetDropPreview {
  switch (operation.kind) {
    case "assign-model-asset":
      return {
        kind: operation.kind,
        effect: "assign",
        label: "Assign model",
      };
    case "assign-material":
      return {
        kind: operation.kind,
        effect: "assign",
        label: "Assign material",
      };
    case "assign-texture-material":
      return {
        kind: operation.kind,
        effect: "assign",
        label: "Assign texture",
      };
    case "create-model-entity":
      return {
        kind: operation.kind,
        effect: "create",
        label:
          operation.parent === undefined
            ? "Create model"
            : "Create child model",
      };
  }
}

export function createStandardMaterialForTextureDrop(
  texture: TextureAssetRefData
): StandardMaterialData {
  return {
    kind: "standard",
    color: [1, 1, 1, 1],
    roughness: 0.5,
    metalness: 0,
    baseColorTexture: {
      kind: "asset",
      type: "texture",
      uri: texture.uri,
      sub: texture.sub ?? "",
      options: { ...(texture.options ?? {}) },
    },
  };
}

export async function createTextureDropMaterialGraph({
  projectFolder,
  assetManifestStore,
  texture,
  name,
}: {
  projectFolder: ProjectFolder;
  assetManifestStore: AssetManifestStore;
  texture: TextureAssetRefData;
  name: string;
}): Promise<PreparedTextureDropMaterial> {
  const inlineMaterial = createStandardMaterialForTextureDrop(texture);
  if (!projectFolder.isOpen) {
    return {
      material: inlineMaterial,
      generatedMaterialSnapshot: null,
    };
  }

  try {
    const result = await createMaterialAssetFile(
      projectFolder,
      assetManifestStore,
      {
        name: `${name || "Texture"} Material`,
        material: inlineMaterial,
        meta: editorGeneratedMaterialMeta("texture-drop", {
          cleanupOnUnused: true,
        }),
      }
    );
    const entry = assetManifestStore.getEntryByUri(result.path);
    return {
      material: {
        kind: "material",
        type: "material",
        uri: result.stableUri,
      },
      generatedMaterialSnapshot: entry
        ? {
            path: result.path,
            stableUri: result.stableUri,
            text: result.text,
            entry,
          }
        : null,
    };
  } catch (error) {
    console.warn("Failed to create texture material asset:", error);
    return {
      material: inlineMaterial,
      generatedMaterialSnapshot: null,
    };
  }
}

export function resolveAssetDropOperation<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  payload: DraggedAssetPayload,
  target: AssetDropTarget
): AssetDropOperation | null {
  const model = modelAssetTemplateInputFromDraggedAsset(payload);
  if (target.kind === "entity" && world.isAlive(target.entity)) {
    if (model && hasComponent(world, target.entity, modelRendererType)) {
      return {
        kind: "assign-model-asset",
        entity: target.entity,
        model,
      };
    }

    const material = materialAssetFromDraggedAsset(payload);
    if (material && hasComponent(world, target.entity, meshRendererType)) {
      return {
        kind: "assign-material",
        entity: target.entity,
        material,
      };
    }

    const texture = textureAssetFromDraggedAsset(payload);
    if (texture && hasComponent(world, target.entity, meshRendererType)) {
      return {
        kind: "assign-texture-material",
        entity: target.entity,
        texture,
        name: droppedAssetEntityName(payload, "Texture"),
      };
    }

    if (model) {
      return {
        kind: "create-model-entity",
        model,
        parent: target.fallbackParent,
        transform: target.transform,
      };
    }

    return null;
  }

  if (!model) {
    return null;
  }

  return {
    kind: "create-model-entity",
    model,
    transform: target.transform,
  };
}

export function canExecuteAssetDropOperation<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  operation: AssetDropOperation
): boolean {
  switch (operation.kind) {
    case "assign-model-asset":
    case "assign-material":
    case "assign-texture-material":
      return isEditorEditable(world, operation.entity);
    case "create-model-entity":
      return (
        operation.parent === undefined ||
        isEditorEditable(world, operation.parent)
      );
  }
}

export async function executeAssetDropOperation<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  operation: AssetDropOperation | null,
  context: ExecuteAssetDropOperationContext<R>
): Promise<boolean> {
  if (!operation || !canExecuteAssetDropOperation(world, operation)) {
    return false;
  }

  let textureMaterial: MaterialGraphData | undefined;
  let generatedMaterialSnapshot: EditorGeneratedMaterialAssetSnapshot | null =
    null;
  if (operation.kind === "assign-texture-material") {
    const prepared = await createTextureDropMaterialGraph({
      projectFolder: context.projectFolder,
      assetManifestStore: context.assetManifestStore,
      texture: operation.texture,
      name: operation.name,
    });
    textureMaterial = prepared.material;
    generatedMaterialSnapshot = prepared.generatedMaterialSnapshot;
  }

  const command = createAssetDropCommand(world, hierarchy, operation, {
    material:
      context.material ??
      getEditorMaterialGraph(
        context.assetManifestStore,
        "default",
        context.projectFolder.isOpen
      ),
    registry: context.registry ?? world.registry,
    assetManifestStore: context.assetManifestStore,
    textureMaterial,
  });
  if (!command) {
    if (generatedMaterialSnapshot) {
      void cleanupEditorGeneratedMaterialAsset({
        world,
        projectFolder: context.projectFolder,
        assetManifestStore: context.assetManifestStore,
        thumbnailCache: context.thumbnailCache,
        snapshot: generatedMaterialSnapshot,
      });
    }
    return false;
  }

  let hasExecuted = false;
  return context.executeCommand({
    label: command.label,
    execute: () => {
      if (hasExecuted && generatedMaterialSnapshot) {
        void restoreEditorGeneratedMaterialAsset({
          projectFolder: context.projectFolder,
          assetManifestStore: context.assetManifestStore,
          snapshot: generatedMaterialSnapshot,
        });
      }
      hasExecuted = true;
      command.execute();
      const entity = command.getEntity();
      if (entity !== null) {
        context.selectEntity?.(entity);
      }
    },
    undo: () => {
      command.undo();
      if (generatedMaterialSnapshot) {
        void cleanupEditorGeneratedMaterialAsset({
          world,
          projectFolder: context.projectFolder,
          assetManifestStore: context.assetManifestStore,
          thumbnailCache: context.thumbnailCache,
          snapshot: generatedMaterialSnapshot,
        });
      }
    },
  });
}

export function resolveAssetDropPreview<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  payload: Pick<DraggedAssetPayload, "path" | "uri" | "type">,
  target: AssetDropTarget
): AssetDropPreview | null {
  const type = draggedAssetType(payload);
  const canBeModel = isTypeCompatible("glb", type);

  if (target.kind === "entity" && world.isAlive(target.entity)) {
    if (!isEditorEditable(world, target.entity)) {
      return null;
    }

    if (canBeModel && hasComponent(world, target.entity, modelRendererType)) {
      return previewAssetDropOperation({
        kind: "assign-model-asset",
        entity: target.entity,
        model: { uri: "" },
      });
    }

    if (type === "material" && hasComponent(world, target.entity, meshRendererType)) {
      return previewAssetDropOperation({
        kind: "assign-material",
        entity: target.entity,
        material: { kind: "material", type: "material", uri: "" },
      });
    }

    if (type === "texture" && hasComponent(world, target.entity, meshRendererType)) {
      return previewAssetDropOperation({
        kind: "assign-texture-material",
        entity: target.entity,
        texture: { kind: "asset", type: "texture", uri: "" },
        name: "",
      });
    }

    if (canBeModel) {
      return previewAssetDropOperation({
        kind: "create-model-entity",
        parent: target.fallbackParent,
      });
    }

    return null;
  }

  if (!canBeModel) {
    return null;
  }

  return previewAssetDropOperation({
    kind: "create-model-entity",
    parent: undefined,
  });
}

export function createAssetDropCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  operation: AssetDropOperation,
  context: AssetDropCommandContext<R>
): AssetDropCommand | null {
  if (operation.kind === "create-model-entity") {
    if (
      operation.parent !== undefined &&
      !isEditorEditable(world, operation.parent)
    ) {
      return null;
    }

    if (context.assetManifestStore) {
      const hierarchyCommand = createGltfEntityHierarchyCommand(
        world,
        hierarchy,
        operation.model,
        {
          assetManifestStore: context.assetManifestStore,
          material: context.material,
          transform: operation.transform,
        },
        {
          parent: operation.parent,
          label: `Drop ${operation.model.name ?? "Model"}`,
        }
      );
      if (hierarchyCommand) {
        return hierarchyCommand;
      }
    }

    const command = createEntityTemplateCommand(
      world,
      hierarchy,
      createModelAssetEntityTemplate(operation.model),
      {
        ...context,
        transform: operation.transform,
      },
      {
        parent: operation.parent,
        label: `Drop ${operation.model.name ?? "Model"}`,
      }
    );
    return command;
  }

  if (operation.kind === "assign-model-asset") {
    if (!isEditorEditable(world, operation.entity)) {
      return null;
    }

    const current = getComponent<R, ModelRendererData>(
      world,
      operation.entity,
      modelRendererType
    );
    if (!current) {
      return null;
    }
    const command = createSetKnownComponentCommand(
      world,
      operation.entity,
      modelRendererType,
      {
        ...current,
        asset: modelAssetRefFromInput(operation.model),
      } satisfies ModelRendererData,
      "Assign Model Asset"
    );
    return command
      ? {
          ...command,
          getEntity: () => operation.entity,
        }
      : null;
  }

  if (operation.kind === "assign-material") {
    if (!isEditorEditable(world, operation.entity)) {
      return null;
    }

    const current = getComponent<R, MeshRendererData>(
      world,
      operation.entity,
      meshRendererType
    );
    if (!current) {
      return null;
    }
    const command = createSetKnownComponentCommand(
      world,
      operation.entity,
      meshRendererType,
      {
        ...current,
        material: operation.material,
      } satisfies MeshRendererData,
      "Assign Material"
    );
    return command
      ? {
          ...command,
          getEntity: () => operation.entity,
        }
      : null;
  }

  const current = getComponent<R, MeshRendererData>(
    world,
    operation.entity,
    meshRendererType
  );
  if (!current || !isEditorEditable(world, operation.entity)) {
    return null;
  }
  const command = createSetKnownComponentCommand(
    world,
    operation.entity,
    meshRendererType,
    {
      ...current,
      material:
        context.textureMaterial ??
        createStandardMaterialForTextureDrop(operation.texture),
    } satisfies MeshRendererData,
    "Assign Texture Material"
  );
  return command
    ? {
        ...command,
        getEntity: () => operation.entity,
      }
    : null;
}
