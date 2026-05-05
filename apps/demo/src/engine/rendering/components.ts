import { s, defineSchema } from "../schema";
import { assetRef } from "../asset";
import { MeshRenderer, Transform3D } from "@fnayr/three-engine";

/** RGBA color tuple with default opaque light gray [0.8, 0.8, 0.8, 1.0] */
export const colorTuple = defineSchema({
  ...s.tuple([
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 1.0 }),
  ]),
  meta: { kind: "color" },
});

/** RGB color tuple (no alpha) with default light gray [0.8, 0.8, 0.8] */
export const colorRgbTuple = defineSchema({
  ...s.tuple([
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
  ]),
  meta: { kind: "color" },
});

export const ModelVisual = defineSchema(
  s.object({
    asset: assetRef("glb", { hidden: ["sub", "options"] }),
  })
);

export const Spin = defineSchema(
  s.object({
    speed: s.number({ default: 1 }),
  })
);

export const DirectionalLight = defineSchema(
  s.object({
    color: colorTuple,
    intensity: s.number({ default: 1, min: 0 }),
  })
);

export const AmbientLight = defineSchema(
  s.object({
    color: colorTuple,
    intensity: s.number({ default: 1, min: 0 }),
  })
);

export const PointLight = defineSchema(
  s.object({
    color: colorTuple,
    intensity: s.number({ default: 1, min: 0 }),
    distance: s.number({ default: 0, min: 0 }),
    decay: s.number({ default: 2, min: 0 }),
  })
);

export const SpotLight = defineSchema(
  s.object({
    color: colorTuple,
    intensity: s.number({ default: 1 }),
    distance: s.number({ default: 0 }),
    angle: s.number({ default: Math.PI / 3 }),
    penumbra: s.number({ default: 0 }),
    decay: s.number({ default: 2 }),
    castShadow: s.boolean({ default: false }),
    showHelper: s.boolean({ default: false }),
  })
);

export const Background = defineSchema(
  s.object({
    color: colorRgbTuple,
    intensity: s.number({ default: 1, min: 0 }),
    blurriness: s.number({ default: 0, min: 0, max: 1 }),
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
  ModelVisual,
  Spin,
  DirectionalLight,
  AmbientLight,
  PointLight,
  SpotLight,
  Background,
} as const;
