import {
  defineSchema,
  s,
  type InferSchema,
} from "@fnayr/ecs";

const finiteNumber = s.number({ finite: true });
const colorChannel = s.number({ finite: true, min: 0, max: 1 });

export const vec3Schema = defineSchema(
  s.tuple([finiteNumber, finiteNumber, finiteNumber])
);

export const quatIdentitySchema = defineSchema({
  ...s.tuple([
    s.number({ finite: true, default: 0 }),
    s.number({ finite: true, default: 0 }),
    s.number({ finite: true, default: 0 }),
    s.number({ finite: true, default: 1 }),
  ]),
  meta: { kind: "euler" },
});

export const scaleVec3Schema = defineSchema(
  s.tuple([
    s.number({ finite: true, default: 1 }),
    s.number({ finite: true, default: 1 }),
    s.number({ finite: true, default: 1 }),
  ])
);

export const colorTuple = defineSchema({
  ...s.tuple([
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 1 }),
  ]),
  meta: { kind: "color" },
});

export const colorRgbTuple = defineSchema({
  ...s.tuple([
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
    s.number({ finite: true, min: 0, max: 1, default: 0.8 }),
  ]),
  meta: { kind: "color" },
});

export const TextureAssetRef = defineSchema({
  ...s.object({
    kind: s.literal("asset"),
    type: s.literal("texture"),
    uri: s.string(),
    sub: {
      ...s.optional(s.string()),
      meta: { hidden: true },
    },
    options: {
      ...s.optional(s.object({}, { allowUnknown: true })),
      meta: { hidden: true },
    },
  }),
  meta: { kind: "assetRef" },
});

export const Transform3D = defineSchema(
  s.object({
    position: vec3Schema,
    rotation: quatIdentitySchema,
    scale: scaleVec3Schema,
  })
);

const BoxGeometry = s.object({
  kind: s.literal("box"),
  width: s.number({ finite: true, default: 1 }),
  height: s.number({ finite: true, default: 1 }),
  depth: s.number({ finite: true, default: 1 }),
});

const SphereGeometry = s.object({
  kind: s.literal("sphere"),
  radius: s.number({ finite: true, default: 0.5 }),
  widthSegments: s.number({ integer: true, default: 32 }),
  heightSegments: s.number({ integer: true, default: 16 }),
});

const PlaneGeometry = s.object({
  kind: s.literal("plane"),
  width: s.number({ finite: true, default: 1 }),
  height: s.number({ finite: true, default: 1 }),
});

export const MeshAssetRef = defineSchema({
  ...s.object({
    kind: s.literal("asset"),
    type: s.literal("mesh"),
    uri: s.string(),
    sub: {
      ...s.optional(s.string()),
      meta: { hidden: true },
    },
    options: {
      ...s.optional(s.object({}, { allowUnknown: true })),
      meta: { hidden: true },
    },
  }),
  meta: { kind: "assetRef" },
});

export const PrimitiveGeometry = defineSchema(
  s.tagged("kind", {
    box: BoxGeometry,
    sphere: SphereGeometry,
    plane: PlaneGeometry,
  })
);

export const MeshGeometry = defineSchema(
  s.tagged("kind", {
    box: BoxGeometry,
    sphere: SphereGeometry,
    plane: PlaneGeometry,
    asset: MeshAssetRef,
  })
);

export const StandardMaterial = defineSchema(
  s.object({
    kind: s.literal("standard"),
    color: colorTuple,
    roughness: s.number({ finite: true, min: 0, max: 1, default: 0.5 }),
    metalness: s.number({ finite: true, min: 0, max: 1, default: 0 }),
    baseColorTexture: s.optional(TextureAssetRef),
    normalTexture: s.optional(TextureAssetRef),
    roughnessTexture: s.optional(TextureAssetRef),
    metalnessTexture: s.optional(TextureAssetRef),
    emissiveTexture: s.optional(TextureAssetRef),
  })
);

export const MaterialAssetRef = defineSchema({
  ...s.object({
    kind: s.literal("material"),
    type: s.literal("material"),
    uri: s.string(),
    sub: {
      ...s.optional(s.string()),
      meta: { hidden: true },
    },
    options: {
      ...s.optional(s.object({}, { allowUnknown: true })),
      meta: { hidden: true },
    },
  }),
  meta: { kind: "assetRef" },
});

export const MaterialGraph = defineSchema(
  s.tagged("kind", {
    standard: StandardMaterial,
    material: MaterialAssetRef,
  })
);

export const GlbAssetOptions = defineSchema(
  s.object(
    {
      materialOverrides: s.optional(s.map(MaterialGraph)),
    },
    { allowUnknown: true }
  )
);

export const GlbAssetRef = defineSchema({
  ...s.object({
    kind: s.literal("asset"),
    type: s.literal("glb"),
    uri: s.string(),
    sub: {
      ...s.optional(s.string()),
      meta: { hidden: true },
    },
    options: {
      ...s.optional(GlbAssetOptions),
      meta: { hidden: true },
    },
  }),
  meta: { kind: "assetRef" },
});

