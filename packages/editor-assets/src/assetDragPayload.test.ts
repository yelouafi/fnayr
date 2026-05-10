import { describe, expect, it } from "vitest";
import {
  assetTypeDragMime,
  assetTypeFromDragTypes,
  draggedAssetPayloadFromDataTransfer,
  draggedAssetPayloadType,
  draggedAssetPayloadUri,
  droppedAssetEntityName,
  isDraggedAssetPayloadCompatible,
  parseDraggedAssetPayload,
} from "./assetDragPayload";

function dataTransfer({
  data = "",
  types = [],
}: {
  data?: string;
  types?: string[];
}): Pick<DataTransfer, "getData" | "types"> {
  return {
    getData: (type: string) =>
      type === "application/x-fnayr-asset" ? data : "",
    types,
  } as Pick<DataTransfer, "getData" | "types">;
}

describe("parseDraggedAssetPayload", () => {
  it("returns null for invalid drag payloads", () => {
    expect(parseDraggedAssetPayload("not json")).toBeNull();
    expect(parseDraggedAssetPayload("[]")).toBeNull();
  });

  it("keeps known string fields and nullable type", () => {
    expect(
      parseDraggedAssetPayload(
        JSON.stringify({
          path: "models/robot.glb",
          uri: "asset:models-robot",
          sub: "node/RobotRoot",
          label: "RobotRoot",
          type: null,
          extra: true,
        })
      )
    ).toEqual({
      path: "models/robot.glb",
      uri: "asset:models-robot",
      sub: "node/RobotRoot",
      label: "RobotRoot",
      type: null,
    });
  });
});

describe("droppedAssetEntityName", () => {
  it("uses the file basename without extension", () => {
    expect(droppedAssetEntityName({ path: "models/robot.glb" })).toBe("robot");
  });

  it("lets subasset labels name the authored entity", () => {
    expect(
      droppedAssetEntityName({
        path: "models/robot.glb",
        label: "RobotRoot",
      })
    ).toBe("RobotRoot");
  });

  it("falls back to stable uri names when no path is present", () => {
    expect(droppedAssetEntityName({ uri: "asset:models-robot" })).toBe(
      "models-robot"
    );
  });

  it("uses the fallback for empty payloads", () => {
    expect(droppedAssetEntityName({})).toBe("Imported Asset");
  });
});

describe("asset type drag MIME helpers", () => {
  it("encodes known asset types for dragover-safe inspection", () => {
    expect(assetTypeDragMime("glb")).toBe(
      "application/x-fnayr-asset-type-glb"
    );
    expect(assetTypeDragMime("videoClip")).toBe(
      "application/x-fnayr-asset-type-videoclip"
    );
    expect(assetTypeDragMime("unknown")).toBeNull();
  });

  it("decodes asset type MIME entries from drag types", () => {
    expect(
      assetTypeFromDragTypes([
        "text/plain",
        "application/x-fnayr-asset-type-material",
      ])
    ).toBe("material");
    expect(
      assetTypeFromDragTypes([
        "application/x-fnayr-asset-type-videoclip",
      ])
    ).toBe("videoClip");
    expect(assetTypeFromDragTypes(["text/plain"])).toBeNull();
  });

  it("reads full payloads from DataTransfer before falling back to type MIME", () => {
    expect(
      draggedAssetPayloadFromDataTransfer(
        dataTransfer({
          data: JSON.stringify({
            path: "models/robot.glb",
            uri: "asset:models-robot",
            type: "glb",
          }),
          types: ["application/x-fnayr-asset-type-material"],
        })
      )
    ).toEqual({
      path: "models/robot.glb",
      uri: "asset:models-robot",
      type: "glb",
    });

    expect(
      draggedAssetPayloadFromDataTransfer(
        dataTransfer({
          types: ["application/x-fnayr-asset-type-texture"],
        })
      )
    ).toEqual({ type: "texture" });
    expect(draggedAssetPayloadFromDataTransfer(dataTransfer({}))).toBeNull();
  });

  it("derives payload uri, type, and compatibility", () => {
    expect(draggedAssetPayloadUri({ uri: "asset:albedo" })).toBe(
      "asset:albedo"
    );
    expect(draggedAssetPayloadUri({ path: "textures/albedo.png" })).toBe(
      "textures/albedo.png"
    );
    expect(draggedAssetPayloadType({ path: "textures/albedo.png" })).toBe(
      "texture"
    );
    expect(
      isDraggedAssetPayloadCompatible("texture", {
        path: "textures/albedo.png",
      })
    ).toBe(true);
    expect(
      isDraggedAssetPayloadCompatible("texture", {
        path: "models/robot.glb",
      })
    ).toBe(false);
    expect(
      isDraggedAssetPayloadCompatible("mesh", {
        path: "models/robot.glb",
        type: "glb",
        sub: "mesh/RobotMesh",
      })
    ).toBe(true);
  });
});
