import * as THREE from "three";
import type { ComponentRegistry } from "@fnayr/ecs";
import type { RenderRuntime } from "./runtime";
import type { RendererSettingsData } from "./components";

export type RenderSurfaceRenderer = {
  domElement?: HTMLCanvasElement;
  setPixelRatio(pixelRatio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose?(): void;
  init?(): Promise<unknown>;
  shadowMap?: {
    enabled: boolean;
    type?: THREE.ShadowMapType | null;
  };
  outputColorSpace?: string;
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
};

export type RenderSurfaceOptions = {
  pixelRatio?: number | (() => number | undefined);
};

export type ResizeOptions = {
  updateStyle?: boolean;
  pixelRatio?: number;
  camera?: THREE.Camera;
};

export class RenderSurface<R extends ComponentRegistry = ComponentRegistry> {
  constructor(
    readonly runtime: RenderRuntime<R>,
    readonly renderer: RenderSurfaceRenderer,
    private readonly options: RenderSurfaceOptions = {},
    readonly backend: RendererBackend = "webgl",
    readonly settings: NormalizedRendererSettings = normalizeRendererSettings(),
  ) {}

  resize(width: number, height: number, options: ResizeOptions = {}): void {
    const pixelRatio =
      options.pixelRatio ??
      (typeof this.options.pixelRatio === "function"
        ? this.options.pixelRatio()
        : this.options.pixelRatio);
    if (pixelRatio !== undefined) {
      this.renderer.setPixelRatio(pixelRatio);
    }
    this.renderer.setSize(width, height, options.updateStyle ?? false);
    this.updateCameraForViewport(
      options.camera ?? this.runtime.getActiveCamera(),
      width,
      height,
    );
  }

  render(camera: THREE.Camera | undefined = this.runtime.getActiveCamera()): boolean {
    if (!camera) {
      return false;
    }
    this.renderer.render(this.runtime.scene, camera);
    return true;
  }

  dispose(): void {
    this.renderer.dispose?.();
  }

  private updateCameraForViewport(
    camera: THREE.Camera | undefined,
    width: number,
    height: number,
  ): void {
    if (!camera) {
      return;
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = height > 0 ? width / height : 1;
      camera.updateProjectionMatrix();
      return;
    }
    if (camera instanceof THREE.OrthographicCamera) {
      camera.updateProjectionMatrix();
    }
  }
}

export type RendererBackend = RendererSettingsData["backend"];
export type RendererSettingsInput = Partial<
  Omit<RendererSettingsData, "pixelRatio">
> & {
  pixelRatio?: Partial<RendererSettingsData["pixelRatio"]>;
};

export type NormalizedRendererSettings = RendererSettingsData;

export type WebGPURendererParameters = THREE.WebGLRendererParameters & {
  forceWebGL?: boolean;
  compatibilityMode?: boolean;
  trackTimestamp?: boolean;
};

export type WebGLRendererFactory = (
  parameters: THREE.WebGLRendererParameters,
) => RenderSurfaceRenderer;

export type WebGPURendererFactory = (
  parameters: WebGPURendererParameters,
) => RenderSurfaceRenderer | Promise<RenderSurfaceRenderer>;

export type CreateRenderSurfaceOptions = {
  canvas?: HTMLCanvasElement | OffscreenCanvas;
  settings?: RendererSettingsInput;
  webglFactory?: WebGLRendererFactory;
  webgpuFactory?: WebGPURendererFactory;
  isWebGPUSupported?: () => boolean;
  importWebGPUModule?: () => Promise<{
    WebGPURenderer: new (
      parameters?: WebGPURendererParameters,
    ) => RenderSurfaceRenderer;
  }>;
};

const defaultRendererSettings: NormalizedRendererSettings = {
  backend: "webgl",
  antialias: true,
  alpha: false,
  depth: true,
  stencil: false,
  powerPreference: "high-performance",
  shadows: false,
  shadowMapType: "pcf",
  outputColorSpace: "srgb",
  toneMapping: "none",
  toneMappingExposure: 1,
  pixelRatio: {
    mode: "device",
    value: 1,
  },
  fallbackToWebGL: true,
};

const shadowMapTypes: Record<
  NormalizedRendererSettings["shadowMapType"],
  THREE.ShadowMapType
> = {
  basic: THREE.BasicShadowMap,
  pcf: THREE.PCFShadowMap,
  "pcf-soft": THREE.PCFSoftShadowMap,
  vsm: THREE.VSMShadowMap,
};

const outputColorSpaces: Record<
  NormalizedRendererSettings["outputColorSpace"],
  string
> = {
  srgb: THREE.SRGBColorSpace,
  linear: THREE.LinearSRGBColorSpace,
};

const toneMappings: Record<
  NormalizedRendererSettings["toneMapping"],
  THREE.ToneMapping
> = {
  none: THREE.NoToneMapping,
  linear: THREE.LinearToneMapping,
  reinhard: THREE.ReinhardToneMapping,
  cineon: THREE.CineonToneMapping,
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
};

export function normalizeRendererSettings(
  input: RendererSettingsInput = {},
): NormalizedRendererSettings {
  return {
    ...defaultRendererSettings,
    ...input,
    pixelRatio: {
      ...defaultRendererSettings.pixelRatio,
      ...input.pixelRatio,
    },
  };
}

export function getRendererPixelRatio(
  settings: NormalizedRendererSettings,
): number | undefined {
  switch (settings.pixelRatio.mode) {
    case "none":
      return undefined;
    case "fixed":
      return settings.pixelRatio.value;
    case "device":
      return (globalThis as { devicePixelRatio?: number }).devicePixelRatio ?? 1;
  }
}

export function applyRendererSettings(
  renderer: RenderSurfaceRenderer,
  settings: NormalizedRendererSettings,
): void {
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = settings.shadows;
    renderer.shadowMap.type = shadowMapTypes[settings.shadowMapType];
  }
  renderer.outputColorSpace = outputColorSpaces[settings.outputColorSpace];
  renderer.toneMapping = toneMappings[settings.toneMapping];
  renderer.toneMappingExposure = settings.toneMappingExposure;
}

