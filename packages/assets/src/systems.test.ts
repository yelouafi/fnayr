import { describe, expect, it, vi } from "vitest";
import {
  CommandBuffer,
  createWorld,
  defineSchema,
  s,
} from "@fnayr/ecs";
import { AssetManager } from "./manager";
import {
  AssetResolver,
  assetSlotKey,
  createAssetRequestSystem,
  createAssetResolveSystem,
  findAssetRefPaths,
  type SlotEntry,
} from "./systems";
import type { AssetLoader } from "./types";

const TextureRef = defineSchema({
  ...s.object({
    type: s.literal("texture"),
    uri: s.string(),
    sub: s.optional(s.string()),
  }),
  meta: { kind: "assetRef" },
});

const MultiAsset = defineSchema(
  s.object({
    left: s.optional(TextureRef),
    nested: s.object({
      right: s.optional(TextureRef),
    }),
  })
);

const registry = { MultiAsset } as const;

function immediateLoader(): AssetLoader<string> & { disposed: unknown[] } {
  const disposed: unknown[] = [];
  return {
    disposed,
    load: vi.fn((uri: string) => Promise.resolve(`asset:${uri}`)),
    dispose: vi.fn((asset: unknown) => {
      disposed.push(asset);
    }),
  };
}

function setup() {
  const world = createWorld(registry);
  const assetManager = new AssetManager();
  const loader = immediateLoader();
  assetManager.registerLoader("texture", loader);
  const slots = new Map<string, SlotEntry>();
  const request = createAssetRequestSystem<typeof registry>(
    assetManager,
    slots,
    registry
  );
  const resolver = new AssetResolver<typeof registry, { cleared: string[] }>();
  const ctx: { cleared: string[] } = { cleared: [] };
  resolver.register({
    componentType: "MultiAsset",
    onReady: vi.fn(),
    onClear: (_entity, _world, _ctx, slot) => {
      if (slot) {
        ctx.cleared.push(slot.pathKey);
      }
    },
  });
  const resolve = createAssetResolveSystem<typeof registry, typeof ctx>(
    assetManager,
    ctx,
    slots,
    resolver
  );

  function requestFrame(fn?: () => void) {
    world.beginFrame();
    fn?.();
    const commands = new CommandBuffer(world);
    request(world, 0, commands);
    commands.flush();
    world.endFrame();
  }

  function resolveFrame() {
    world.beginFrame();
    const commands = new CommandBuffer(world);
    resolve(world, 0, commands);
    commands.flush();
    world.endFrame();
  }

  return { world, assetManager, slots, ctx, requestFrame, resolveFrame };
}

