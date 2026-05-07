import { describe, expect, it } from "vitest";
import type { ModelRendererData } from "@fnayr/three-engine";
import { worldFromJson, worldToJson } from "../ecs/bridge";
import { createWorld } from "../ecs/world";
import { renderingRegistry } from "./components";

describe("ModelRenderer material override serialization", () => {
  it("round-trips GLB material overrides through world JSON", () => {
    const world = createWorld(renderingRegistry);
    const entity = world.createEntity();
    const modelRenderer: ModelRendererData = {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "asset:models-robot",
        sub: "node/RobotRoot",
        options: {
          materialOverrides: {
            "mesh/RobotMesh": {
              kind: "standard",
              color: [0.2, 0.4, 0.8, 1] as [
                number,
                number,
                number,
                number,
              ],
              roughness: 0.25,
              metalness: 0.75,
              baseColorTexture: {
                kind: "asset",
                type: "texture",
                uri: "asset:textures-robot-albedo",
              },
            },
            "mesh/Wheel-2": {
              kind: "material",
              type: "material",
              uri: "asset:materials-painted-metal",
            },
          },
        },
      },
      castShadow: true,
      receiveShadow: false,
    };

    world.setComponent(entity, "ModelRenderer", modelRenderer);

    const serialized = worldToJson(renderingRegistry, world);
    expect(serialized.issues).toEqual([]);
    expect(serialized.json).toEqual({
      version: 1,
      entities: [
        {
          id: entity,
          components: {
            ModelRenderer: modelRenderer,
          },
        },
      ],
    });

    const parsed = worldFromJson(renderingRegistry, serialized.json);
    expect(parsed.issues).toEqual([]);
    expect(parsed.world.getComponent(entity, "ModelRenderer")).toEqual(
      modelRenderer
    );
  });

  it("loads older GLB asset options with host-specific fields", () => {
    const json = {
      version: 1,
      entities: [
        {
          id: 1,
          components: {
            ModelRenderer: {
              asset: {
                kind: "asset",
                type: "glb",
                uri: "asset:models-robot",
                options: {
                  quality: "preview",
                  decoder: "meshopt",
                },
              },
            },
          },
        },
      ],
    };

    const parsed = worldFromJson(renderingRegistry, json);
    expect(parsed.issues).toEqual([]);
    expect(parsed.world.getComponent(1, "ModelRenderer")).toEqual(
      json.entities[0].components.ModelRenderer
    );

    const serialized = worldToJson(renderingRegistry, parsed.world);
    expect(serialized.issues).toEqual([]);
    const serializedModelRenderer = serialized.json.entities[0].components
      .ModelRenderer as unknown as ModelRendererData;
    expect(serializedModelRenderer.asset.options).toEqual({
      quality: "preview",
      decoder: "meshopt",
    });
  });
});
