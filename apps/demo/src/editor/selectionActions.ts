import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";
import {
  createCompositeCommand,
  createDestroyEntityCommand,
  createDuplicateEntityTreeCommand,
  isEditorEditable,
  type EditorCommand,
} from "@fnayr/editor-core";

export type EntityClipboardComponent<
  R extends ComponentRegistry = ComponentRegistry,
> = {
  type: ComponentType<R>;
  data: unknown;
};

export type EntityClipboardNode<
  R extends ComponentRegistry = ComponentRegistry,
> = {
  components: EntityClipboardComponent<R>[];
  children: EntityClipboardNode<R>[];
};

export type EntityClipboardRoot<
  R extends ComponentRegistry = ComponentRegistry,
> = {
  originalEntity: number;
  originalParent: number | undefined;
  tree: EntityClipboardNode<R>;
};

export type EntityClipboard<R extends ComponentRegistry = ComponentRegistry> = {
  roots: EntityClipboardRoot<R>[];
};

export type EntityTreeCommand = EditorCommand & {
  getRootEntities(): readonly number[];
};

const metaComponentType = "Meta" as ComponentType<ComponentRegistry>;

function cloneValue<T>(value: T): T {
  if (value === undefined || value === null) {
    return value;
  }

  if (typeof globalThis.structuredClone === "function") {
    return globalThis.structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

function collectHierarchyOrder<R extends ComponentRegistry>(
  hierarchy: Hierarchy<R>,
): number[] {
  const ordered: number[] = [];

  const visit = (entity: number): void => {
    ordered.push(entity);
    for (const child of hierarchy.getChildren(entity)) {
      visit(child);
    }
  };

  for (const root of hierarchy.getRoots()) {
    visit(root);
  }

  return ordered;
}

function isSelectedDescendant<R extends ComponentRegistry>(
  hierarchy: Hierarchy<R>,
  entity: number,
  selected: ReadonlySet<number>,
): boolean {
  let parent = hierarchy.getParent(entity);

  while (parent !== undefined) {
    if (selected.has(parent)) {
      return true;
    }

    parent = hierarchy.getParent(parent);
  }

  return false;
}

export function getTopLevelSelectedEntities<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entities: Iterable<number>,
): number[] {
  const selected = new Set(
    Array.from(entities).filter((entity) => world.isAlive(entity)),
  );

  if (selected.size === 0) {
    return [];
  }

  return collectHierarchyOrder(hierarchy).filter(
    (entity) =>
      selected.has(entity) && !isSelectedDescendant(hierarchy, entity, selected),
  );
}

function hasReadOnlyEntityInTree<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
): boolean {
  if (!world.isAlive(entity)) {
    return false;
  }
  if (!isEditorEditable(world, entity)) {
    return true;
  }
  return hierarchy
    .getChildren(entity)
    .some((child) => hasReadOnlyEntityInTree(world, hierarchy, child));
}

function hasReadOnlyParent<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
): boolean {
  const parent = hierarchy.getParent(entity);
  return parent !== undefined && !isEditorEditable(world, parent);
}

function canDeleteEntityTree<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
): boolean {
  return (
    world.isAlive(entity) &&
    !hasReadOnlyParent(world, hierarchy, entity) &&
    !hasReadOnlyEntityInTree(world, hierarchy, entity)
  );
}

function getEntityDisplayName<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number,
): string {
  const metaType = metaComponentType as ComponentType<R>;

  if (!world.hasComponent(entity, metaType)) {
    return `Entity ${entity}`;
  }

  const meta = world.getComponent(entity, metaType) as
    | { name?: unknown }
    | undefined;
  return typeof meta?.name === "string" && meta.name.trim().length > 0
    ? meta.name
    : `Entity ${entity}`;
}

function getDuplicateEntityName(name: string): string {
  const copyMatch = name.match(/^(.*) Copy(?: (\d+))?$/);

  if (!copyMatch) {
    return `${name} Copy`;
  }

  const baseName = copyMatch[1];
  const copyIndex = Number(copyMatch[2] ?? "1") + 1;
  return `${baseName} Copy ${copyIndex}`;
}

