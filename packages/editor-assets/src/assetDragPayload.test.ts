import { describe, expect, it } from "vitest";
import {
  assetTypeDragMime,
  assetTypeFromDragTypes,
  droppedAssetEntityName,
  parseDraggedAssetPayload,
} from "./assetDragPayload";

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
});
