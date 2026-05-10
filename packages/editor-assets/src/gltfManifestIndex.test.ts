import { describe, expect, it } from "vitest";
import { indexGltfFile, indexGltfJson, readGlbJson } from "./gltfManifestIndex";

function createGlb(json: unknown): ArrayBuffer {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const buffer = new ArrayBuffer(12 + 8 + paddedJsonLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, buffer.byteLength, true);
  view.setUint32(12, paddedJsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  bytes.fill(0x20, 20 + jsonBytes.length);

  return buffer;
}

const fixture = {
  asset: {
    version: "2.0",
    generator: "fnayr-test",
  },
  scene: 0,
  scenes: [{ name: "Main", nodes: [0] }],
  nodes: [
    {
      name: "RobotRoot",
      mesh: 0,
      children: [1],
    },
    {
      name: "CameraMount",
      camera: 0,
    },
  ],
  meshes: [
    {
      name: "RobotMesh",
      primitives: [{ material: 0 }, { material: 1 }],
    },
  ],
  materials: [{ name: "Body" }, { name: "Glass" }],
  animations: [{ name: "Wave", channels: [{}], samplers: [{}, {}] }],
  cameras: [{ name: "ShotCam", type: "perspective" }],
  skins: [{ name: "Rig", joints: [0, 1] }],
  textures: [{ name: "BaseTexture", source: 0 }],
  images: [{ name: "BaseImage", mimeType: "image/png" }],
};

describe("gltf manifest indexing", () => {
  it("indexes glTF JSON sub-assets into manifest metadata", () => {
    const index = indexGltfJson(fixture, "glb");

    expect(index).toMatchObject({
      version: 1,
      source: "glb",
      asset: {
        version: "2.0",
        generator: "fnayr-test",
      },
      defaultScene: 0,
      counts: {
        scene: 1,
        node: 2,
        mesh: 1,
        material: 2,
        animation: 1,
        camera: 1,
        skin: 1,
        texture: 1,
        image: 1,
      },
    });
    expect(index.subAssets).toContainEqual(
      expect.objectContaining({
        id: "mesh/RobotMesh",
        kind: "mesh",
        index: 0,
        label: "RobotMesh",
        primitiveCount: 2,
        materialIndices: [0, 1],
      })
    );
    expect(index.subAssets).toContainEqual(
      expect.objectContaining({
        id: "node/RobotRoot",
        kind: "node",
        index: 0,
        label: "RobotRoot",
        mesh: 0,
        children: [1],
      })
    );
    expect(index.subAssets).toContainEqual(
      expect.objectContaining({
        id: "camera/ShotCam",
        kind: "camera",
        index: 0,
        label: "ShotCam",
        cameraType: "perspective",
      })
    );
  });

  it("uses duplicate-safe name-based ids with numeric fallback for unnamed entries", () => {
    const index = indexGltfJson({
      nodes: [
        { name: "Arm" },
        { name: "Arm" },
        {},
        { name: "Arm" },
      ],
      meshes: [{ name: "Body Mesh" }, { name: "Body Mesh" }, {}],
    });

    expect(
      index.subAssets
        .filter((subAsset) => subAsset.kind === "node")
        .map((subAsset) => subAsset.id)
    ).toEqual(["node/Arm", "node/Arm-2", "node/2", "node/Arm-3"]);
    expect(
      index.subAssets
        .filter((subAsset) => subAsset.kind === "mesh")
        .map((subAsset) => subAsset.id)
    ).toEqual(["mesh/Body%20Mesh", "mesh/Body%20Mesh-2", "mesh/2"]);
  });

  it("falls back to index ids when names would be ambiguous", () => {
    const index = indexGltfJson({
      nodes: [
        { name: "Arm" },
        { name: "Arm" },
        { name: "Arm-2" },
        { name: "0" },
      ],
    });

    expect(
      index.subAssets
        .filter((subAsset) => subAsset.kind === "node")
        .map((subAsset) => subAsset.id)
    ).toEqual(["node/Arm", "node/Arm-2", "node/2", "node/3"]);
  });

  it("indexes node local transforms for hierarchy authoring", () => {
    const index = indexGltfJson({
      nodes: [
        {
          name: "Body",
          translation: [1, 2, 3],
          rotation: [0, 0.707, 0, 0.707],
          scale: [2, 2, 2],
        },
        {
          name: "MatrixNode",
          matrix: [
            2, 0, 0, 0,
            0, 3, 0, 0,
            0, 0, 4, 0,
            5, 6, 7, 1,
          ],
        },
      ],
    });

    expect(index.subAssets).toContainEqual(
      expect.objectContaining({
        id: "node/Body",
        translation: [1, 2, 3],
        rotation: [0, 0.707, 0, 0.707],
        scale: [2, 2, 2],
      })
    );
    expect(index.subAssets).toContainEqual(
      expect.objectContaining({
        id: "node/MatrixNode",
        translation: [5, 6, 7],
        rotation: [0, 0, 0, 1],
        scale: [2, 3, 4],
      })
    );
  });

  it("reads the JSON chunk from a GLB buffer", () => {
    expect(readGlbJson(createGlb(fixture))).toEqual(fixture);
  });

  it("indexes GLB files", async () => {
    const file = new File([createGlb(fixture)], "robot.glb", {
      type: "model/gltf-binary",
    });

    await expect(indexGltfFile(file)).resolves.toMatchObject({
      source: "glb",
      counts: {
        node: 2,
        mesh: 1,
        material: 2,
      },
    });
  });

  it("rejects invalid GLB buffers", () => {
    expect(() => readGlbJson(new ArrayBuffer(8))).toThrow("GLB is too small");
    const invalid = createGlb(fixture);
    new DataView(invalid).setUint32(0, 0, true);
    expect(() => readGlbJson(invalid)).toThrow("Invalid GLB magic");
  });
});
