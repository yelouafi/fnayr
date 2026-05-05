import { expect, test, type Page } from "@playwright/test";

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64"
);

function createGlb(json: unknown): Buffer {
  const jsonBytes = Buffer.from(JSON.stringify(json), "utf8");
  const paddedJsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const buffer = Buffer.alloc(12 + 8 + paddedJsonLength, 0x20);

  buffer.writeUInt32LE(0x46546c67, 0);
  buffer.writeUInt32LE(2, 4);
  buffer.writeUInt32LE(buffer.byteLength, 8);
  buffer.writeUInt32LE(paddedJsonLength, 12);
  buffer.writeUInt32LE(0x4e4f534a, 16);
  jsonBytes.copy(buffer, 20);

  return buffer;
}

const robotGlb = createGlb({
  asset: { version: "2.0", generator: "fnayr-e2e" },
  scene: 0,
  scenes: [{ name: "Main", nodes: [0] }],
  nodes: [{ name: "RobotRoot", mesh: 0 }],
  meshes: [{ name: "RobotMesh", primitives: [{ material: 0 }] }],
  materials: [{ name: "RobotPaint" }],
  animations: [{ name: "Idle", channels: [{}], samplers: [{}] }],
});

async function waitForEditor(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => {
    const editor = (window as any).__editor;
    return Boolean(editor?.projectFolder?.isOpen);
  });
}

test("imports assets through the editor catalog and authors stable asset refs", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByTitle("Add assets").click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "albedo.png",
    mimeType: "image/png",
    buffer: onePixelPng,
  });

  await expect
    .poll(
      async () => {
        const res = await request.get("/api/assets/file/assets/asset-manifest.json");
        if (!res.ok()) {
          return null;
        }
        const manifest = await res.json();
        return manifest.assets.find(
          (entry: { uri?: string }) => entry.uri === "textures/albedo.png"
        );
      },
      { timeout: 5_000 }
    )
    .toMatchObject({
      id: "textures-albedo",
      label: "albedo",
      type: "texture",
      uri: "textures/albedo.png",
    });

  await page.getByTestId("asset-folder-textures").click();
  const assetEntry = page.getByTestId("asset-entry-textures-albedo-png");
  await expect(assetEntry).toBeVisible();

  await page.getByText("Box", { exact: true }).click();
  await page.getByText("MeshRenderer", { exact: true }).click();

  const baseColorTextureField = page
    .locator('[data-schema-field="baseColorTexture"]')
    .first();
  await baseColorTextureField.scrollIntoViewIfNeeded();
  await baseColorTextureField.locator('input[type="checkbox"]').check();

  const dropzone = page.getByTestId("asset-ref-dropzone-texture").first();
  await dropzone.scrollIntoViewIfNeeded();
  await assetEntry.scrollIntoViewIfNeeded();
  await assetEntry.dragTo(dropzone);

  await expect(page.getByTestId("asset-ref-uri-texture").first()).toHaveValue(
    "asset:textures-albedo"
  );
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "MeshRenderer").material
          .baseColorTexture.uri;
      })
    )
    .toBe("asset:textures-albedo");

  await page.reload();
  await page.waitForFunction(() => {
    const editor = (window as any).__editor;
    return (
      editor?.projectFolder?.isOpen &&
      editor.assetManifestStore.getEntry("textures-albedo")?.uri ===
        "textures/albedo.png"
    );
  });

  const resolvedUri = await page.evaluate(async () => {
    const editor = (window as any).__editor;
    return editor.assetManager.uriResolver("asset:textures-albedo", {
      type: "texture",
    });
  });
  expect(resolvedUri).toBe("/api/assets/file/textures/albedo.png");
});

test("indexes GLB sub-assets into the asset manifest", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByTitle("Add assets").click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "robot.glb",
    mimeType: "model/gltf-binary",
    buffer: robotGlb,
  });

  await expect
    .poll(
      async () => {
        const res = await request.get("/api/assets/file/assets/asset-manifest.json");
        if (!res.ok()) {
          return null;
        }
        const manifest = await res.json();
        return manifest.assets.find(
          (entry: { uri?: string }) => entry.uri === "models/robot.glb"
        );
      },
      { timeout: 5_000 }
    )
    .toMatchObject({
      id: "models-robot",
      type: "glb",
      uri: "models/robot.glb",
      meta: {
        gltf: {
          version: 1,
          source: "glb",
          asset: {
            version: "2.0",
            generator: "fnayr-e2e",
          },
          counts: {
            scene: 1,
            node: 1,
            mesh: 1,
            material: 1,
            animation: 1,
          },
          subAssets: expect.arrayContaining([
            expect.objectContaining({
              id: "node/RobotRoot",
              kind: "node",
              index: 0,
              label: "RobotRoot",
              mesh: 0,
            }),
            expect.objectContaining({
              id: "mesh/RobotMesh",
              kind: "mesh",
              index: 0,
              label: "RobotMesh",
              primitiveCount: 1,
              materialIndices: [0],
            }),
            expect.objectContaining({
              id: "material/RobotPaint",
              kind: "material",
              index: 0,
              label: "RobotPaint",
            }),
            expect.objectContaining({
              id: "animation/Idle",
              kind: "animation",
              index: 0,
              label: "Idle",
              channelCount: 1,
            }),
          ]),
        },
      },
    });

  await page.getByTestId("asset-folder-models").click();
  const robotEntry = page.getByTestId("asset-entry-models-robot-glb");
  await expect(robotEntry).toBeVisible();
  await page.getByTestId("asset-contents-toggle-models-robot-glb").click();

  const nodeSubAsset = page.getByTestId(
    "asset-subasset-models-robot-glb-node-RobotRoot"
  );
  const meshSubAsset = page.getByTestId(
    "asset-subasset-models-robot-glb-mesh-RobotMesh"
  );
  await expect(nodeSubAsset).toBeVisible();
  await expect(meshSubAsset).toBeVisible();

  await nodeSubAsset.dragTo(page.getByTestId("viewport"));
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "ModelRenderer")?.asset;
      })
    )
    .toMatchObject({
      uri: "asset:models-robot",
      sub: "node/RobotRoot",
    });

  await page.getByTitle("Add entity").click();
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await page.getByText("ModelRenderer", { exact: true }).click();

  const glbDropzone = page.getByTestId("asset-ref-dropzone-glb").first();
  await glbDropzone.scrollIntoViewIfNeeded();
  await meshSubAsset.scrollIntoViewIfNeeded();
  await meshSubAsset.dragTo(glbDropzone);

  await expect(page.getByTestId("asset-ref-uri-glb").first()).toHaveValue(
    "asset:models-robot"
  );
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "ModelRenderer")?.asset;
      })
    )
    .toMatchObject({
      uri: "asset:models-robot",
      sub: "mesh/RobotMesh",
    });
});
