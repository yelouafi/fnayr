import type { EcsWorld } from "@fnayr/ecs";
import type { Hierarchy } from "@fnayr/ecs";
import type { ComponentData, ComponentType } from "@fnayr/ecs";
import { worldToJson } from "@fnayr/ecs";
import { parseWorld, type WorldJson } from "@fnayr/ecs";
import type { ValidationIssue } from "@fnayr/ecs";
import { editorRegistry } from "./editorRegistry";
import { migrateLoadedComponents } from "./sceneMigrations";

type Registry = typeof editorRegistry;

export type ReplaceEditorSceneResult = {
  issues: ValidationIssue[];
  entityMap: Map<number, number>;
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

export function serializeEditorScene(
  world: EcsWorld<Registry>,
  hierarchy: Hierarchy<Registry>
): WorldJson {
  const { json } = worldToJson(editorRegistry, world, { hierarchy });
  const { resources: _resources, ...sceneJson } = json;
  return sceneJson;
}

export function replaceEditorScene(
  world: EcsWorld<Registry>,
  hierarchy: Hierarchy<Registry>,
  json: unknown
): ReplaceEditorSceneResult {
  const allEntities: number[] = [];
  world.forEachEntity((entity) => allEntities.push(entity));
  for (const entity of allEntities) {
    if (world.isAlive(entity)) {
      world.destroyEntity(entity);
    }
  }

  const parsed = parseWorld(editorRegistry, stripRuntimeResources(json), {
    allowUnknownComponents: true,
  });

  const entityMap = new Map<number, number>();
  for (const entityData of parsed.world.entities) {
    const newEntity = world.createEntity();
    entityMap.set(entityData.id, newEntity);
    const components = migrateLoadedComponents(
      entityData.components,
      entityData.unknownComponents
    );
    for (const [componentName, componentValue] of Object.entries(components)) {
      if (componentValue !== undefined) {
        world.setComponent(
          newEntity,
          componentName as ComponentType<Registry>,
          componentValue as ComponentData<Registry, ComponentType<Registry>>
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
