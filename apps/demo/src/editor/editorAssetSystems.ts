import {
  AssetResolver,
  createAssetRequestSystem as createGenericAssetRequestSystem,
  createAssetResolveSystem,
  type SlotEntry,
} from "@fnayr/assets";
import type {
  AssetManager,
} from "@fnayr/assets";
import type {
  Commands,
  SchemaLike,
  System,
  World,
} from "@fnayr/ecs";
import type {
  EditorRegistry,
  EditorResources,
} from "./editorRegistry";

export { AssetResolver, createAssetResolveSystem };
export type { SlotEntry };

export function createEditorAssetRequestSystem(
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>,
  registry: Record<string, SchemaLike>
): System<EditorRegistry> & { retryFailed(key: string): void } {
  let currentWorld: World<EditorRegistry, EditorResources> | undefined;

  const generic = createGenericAssetRequestSystem<EditorRegistry>(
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
    }
  );

  const system = ((
    world: World<EditorRegistry>,
    dt: number,
    commands: Commands<EditorRegistry>
  ) => {
    currentWorld = world as World<EditorRegistry, EditorResources>;
    generic(world, dt, commands);
    currentWorld = undefined;
  }) as System<EditorRegistry> & { retryFailed(key: string): void };

  system.retryFailed = generic.retryFailed;

  return system;
}
