import { describe, expect, it, vi } from "vitest";
import { ThumbnailCache } from "./ThumbnailCache";
import type { ProjectFolder } from "./ProjectFolder";

function projectFolder(): ProjectFolder {
  return {
    isOpen: true,
    getFile: vi.fn(),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

async function flushThumbnailGeneration(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("ThumbnailCache", () => {
  it("does not generate thumbnails for unsupported asset types", async () => {
    const generateThumbnail = vi.fn(async () => "data:image/png;base64,unused");
    const cache = new ThumbnailCache(projectFolder(), { generateThumbnail });

    expect(cache.getThumbnail("docs/readme.txt")).toBeNull();
    await flushThumbnailGeneration();

    expect(generateThumbnail).not.toHaveBeenCalled();
    expect(cache.getThumbnail("docs/readme.txt")).toBeNull();
  });

  it("generates and caches thumbnails for compatible assets", async () => {
    const generateThumbnail = vi.fn(async () => "data:image/png;base64,one");
    const cache = new ThumbnailCache(projectFolder(), { generateThumbnail });

    expect(cache.getThumbnail("textures/albedo.png")).toBeNull();
    await flushThumbnailGeneration();

    expect(cache.getThumbnail("textures/albedo.png")).toBe(
      "data:image/png;base64,one"
    );
    expect(cache.getThumbnail("textures/albedo.png")).toBe(
      "data:image/png;base64,one"
    );
    expect(generateThumbnail).toHaveBeenCalledTimes(1);
    expect(generateThumbnail).toHaveBeenCalledWith(
      "textures/albedo.png",
      "texture"
    );
  });

  it("invalidates one path and regenerates it on demand", async () => {
    let count = 0;
    const generateThumbnail = vi.fn(async () => {
      count++;
      return `data:image/png;base64,${count}`;
    });
    const cache = new ThumbnailCache(projectFolder(), { generateThumbnail });
    const listener = vi.fn();
    cache.subscribe(listener);

    cache.getThumbnail("models/robot.glb");
    await flushThumbnailGeneration();
    expect(cache.getThumbnail("models/robot.glb")).toBe(
      "data:image/png;base64,1"
    );

    cache.invalidate("models/robot.glb");
    expect(cache.getThumbnail("models/robot.glb")).toBeNull();
    await flushThumbnailGeneration();

    expect(cache.getThumbnail("models/robot.glb")).toBe(
      "data:image/png;base64,2"
    );
    expect(generateThumbnail).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("clears cached thumbnails and removes listeners on dispose", async () => {
    const generateThumbnail = vi.fn(async () => "data:image/png;base64,thumb");
    const cache = new ThumbnailCache(projectFolder(), { generateThumbnail });
    const listener = vi.fn();
    cache.subscribe(listener);

    cache.getThumbnail("textures/albedo.png");
    await flushThumbnailGeneration();
    expect(cache.getThumbnail("textures/albedo.png")).toBe(
      "data:image/png;base64,thumb"
    );

    cache.dispose();
    cache.clear();
    expect(listener).toHaveBeenCalledTimes(1);

    expect(cache.getThumbnail("textures/albedo.png")).toBeNull();
    await flushThumbnailGeneration();
    expect(generateThumbnail).toHaveBeenCalledTimes(2);
  });
});
