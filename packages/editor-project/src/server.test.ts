import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerProjectStorage } from "./server";
import { ProjectSceneError } from "./types";

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function htmlResponse(): Response {
  return new Response("<!doctype html><html></html>", {
    status: 200,
    headers: { "Content-Type": "text/html" },
  });
}

describe("ServerProjectStorage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not connect when the health endpoint returns the app HTML fallback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(htmlResponse()));

    const storage = new ServerProjectStorage();

    await expect(storage.open()).resolves.toBe(false);
    expect(storage.isOpen).toBe(false);
  });

  it("connects only when the health endpoint returns JSON status ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ status: "ok" }))
    );

    const storage = new ServerProjectStorage();

    await expect(storage.open()).resolves.toBe(true);
    expect(storage.isOpen).toBe(true);
    expect(storage.name).toBe("Server Project");
    expect(storage.assetRootName).toBe("assets");
  });

  it("returns an empty asset tree instead of parsing non-JSON responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ status: "ok" }))
        .mockResolvedValueOnce(htmlResponse())
    );

    const storage = new ServerProjectStorage();
    await storage.open();

    await expect(storage.listTree()).resolves.toEqual([]);
  });

  it("renames files by copying to the new path and deleting the old path", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ status: "ok" }))
      .mockResolvedValueOnce(
        new Response("texture", {
          status: 200,
          headers: { "Content-Type": "image/png" },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ path: "textures/new.png" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);

    const storage = new ServerProjectStorage();
    await storage.open();
    await storage.renameFile("textures/old.png", "textures/new.png");

    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "/api/assets/file/textures/old.png"
    );
    expect(fetch).toHaveBeenNthCalledWith(
      3,
      "/api/assets/file/textures/new.png",
      expect.objectContaining({ method: "PUT" })
    );
    expect(fetch).toHaveBeenNthCalledWith(
      4,
      "/api/assets/file/textures/old.png",
      { method: "DELETE" }
    );
  });

  it("wraps scene CRUD behind the scene store contract", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([{ id: "scene-1", name: "Scene" }]))
      .mockResolvedValueOnce(
        jsonResponse({
          id: "scene-1",
          name: "Scene",
          data: { version: 1, entities: [] },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "scene-2",
          name: "New Scene",
          data: { version: 1, entities: [] },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "scene-2",
          name: "Renamed",
          data: { version: 1, entities: [] },
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);

    const storage = new ServerProjectStorage();

    await expect(storage.scenes.listScenes()).resolves.toEqual([
      { id: "scene-1", name: "Scene" },
    ]);
    await expect(storage.scenes.loadScene("scene-1")).resolves.toMatchObject({
      id: "scene-1",
      name: "Scene",
    });
    await expect(
      storage.scenes.createScene("New Scene", { version: 1, entities: [] })
    ).resolves.toMatchObject({ id: "scene-2", name: "New Scene" });
    await expect(
      storage.scenes.updateScene("scene-2", "Renamed", {
        version: 1,
        entities: [],
      })
    ).resolves.toMatchObject({ id: "scene-2", name: "Renamed" });
    await expect(storage.scenes.deleteScene("scene-2")).resolves.toBeUndefined();

    expect(fetch).toHaveBeenNthCalledWith(1, "/api/scenes");
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/scenes/scene-1");
    expect(fetch).toHaveBeenNthCalledWith(
      3,
      "/api/scenes",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetch).toHaveBeenNthCalledWith(
      4,
      "/api/scenes/scene-2",
      expect.objectContaining({ method: "PUT" })
    );
    expect(fetch).toHaveBeenNthCalledWith(5, "/api/scenes/scene-2", {
      method: "DELETE",
    });
  });

  it("reports missing server scenes as project scene errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 404 }))
    );

    const storage = new ServerProjectStorage();
    let error: unknown;
    try {
      await storage.scenes.loadScene("missing");
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ProjectSceneError);
    expect(error).toMatchObject({
      code: "not-found",
      sceneId: "missing",
      message: "Scene not found: missing",
    });
  });
});
