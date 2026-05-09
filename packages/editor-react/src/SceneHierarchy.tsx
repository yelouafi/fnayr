import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";
import {
  Plus,
  Trash2,
  Box,
  Circle,
  Square,
  Layers,
  Package,
  Copy,
  Unlink,
} from "lucide-react";
import type { EcsWorld, Hierarchy } from "@fnayr/ecs";
import type { MaterialGraphData } from "@fnayr/three-engine";
import {
  useAssetManifestStore,
  useEditorCommandStack,
  useEditorHierarchy,
  useEditorStore,
  useEditorWorld,
  useEntities,
  useProjectFolder,
  useSelectedEntities,
  useSelectedEntity,
  useThumbnailCache,
} from "./EditorReactContext";
import {
  createChildEntityCommand,
  createCompositeCommand,
  createDestroyEntityCommand,
  createDuplicateEntityTreeCommand,
  createEntityCommand,
  createReparentEntityCommand,
  createReorderEntityCommand,
  createSetComponentCommand,
  type EntityReorderPlacement,
} from "@fnayr/editor-core";
import { useAssetInspector } from "./AssetInspectorContext";
import { getEditorMaterialGraph } from "@fnayr/editor-assets";
import {
  captureEntityEditorGeneratedMaterialAssets,
  cleanupEditorGeneratedMaterialAssets,
  restoreEditorGeneratedMaterialAssets,
} from "@fnayr/editor-assets";

export type SceneEntityPreset = {
  label: string;
  name: string;
  icon: ReactNode;
  components: (material: MaterialGraphData) => Record<string, unknown>;
};

type EntityDropPosition = EntityReorderPlacement | "inside";
type EntityDropTarget = {
  entity: number;
  position: EntityDropPosition;
};

const iconProps = { size: 12, strokeWidth: 2 };

export const EMPTY_SCENE_ENTITY_PRESET: SceneEntityPreset = {
  label: "Empty",
  name: "Entity",
  icon: <Layers {...iconProps} />,
  components: () => ({}),
};

export const SCENE_ENTITY_PRESETS: SceneEntityPreset[] = [
  EMPTY_SCENE_ENTITY_PRESET,
  {
    label: "Cube",
    name: "Cube",
    icon: <Box {...iconProps} />,
    components: (material) => ({
      MeshRenderer: {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material,
        castShadow: false,
        receiveShadow: false,
      },
    }),
  },
  {
    label: "Sphere",
    name: "Sphere",
    icon: <Circle {...iconProps} />,
    components: (material) => ({
      MeshRenderer: {
        geometry: {
          kind: "sphere",
          radius: 0.5,
          widthSegments: 32,
          heightSegments: 16,
        },
        material,
        castShadow: false,
        receiveShadow: false,
      },
    }),
  },
  {
    label: "Plane",
    name: "Plane",
    icon: <Square {...iconProps} />,
    components: (material) => ({
      MeshRenderer: {
        geometry: { kind: "plane", width: 1, height: 1 },
        material,
        castShadow: false,
        receiveShadow: false,
      },
    }),
  },
  {
    label: "Model",
    name: "Model",
    icon: <Package {...iconProps} />,
    components: () => ({
      ModelRenderer: {
        asset: { kind: "asset", type: "glb", uri: "" },
      },
    }),
  },
];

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
  if (!world.isAlive(entity)) {
    return false;
  }
  if (parent === undefined) {
    return hierarchy.getParent(entity) !== undefined;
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
  if (!world.isAlive(entity) || !world.isAlive(target) || entity === target) {
    return false;
  }

  const targetParent = hierarchy.getParent(target);
  return (
    targetParent === undefined ||
    (entity !== targetParent && !hierarchy.isDescendantOf(targetParent, entity))
  );
}