describe("asset systems", () => {
  it("discovers multiple asset refs on one component", () => {
    expect(findAssetRefPaths(registry).get("MultiAsset")).toEqual([
      ["left"],
      ["nested", "right"],
    ]);
  });

  it("requests one slot per asset ref path", () => {
    const { world, assetManager, slots, requestFrame } = setup();
    const entity = world.createEntity();

    requestFrame(() => {
      world.setComponent(entity, "MultiAsset", {
        left: { type: "texture", uri: "left.png" },
        nested: { right: { type: "texture", uri: "right.png" } },
      });
    });

    const left = assetSlotKey(entity, "MultiAsset", ["left"]);
    const right = assetSlotKey(entity, "MultiAsset", ["nested", "right"]);

    expect(slots.get(left)).toMatchObject({
      componentType: "MultiAsset",
      pathKey: "left",
      uri: "left.png",
      status: "pending",
    });
    expect(slots.get(right)).toMatchObject({
      componentType: "MultiAsset",
      pathKey: "nested.right",
      uri: "right.png",
      status: "pending",
    });
    expect(assetManager.peek(AssetManager.cacheKey("texture", "left.png"))?.refCount).toBe(1);
    expect(assetManager.peek(AssetManager.cacheKey("texture", "right.png"))?.refCount).toBe(1);
  });

  it("updates one asset ref path without releasing sibling slots", () => {
    const { world, assetManager, slots, requestFrame } = setup();
    const entity = world.createEntity();
    const left = assetSlotKey(entity, "MultiAsset", ["left"]);
    const right = assetSlotKey(entity, "MultiAsset", ["nested", "right"]);

    requestFrame(() => {
      world.setComponent(entity, "MultiAsset", {
        left: { type: "texture", uri: "left-a.png" },
        nested: { right: { type: "texture", uri: "right.png" } },
      });
    });

    requestFrame(() => {
      const component = world.getMut(entity, "MultiAsset")!;
      component.left = { type: "texture", uri: "left-b.png" };
    });

    expect(slots.get(left)?.uri).toBe("left-b.png");
    expect(slots.get(left)?.version).toBe(1);
    expect(slots.get(right)?.uri).toBe("right.png");
    expect(slots.get(right)?.version).toBe(0);
    expect(assetManager.peek(AssetManager.cacheKey("texture", "left-a.png"))).toBeUndefined();
    expect(assetManager.peek(AssetManager.cacheKey("texture", "right.png"))?.refCount).toBe(1);
    expect(assetManager.peek(AssetManager.cacheKey("texture", "left-b.png"))?.refCount).toBe(1);
  });

  it("clears one removed ref path while keeping sibling slots alive", () => {
    const { world, assetManager, slots, ctx, requestFrame, resolveFrame } = setup();
    const entity = world.createEntity();
    const left = assetSlotKey(entity, "MultiAsset", ["left"]);
    const right = assetSlotKey(entity, "MultiAsset", ["nested", "right"]);

    requestFrame(() => {
      world.setComponent(entity, "MultiAsset", {
        left: { type: "texture", uri: "left.png" },
        nested: { right: { type: "texture", uri: "right.png" } },
      });
    });

    requestFrame(() => {
      const component = world.getMut(entity, "MultiAsset")!;
      delete component.left;
    });

    expect(slots.get(left)?.status).toBe("cleared");
    expect(slots.get(right)?.status).toBe("pending");
    expect(assetManager.peek(AssetManager.cacheKey("texture", "left.png"))).toBeUndefined();
    expect(assetManager.peek(AssetManager.cacheKey("texture", "right.png"))?.refCount).toBe(1);

    resolveFrame();

    expect(ctx.cleared).toEqual(["left"]);
    expect(slots.has(left)).toBe(false);
    expect(slots.has(right)).toBe(true);
  });

  it("reuses a cleared path as a fresh slot if a ref returns before resolve", () => {
    const { world, slots, ctx, requestFrame, resolveFrame } = setup();
    const entity = world.createEntity();
    const left = assetSlotKey(entity, "MultiAsset", ["left"]);

    requestFrame(() => {
      world.setComponent(entity, "MultiAsset", {
        left: { type: "texture", uri: "left-a.png" },
        nested: {},
      });
    });

    requestFrame(() => {
      const component = world.getMut(entity, "MultiAsset")!;
      delete component.left;
    });
    expect(slots.get(left)?.status).toBe("cleared");

    requestFrame(() => {
      const component = world.getMut(entity, "MultiAsset")!;
      component.left = { type: "texture", uri: "left-b.png" };
    });

    expect(slots.get(left)).toMatchObject({
      uri: "left-b.png",
      status: "pending",
      clearOnPending: false,
    });
    expect(slots.get(left)?.removeOnClear).toBeUndefined();

    resolveFrame();

    expect(ctx.cleared).toEqual([]);
    expect(slots.has(left)).toBe(true);
  });

  it("component removal releases every slot for that component", () => {
    const { world, assetManager, slots, requestFrame } = setup();
    const entity = world.createEntity();

    requestFrame(() => {
      world.setComponent(entity, "MultiAsset", {
        left: { type: "texture", uri: "left.png" },
        nested: { right: { type: "texture", uri: "right.png" } },
      });
    });

    requestFrame(() => {
      world.removeComponent(entity, "MultiAsset");
    });

    expect(slots.size).toBe(0);
    expect(assetManager.peek(AssetManager.cacheKey("texture", "left.png"))).toBeUndefined();
    expect(assetManager.peek(AssetManager.cacheKey("texture", "right.png"))).toBeUndefined();
  });
});
