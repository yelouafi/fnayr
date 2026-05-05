import type * as THREE from "three";
import type { System } from "../ecs/systems";
import type { ThreeBinding } from "./binding";
import type { renderingRegistry } from "./components";
import { EDITOR_LAYER } from "./constants";
import {
  createBackgroundSyncSystem as createEngineBackgroundSyncSystem,
  createLightSyncSystem as createEngineLightSyncSystem,
  type LightSyncSystemOptions,
} from "@fnayr/three-engine/lights";

type LightRegistry = typeof renderingRegistry;

export function createBackgroundSyncSystem(
  scene: THREE.Scene,
): System<LightRegistry> {
  return createEngineBackgroundSyncSystem<LightRegistry>(scene);
}

export function createLightSyncSystem(
  scene: THREE.Scene,
  binding: ThreeBinding<LightRegistry>,
  options: LightSyncSystemOptions = {},
): System<LightRegistry> {
  return createEngineLightSyncSystem<LightRegistry>(scene, binding, {
    ...options,
    helperLayer: options.helperLayer ?? EDITOR_LAYER,
  });
}