export const MeshRenderer = defineSchema(
  s.object({
    geometry: MeshGeometry,
    material: MaterialGraph,
    castShadow: s.boolean({ default: false }),
    receiveShadow: s.boolean({ default: false }),
  })
);

export const ModelRenderer = defineSchema(
  s.object({
    asset: GlbAssetRef,
    castShadow: s.optional(s.boolean({ default: false })),
    receiveShadow: s.optional(s.boolean({ default: false })),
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

export const PerspectiveCamera = defineSchema(
  s.object({
    fov: s.number({ finite: true, min: 1, max: 179, default: 60 }),
    near: s.number({ finite: true, min: 0.0001, default: 0.1 }),
    far: s.number({ finite: true, min: 0.0001, default: 100 }),
    zoom: s.number({ finite: true, min: 0.0001, default: 1 }),
  })
);

export const OrthographicCamera = defineSchema(
  s.object({
    left: s.number({ finite: true, default: -1 }),
    right: s.number({ finite: true, default: 1 }),
    top: s.number({ finite: true, default: 1 }),
    bottom: s.number({ finite: true, default: -1 }),
    near: s.number({ finite: true, min: 0.0001, default: 0.1 }),
    far: s.number({ finite: true, min: 0.0001, default: 1000 }),
    zoom: s.number({ finite: true, min: 0.0001, default: 1 }),
  })
);

export const ActiveCamera = defineSchema(s.tag());

export const RendererPixelRatio = defineSchema(
  s.object({
    mode: s.enum(["device", "fixed", "none"] as const, { default: "device" }),
    value: s.number({ finite: true, min: 0.1, max: 8, default: 1 }),
  })
);

export const RendererSettings = defineSchema(
  s.object({
    backend: s.enum(["webgl", "webgpu"] as const, { default: "webgl" }),
    antialias: s.boolean({ default: true }),
    alpha: s.boolean({ default: false }),
    depth: s.boolean({ default: true }),
    stencil: s.boolean({ default: false }),
    powerPreference: s.enum(
      ["default", "high-performance", "low-power"] as const,
      { default: "high-performance" },
    ),
    shadows: s.boolean({ default: false }),
    shadowMapType: s.enum(["basic", "pcf", "pcf-soft", "vsm"] as const, {
      default: "pcf",
    }),
    outputColorSpace: s.enum(["srgb", "linear"] as const, {
      default: "srgb",
    }),
    toneMapping: s.enum(
      ["none", "linear", "reinhard", "cineon", "aces", "agx", "neutral"] as const,
      { default: "none" },
    ),
    toneMappingExposure: s.number({ finite: true, min: 0, default: 1 }),
    pixelRatio: RendererPixelRatio,
    fallbackToWebGL: s.boolean({ default: true }),
  })
);

export const threeEngineRegistry = {
  Transform3D,
  MeshRenderer,
  ModelRenderer,
  DirectionalLight,
  AmbientLight,
  PointLight,
  SpotLight,
  Background,
  PerspectiveCamera,
  OrthographicCamera,
  ActiveCamera,
} as const;

export const threeEngineResources = {
  RendererSettings,
} as const;

export type Vec3 = InferSchema<typeof vec3Schema>;
export type Quat = InferSchema<typeof quatIdentitySchema>;
export type ColorRgba = InferSchema<typeof colorTuple>;
export type ColorRgb = InferSchema<typeof colorRgbTuple>;
export type TextureAssetRefData = InferSchema<typeof TextureAssetRef>;
export type GlbAssetOptionsData = InferSchema<typeof GlbAssetOptions>;
export type GlbAssetRefData = InferSchema<typeof GlbAssetRef>;
export type Transform3DData = InferSchema<typeof Transform3D>;
export type MeshAssetRefData = InferSchema<typeof MeshAssetRef>;
export type PrimitiveGeometryData = InferSchema<typeof PrimitiveGeometry>;
export type MeshGeometryData = InferSchema<typeof MeshGeometry>;
export type StandardMaterialData = InferSchema<typeof StandardMaterial>;
export type MaterialAssetRefData = InferSchema<typeof MaterialAssetRef>;
export type MaterialGraphData = InferSchema<typeof MaterialGraph>;
export type MeshRendererData = InferSchema<typeof MeshRenderer>;
export type ModelRendererData = InferSchema<typeof ModelRenderer>;
export type DirectionalLightData = InferSchema<typeof DirectionalLight>;
export type AmbientLightData = InferSchema<typeof AmbientLight>;
export type PointLightData = InferSchema<typeof PointLight>;
export type SpotLightData = InferSchema<typeof SpotLight>;
export type BackgroundData = InferSchema<typeof Background>;
export type PerspectiveCameraData = InferSchema<typeof PerspectiveCamera>;
export type OrthographicCameraData = InferSchema<typeof OrthographicCamera>;
export type ActiveCameraData = InferSchema<typeof ActiveCamera>;
export type RendererPixelRatioData = InferSchema<typeof RendererPixelRatio>;
export type RendererSettingsData = InferSchema<typeof RendererSettings>;
