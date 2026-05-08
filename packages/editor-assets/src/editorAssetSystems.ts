import {
  AssetResolver,
  createAssetRequestSystem as createGenericAssetRequestSystem,
  createAssetResolveSystem,
  type SlotEntry,
} from "@fnayr/assets";
import type { AssetManager } from "@fnayr/assets";
import type {
  Commands,
  ComponentRegistry,
  SchemaLike,
  System,
  World,
} from "@fnayr/ecs";

export { AssetResolver, createAssetResolveSystem };
export type { SlotEntry };

export type EditorAssetLoadingStats = {
  pending: number;
  ready: number;
  failed: number;
  total: number;
};

export type EditorAssetRequestSystemOptions<R extends ComponentRegistry> = {
  onLoadingStats?: (world: World<R>, stats: EditorAssetLoadingStats) => void;
};

export function createEditorAssetRequestSystem<R extends ComponentRegistry>(
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>,
  registry: Record<string, SchemaLike>,
  options?: EditorAssetRequestSystemOptions<R>
): System<R> & { retryFailed(key: string): void } {
  let currentWorld: World<R> | undefined;

  const generic = createGenericAssetRequestSystem<R>(
    assetManager,
    slots,
    registry,
    {
      onLoadingStats: (stats) => {
        if (currentWorld) {
          options?.onLoadingStats?.(currentWorld, stats);
        }
      },
    }
  );

  const system = ((
    world: World<R>,
    dt: number,
    commands: Commands<R>
  ) => {
    currentWorld = world;
    try {
      generic(world, dt, commands);
    } finally {
      currentWorld = undefined;
    }
  }) as System<R> & { retryFailed(key: string): void };

  system.retryFailed = generic.retryFailed;

  return system;
}
