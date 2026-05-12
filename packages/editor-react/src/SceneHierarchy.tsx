import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  type CSSProperties,
  type RefObject,
  type ReactNode,
} from "react";
import {
  Plus,
  Trash2,
  Box,
  Camera,
  Layers,
  Package,
  Copy,
  Unlink,
  Sun,
  Lightbulb,
  Lamp,
  Flashlight,
  Image,
  Lock,
  Unlock,
  Eye,
  EyeOff,
} from "lucide-react";
import type { EcsWorld, Hierarchy } from "@fnayr/ecs";
import type { MaterialGraphData } from "@fnayr/three-engine";
import {
  useAssetManifestStore,
  useEditorCommandStack,
  useEditorCreationTransform,
  useEditorDragIntent,
  useEditorHierarchy,
  useEditorStore,
  useEditorWorld,
  useEntities,
  useHoveredEntity,
  useProjectFolder,
  useSelectedEntities,
  useSelectedEntity,
  useThumbnailCache,
} from "./EditorReactContext";
import {
  createCompositeCommand,
  createDestroyEntityCommand,
  createDuplicateEntityTreeCommand,
  createReparentEntityCommand,
  createReorderEntityCommand,
  createSetComponentCommand,
  isEditorEditable,
  type EditorDragIntentValue,
  type EntityReorderPlacement,
} from "@fnayr/editor-core";
import {
  createSetEntitiesHiddenCommand,
  createSetEntitiesLockedCommand,
  isEntityHidden,
  isEntityLocked,
} from "./editorStateCommands";
import {
  FNAYR_ASSET_MIME,
  cleanupEditorGeneratedMaterialAsset,
  captureEntityEditorGeneratedMaterialAssets,
  restoreEditorGeneratedMaterialAsset,
  cleanupEditorGeneratedMaterialAssets,
  restoreEditorGeneratedMaterialAssets,
  getEditorMaterialGraph,
  type DraggedAssetPayload,
  type EditorGeneratedMaterialAssetSnapshot,
} from "@fnayr/editor-assets";
import {
  EMPTY_ENTITY_TEMPLATE,
  ENTITY_TEMPLATES,
  createEntityTemplateCommand,
  createEntityTemplateComponents,
  type EntityTemplateCommand,
  type EntityTemplateId,
  type EntityTemplateSpec,
} from "./entityTemplates";
import {
  createAssetDropCommand,
  createTextureDropMaterialGraph,
  resolveAssetDropPreview,
  resolveAssetDropOperation,
  type AssetDropCommand,
  type AssetDropOperation,
  type AssetDropPreview,
  type AssetDropTarget,
} from "./assetDropOperations";
import {
  editorDragIntentFromDataTransfer,
  resolveEditorDropAction,
  type EditorDroppedAssetSource,
} from "./editorDropActions";

export type SceneEntityPreset = EntityTemplateSpec;

type EntityDropPosition = EntityReorderPlacement | "inside";
type AddMenuTarget =
  | { kind: "root" }
  | { kind: "child"; parent: number }
  | null;

const iconProps = { size: 12, strokeWidth: 2 };

const ENTITY_TEMPLATE_ICONS: Record<EntityTemplateId, ReactNode> = {
  empty: <Layers {...iconProps} />,
  mesh: <Box {...iconProps} />,
  model: <Package {...iconProps} />,
  camera: <Camera {...iconProps} />,
  "directional-light": <Sun {...iconProps} />,
  "ambient-light": <Lightbulb {...iconProps} />,
  "point-light": <Lamp {...iconProps} />,
  "spot-light": <Flashlight {...iconProps} />,
  background: <Image {...iconProps} />,
};

export const EMPTY_SCENE_ENTITY_PRESET: SceneEntityPreset =
  EMPTY_ENTITY_TEMPLATE;
export const SCENE_ENTITY_PRESETS: SceneEntityPreset[] = ENTITY_TEMPLATES;

