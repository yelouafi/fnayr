import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectFolder } from "./ProjectFolder";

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

describe("ProjectFolder", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not connect when the health endpoint returns the app HTML fallback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(htmlResponse()));

    const folder = new ProjectFolder();

    await expect(folder.open()).resolves.toBe(false);
    expect(folder.isOpen).toBe(false);
  });

  it("connects only when the health endpoint returns JSON status ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ status: "ok" }))
    );

    const folder = new ProjectFolder();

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

    const folder = new ProjectFolder();
    await folder.open();

    await expect(folder.listTree()).resolves.toEqual([]);
  });
});