function createRendererParameters(
  settings: NormalizedRendererSettings,
  canvas: HTMLCanvasElement | OffscreenCanvas | undefined,
): THREE.WebGLRendererParameters & WebGPURendererParameters {
  return {
    canvas,
    antialias: settings.antialias,
    alpha: settings.alpha,
    depth: settings.depth,
    stencil: settings.stencil,
    powerPreference: settings.powerPreference,
  };
}

function isWebGPUSupportedByDefault(): boolean {
  return !!(globalThis.navigator as { gpu?: unknown } | undefined)?.gpu;
}

async function createWebGPURenderer(
  parameters: WebGPURendererParameters,
  options: CreateRenderSurfaceOptions,
): Promise<RenderSurfaceRenderer> {
  if (options.webgpuFactory) {
    return options.webgpuFactory(parameters);
  }
  const module = await (options.importWebGPUModule?.() ??
    import("three/webgpu"));
  const WebGPURenderer = module.WebGPURenderer as unknown as new (
    parameters?: WebGPURendererParameters,
  ) => RenderSurfaceRenderer;
  return new WebGPURenderer(parameters);
}

function createWebGLRenderer(
  parameters: THREE.WebGLRendererParameters,
  options: CreateRenderSurfaceOptions,
): RenderSurfaceRenderer {
  return options.webglFactory?.(parameters) ?? new THREE.WebGLRenderer(parameters);
}

export async function createRenderSurface<
  R extends ComponentRegistry = ComponentRegistry,
>(
  runtime: RenderRuntime<R>,
  options: CreateRenderSurfaceOptions = {},
): Promise<RenderSurface<R>> {
  const settings = normalizeRendererSettings(options.settings);
  const parameters = createRendererParameters(settings, options.canvas);
  const pixelRatio = () => getRendererPixelRatio(settings);

  if (settings.backend === "webgpu") {
    const isSupported =
      options.isWebGPUSupported?.() ?? isWebGPUSupportedByDefault();
    if (!isSupported && !settings.fallbackToWebGL) {
      throw new Error("WebGPU renderer requested, but WebGPU is unavailable");
    }
    if (isSupported) {
      try {
        const renderer = await createWebGPURenderer(parameters, options);
        await renderer.init?.();
        applyRendererSettings(renderer, settings);
        return new RenderSurface(runtime, renderer, { pixelRatio }, "webgpu", settings);
      } catch (error) {
        if (!settings.fallbackToWebGL) {
          throw error;
        }
      }
    }
  }

  const renderer = createWebGLRenderer(parameters, options);
  applyRendererSettings(renderer, settings);
  return new RenderSurface(runtime, renderer, { pixelRatio }, "webgl", {
    ...settings,
    backend: "webgl",
  });
}

export function createWebGLRenderSurface<
  R extends ComponentRegistry = ComponentRegistry,
>(
  runtime: RenderRuntime<R>,
  parameters?: THREE.WebGLRendererParameters,
  options?: RenderSurfaceOptions,
): RenderSurface<R> {
  return new RenderSurface(
    runtime,
    new THREE.WebGLRenderer(parameters),
    options,
    "webgl",
  );
}
