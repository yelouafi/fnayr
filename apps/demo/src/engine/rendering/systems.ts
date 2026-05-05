import * as THREE from "three";
import type { ComponentRegistry, ComponentType, World } from "../ecs/types";
import type { Commands } from "../ecs/commands";
import type { System } from "../ecs/systems";
import type { ThreeBinding } from "./binding";
import type { renderingRegistry, renderingResources } from "./components";
import {
  applyTransform,
  createPrimitiveRenderSystem,
  createTransformSyncSystem as createEngineTransformSyncSystem,
} from "@fnayr/three-engine";
import { AssetManager } from "../assets/manager";
import type { SchemaLike } from "../schema";
import {
  createAssetRequestSystem as createGenericAssetRequestSystem,
  createAssetResolveSystem as createGenericAssetResolveSystem,
  AssetResolver as AssetResolverImpl,
} from "../assets/systems";
import type { SlotEntry } from "../assets/systems";

// Re-export types from the generic asset systems for backward compatibility
export type { SlotEntry } from "../assets/systems";
export {
  AssetResolver,
  findAssetRefPaths,
  getNestedValue,
} from "../assets/systems";
export type {
  AssetTypeHandler,
  AssetReadyHandler,
  AssetClearHandler,
  ComponentSyncHandler,
} from "../assets/systems";

// Re-export handlers from asset-handlers
export { createModelHandler, createTextureHandler } from "./asset-handlers";
export { applyTransform } from "@fnayr/three-engine";

type RenderRegistry = typeof renderingRegistry & ComponentRegistry;
type RenderResources = typeof renderingResources;

// Concrete data shapes for typed assertions (mirrors schema-derived values)
type Transform3DData = {
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
};

/**
 * Creates a system that synchronizes ECS MeshRenderer and ModelVisual
 * components into the Three.js scene graph managed by the given binding.
 */
export function createRenderSyncSystem<R extends RenderRegistry>(
  binding: ThreeBinding<R>,
): System<R> {
  const primitiveSync = createPrimitiveRenderSystem(binding);

  return (world: World<R>, dt: number, commands: Commands<R>) => {
    for (const entity of world.getRemoved("ModelVisual" as ComponentType<R>)) {
      binding.delete(entity);
    }

    primitiveSync(world, dt, commands);

    for (const entity of world.getAdded("ModelVisual" as ComponentType<R>)) {
      const placeholder = new THREE.Group();
      placeholder.userData.entityId = entity;
      const transform = world.getComponent(entity, "Transform3D" as ComponentType<R>) as Transform3DData | undefined;
      if (transform) applyTransform(placeholder, transform);
      binding.set(entity, placeholder);
      binding.scene.add(placeholder);
    }
  };
}

/**
 * Creates a system that synchronizes Transform3D components to the
 * Three.js Object3D transform for any entity present in the binding.
 *
 * Run this AFTER visual-creation systems (renderSync, lightSync) so
 * that the Object3D already exists in the binding.
 */
export function createTransformSyncSystem<R extends RenderRegistry>(
  binding: ThreeBinding<R>,
  options?: {
    shouldSkipTransform?: (entity: number) => boolean;
    hierarchy?: { getParent(entity: number): number | undefined };
  },
): System<R> {
  return createEngineTransformSyncSystem(binding, options);
}

/* ------------------------------------------------------------------ */
/*  Rendering-specific asset request system wrapper                    */
/* ------------------------------------------------------------------ */

/**
 * Creates an asset request system that also updates the LoadingState resource.
 */
export function createAssetRequestSystem(
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>,
  registry: Record<string, SchemaLike>,
): System<RenderRegistry> & { retryFailed(key: string): void } {
  // We need world access to set LoadingState, so we capture it via a wrapper.
  let currentWorld: World<RenderRegistry, RenderResources> | undefined;

  const generic = createGenericAssetRequestSystem<RenderRegistry>(
    assetManager,
    slots,
    registry,
    {
      onLoadingStats: (stats) => {
        if (currentWorld) {
          currentWorld.setResource("LoadingState", {
            ...stats,
            blockGameplay: stats.pending > 0,
          });
        }
      },
    },
  );

  const system = ((world: World<RenderRegistry>, dt: number, commands: Commands<RenderRegistry>) => {
    currentWorld = world as World<RenderRegistry, RenderResources>;
    generic(world, dt, commands);
    currentWorld = undefined;
  }) as System<RenderRegistry> & { retryFailed(key: string): void };

  system.retryFailed = generic.retryFailed;

  return system;
}

/**
 * Creates an asset resolve system for the rendering registry.
 */
export function createAssetResolveSystem(
  assetManager: AssetManager,
  binding: ThreeBinding<RenderRegistry>,
  slots: Map<string, SlotEntry>,
  resolver: AssetResolverImpl<RenderRegistry, ThreeBinding<RenderRegistry>>,
): System<RenderRegistry> {
  return createGenericAssetResolveSystem<RenderRegistry, ThreeBinding<RenderRegistry>>(
    assetManager,
    binding,
    slots,
    resolver,
  );
}
