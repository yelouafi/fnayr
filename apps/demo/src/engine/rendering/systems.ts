import type { ComponentRegistry, World } from "../ecs/types";
import type { Commands } from "../ecs/commands";
import type { System } from "../ecs/systems";
import type { ThreeBinding } from "./binding";
import type { renderingRegistry, renderingResources } from "./components";
import {
  createRenderSyncSystem as createEngineRenderSyncSystem,
  createTransformSyncSystem as createEngineTransformSyncSystem,
} from "@fnayr/three-engine";
import { AssetManager } from "@fnayr/assets";
import type { SchemaLike } from "../schema";
import {
  createAssetRequestSystem as createGenericAssetRequestSystem,
  createAssetResolveSystem as createGenericAssetResolveSystem,
  AssetResolver as AssetResolverImpl,
} from "@fnayr/assets";
import type { SlotEntry } from "@fnayr/assets";

// Re-export types from the generic asset systems for backward compatibility
export type { SlotEntry } from "@fnayr/assets";
export {
  AssetResolver,
  findAssetRefPaths,
  getNestedValue,
} from "@fnayr/assets";
export type {
  AssetTypeHandler,
  AssetReadyHandler,
  AssetClearHandler,
  ComponentSyncHandler,
} from "@fnayr/assets";

// Re-export handlers from asset-handlers
export {
  createMaterialHandler,
  createModelHandler,
  createModelMaterialOverrideHandler,
  createModelMaterialOverrideTextureHandler,
  createTextureHandler,
} from "./asset-handlers";
export { applyTransform } from "@fnayr/three-engine";
export {
  createMaterialAssetDependencySystem,
  createModelMaterialOverrideDependencySystem,
} from "@fnayr/three-engine";

type RenderRegistry = typeof renderingRegistry & ComponentRegistry;
type RenderResources = typeof renderingResources;

/**
 * Creates a system that synchronizes ECS MeshRenderer and ModelRenderer
 * components into the Three.js scene graph managed by the given binding.
 */
export function createRenderSyncSystem<R extends RenderRegistry>(
  binding: ThreeBinding<R>,
): System<R> {
  return createEngineRenderSyncSystem(binding);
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