function AddEntityTemplateMenu({
  anchorRef,
  onCreate,
}: {
  anchorRef: RefObject<HTMLElement>;
  onCreate: (template: EntityTemplateSpec) => void;
}) {
  const [style, setStyle] = useState<CSSProperties>({
    visibility: "hidden",
  });

  useLayoutEffect(() => {
    function updatePosition(): void {
      const anchor = anchorRef.current;
      if (!anchor) {
        return;
      }

      const rect = anchor.getBoundingClientRect();
      const gap = 6;
      const viewportPadding = 8;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;
      const menuWidth = Math.min(220, viewportWidth - viewportPadding * 2);
      const menuMaxHeight = 320;
      const menuMinHeight = 120;
      const spaceBelow = viewportHeight - rect.bottom - gap - viewportPadding;
      const spaceAbove = rect.top - gap - viewportPadding;
      const openAbove = spaceBelow < menuMinHeight && spaceAbove > spaceBelow;
      const maxHeight = Math.min(
        menuMaxHeight,
        Math.max(menuMinHeight, openAbove ? spaceAbove : spaceBelow)
      );
      const left = Math.min(
        Math.max(viewportPadding, rect.right - menuWidth),
        viewportWidth - menuWidth - viewportPadding
      );

      setStyle(
        openAbove
          ? {
              bottom: viewportHeight - rect.top + gap,
              left,
              maxHeight,
              visibility: "visible",
              width: menuWidth,
            }
          : {
              left,
              maxHeight,
              top: rect.bottom + gap,
              visibility: "visible",
              width: menuWidth,
            }
      );
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef]);

  return (
    <div
      data-testid="add-entity-template-menu"
      className="fixed z-50 overflow-auto rounded-md border border-border bg-panel py-1 shadow-xl shadow-black/40"
      style={style}
    >
      {ENTITY_TEMPLATES.map((template) => (
        <button
          key={template.id}
          data-testid={`create-entity-${template.id}`}
          onClick={(event) => {
            event.stopPropagation();
            onCreate(template);
          }}
          className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-body text-secondary hover:bg-surface hover:text-primary"
        >
          <span className="text-muted">{ENTITY_TEMPLATE_ICONS[template.id]}</span>
          {template.label}
        </button>
      ))}
    </div>
  );
}

export function getRootEntities(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>
): number[] {
  return [...hierarchy.getRoots()];
}

export function getHierarchyEntityOrder(hierarchy: Hierarchy<any>): number[] {
  const ordered: number[] = [];
  function visit(entity: number): void {
    ordered.push(entity);
    for (const child of hierarchy.getChildren(entity)) {
      visit(child);
    }
  }
  for (const root of hierarchy.getRoots()) {
    visit(root);
  }
  return ordered;
}

export function getHierarchyEntityRange(
  hierarchy: Hierarchy<any>,
  anchor: number,
  target: number
): number[] {
  const ordered = getHierarchyEntityOrder(hierarchy);
  const anchorIndex = ordered.indexOf(anchor);
  const targetIndex = ordered.indexOf(target);
  if (anchorIndex === -1 || targetIndex === -1) {
    return [target];
  }
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return ordered.slice(start, end + 1);
}

export function getTopLevelEntities(
  hierarchy: Hierarchy<any>,
  entities: readonly number[]
): number[] {
  const selected = new Set(entities);
  return entities.filter((entity) => {
    let parent = hierarchy.getParent(entity);
    while (parent !== undefined) {
      if (selected.has(parent)) {
        return false;
      }
      parent = hierarchy.getParent(parent);
    }
    return true;
  });
}

function orderEntitiesByHierarchy(
  hierarchy: Hierarchy<any>,
  entities: readonly number[]
): number[] {
  const selected = new Set(entities);
  return getHierarchyEntityOrder(hierarchy).filter((entity) =>
    selected.has(entity)
  );
}

export function getEntityDisplayName(
  world: EcsWorld<any>,
  entity: number
): string {
  const meta = world.getComponent(entity, "Meta") as
    | { name?: string }
    | undefined;
  return meta?.name || "Entity";
}

export function getDuplicateEntityName(name: string): string {
  const base = name.trim() || "Entity";
  return `${base} Copy`;
}

export function getDuplicateEntityParent(
  hierarchy: Hierarchy<any>,
  entity: number
): number | undefined {
  return hierarchy.getParent(entity);
}

export function canReparentEntity(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number,
  parent: number | undefined
): boolean {
  if (!canMutateHierarchyEntityTree(world, hierarchy, entity)) {
    return false;
  }
  if (parent === undefined) {
    return hierarchy.getParent(entity) !== undefined;
  }
  if (!isEditorEditable(world, parent)) {
    return false;
  }
  return (
    world.isAlive(parent) &&
    entity !== parent &&
    hierarchy.getParent(entity) !== parent &&
    !hierarchy.isDescendantOf(parent, entity)
  );
}

export function canReorderEntity(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number,
  target: number
): boolean {
  if (
    !canMutateHierarchyEntityTree(world, hierarchy, entity) ||
    !world.isAlive(target) ||
    !isEditorEditable(world, target) ||
    entity === target
  ) {
    return false;
  }

  const targetParent = hierarchy.getParent(target);
  if (targetParent !== undefined && !isEditorEditable(world, targetParent)) {
    return false;
  }
  return (
    targetParent === undefined ||
    (entity !== targetParent && !hierarchy.isDescendantOf(targetParent, entity))
  );
}

export function hasReadOnlyEntityInTree(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number
): boolean {
  if (!world.isAlive(entity)) {
    return false;
  }
  if (!isEditorEditable(world, entity)) {
    return true;
  }
  return hierarchy
    .getChildren(entity)
    .some((child) => hasReadOnlyEntityInTree(world, hierarchy, child as number));
}

export function hasLockedEntityInTree(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number
): boolean {
  return hasReadOnlyEntityInTree(world, hierarchy, entity);
}

export function isHierarchyParentReadOnly(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number
): boolean {
  const parent = hierarchy.getParent(entity);
  return parent !== undefined && !isEditorEditable(world, parent);
}

export function isHierarchyParentLocked(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number
): boolean {
  return isHierarchyParentReadOnly(world, hierarchy, entity);
}

export function canMutateHierarchyEntityTree(
  world: EcsWorld<any>,
  hierarchy: Hierarchy<any>,
  entity: number
): boolean {
  return (
    world.isAlive(entity) &&
    !isHierarchyParentReadOnly(world, hierarchy, entity) &&
    !hasReadOnlyEntityInTree(world, hierarchy, entity)
  );
}

export function parseDraggedEntityId(raw: string): number | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function createSceneEntityComponents(
  preset: SceneEntityPreset,
  material: MaterialGraphData
): Record<string, unknown> {
  return createEntityTemplateComponents(preset, { material });
}

export function SceneHierarchy() {
  const world = useEditorWorld();
  const hierarchy = useEditorHierarchy();
  const store = useEditorStore();
  const commandStack = useEditorCommandStack();
  const thumbnailCache = useThumbnailCache();
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();
  const getCreationTransform = useEditorCreationTransform();
  const selectedEntity = useSelectedEntity();
  const selectedEntities = useSelectedEntities();
  const hoveredEntity = useHoveredEntity();
  const dragIntent = useEditorDragIntent();
  const selectedEntitySet = useMemo(
    () => new Set(selectedEntities),
    [selectedEntities]
  );
  const [renamingEntity, setRenamingEntity] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [draggedEntity, setDraggedEntity] = useState<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  useEntities();

  const hierarchyDropTarget =
    dragIntent?.target?.valid &&
    (dragIntent.target.kind === "hierarchy-root" ||
      dragIntent.target.kind === "hierarchy-entity")
      ? dragIntent.target
      : null;
  const rootDropTarget =
    hierarchyDropTarget?.kind === "hierarchy-root" ? hierarchyDropTarget : null;
  const rootAssetDropLabel =
    dragIntent?.kind === "asset" ? rootDropTarget?.label : undefined;

  useEffect(() => {
    if (renamingEntity !== null) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingEntity]);

  const roots = getRootEntities(world, hierarchy);

  const [addMenuTarget, setAddMenuTarget] = useState<AddMenuTarget>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);

  // Close menu on outside click
  useEffect(() => {
    if (!addMenuTarget) return;
    function onPointerDown(e: PointerEvent) {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuTarget(null);
      }
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [addMenuTarget]);

  const executeEntityTemplateCommand = useCallback(
    (command: EntityTemplateCommand | null): boolean => {
      if (!command) {
        return false;
      }
      commandStack.execute({
        label: command.label,
        execute: () => {
          command.execute();
          const entity = command.getEntity();
          if (entity !== null) {
            store.selectEntity(entity);
          }
        },
        undo: command.undo,
      });
      setAddMenuTarget(null);
      return true;
    },
    [commandStack, store]
  );

  const handleCreateEntity = useCallback((preset: SceneEntityPreset, parent?: number) => {
    if (parent !== undefined && !isEditorEditable(world, parent)) {
      return;
    }
    const material = getEditorMaterialGraph(
      assetManifestStore,
      "default",
      projectFolder.isOpen
    );
    const command = createEntityTemplateCommand(world, hierarchy, preset, {
      material,
      registry: world.registry,
      transform: parent === undefined ? getCreationTransform?.() : undefined,
    }, {
      parent,
    });
    executeEntityTemplateCommand(command);
  }, [
    assetManifestStore,
    executeEntityTemplateCommand,
    getCreationTransform,
    hierarchy,
    projectFolder.isOpen,
    world,
  ]);

  function actionEntities(entity: number): number[] {
    const entities =
      selectedEntitySet.has(entity) && selectedEntities.length > 1
        ? selectedEntities
        : [entity];
    return getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((selected) => world.isAlive(selected));
  }

  function selectedActionEntities(entity: number): number[] {
    const entities =
      selectedEntitySet.has(entity) && selectedEntities.length > 1
        ? selectedEntities
        : [entity];
    return orderEntitiesByHierarchy(hierarchy, entities).filter((selected) =>
      world.isAlive(selected)
    );
  }

  function handleSetEntitiesLocked(
    entities: readonly number[],
    locked: boolean
  ) {
    if (
      commandStack.execute(
        createSetEntitiesLockedCommand(world, entities, locked)
      )
    ) {
      store.selectEntities(entities);
    }
  }

  function handleSetEntitiesHidden(
    entities: readonly number[],
    hidden: boolean
  ) {
    if (
      commandStack.execute(
        createSetEntitiesHiddenCommand(world, entities, hidden)
      )
    ) {
      store.selectEntities(entities);
    }
  }

  async function handleDeleteEntities(entities: readonly number[]) {
    const targets = getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((entity) => world.isAlive(entity));
    if (
      targets.length === 0 ||
      targets.some(
        (entity) => !canMutateHierarchyEntityTree(world, hierarchy, entity)
      )
    ) {
      return;
    }

    const command = createCompositeCommand(
      targets.length === 1 ? "Delete Entity" : "Delete Entities",
      targets.map((entity) =>
        createDestroyEntityCommand(world, hierarchy, entity)
      )
    );
    if (!command) {
      return;
    }

    const snapshots = Array.from(
      new Map(
        (
          await Promise.all(
            targets.map((entity) =>
              captureEntityEditorGeneratedMaterialAssets({
                world,
                hierarchy,
                projectFolder,
                assetManifestStore,
                entity,
              })
            )
          )
        )
          .flat()
          .map((snapshot) => [snapshot.path, snapshot] as const)
      ).values()
    );

    commandStack.execute({
      label: command.label,
      execute: () => {
        command.execute();
        void cleanupEditorGeneratedMaterialAssets({
          world,
          projectFolder,
          assetManifestStore,
          thumbnailCache,
          snapshots,
        });
      },
      undo: () => {
        command.undo();
        void restoreEditorGeneratedMaterialAssets({
          projectFolder,
          assetManifestStore,
          snapshots,
        });
      },
    });
  }

  function handleDuplicateEntities(entities: readonly number[]) {
    const sources = getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((entity) => world.isAlive(entity));
    if (sources.length === 0) {
      return;
    }

    const commands = sources
      .map((entity) => {
        const label = getEntityDisplayName(world, entity);
        return createDuplicateEntityTreeCommand(world, hierarchy, entity, {
          label: `Duplicate ${label}`,
          parent: getDuplicateEntityParent(hierarchy, entity),
          mapComponent: ({ depth, type, data }) => {
            if (
              depth === 0 &&
              type === "Meta" &&
              typeof data === "object" &&
              data !== null
            ) {
              const meta = data as { name?: unknown };
              return {
                ...meta,
                name: getDuplicateEntityName(
                  typeof meta.name === "string" ? meta.name : label
                ),
              };
            }
            return data;
          },
        });
      })
      .filter((command) => command != null);

    if (commands.length === 0) {
      return;
    }

    commandStack.execute({
      label:
        commands.length === 1 ? commands[0]!.label : "Duplicate Entities",
      execute: () => {
        for (const command of commands) {
          command.execute();
        }
        const duplicates = commands
          .map((command) => command.getRootEntity())
          .filter((entity): entity is number => entity !== null);
        store.selectEntities(duplicates);
      },
      undo: () => {
        for (let index = commands.length - 1; index >= 0; index--) {
          commands[index]!.undo();
        }
      },
    });
  }

  function handleReparentEntities(
    entities: readonly number[],
    parent: number | undefined
  ) {
    const targets = getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((entity) => world.isAlive(entity));
    if (
      targets.length === 0 ||
      targets.some(
        (entity) => !canReparentEntity(world, hierarchy, entity, parent)
      )
    ) {
      return;
    }
    const command = createCompositeCommand(
      parent === undefined
        ? targets.length === 1
          ? "Move Entity to Root"
          : "Move Entities to Root"
        : targets.length === 1
          ? "Reparent Entity"
          : "Reparent Entities",
      targets.map((entity) =>
        createReparentEntityCommand(world, hierarchy, entity, parent)
      )
    );
    if (!command) {
      return;
    }
    if (commandStack.execute(command)) {
      store.selectEntities(targets);
    }
  }

  function handleReorderEntities(
    entities: readonly number[],
    target: number,
    placement: EntityReorderPlacement
  ) {
    const orderedTargets = getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((entity) => world.isAlive(entity) && entity !== target);
    if (
      orderedTargets.length === 0 ||
      orderedTargets.some(
        (entity) => !canReorderEntity(world, hierarchy, entity, target)
      )
    ) {
      return;
    }
    const executionTargets =
      placement === "after" ? [...orderedTargets].reverse() : orderedTargets;
    const command = createCompositeCommand(
      orderedTargets.length === 1
        ? placement === "before"
          ? "Move Entity Before"
          : "Move Entity After"
        : placement === "before"
          ? "Move Entities Before"
          : "Move Entities After",
      executionTargets.map((entity) =>
        createReorderEntityCommand(world, hierarchy, entity, target, placement)
      )
    );
    if (!command) {
      return;
    }
    if (commandStack.execute(command)) {
      store.selectEntities(orderedTargets);
    }
  }

  function hasAssetDrag(e: React.DragEvent): boolean {
    return e.dataTransfer.types.includes(FNAYR_ASSET_MIME);
  }

  function assetDropPayloadFromSource(
    asset: EditorDroppedAssetSource
  ): DraggedAssetPayload {
    return {
      ...(asset.path ? { path: asset.path } : {}),
      ...(asset.uri ? { uri: asset.uri } : {}),
      ...(asset.sub ? { sub: asset.sub } : {}),
      ...(asset.label ? { label: asset.label } : {}),
      ...(asset.assetType !== undefined ? { type: asset.assetType } : {}),
    };
  }

  function assetDropPayloadFromIntent(
    intent: EditorDragIntentValue | null
  ): DraggedAssetPayload | null {
    if (intent?.kind !== "asset") {
      return null;
    }
    const payload = assetDropPayloadFromSource({
      path: intent.path,
      uri: intent.uri,
      assetType: intent.assetType,
      sub: intent.sub,
      label: intent.label,
    });
    return payload.path || payload.uri || payload.type ? payload : null;
  }

  function assetDropPreviewFromIntent(
    intent: EditorDragIntentValue | null,
    target: AssetDropTarget
  ): AssetDropPreview | null {
    if (target.kind === "entity" && !isEditorEditable(world, target.entity)) {
      return null;
    }
    const payload = assetDropPayloadFromIntent(intent);
    return payload ? resolveAssetDropPreview(world, payload, target) : null;
  }

  async function prepareAssetDropMaterial(
    operation: AssetDropOperation
  ): Promise<{
    textureMaterial?: MaterialGraphData;
    generatedMaterialSnapshot: EditorGeneratedMaterialAssetSnapshot | null;
  }> {
    if (operation.kind !== "assign-texture-material") {
      return { generatedMaterialSnapshot: null };
    }

    const prepared = await createTextureDropMaterialGraph({
      projectFolder,
      assetManifestStore,
      texture: operation.texture,
      name: operation.name,
    });
    return {
      textureMaterial: prepared.material,
      generatedMaterialSnapshot: prepared.generatedMaterialSnapshot,
    };
  }

  function executeAssetDropCommand(
    command: AssetDropCommand | null,
    generatedMaterialSnapshot: EditorGeneratedMaterialAssetSnapshot | null
  ): boolean {
    if (!command) {
      return false;
    }

    let hasExecuted = false;
    const executed = commandStack.execute({
      label: command.label,
      execute: () => {
        if (hasExecuted && generatedMaterialSnapshot) {
          void restoreEditorGeneratedMaterialAsset({
            projectFolder,
            assetManifestStore,
            snapshot: generatedMaterialSnapshot,
          });
        }
        hasExecuted = true;
        command.execute();
        const entity = command.getEntity();
        if (entity !== null) {
          store.selectEntity(entity);
        }
      },
      undo: () => {
        command.undo();
        if (generatedMaterialSnapshot) {
          void cleanupEditorGeneratedMaterialAsset({
            world,
            projectFolder,
            assetManifestStore,
            thumbnailCache,
            snapshot: generatedMaterialSnapshot,
          });
        }
      },
    });
    return executed;
  }

  async function handleAssetDrop(target: AssetDropTarget): Promise<boolean> {
    const action = resolveEditorDropAction(store.getDragIntent());
    if (
      (action.kind !== "create-entity-from-asset" &&
        action.kind !== "assign-asset-to-entity") ||
      action.target !== "hierarchy"
    ) {
      return false;
    }
    const operation = resolveAssetDropOperation(
      world,
      assetDropPayloadFromSource(action.asset),
      target
    );
    if (!operation || isAssetDropOperationReadOnly(operation)) {
      return false;
    }

    const material = getEditorMaterialGraph(
      assetManifestStore,
      "default",
      projectFolder.isOpen
    );
    const { textureMaterial, generatedMaterialSnapshot } =
      await prepareAssetDropMaterial(operation);
    const command = createAssetDropCommand(
      world,
      hierarchy,
      operation,
      {
        material,
        registry: world.registry,
        assetManifestStore,
        textureMaterial,
      },
    );
    if (!command && generatedMaterialSnapshot) {
      void cleanupEditorGeneratedMaterialAsset({
        world,
        projectFolder,
        assetManifestStore,
        thumbnailCache,
        snapshot: generatedMaterialSnapshot,
      });
    }
    return executeAssetDropCommand(command, generatedMaterialSnapshot);
  }

  function isAssetDropOperationReadOnly(operation: AssetDropOperation): boolean {
    switch (operation.kind) {
      case "assign-model-asset":
      case "assign-material":
      case "assign-texture-material":
        return !isEditorEditable(world, operation.entity);
      case "create-model-entity":
        return (
          operation.parent !== undefined &&
          !isEditorEditable(world, operation.parent)
        );
    }
  }

  function draggedEntityFromEvent(e: React.DragEvent): number | null {
    if (draggedEntity !== null) {
      return draggedEntity;
    }
    const raw = e.dataTransfer.getData("application/x-fnayr-entity");
    return parseDraggedEntityId(raw);
  }

  function draggedEntitiesFromEvent(e: React.DragEvent): number[] {
    const entity = draggedEntityFromEvent(e);
    if (entity === null) {
      return [];
    }
    return actionEntities(entity);
  }

  function clearDragState() {
    setDraggedEntity(null);
    store.clearDragIntent();
  }

  function getEntityDropPosition(e: React.DragEvent): EntityDropPosition {
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    if (y < rect.height * 0.25) {
      return "before";
    }
    if (y > rect.height * 0.75) {
      return "after";
    }
    return "inside";
  }

  function handleRootDragOver(e: React.DragEvent) {
    if (hasAssetDrag(e)) {
      const target = {
        kind: "hierarchy-root" as const,
        effect: "create" as const,
        label: "Create model",
        valid: true,
      };
      const intent = editorDragIntentFromDataTransfer(e.dataTransfer, target);
      const preview = assetDropPreviewFromIntent(intent, { kind: "root" });
      if (!preview) {
        store.clearDragIntentTarget();
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      store.beginDragIntent({
        ...intent!,
        effect: preview.effect,
        target: {
          ...target,
          effect: preview.effect,
          label: preview.label,
        },
      });
      return;
    }

    const entities = draggedEntitiesFromEvent(e);
    if (
      entities.length === 0 ||
      !entities.every((entity) =>
        canReparentEntity(world, hierarchy, entity, undefined)
      )
    ) {
      store.clearDragIntentTarget();
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    store.setDragIntentTarget({
      kind: "hierarchy-root",
      effect: "move",
      label: "Move to root",
      valid: true,
    });
  }

  function handleRootDrop(e: React.DragEvent) {
    if (hasAssetDrag(e)) {
      e.preventDefault();
      void handleAssetDrop({
        kind: "root",
        transform: getCreationTransform?.(),
      });
      clearDragState();
      return;
    }

    const action = resolveEditorDropAction(store.getDragIntent());
    if (action.kind === "reparent-entity" && action.parent === undefined) {
      e.preventDefault();
      handleReparentEntities(action.entities, undefined);
      clearDragState();
      return;
    }

    const entities = draggedEntitiesFromEvent(e);
    if (
      entities.length > 0 &&
      entities.every((entity) =>
        canReparentEntity(world, hierarchy, entity, undefined)
      )
    ) {
      e.preventDefault();
      handleReparentEntities(entities, undefined);
    }
    clearDragState();
  }

  function handleDragLeaveRoot(e: React.DragEvent) {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) {
      return;
    }
    store.clearDragIntentTarget();
  }

  function startRename(entity: number, currentName: string) {
    if (!isEditorEditable(world, entity)) {
      return;
    }
    setRenamingEntity(entity);
    setRenameValue(currentName);
  }

  function commitRename(entity: number) {
    if (!isEditorEditable(world, entity)) {
      setRenamingEntity(null);
      return;
    }
    const name = renameValue.trim();
    const existing = world.getComponent(entity, "Meta") as { name: string } | undefined;
    commandStack.execute(
      createSetComponentCommand(
        world,
        entity,
        "Meta",
        { ...existing, name },
        "Rename Entity"
      )
    );
    setRenamingEntity(null);
  }

  function cancelRename() {
    setRenamingEntity(null);
  }

  function selectEntityFromInteraction(
    entity: number,
    event: React.MouseEvent
  ) {
    if (event.shiftKey && selectedEntity !== null) {
      store.selectEntities(
        getHierarchyEntityRange(hierarchy, selectedEntity, entity)
      );
    } else if (event.metaKey || event.ctrlKey) {
      store.toggleEntitySelection(entity);
    } else {
      store.selectEntity(entity);
    }
  }

  function isRootAddMenuOpen(): boolean {
    return addMenuTarget?.kind === "root";
  }

  function isChildAddMenuOpen(parent: number): boolean {
    return addMenuTarget?.kind === "child" && addMenuTarget.parent === parent;
  }

  function renderEntity(entity: number, depth: number) {
    const children = hierarchy.getChildren(entity);
    const isSelected = selectedEntitySet.has(entity);
    const isHovered = hoveredEntity === entity;
    const label = getEntityDisplayName(world, entity);
    const isRenaming = renamingEntity === entity;
    const isLocked = isEntityLocked(world, entity);
    const canEditEntity = isEditorEditable(world, entity);
    const isHidden = isEntityHidden(world, entity);
    const hierarchyActionTargets = actionEntities(entity);
    const visibilityTargets = selectedActionEntities(entity);
    const targetsHidden =
      visibilityTargets.length > 0 &&
      visibilityTargets.every((target) => isEntityHidden(world, target));
    const visibilityActionLabel =
      selectedEntitySet.has(entity) && selectedEntities.length > 1
        ? targetsHidden
          ? "Show selected entities"
          : "Hide selected entities"
        : isHidden
          ? "Show entity"
          : "Hide entity";
    const lockTargets = selectedActionEntities(entity);
    const targetsLocked =
      lockTargets.length > 0 &&
      lockTargets.every((target) => isEntityLocked(world, target));
    const canMoveActionToRoot =
      hierarchyActionTargets.length > 0 &&
      hierarchyActionTargets.every((target) =>
        canReparentEntity(world, hierarchy, target, undefined)
      );
    const canDeleteActionTargets =
      hierarchyActionTargets.length > 0 &&
      hierarchyActionTargets.every((target) =>
        canMutateHierarchyEntityTree(world, hierarchy, target)
      );
    const activeEntityDropTarget =
      hierarchyDropTarget?.kind === "hierarchy-entity" &&
      hierarchyDropTarget.entity === entity
        ? hierarchyDropTarget
        : null;
    const activeDropPosition = activeEntityDropTarget?.position ?? null;
    const activeDropLabel =
      dragIntent?.kind === "asset" ? activeEntityDropTarget?.label : undefined;
    const activeDropEffect = activeEntityDropTarget?.effect;
    const isInsideDropTarget = activeDropPosition === "inside";
    const isLineDropTarget =
      activeDropPosition === "before" || activeDropPosition === "after";
    const hasParent = hierarchy.getParent(entity) !== undefined;

    return (
      <div key={entity}>
        <div
          className={`
            group relative w-full text-left flex items-center gap-1.5 hover:bg-surface/60
            ${
              isInsideDropTarget
                ? activeDropEffect === "assign"
                  ? "bg-accent/15 text-primary ring-1 ring-inset ring-accent/70"
                  : "bg-accent/10 text-primary ring-1 ring-inset ring-accent/50"
                : isLineDropTarget
                  ? "text-primary"
                : isSelected
                  ? "bg-selected text-primary"
                  : isHovered
                    ? "bg-surface/50 text-primary"
                  : "text-secondary"
            }
            ${isHidden ? "opacity-60" : ""}
          `}
          style={{ paddingLeft: `${8 + depth * 14}px`, paddingRight: 8, paddingTop: 3, paddingBottom: 3 }}
          onPointerEnter={() => store.setHoveredEntity(entity)}
          onPointerLeave={() => {
            if (store.getHoveredEntity() === entity) {
              store.setHoveredEntity(null);
            }
          }}
          draggable={!isRenaming && canEditEntity}
          onDragStart={(e) => {
            if (!canEditEntity) {
              e.preventDefault();
              return;
            }
            e.stopPropagation();
            setDraggedEntity(entity);
            store.beginDragIntent({
              kind: "entity",
              source: "hierarchy",
              entity,
              entities: actionEntities(entity),
              label,
              effect: "move",
            });
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("application/x-fnayr-entity", String(entity));
          }}
          onDragEnd={clearDragState}
          onDragOver={(e) => {
            if (hasAssetDrag(e)) {
              const target = {
                kind: "hierarchy-entity" as const,
                entity,
                position: "inside" as const,
                effect: "create" as const,
                label: "Create child model",
                valid: true,
              };
              const intent = editorDragIntentFromDataTransfer(
                e.dataTransfer,
                target
              );
              const preview = assetDropPreviewFromIntent(intent, {
                kind: "entity",
                entity,
                fallbackParent: entity,
              });
              if (!preview) {
                store.clearDragIntentTarget();
                return;
              }
              e.stopPropagation();
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              store.beginDragIntent({
                ...intent!,
                effect: preview.effect,
                target: {
                  ...target,
                  effect: preview.effect,
                  label: preview.label,
                },
              });
              return;
            }

            const draggedEntities = draggedEntitiesFromEvent(e);
            if (
              draggedEntities.length === 0 ||
              draggedEntities.includes(entity)
            ) {
              store.clearDragIntentTarget();
              return;
            }
            e.stopPropagation();
            const position = getEntityDropPosition(e);
            const canDrop =
              position === "inside"
                ? draggedEntities.every((child) =>
                    canReparentEntity(world, hierarchy, child, entity)
                  )
                : draggedEntities.every((child) =>
                    canReorderEntity(world, hierarchy, child, entity)
                  );
            if (!canDrop) {
              store.clearDragIntentTarget();
              return;
            }
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            store.setDragIntentTarget({
              kind: "hierarchy-entity",
              entity,
              position,
              effect: "move",
              label:
                position === "inside"
                  ? `Move inside ${label}`
                  : position === "before"
                    ? `Move before ${label}`
                    : `Move after ${label}`,
              valid: true,
            });
          }}
          onDragLeave={(e) => {
            const related = e.relatedTarget as Node | null;
            if (related && e.currentTarget.contains(related)) {
              return;
            }
            const currentTarget = store.getDragIntent()?.target;
            if (
              currentTarget?.kind === "hierarchy-entity" &&
              currentTarget.entity === entity
            ) {
              store.clearDragIntentTarget();
            }
          }}
          onDrop={(e) => {
            if (hasAssetDrag(e)) {
              e.stopPropagation();
              e.preventDefault();
              void handleAssetDrop({
                kind: "entity",
                entity,
                fallbackParent: entity,
              });
              clearDragState();
              return;
            }

            const draggedEntities = draggedEntitiesFromEvent(e);
            e.stopPropagation();
            const action = resolveEditorDropAction(store.getDragIntent());
            if (
              action.kind === "reparent-entity" &&
              action.parent === entity &&
              !action.entities.includes(entity)
            ) {
              e.preventDefault();
              handleReparentEntities(action.entities, entity);
              clearDragState();
              return;
            }
            if (
              action.kind === "reorder-entity" &&
              action.targetEntity === entity &&
              !action.entities.includes(entity)
            ) {
              e.preventDefault();
              handleReorderEntities(action.entities, entity, action.position);
              clearDragState();
              return;
            }

            const currentTarget = store.getDragIntent()?.target;
            const position =
              currentTarget?.kind === "hierarchy-entity" &&
              currentTarget.entity === entity &&
              currentTarget.position
                ? currentTarget.position
                : getEntityDropPosition(e);
            if (
              draggedEntities.length > 0 &&
              position === "inside" &&
              !draggedEntities.includes(entity) &&
              draggedEntities.every((child) =>
                canReparentEntity(world, hierarchy, child, entity)
              )
            ) {
              e.preventDefault();
              handleReparentEntities(draggedEntities, entity);
            } else if (
              draggedEntities.length > 0 &&
              position !== "inside" &&
              !draggedEntities.includes(entity) &&
              draggedEntities.every((child) =>
                canReorderEntity(world, hierarchy, child, entity)
              )
            ) {
              e.preventDefault();
              handleReorderEntities(draggedEntities, entity, position);
            }
            clearDragState();
          }}
        >
          {activeDropPosition === "before" && (
            <div
              className="pointer-events-none absolute right-2 top-0 h-px bg-accent"
              style={{ left: `${8 + depth * 14}px` }}
            />
          )}
          {activeDropPosition === "after" && (
            <div
              className="pointer-events-none absolute right-2 bottom-0 h-px bg-accent"
              style={{ left: `${8 + depth * 14}px` }}
            />
          )}
          {/* Depth guide line */}
          {depth > 0 && (
            <div
              className="absolute left-0 top-0 bottom-0 border-l border-subtle/50"
              style={{ marginLeft: `${4 + (depth - 1) * 14}px` }}
            />
          )}
          {isRenaming ? (
            <input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={() => commitRename(entity)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename(entity);
                if (e.key === "Escape") cancelRename();
              }}
              className="min-w-0 flex-1 bg-input text-primary text-[inherit] font-[inherit] px-1 py-0 rounded border border-accent/60 outline-none"
            />
          ) : (
            <button
              onClick={(event) => {
                selectEntityFromInteraction(entity, event);
              }}
              onDoubleClick={() => startRename(entity, label)}
              className="flex items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
              title={isLocked ? "Unlock entity to rename" : undefined}
            >
              <span className={`truncate text-body ${isSelected ? "font-medium" : ""}`}>
                {label}
              </span>
            </button>
          )}
          {activeDropLabel && (
            <span
              className={`pointer-events-none shrink-0 rounded border px-1.5 py-0.5 text-[10px] leading-3 ${
                activeDropEffect === "assign"
                  ? "border-accent/50 bg-accent/15 text-accent"
                  : "border-subtle bg-surface text-muted"
              }`}
            >
              {activeDropLabel}
            </span>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleSetEntitiesHidden(visibilityTargets, !targetsHidden);
            }}
            className={`shrink-0 cursor-pointer ${
              isHidden
                ? "text-muted hover:text-primary"
                : activeDropLabel
                  ? "hidden"
                  : "text-muted hover:text-primary opacity-0 group-hover:opacity-100"
            }`}
            title={visibilityActionLabel}
            aria-label={visibilityActionLabel}
          >
            {isHidden ? (
              <EyeOff size={11} strokeWidth={1.75} />
            ) : (
              <Eye size={11} strokeWidth={1.75} />
            )}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleSetEntitiesLocked(lockTargets, !targetsLocked);
            }}
            className={`shrink-0 cursor-pointer ${
              isLocked
                ? "text-muted hover:text-primary"
                : activeDropLabel
                  ? "hidden"
                  : "text-muted hover:text-primary opacity-0 group-hover:opacity-100"
            }`}
            title={
              selectedEntitySet.has(entity) && selectedEntities.length > 1
                ? targetsLocked
                  ? "Unlock selected entities"
                  : "Lock selected entities"
                : isLocked
                  ? "Unlock entity"
                  : "Lock entity"
            }
            aria-label={
              selectedEntitySet.has(entity) && selectedEntities.length > 1
                ? targetsLocked
                  ? "Unlock selected entities"
                  : "Lock selected entities"
                : isLocked
                  ? "Unlock entity"
                  : "Lock entity"
            }
          >
            {isLocked ? (
              <Lock size={11} strokeWidth={1.75} />
            ) : (
              <Unlock size={11} strokeWidth={1.75} />
            )}
          </button>
          <div
            ref={isChildAddMenuOpen(entity) ? addMenuRef : undefined}
            className={`relative shrink-0 ${
              isChildAddMenuOpen(entity)
                ? "opacity-100"
                : activeDropLabel
                  ? "hidden"
                  : "opacity-0 group-hover:opacity-100"
            }`}
          >
            <button
              disabled={isLocked}
              onClick={(e) => {
                if (isLocked) {
                  return;
                }
                e.stopPropagation();
                setAddMenuTarget((current) =>
                  current?.kind === "child" && current.parent === entity
                    ? null
                    : { kind: "child", parent: entity }
                );
              }}
              className="cursor-pointer text-muted hover:text-primary disabled:cursor-default disabled:opacity-35 disabled:hover:text-muted"
              title={
                isLocked ? "Unlock entity to create a child" : "Create child entity"
              }
            >
              <Plus size={11} strokeWidth={1.75} />
            </button>
            {isChildAddMenuOpen(entity) && (
              <AddEntityTemplateMenu
                anchorRef={addMenuRef}
                onCreate={(template) => handleCreateEntity(template, entity)}
              />
            )}
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDuplicateEntities(actionEntities(entity));
            }}
            className={`text-muted hover:text-primary cursor-pointer shrink-0 ${
              activeDropLabel ? "hidden" : "opacity-0 group-hover:opacity-100"
            }`}
            title={
              selectedEntitySet.has(entity) && selectedEntities.length > 1
                ? "Duplicate selected entity trees"
                : "Duplicate entity tree"
            }
          >
            <Copy size={11} strokeWidth={1.75} />
          </button>
          {hasParent && (
            <button
              disabled={!canMoveActionToRoot}
              onClick={(e) => {
                e.stopPropagation();
                if (canMoveActionToRoot) {
                  handleReparentEntities(hierarchyActionTargets, undefined);
                }
              }}
              className={`shrink-0 cursor-pointer text-muted hover:text-primary disabled:cursor-default disabled:opacity-35 disabled:hover:text-muted ${
                activeDropLabel ? "hidden" : "opacity-0 group-hover:opacity-100"
              }`}
              title={
                !canMoveActionToRoot
                  ? "Unlock involved entities to move to root"
                  : selectedEntitySet.has(entity) && selectedEntities.length > 1
                  ? "Move selected entities to root"
                  : "Move to root"
              }
            >
              <Unlink size={11} strokeWidth={1.75} />
            </button>
          )}
          <button
            disabled={!canDeleteActionTargets}
            onClick={(e) => {
              e.stopPropagation();
              if (canDeleteActionTargets) {
                void handleDeleteEntities(hierarchyActionTargets);
              }
            }}
            className={`shrink-0 cursor-pointer text-muted hover:text-danger disabled:cursor-default disabled:opacity-35 disabled:hover:text-muted ${
              activeDropLabel ? "hidden" : "opacity-0 group-hover:opacity-100"
            }`}
            title={
              !canDeleteActionTargets
                ? "Unlock involved entities to delete"
                : selectedEntitySet.has(entity) && selectedEntities.length > 1
                ? "Delete selected entities"
                : "Delete entity"
            }
          >
            <Trash2 size={11} strokeWidth={1.75} />
          </button>
        </div>
        {children.map((child) => renderEntity(child as number, depth + 1))}
      </div>
    );
  }

  return (
    <div>
      {/* Panel header */}
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center justify-between">
        <span>Scene</span>
        <div className="relative" ref={isRootAddMenuOpen() ? addMenuRef : undefined}>
          <button
            data-testid="add-entity"
            onClick={() =>
              setAddMenuTarget((current) =>
                current?.kind === "root" ? null : { kind: "root" }
              )
            }
            className="text-muted hover:text-accent cursor-pointer p-0.5 rounded hover:bg-surface"
            title="Add entity"
          >
            <Plus size={13} strokeWidth={2} />
          </button>
          {isRootAddMenuOpen() && (
            <AddEntityTemplateMenu
              anchorRef={addMenuRef}
              onCreate={(template) => handleCreateEntity(template)}
            />
          )}
        </div>
      </div>
      {roots.length === 0 ? (
        <div
          className={`relative px-3 py-4 text-muted text-label text-center ${
            rootDropTarget ? "bg-accent/5 ring-1 ring-inset ring-accent/40" : ""
          }`}
          onDragOver={handleRootDragOver}
          onDragLeave={handleDragLeaveRoot}
          onDrop={handleRootDrop}
        >
          No entities in scene
          {rootAssetDropLabel && (
            <span className="mt-2 block text-accent">
              {rootAssetDropLabel}
            </span>
          )}
        </div>
      ) : (
        <div
          className={`relative py-0.5 min-h-4 ${
            rootDropTarget ? "bg-accent/5 ring-1 ring-inset ring-accent/40" : ""
          }`}
          onDragOver={handleRootDragOver}
          onDragLeave={handleDragLeaveRoot}
          onDrop={handleRootDrop}
        >
          {rootAssetDropLabel && (
            <div className="pointer-events-none absolute right-2 top-1 z-10 rounded border border-accent/40 bg-panel/95 px-1.5 py-0.5 text-[10px] leading-3 text-accent shadow-sm">
              {rootAssetDropLabel}
            </div>
          )}
          {roots.map((entity) => renderEntity(entity, 0))}
        </div>
      )}
    </div>
  );
}
