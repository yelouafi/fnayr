import type { System } from "../ecs/systems";
import type { ThreeBinding } from "./binding";
import type { renderingRegistry } from "./components";
import {
  createCameraSyncSystem as createEngineCameraSyncSystem,
  type CameraSyncSystemOptions,
} from "@fnayr/three-engine/cameras";

type RenderRegistry = typeof renderingRegistry;

export type { CameraSyncSystemOptions } from "@fnayr/three-engine/cameras";

export function createCameraSyncSystem(
  binding: ThreeBinding<RenderRegistry>,
  options: CameraSyncSystemOptions<RenderRegistry> = {},
): System<RenderRegistry> {
  return createEngineCameraSyncSystem<RenderRegistry>(binding, options);
}
