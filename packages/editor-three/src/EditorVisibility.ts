import type { ComponentRegistry, Hierarchy, System, World } from "@fnayr/ecs";
import type { RenderRuntime } from "@fnayr/three-engine";
import { isEditorHidden } from "@fnayr/editor-core";

export type EditorVisibilitySyncOptions<R extends ComponentRegistry> = {
  hierarchy?: Pick<Hierarchy<R>, "getParent">;
};

export function isEditorEntityVisible<R extends ComponentRegistry>(
  world: World<R>,
  entity: number,
  hierarchy?: Pick<Hierarchy<R>, "getParent">
): boolean {
  if (!world.isAlive(entity) || isEditorHidden(world, entity)) {
    return false;
  }
  if (!hierarchy) {
    return true;
  }

  let parent = hierarchy.getParent(entity);
  while (parent !== undefined) {
    if (!world.isAlive(parent) || isEditorHidden(world, parent)) {
      return false;
    }
    parent = hierarchy.getParent(parent);
  }

  return true;
}

export function createEditorVisibilitySyncSystem<R extends ComponentRegistry>(
  runtime: RenderRuntime<R>,
  options: EditorVisibilitySyncOptions<R> = {}
): System<R> {
  return (world: World<R>) => {
    runtime.forEach((entity, object) => {
      object.visible = isEditorEntityVisible(world, entity, options.hierarchy);
    });
  };
}
