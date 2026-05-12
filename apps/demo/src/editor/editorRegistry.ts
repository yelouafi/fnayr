import { defineSchema, s } from "@fnayr/ecs";
import {
  editorStateRegistry,
  editorStateResources,
} from "@fnayr/editor-core";
import {
  ActiveCamera,
  AmbientLight,
  Background,
  DirectionalLight,
  MeshRenderer,
  ModelRenderer,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  RendererSettings,
  SpotLight,
  Transform3D,
} from "@fnayr/three-engine";

export {
  ActiveCamera,
  AmbientLight,
  Background,
  DirectionalLight,
  MeshRenderer,
  ModelRenderer,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  RendererSettings,
  SpotLight,
  Transform3D,
  colorRgbTuple,
  colorTuple,
} from "@fnayr/three-engine";

export const Meta = defineSchema(
  s.object({
    name: s.string({ default: "" }),
  })
);

export const Spin = defineSchema(
  s.object({
    speed: s.number({ default: 1 }),
  })
);

export const LoadingState = defineSchema(
  s.object({
    pending: s.number({ integer: true, default: 0 }),
    ready: s.number({ integer: true, default: 0 }),
    failed: s.number({ integer: true, default: 0 }),
    total: s.number({ integer: true, default: 0 }),
    blockGameplay: s.boolean({ default: false }),
  })
);

export const editorResources = {
  ...editorStateResources,
  LoadingState,
  RendererSettings,
} as const;

export const editorRegistry = {
  ...editorStateRegistry,
  Meta,
  Transform3D,
  MeshRenderer,
  ModelRenderer,
  Spin,
  DirectionalLight,
  AmbientLight,
  PointLight,
  SpotLight,
  Background,
  PerspectiveCamera,
  OrthographicCamera,
  ActiveCamera,
} as const;

export type EditorRegistry = typeof editorRegistry;
export type EditorResources = typeof editorResources;
