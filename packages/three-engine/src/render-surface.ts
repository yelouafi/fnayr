import * as THREE from "three";
import type { ComponentRegistry } from "@fnayr/ecs";
import type { RenderRuntime } from "./runtime";

export type RenderSurfaceRenderer = {
  domElement?: HTMLCanvasElement;
  setPixelRatio(pixelRatio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose?(): void;
};

export type RenderSurfaceOptions = {
  pixelRatio?: number | (() => number);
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

export function createWebGLRenderSurface<
  R extends ComponentRegistry = ComponentRegistry,
>(
  runtime: RenderRuntime<R>,
  parameters?: THREE.WebGLRendererParameters,
  options?: RenderSurfaceOptions,
): RenderSurface<R> {
  return new RenderSurface(runtime, new THREE.WebGLRenderer(parameters), options);
}
