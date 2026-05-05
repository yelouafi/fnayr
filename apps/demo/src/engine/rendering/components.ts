import { s, defineSchema } from "../schema";
import {
  AmbientLight,
  ActiveCamera,
  Background,
  DirectionalLight,
  MeshRenderer,
  ModelRenderer,
  OrthographicCamera,
  PointLight,
  PerspectiveCamera,
  RendererSettings,
  SpotLight,
  Transform3D,
} from "@fnayr/three-engine";

export {
  AmbientLight,
  ActiveCamera,
  Background,
  DirectionalLight,
  MeshRenderer,
  ModelRenderer,
  OrthographicCamera,
  PointLight,
  PerspectiveCamera,
  RendererSettings,
  SpotLight,
  Transform3D,
  colorRgbTuple,
  colorTuple,
} from "@fnayr/three-engine";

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

export const renderingResources = {
  LoadingState,
  RendererSettings,
} as const;

export const Meta = defineSchema(
  s.object({
    name: s.string({ default: "" }),
  })
);

export const renderingRegistry = {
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
