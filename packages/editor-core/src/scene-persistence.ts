import {
  parseWorld,
  worldToJson,
  type ComponentData,
  type ComponentRegistry,
  type ComponentType,
  type EcsWorld,
  type Hierarchy,
  type ValidationIssue,
  type WorldJson,
} from "@fnayr/ecs";
import { shouldPersistEditorComponent } from "./editor-state";

export type ReplaceEditorSceneResult = {
  issues: ValidationIssue[];
  entityMap: Map<number, number>;
};

export type ComponentMap = Record<string, unknown>;

export type ComponentMigrator = (
  components: ComponentMap,
  unknownComponents?: ComponentMap
) => ComponentMap;

export type ReplaceEditorSceneOptions = {
  allowUnknownComponents?: boolean;
  migrateComponents?: ComponentMigrator;
};

function stripRuntimeResources(json: unknown): unknown {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return json;
  }
  const { resources: _resources, ...sceneJson } = json as Record<
    string,
    unknown
  >;
  return sceneJson;
}

function stripSessionComponents<R extends ComponentRegistry>(
  registry: R,
  components: ComponentMap
): ComponentMap {
  return Object.fromEntries(
    Object.entries(components).filter(([componentName]) =>
      shouldPersistEditorComponent(registry, componentName)
    )
  );
}

export function serializeEditorScene<R extends ComponentRegistry>(
  registry: R,
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>
): WorldJson {
  const { json } = worldToJson(registry, world, { hierarchy });
  const { resources: _resources, ...sceneJson } = json;
  for (const entity of sceneJson.entities) {
    entity.components = stripSessionComponents(
      registry,
      entity.components
    ) as typeof entity.components;
  }
  return sceneJson;
}

export function replaceEditorScene<R extends ComponentRegistry>(
  registry: R,
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  json: unknown,
  options: ReplaceEditorSceneOptions = {}
): ReplaceEditorSceneResult {
  const allEntities: number[] = [];
  world.forEachEntity((entity) => allEntities.push(entity));
  for (const entity of allEntities) {
    if (world.isAlive(entity)) {
      world.destroyEntity(entity);
    }
  }

  const parsed = parseWorld(registry, stripRuntimeResources(json), {
    allowUnknownComponents: options.allowUnknownComponents ?? true,
  });

  const entityMap = new Map<number, number>();
  for (const entityData of parsed.world.entities) {
    const newEntity = world.createEntity();
    entityMap.set(entityData.id, newEntity);
    const components = options.migrateComponents
      ? options.migrateComponents(
          entityData.components,
          entityData.unknownComponents
        )
      : entityData.components;
    const loadableComponents = stripSessionComponents(registry, components);
    for (const [componentName, componentValue] of Object.entries(
      loadableComponents
    )) {
      if (componentValue !== undefined) {
        world.setComponent(
          newEntity,
          componentName as ComponentType<R>,
          componentValue as ComponentData<R, ComponentType<R>>
        );
      }
    }
  }

  for (const entityData of parsed.world.entities) {
    if (entityData.parent === undefined) {
      continue;
    }
    const newChild = entityMap.get(entityData.id);
    const newParent = entityMap.get(entityData.parent);
    if (newChild !== undefined && newParent !== undefined) {
      hierarchy.setParent(newChild, newParent);
    }
  }

  return { issues: parsed.issues, entityMap };
}
