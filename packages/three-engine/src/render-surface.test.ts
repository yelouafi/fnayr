import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createWorld } from "@fnayr/ecs";
import { RenderRuntime } from "./runtime";
import {
  createRenderSurface,
  getRendererPixelRatio,
  normalizeRendererSettings,
  type RenderSurfaceRenderer,
} from "./render-surface";
import { threeEngineRegistry } from "./components";

function createFakeRenderer(): RenderSurfaceRenderer & {
  setPixelRatio: ReturnType<typeof vi.fn>;
  setSize: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  init: ReturnType<typeof vi.fn>;
} {
  return {
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    shadowMap: {
      enabled: false,
      type: null,
    },
    outputColorSpace: "",
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
  };
}

function createRuntime() {
  const world = createWorld(threeEngineRegistry);
  return new RenderRuntime(world);
}

describe("renderer settings", () => {
  it("normalizes partial renderer settings with nested pixel ratio defaults", () => {
    const settings = normalizeRendererSettings({
      backend: "webgpu",
      shadows: true,
      pixelRatio: { mode: "fixed", value: 1.5 },
    });

    expect(settings.backend).toBe("webgpu");
    expect(settings.antialias).toBe(true);
    expect(settings.powerPreference).toBe("high-performance");
    expect(settings.shadows).toBe(true);
    expect(settings.pixelRatio).toEqual({ mode: "fixed", value: 1.5 });
    expect(getRendererPixelRatio(settings)).toBe(1.5);
    expect(
      getRendererPixelRatio(
        normalizeRendererSettings({ pixelRatio: { mode: "none" } }),
      ),
    ).toBeUndefined();
  });
});

describe("createRenderSurface", () => {
  it("creates a WebGL render surface and applies renderer settings", async () => {
    const runtime = createRuntime();
    const renderer = createFakeRenderer();
    const webglFactory = vi.fn(() => renderer);

    const surface = await createRenderSurface(runtime, {
      settings: {
        backend: "webgl",
        alpha: true,
        antialias: false,
        shadows: true,
        shadowMapType: "vsm",
        outputColorSpace: "linear",
        toneMapping: "aces",
        toneMappingExposure: 1.25,
        pixelRatio: { mode: "fixed", value: 2 },
      },
      webglFactory,
    });

    expect(surface.backend).toBe("webgl");
    expect(webglFactory).toHaveBeenCalledWith(
      expect.objectContaining({
        alpha: true,
        antialias: false,
        powerPreference: "high-performance",
      }),
    );
    expect(renderer.shadowMap?.enabled).toBe(true);
    expect(renderer.shadowMap?.type).toBe(THREE.VSMShadowMap);
    expect(renderer.outputColorSpace).toBe(THREE.LinearSRGBColorSpace);
    expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.25);

    surface.resize(100, 50);
    expect(renderer.setPixelRatio).toHaveBeenCalledWith(2);
    expect(renderer.setSize).toHaveBeenCalledWith(100, 50, false);
  });

  it("creates and initializes a WebGPU render surface when supported", async () => {
    const runtime = createRuntime();
    const renderer = createFakeRenderer();
    const webgpuFactory = vi.fn(() => renderer);
    const webglFactory = vi.fn(() => createFakeRenderer());

    const surface = await createRenderSurface(runtime, {
      settings: { backend: "webgpu" },
      isWebGPUSupported: () => true,
      webgpuFactory,
      webglFactory,
    });

    expect(surface.backend).toBe("webgpu");
    expect(webgpuFactory).toHaveBeenCalledTimes(1);
    expect(renderer.init).toHaveBeenCalledTimes(1);
    expect(webglFactory).not.toHaveBeenCalled();
  });

  it("falls back to WebGL when WebGPU is unavailable and fallback is enabled", async () => {
    const runtime = createRuntime();
    const renderer = createFakeRenderer();
    const webglFactory = vi.fn(() => renderer);

    const surface = await createRenderSurface(runtime, {
      settings: { backend: "webgpu", fallbackToWebGL: true },
      isWebGPUSupported: () => false,
      webglFactory,
    });

    expect(surface.backend).toBe("webgl");
    expect(webglFactory).toHaveBeenCalledTimes(1);
  });

  it("throws when WebGPU is unavailable and fallback is disabled", async () => {
    await expect(
      createRenderSurface(createRuntime(), {
        settings: { backend: "webgpu", fallbackToWebGL: false },
        isWebGPUSupported: () => false,
        webglFactory: vi.fn(),
      }),
    ).rejects.toThrow("WebGPU renderer requested");
  });

  it("falls back to WebGL when WebGPU initialization fails", async () => {
    const webglRenderer = createFakeRenderer();
    const webglFactory = vi.fn(() => webglRenderer);

    const surface = await createRenderSurface(createRuntime(), {
      settings: { backend: "webgpu", fallbackToWebGL: true },
      isWebGPUSupported: () => true,
      webgpuFactory: vi.fn(() => {
        throw new Error("init failed");
      }),
      webglFactory,
    });

    expect(surface.backend).toBe("webgl");
    expect(surface.renderer).toBe(webglRenderer);
  });
});
