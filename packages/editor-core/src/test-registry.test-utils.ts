import { s } from "@fnayr/ecs";
import { editorStateRegistry, editorStateResources } from "./editor-state";

const vec3 = s.tuple([
  s.number({ finite: true }),
  s.number({ finite: true }),
  s.number({ finite: true }),
]);

const quat = s.tuple([
  s.number({ finite: true }),
  s.number({ finite: true }),
  s.number({ finite: true }),
  s.number({ finite: true }),
]);

export const testRegistry = {
  ...editorStateRegistry,
  Meta: s.object({
    name: s.string({ default: "" }),
  }),
  Transform3D: s.object({
    position: vec3,
    rotation: quat,
    scale: vec3,
  }),
  MeshRenderer: s.object({}, { allowUnknown: true }),
  ModelRenderer: s.object({}, { allowUnknown: true }),
  PerspectiveCamera: s.object({
    fov: s.number({ default: 60 }),
    near: s.number({ default: 0.1 }),
    far: s.number({ default: 100 }),
    zoom: s.number({ default: 1 }),
  }),
  ActiveCamera: s.tag(),
} as const;

export const testResources = {
  ...editorStateResources,
  LoadingState: s.object({
    pending: s.number({ integer: true, default: 0 }),
    ready: s.number({ integer: true, default: 0 }),
    failed: s.number({ integer: true, default: 0 }),
    total: s.number({ integer: true, default: 0 }),
    blockGameplay: s.boolean({ default: false }),
  }),
} as const;