export function createSceneEntityComponents(
  preset: SceneEntityPreset,
  material: MaterialGraphData
): Record<string, unknown> {
  return {
    Meta: { name: preset.name },
    Transform3D: {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
    ...preset.components(material),
  };
}

export function SceneHierarchy() {
  const world = useEditorWorld();
  const hierarchy = useEditorHierarchy();
  const store = useEditorStore();
  const commandStack = useEditorCommandStack();
  const thumbnailCache = useThumbnailCache();
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();
  const { closeAssetInspector } = useAssetInspector();
  const selectedEntity = useSelectedEntity();
  const selectedEntities = useSelectedEntities();
  const selectedEntitySet = useMemo(
    () => new Set(selectedEntities),
    [selectedEntities]
  );
  const [renamingEntity, setRenamingEntity] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [draggedEntity, setDraggedEntity] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<EntityDropTarget | null>(null);
  const [rootDropActive, setRootDropActive] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  useEntities();

  useEffect(() => {
    if (renamingEntity !== null) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingEntity]);

  const roots = getRootEntities(world, hierarchy);

  const [showAddMenu, setShowAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  // Close menu on outside click
  useEffect(() => {
    if (!showAddMenu) return;
    function onPointerDown(e: PointerEvent) {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setShowAddMenu(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [showAddMenu]);

  const handleCreateEntity = useCallback((preset: SceneEntityPreset) => {
    const material = getEditorMaterialGraph(
      assetManifestStore,
      "default",
      projectFolder.isOpen
    );
    const command = createEntityCommand(world, {
      label: `Create ${preset.label}`,
      components: createSceneEntityComponents(preset, material),
    });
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
    closeAssetInspector();
    setShowAddMenu(false);
  }, [
    assetManifestStore,
    closeAssetInspector,
    commandStack,
    projectFolder.isOpen,
    store,
    world,
  ]);

  function childEntityComponents(): Record<string, unknown> {
    const material = getEditorMaterialGraph(
      assetManifestStore,
      "default",
      projectFolder.isOpen
    );
    return createSceneEntityComponents(EMPTY_SCENE_ENTITY_PRESET, material);
  }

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

  async function handleDeleteEntities(entities: readonly number[]) {
    const targets = getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((entity) => world.isAlive(entity));
    if (targets.length === 0) {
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
    const command = createCompositeCommand(
      targets.length === 1 ? "Delete Entity" : "Delete Entities",
      targets.map((entity) =>
        createDestroyEntityCommand(world, hierarchy, entity)
      )
    );
    if (!command) {
      return;
    }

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
    closeAssetInspector();
  }

  function handleCreateChildEntity(parent: number) {
    const command = createChildEntityCommand(world, hierarchy, parent, {
      label: "Create Child Entity",
      components: childEntityComponents(),
    });
    if (!command) {
      return;
    }

    commandStack.execute({
      label: command.label,
      execute: () => {
        command.execute();
        const child = command.getEntity();
        if (child !== null) {
          store.selectEntity(child);
        }
      },
      undo: command.undo,
    });
    closeAssetInspector();
  }

  function handleReparentEntities(
    entities: readonly number[],
    parent: number | undefined
  ) {
    const targets = getTopLevelEntities(
      hierarchy,
      orderEntitiesByHierarchy(hierarchy, entities)
    ).filter((entity) => world.isAlive(entity));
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
      closeAssetInspector();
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
      closeAssetInspector();
    }
  }

  function draggedEntityFromEvent(e: React.DragEvent): number | null {
    if (draggedEntity !== null) {
      return draggedEntity;
    }
    const raw = e.dataTransfer.getData("application/x-fnayr-entity");
    const parsed = Number(raw);
    return Number.isInteger(parsed) ? parsed : null;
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
    setDropTarget(null);
    setRootDropActive(false);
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
    const entities = draggedEntitiesFromEvent(e);
    if (
      entities.length === 0 ||
      !entities.every((entity) =>
        canReparentEntity(world, hierarchy, entity, undefined)
      )
    ) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropTarget(null);
    setRootDropActive(true);
  }

  function handleRootDrop(e: React.DragEvent) {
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
    setRootDropActive(false);
  }

  function startRename(entity: number, currentName: string) {
    setRenamingEntity(entity);
    setRenameValue(currentName);
  }

  function commitRename(entity: number) {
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
    closeAssetInspector();
  }

  function renderEntity(entity: number, depth: number) {
    const children = hierarchy.getChildren(entity);
    const isSelected = selectedEntitySet.has(entity);
    const label = getEntityDisplayName(world, entity);
    const isRenaming = renamingEntity === entity;
    const activeDropPosition =
      dropTarget?.entity === entity ? dropTarget.position : null;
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
                ? "bg-accent/10 text-primary ring-1 ring-inset ring-accent/50"
                : isLineDropTarget
                  ? "text-primary"
                : isSelected
                  ? "bg-selected text-primary"
                  : "text-secondary"
            }
          `}
          style={{ paddingLeft: `${8 + depth * 14}px`, paddingRight: 8, paddingTop: 3, paddingBottom: 3 }}
          draggable={!isRenaming}
          onDragStart={(e) => {
            e.stopPropagation();
            setDraggedEntity(entity);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("application/x-fnayr-entity", String(entity));
          }}
          onDragEnd={clearDragState}
          onDragOver={(e) => {
            const draggedEntities = draggedEntitiesFromEvent(e);
            if (
              draggedEntities.length === 0 ||
              draggedEntities.includes(entity)
            ) {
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
              setDropTarget(null);
              return;
            }
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setDropTarget({ entity, position });
            setRootDropActive(false);
          }}
          onDragLeave={(e) => {
            const related = e.relatedTarget as Node | null;
            if (related && e.currentTarget.contains(related)) {
              return;
            }
            if (dropTarget?.entity === entity) {
              setDropTarget(null);
            }
          }}
          onDrop={(e) => {
            const draggedEntities = draggedEntitiesFromEvent(e);
            e.stopPropagation();
            const position =
              dropTarget?.entity === entity
                ? dropTarget.position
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
            >
              <span className={`truncate text-body ${isSelected ? "font-medium" : ""}`}>
                {label}
              </span>
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleCreateChildEntity(entity);
            }}
            className="text-muted hover:text-primary opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
            title="Create child entity"
          >
            <Plus size={11} strokeWidth={1.75} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDuplicateEntities(actionEntities(entity));
            }}
            className="text-muted hover:text-primary opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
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
              onClick={(e) => {
                e.stopPropagation();
                handleReparentEntities(actionEntities(entity), undefined);
              }}
              className="text-muted hover:text-primary opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
              title={
                selectedEntitySet.has(entity) && selectedEntities.length > 1
                  ? "Move selected entities to root"
                  : "Move to root"
              }
            >
              <Unlink size={11} strokeWidth={1.75} />
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              void handleDeleteEntities(actionEntities(entity));
            }}
            className="text-muted hover:text-danger opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
            title={
              selectedEntitySet.has(entity) && selectedEntities.length > 1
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
        <div className="relative" ref={addMenuRef}>
          <button
            data-testid="add-entity"
            onClick={() => setShowAddMenu(!showAddMenu)}
            className="text-muted hover:text-accent cursor-pointer p-0.5 rounded hover:bg-surface"
            title="Add entity"
          >
            <Plus size={13} strokeWidth={2} />
          </button>
          {showAddMenu && (
            <div className="absolute right-0 top-full mt-1.5 bg-panel border border-border rounded-md shadow-xl shadow-black/40 z-10 min-w-[130px] py-1 overflow-hidden">
              {SCENE_ENTITY_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  data-testid={`create-entity-${preset.label.toLowerCase()}`}
                  onClick={() => handleCreateEntity(preset)}
                  className="flex items-center gap-2 w-full text-left px-3 py-1.5 text-body text-secondary hover:text-primary hover:bg-surface cursor-pointer"
                >
                  <span className="text-muted">{preset.icon}</span>
                  {preset.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {roots.length === 0 ? (
        <div className="px-3 py-4 text-muted text-label text-center">
          No entities in scene
        </div>
      ) : (
        <div
          className={`py-0.5 min-h-4 ${
            rootDropActive ? "bg-accent/5 ring-1 ring-inset ring-accent/40" : ""
          }`}
          onDragOver={handleRootDragOver}
          onDragLeave={handleDragLeaveRoot}
          onDrop={handleRootDrop}
        >
          {roots.map((entity) => renderEntity(entity, 0))}
        </div>
      )}
    </div>
  );
}