function captureEntityNode<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
): EntityClipboardNode<R> {
  const componentTypes = Object.keys(world.registry) as ComponentType<R>[];
  const components = componentTypes.flatMap((type) => {
    if (!world.hasComponent(entity, type)) {
      return [];
    }

    return [
      {
        type,
        data: cloneValue(world.getComponent(entity, type)),
      },
    ];
  });

  return {
    components,
    children: hierarchy
      .getChildren(entity)
      .map((child) => captureEntityNode(world, hierarchy, child)),
  };
}

export function createEntityClipboard<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entities: Iterable<number>,
): EntityClipboard<R> | null {
  const roots = getTopLevelSelectedEntities(world, hierarchy, entities).map(
    (entity) => ({
      originalEntity: entity,
      originalParent: hierarchy.getParent(entity),
      tree: captureEntityNode(world, hierarchy, entity),
    }),
  );

  return roots.length > 0 ? { roots } : null;
}

export function createPasteEntityClipboardCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  clipboard: EntityClipboard<R>,
): EntityTreeCommand | null {
  if (clipboard.roots.length === 0) {
    return null;
  }

  let rootEntities: number[] = [];

  const createNode = (
    node: EntityClipboardNode<R>,
    parent: number | undefined,
  ): number => {
    const entity = world.createEntity();

    for (const component of node.components) {
      world.setComponent(
        entity,
        component.type,
        cloneValue(component.data) as never,
      );
    }

    hierarchy.moveToParentEnd(entity, parent);

    for (const child of node.children) {
      createNode(child, entity);
    }

    return entity;
  };

  return {
    label: clipboard.roots.length === 1 ? "Paste Entity" : "Paste Entities",
    execute: () => {
      rootEntities = clipboard.roots.map((root) => {
        const parent =
          root.originalParent !== undefined && world.isAlive(root.originalParent)
            ? root.originalParent
            : undefined;

        return createNode(root.tree, parent);
      });
    },
    undo: () => {
      for (const entity of [...rootEntities].reverse()) {
        if (world.isAlive(entity)) {
          world.destroyEntity(entity);
        }
      }

      rootEntities = [];
    },
    getRootEntities: () => rootEntities,
  };
}

export function createDuplicateSelectedEntitiesCommand<
  R extends ComponentRegistry,
>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entities: Iterable<number>,
): EntityTreeCommand | null {
  const roots = getTopLevelSelectedEntities(world, hierarchy, entities);
  const commands = roots.flatMap((entity) => {
    const command = createDuplicateEntityTreeCommand(world, hierarchy, entity, {
      label: "Duplicate Entity",
      parent: hierarchy.getParent(entity),
      mapComponent: ({ type, data, sourceEntity }) => {
        if (
          sourceEntity !== entity ||
          type !== (metaComponentType as ComponentType<R>)
        ) {
          return data;
        }

        const meta = data as { name?: unknown };
        return {
          ...meta,
          name: getDuplicateEntityName(getEntityDisplayName(world, entity)),
        };
      },
    });

    return command === null ? [] : [command];
  });

  if (commands.length === 0) {
    return null;
  }

  return {
    label: commands.length === 1 ? "Duplicate Entity" : "Duplicate Entities",
    execute: () => {
      for (const command of commands) {
        command.execute();
      }
    },
    undo: () => {
      for (const command of [...commands].reverse()) {
        command.undo();
      }
    },
    getRootEntities: () =>
      commands
        .map((command) => command.getRootEntity())
        .filter((entity): entity is number => entity !== null),
  };
}

export function createDeleteSelectedEntitiesCommand<
  R extends ComponentRegistry,
>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entities: Iterable<number>,
): EditorCommand | null {
  const roots = getTopLevelSelectedEntities(world, hierarchy, entities);

  if (
    roots.length === 0 ||
    roots.some((entity) => !canDeleteEntityTree(world, hierarchy, entity))
  ) {
    return null;
  }

  return createCompositeCommand(
    roots.length === 1 ? "Delete Entity" : "Delete Entities",
    roots.map((entity) =>
      createDestroyEntityCommand(world, hierarchy, entity, "Delete Entity"),
    ),
  );
}
