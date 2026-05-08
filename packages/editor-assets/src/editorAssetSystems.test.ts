import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetManager, type AssetLoader, type SlotEntry } from "@fnayr/assets";
import {
  CommandBuffer,
  createWorld,
  defineSchema,
  s,
  type World,
} from "@fnayr/ecs";
import {
  createEditorAssetRequestSystem,
  type EditorAssetLoadingStats,
} from "./editorAssetSystems";

const TextureRef = defineSchema({
  ...s.object({
    type: s.literal("texture"),
    uri: s.string(),
  }),
  meta: { kind: "assetRef" },
});

const Image = defineSchema(
  s.object({
    texture: TextureRef,
  })
);

const LoadingState = defineSchema(
  s.object({
    pending: s.number({ integer: true, default: 0 }),
    ready: s.number({ integer: true, default: 0 }),
    failed: s.number({ integer: true, default: 0 }),
    total: s.number({ integer: true, default: 0 }),
    blockGameplay: s.boolean({ default: false }),
  })
);

const registry = { Image } as const;
const resources = { LoadingState } as const;

type Registry = typeof registry;
type Resources = typeof resources;

function pendingLoader(): AssetLoader<string> {
  return {
    load: vi.fn(() => new Promise<string>(() => {})),
    dispose: vi.fn(),
  };
}

function runRequestFrame(
  world: World<Registry>,
  request: ReturnType<typeof createEditorAssetRequestSystem<Registry>>,
  fn?: () => void
): void {
  world.beginFrame();
  fn?.();
  const commands = new CommandBuffer(world);
  request(world, 0, commands);
  commands.flush();
  world.endFrame();
}

function setLoadingResource(
  world: World<Registry>,
  stats: EditorAssetLoadingStats
): void {
  (world as World<Registry, Resources>).setResource("LoadingState", {
    ...stats,
    blockGameplay: stats.pending > 0,
  });
}

describe("editor asset systems", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("forwards generic asset loading stats with the active world", () => {
    const world = createWorld(registry, { resources });
    const assetManager = new AssetManager();
    assetManager.registerLoader("texture", pendingLoader());
    const slots = new Map<string, SlotEntry>();
    const seenWorlds: World<Registry>[] = [];
    const seenStats: EditorAssetLoadingStats[] = [];
    const request = createEditorAssetRequestSystem<Registry>(
      assetManager,
      slots,
      registry,
      {
        onLoadingStats(statsWorld, stats) {
          seenWorlds.push(statsWorld);
          seenStats.push(stats);
          setLoadingResource(statsWorld, stats);
        },
      }
    );
    const entity = world.createEntity();

    runRequestFrame(world, request, () => {
      world.setComponent(entity, "Image", {
        texture: { type: "texture", uri: "albedo.png" },
      });
    });

    expect(seenWorlds[0]).toBe(world);
    expect(seenStats[0]).toEqual({
      pending: 1,
      ready: 0,
      failed: 0,
      total: 1,
    });
    expect(world.getResource("LoadingState")).toEqual({
      pending: 1,
      ready: 0,
      failed: 0,
      total: 1,
      blockGameplay: true,
    });

    const slot = Array.from(slots.values())[0];
    slot.status = "active";

    runRequestFrame(world, request);

    expect(seenStats[seenStats.length - 1]).toEqual({
      pending: 0,
      ready: 1,
      failed: 0,
      total: 1,
    });
    expect(world.getResource("LoadingState")).toEqual({
      pending: 0,
      ready: 1,
      failed: 0,
      total: 1,
      blockGameplay: false,
    });
  });

  it("keeps retryFailed wired to the generic request system", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const world = createWorld(registry);
    const assetManager = new AssetManager();
    const slots = new Map<string, SlotEntry>();
    const request = createEditorAssetRequestSystem<Registry>(
      assetManager,
      slots,
      registry
    );
    const entity = world.createEntity();

    runRequestFrame(world, request, () => {
      world.setComponent(entity, "Image", {
        texture: { type: "texture", uri: "missing.png" },
      });
    });

    const key = AssetManager.cacheKey("texture", "missing.png");
    const slot = Array.from(slots.values())[0];
    expect(slot).toMatchObject({
      key: "",
      status: "failed",
      uri: "missing.png",
    });

    const loader = pendingLoader();
    assetManager.registerLoader("texture", loader);
    request.retryFailed(key);

    expect(loader.load).toHaveBeenCalledWith("missing.png", undefined);
    expect(slot).toMatchObject({
      key,
      status: "pending",
      uri: "missing.png",
    });
  });
});
