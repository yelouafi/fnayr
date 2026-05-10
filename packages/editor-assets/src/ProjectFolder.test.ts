import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerProjectStorage } from "./ProjectFolder";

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

    const folder = new ServerProjectStorage();

    await expect(folder.open()).resolves.toBe(false);
    expect(folder.isOpen).toBe(false);
  });

  it("connects only when the health endpoint returns JSON status ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ status: "ok" }))
    );

    const folder = new ServerProjectStorage();

    await expect(folder.open()).resolves.toBe(true);
    expect(folder.isOpen).toBe(true);
  });

  it("returns an empty asset tree instead of parsing non-JSON responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ status: "ok" }))
        .mockResolvedValueOnce(htmlResponse())
    );

    const folder = new ServerProjectStorage();
    await folder.open();

    await expect(folder.listTree()).resolves.toEqual([]);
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

    const folder = new ServerProjectStorage();
    await folder.open();
    await folder.renameFile("textures/old.png", "textures/new.png");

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
});
