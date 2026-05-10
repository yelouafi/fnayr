import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

const soldierGlbPath = fileURLToPath(
  new URL("../../apps/demo/public/models/Soldier (4).glb", import.meta.url)
);

const paintedMaterialJson = Buffer.from(
  JSON.stringify({
    material: {
      kind: "standard",
      color: [0.2, 0.4, 0.8, 1],
      roughness: 0.25,
      metalness: 0.75,
    },
  }),
  "utf8"
);

async function waitForEditor(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => {
    const editor = (window as any).__editor;
    return Boolean(editor?.projectFolder?.isOpen);
  });
}

async function openModelRenderer(page: Page) {
  const glbDropzone = page.getByTestId("asset-ref-dropzone-glb").first();
  if (!(await glbDropzone.isVisible().catch(() => false))) {
    await page.getByTestId("component-header-ModelRenderer").click();
  }
  await expect(glbDropzone).toBeVisible();
}

test("resizes the assets panel", async ({ page }) => {
  await waitForEditor(page);

  const panel = page.getByTestId("asset-browser");
  const handle = page.getByTestId("asset-browser-resize-handle");
  const rightSidebar = page.getByTestId("right-sidebar");
  const main = page.getByTestId("editor-main");
  const rail = page.getByTestId("asset-browser-rail");
  const contents = page.getByTestId("asset-browser-contents");
  await expect(panel).toBeVisible();
  await expect(handle).toBeVisible();
  await expect(rail).toBeVisible();
  await expect(contents).toBeVisible();

  const panelBox = await panel.boundingBox();
  const sidebarBox = await rightSidebar.boundingBox();
  const mainBox = await main.boundingBox();
  const railBox = await rail.boundingBox();
  const contentsBox = await contents.boundingBox();
  if (!panelBox || !sidebarBox || !mainBox || !railBox || !contentsBox) {
    throw new Error("Editor dock layout was not measurable");
  }
  expect(panelBox.width).toBeGreaterThan(sidebarBox.width * 2);
  expect(panelBox.y).toBeGreaterThanOrEqual(mainBox.y + mainBox.height - 1);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(sidebarBox.x + 1);
  expect(sidebarBox.y + sidebarBox.height).toBeGreaterThanOrEqual(
    panelBox.y + panelBox.height - 1
  );
  expect(contentsBox.x).toBeGreaterThan(railBox.x + railBox.width - 1);
  expect(contentsBox.width).toBeGreaterThan(railBox.width * 3);

  const initialHeight = await panel.evaluate((el) =>
    Math.round(el.getBoundingClientRect().height)
  );
  const handleBox = await handle.boundingBox();
  if (!handleBox) {
    throw new Error("Assets resize handle was not measurable");
  }

  const x = handleBox.x + handleBox.width / 2;
  const y = handleBox.y + handleBox.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 90);
  await page.mouse.up();

  await expect
    .poll(async () =>
      panel.evaluate((el) => Math.round(el.getBoundingClientRect().height))
    )
    .toBeGreaterThan(initialHeight + 40);

  await handle.focus();
  await handle.press("Home");
  await expect
    .poll(async () =>
      panel.evaluate((el) => Math.round(el.getBoundingClientRect().height))
    )
    .toBeLessThanOrEqual(130);

  await handle.press("End");
  await expect
    .poll(async () =>
      panel.evaluate((el) => Math.round(el.getBoundingClientRect().height))
    )
    .toBeGreaterThan(200);
});

test("seeds default scene mesh materials as material assets", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return null;
      }
      const manifest = await res.json();
      return ["Box Material", "Ground Material", "Default Material"].map(
        (label) =>
          manifest.assets.find((entry: { label?: string }) => entry.label === label)
            ?.uri ?? null
      );
    })
    .toEqual([
      "materials/box.material.json",
      "materials/ground.material.json",
      "materials/default.material.json",
    ]);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const materials: Record<string, unknown> = {};
        editor.world.forEachEntity((entity: number) => {
          const meta = editor.world.getComponent(entity, "Meta");
          if (meta?.name === "Box" || meta?.name === "Ground") {
            materials[meta.name] =
              editor.world.getComponent(entity, "MeshRenderer")?.material ??
              null;
          }
        });
        return materials;
      })
    )
    .toMatchObject({
      Box: {
        kind: "material",
        type: "material",
        uri: "asset:materials-box-material",
      },
      Ground: {
        kind: "material",
        type: "material",
        uri: "asset:materials-ground-material",
      },
    });
});

test("extracts embedded mesh materials into material assets", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  await page.evaluate(() => {
    const editor = (window as any).__editor;
    editor.world.forEachEntity((entity: number) => {
      const meta = editor.world.getComponent(entity, "Meta");
      if (meta?.name !== "Box") {
        return;
      }
      const renderer = editor.world.getComponent(entity, "MeshRenderer");
      editor.world.setComponent(entity, "MeshRenderer", {
        ...renderer,
        material: {
          kind: "standard",
          color: [0.9, 0.15, 0.15, 1],
          roughness: 0.5,
          metalness: 0,
        },
      });
      editor.store.selectEntity(entity);
    });
  });

  await page.getByRole("button", { name: "Box", exact: true }).click();
  await page.getByTestId("component-header-MeshRenderer").click();
  await expect(page.getByTestId("mesh-renderer-material-summary")).toHaveText(
    "Embedded standard"
  );

  const extractButton = page.getByTestId("mesh-renderer-material-slot-extract");
  await expect(extractButton).toBeVisible();
  await extractButton.click();

  await expect(page.getByTestId("material-asset-editor")).toBeVisible();
  await expect(page.getByTestId("material-asset-fields")).toBeVisible();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "MeshRenderer")?.material;
      })
    )
    .toMatchObject({
      kind: "material",
      type: "material",
    });

  const materialRef = await page.evaluate(() => {
    const editor = (window as any).__editor;
    const entity = editor.store.getSelectedEntity();
    return editor.world.getComponent(entity, "MeshRenderer")?.material;
  });
  expect(materialRef.uri).toMatch(/^asset:materials-/);

  await expect
    .poll(
      async () => {
        const res = await request.get("/api/assets/file/assets/asset-manifest.json");
        if (!res.ok()) {
          return null;
        }
        const manifest = await res.json();
        return (
          manifest.assets.find(
            (entry: { id?: string }) => `asset:${entry.id}` === materialRef.uri
          ) ?? null
        );
      },
      { timeout: 5_000 }
    )
    .toMatchObject({
      type: "material",
      label: "Material",
    });

  const manifestRes = await request.get("/api/assets/file/assets/asset-manifest.json");
  const manifest = await manifestRes.json();
  const manifestEntry = manifest.assets.find(
    (entry: { id?: string }) => `asset:${entry.id}` === materialRef.uri
  );
  expect(manifestEntry).toBeDefined();
  const materialRes = await request.get(`/api/assets/file/${manifestEntry.uri}`);
  expect(materialRes.ok()).toBe(true);
  await expect(materialRes.json()).resolves.toMatchObject({
    material: {
      kind: "standard",
      color: [0.9, 0.15, 0.15, 1],
      roughness: 0.5,
      metalness: 0,
    },
  });

  await page.getByTitle("Close material").click();
  await page.getByTestId("toolbar-undo").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "MeshRenderer")?.material;
      })
    )
    .toMatchObject({
      kind: "standard",
      color: [0.9, 0.15, 0.15, 1],
    });

  await page.getByTestId("toolbar-redo").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "MeshRenderer")?.material;
      })
    )
    .toMatchObject(materialRef);

  const sceneName = `Extracted Material ${Date.now()}`;
  page.once("dialog", async (dialog) => {
    expect(dialog.type()).toBe("prompt");
    await dialog.accept(sceneName);
  });
  await page.getByTitle("Save As...").click();
  await expect(page.getByTestId("scene-label")).toHaveText(sceneName);

  await page.evaluate(() => {
    const editor = (window as any).__editor;
    const entity = editor.store.getSelectedEntity();
    const renderer = editor.world.getComponent(entity, "MeshRenderer");
    editor.world.setComponent(entity, "MeshRenderer", {
      ...renderer,
      material: {
        kind: "standard",
        color: [0.1, 0.1, 0.1, 1],
        roughness: 1,
        metalness: 0,
      },
    });
  });
  await expect(page.getByTestId("scene-label")).toHaveText(`${sceneName} *`);

  page.once("dialog", async (dialog) => {
    const line = dialog
      .message()
      .split("\n")
      .find((entry) => entry.includes(sceneName));
    const index = line?.match(/^(\d+)\./)?.[1];
    expect(index).toBeDefined();
    await dialog.accept(index);
  });
  await page.getByTitle("Open Scene...").click();
  await expect(page.getByTestId("scene-label")).toHaveText(sceneName);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        let boxMaterial = null;
        editor.world.forEachEntity((entity: number) => {
          const meta = editor.world.getComponent(entity, "Meta");
          if (meta?.name === "Box") {
            boxMaterial =
              editor.world.getComponent(entity, "MeshRenderer")?.material ??
              null;
          }
        });
        return boxMaterial;
      })
    )
    .toMatchObject(materialRef);
});

test("imports assets through the editor catalog with stable asset refs", async ({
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
  await assetEntry.click();
  await expect(page.getByTestId("right-sidebar").getByTestId("asset-inspector"))
    .toContainText("albedo.png");
  await expect(page.getByTestId("right-sidebar").getByTestId("asset-inspector"))
    .toContainText("asset:textures-albedo");
  await expect(page.getByTestId("asset-texture-preview")).toBeVisible();
  await expect(page.getByTestId("asset-texture-dimensions")).toContainText(
    "1 x 1"
  );
  await expect(page.getByTestId("asset-copy-stable-uri")).toBeVisible();
  await expect(page.getByTestId("material-asset-editor")).toHaveCount(0);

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

test("cleans up generated texture-drop material assets on undo", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  const textureName = `cleanup-albedo-${Date.now()}.png`;
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByTitle("Add assets").click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: textureName,
    mimeType: "image/png",
    buffer: onePixelPng,
  });

  const texturePath = `textures/${textureName}`;
  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return null;
      }
      const manifest = await res.json();
      return manifest.assets.find(
        (entry: { uri?: string }) => entry.uri === texturePath
      );
    })
    .toMatchObject({
      type: "texture",
      uri: texturePath,
    });

  await page.getByTestId("asset-folder-textures").click();
  const textureEntry = page.getByTestId(
    `asset-entry-textures-${textureName.replace(/[^a-zA-Z0-9_-]+/g, "-")}`
  );
  await expect(textureEntry).toBeVisible();
  await textureEntry.dragTo(page.getByTestId("viewport"));

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "MeshRenderer")?.material;
      })
    )
    .toMatchObject({
      kind: "material",
      type: "material",
    });

  const materialRef = await page.evaluate(() => {
    const editor = (window as any).__editor;
    const entity = editor.store.getSelectedEntity();
    return editor.world.getComponent(entity, "MeshRenderer")?.material;
  });
  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return null;
      }
      const manifest = await res.json();
      return (
        manifest.assets.find(
          (entry: { id?: string }) => `asset:${entry.id}` === materialRef.uri
        ) ?? null
      );
    })
    .toMatchObject({
      type: "material",
      meta: {
        editorGenerated: true,
        owner: "texture-drop",
        cleanupOnUnused: true,
      },
    });

  const manifestRes = await request.get("/api/assets/file/assets/asset-manifest.json");
  const manifest = await manifestRes.json();
  const materialManifestEntry = manifest.assets.find(
    (entry: { id?: string }) => `asset:${entry.id}` === materialRef.uri
  );
  const materialPath = materialManifestEntry.uri;
  await expect
    .poll(async () => {
      const res = await request.get(`/api/assets/file/${materialPath}`);
      return res.ok();
    })
    .toBe(true);

  await page.getByTestId("toolbar-undo").click();
  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return "missing-manifest";
      }
      const nextManifest = await res.json();
      return nextManifest.assets.some(
        (entry: { uri?: string }) => entry.uri === materialPath
      );
    })
    .toBe(false);
  await expect
    .poll(async () => {
      const res = await request.get(`/api/assets/file/${materialPath}`);
      return res.ok();
    })
    .toBe(false);

  await page.getByTestId("toolbar-redo").click();
  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return null;
      }
      const nextManifest = await res.json();
      return nextManifest.assets.find(
        (entry: { uri?: string }) => entry.uri === materialPath
      );
    })
    .toMatchObject({
      id: materialManifestEntry.id,
      meta: {
        editorGenerated: true,
        owner: "texture-drop",
      },
    });
  await expect
    .poll(async () => {
      const res = await request.get(`/api/assets/file/${materialPath}`);
      return res.ok();
    })
    .toBe(true);
});

test("indexes GLB sub-assets into the asset manifest", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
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
  await robotEntry.click();
  const assetInspector = page
    .getByTestId("right-sidebar")
    .getByTestId("asset-inspector");
  await expect(assetInspector).toContainText("robot.glb");
  await expect(assetInspector).not.toContainText("asset:models-robot");
  await expect(page.getByTestId("asset-copy-stable-uri")).toHaveCount(0);
  await expect(page.getByTestId("asset-model-summary")).toBeVisible();
  await expect(page.getByTestId("asset-model-mesh-count")).toHaveText("1");
  await expect(page.getByTestId("asset-model-material-count")).toHaveText("1");
  await expect(page.getByTestId("asset-model-animation-count")).toHaveText("1");
  await expect(
    page.getByTestId("asset-container-count-models-robot-glb")
  ).toHaveText("5");

  await page.getByTestId("asset-folder-models-robot-glb-contents").click();
  await expect(page.getByTestId("asset-browser-breadcrumbs")).toContainText(
    "models"
  );
  await expect(page.getByTestId("asset-browser-breadcrumbs")).toContainText(
    "robot.glb"
  );
  await expect(page.getByTestId("asset-entry-models-robot-glb")).toHaveCount(0);
  await expect(
    page.getByTestId("asset-subasset-models-robot-glb-node-RobotRoot")
  ).toContainText("RobotRoot");
  await expect(
    page.getByTestId("asset-subasset-models-robot-glb-mesh-RobotMesh")
  ).toContainText("RobotMesh");
  await expect(
    page.getByTestId("asset-subasset-models-robot-glb-material-RobotPaint")
  ).toContainText("RobotPaint");
  await expect(
    page.getByTestId("asset-subasset-models-robot-glb-animation-Idle")
  ).toContainText("Idle");
  await page.getByTestId("asset-browser-back").click();
  await expect(robotEntry).toBeVisible();
  await robotEntry.dblclick();
  await expect(page.getByTestId("asset-entry-models-robot-glb")).toHaveCount(0);

  const nodeSubAsset = page.getByTestId(
    "asset-subasset-models-robot-glb-node-RobotRoot"
  );
  const meshSubAsset = page.getByTestId(
    "asset-subasset-models-robot-glb-mesh-RobotMesh"
  );
  await expect(nodeSubAsset).toBeVisible();
  await expect(meshSubAsset).toBeVisible();
  await nodeSubAsset.click();
  await expect(assetInspector).toContainText("RobotRoot");
  await expect(assetInspector).toContainText("Node");
  await expect(assetInspector).not.toContainText("node/RobotRoot");
  await expect(assetInspector).not.toContainText("asset:models-robot");
  await expect(page.getByTestId("asset-subasset-parent")).toContainText(
    "robot.glb"
  );

  await nodeSubAsset.dragTo(page.getByTestId("viewport"));
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const transform = editor.world.getComponent(entity, "Transform3D");
        return {
          name: editor.world.getComponent(entity, "Meta")?.name,
          positionY: transform
            ? Math.round(transform.position[1] * 1000) / 1000
            : null,
          asset: editor.world.getComponent(entity, "ModelRenderer")?.asset,
        };
      })
    )
    .toMatchObject({
      name: "RobotRoot",
      positionY: 0,
      asset: {
        uri: "asset:models-robot",
        sub: "node/RobotRoot",
      },
    });

  await page.getByTestId("asset-folder-models").click();
  await expect(robotEntry).toBeVisible();
  await robotEntry.dragTo(page.getByTestId("viewport"));
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const transform = editor.world.getComponent(entity, "Transform3D");
        return {
          name: editor.world.getComponent(entity, "Meta")?.name,
          positionY: transform
            ? Math.round(transform.position[1] * 1000) / 1000
            : null,
          asset: editor.world.getComponent(entity, "ModelRenderer")?.asset,
        };
      })
    )
    .toMatchObject({
      name: "robot",
      positionY: 0,
      asset: {
        uri: "asset:models-robot",
        sub: "",
      },
    });

  const materialChooserPromise = page.waitForEvent("filechooser");
  await page.getByTitle("Add assets").click();
  const materialChooser = await materialChooserPromise;
  await materialChooser.setFiles({
    name: "painted.material.json",
    mimeType: "application/json",
    buffer: paintedMaterialJson,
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
          (entry: { uri?: string }) =>
            entry.uri === "assets/painted.material.json"
        );
      },
      { timeout: 5_000 }
    )
    .toMatchObject({
      id: "assets-painted-material",
      type: "material",
      uri: "assets/painted.material.json",
    });

  await page.getByTestId("asset-folder-assets").click();
  const materialEntry = page.getByTestId(
    "asset-entry-assets-painted-material-json"
  );
  await expect(materialEntry).toBeVisible();

  await page.getByRole("button", { name: "robot", exact: true }).click();
  await openModelRenderer(page);
  await expect(page.getByTestId("model-renderer-summary")).toHaveCount(0);
  await expect(page.getByTestId("model-renderer-inspector")).not.toContainText(
    "asset:"
  );
  await page.getByTestId("asset-ref-picker-button-glb").click();
  await expect(page.getByTestId("asset-ref-picker-glb")).toBeVisible();
  await expect(page.getByTestId("asset-ref-picker-glb")).not.toContainText(
    "asset:"
  );
  await page.getByTestId("asset-ref-picker-search-glb").fill("robot");
  await page.getByTestId("asset-ref-picker-option-models-robot").click();
  await expect(page.getByTestId("asset-ref-picker-glb")).toHaveCount(0);
  await expect(page.getByTestId("asset-ref-dropzone-glb")).toHaveAttribute(
    "data-uri",
    "asset:models-robot"
  );
  await expect(page.getByTestId("asset-ref-sub-label-glb")).toHaveText(
    "Whole model"
  );
  await page.getByTestId("asset-ref-sub-picker-button-glb").click();
  await expect(page.getByTestId("asset-ref-sub-picker-glb")).toBeVisible();
  await expect(page.getByTestId("asset-ref-sub-picker-glb")).not.toContainText(
    "mesh/"
  );
  await expect(page.getByTestId("asset-ref-sub-picker-glb")).not.toContainText(
    "node/"
  );
  await page.getByTestId("asset-ref-sub-picker-search-glb").fill("RobotMesh");
  await page.getByTestId("asset-ref-sub-picker-option-mesh-RobotMesh").click();
  await expect(page.getByTestId("asset-ref-sub-picker-glb")).toHaveCount(0);
  await expect(page.getByTestId("asset-ref-sub-label-glb")).toHaveText(
    "RobotMesh"
  );
  await expect(page.getByTestId("model-renderer-inspector")).not.toContainText(
    "mesh/RobotMesh"
  );
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "ModelRenderer")?.asset?.sub;
      })
    )
    .toBe("mesh/RobotMesh");

  const materialOverrideDropzone = page.getByTestId(
    "model-material-override-dropzone-mesh-RobotMesh"
  );
  await expect(materialOverrideDropzone).toBeVisible();
  await expect(page.getByTestId("model-material-override-count")).toHaveText(
    "0/1"
  );
  await materialEntry.dragTo(materialOverrideDropzone);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const asset =
          editor.world.getComponent(entity, "ModelRenderer")?.asset;
        return asset?.options?.materialOverrides?.["mesh/RobotMesh"];
      })
    )
    .toMatchObject({
      kind: "material",
      type: "material",
      uri: "asset:assets-painted-material",
    });
  await expect(page.getByTestId("model-material-override-count")).toHaveText(
    "1/1"
  );
  await expect(
    page.getByTestId("model-material-override-summary-mesh-RobotMesh")
  ).toContainText("painted.material");

  await page.getByTestId("model-material-override-mesh-RobotMesh-open").click();
  await expect(page.getByTestId("material-asset-editor")).toBeVisible();
  await expect(page.getByTestId("material-asset-fields")).toBeVisible();
  await page.getByTitle("Close material").click();
  await expect(page.getByTestId("model-material-overrides")).toBeVisible();

  await page
    .getByTestId("model-material-override-remove-mesh-RobotMesh")
    .click();
  await expect(page.getByTestId("model-material-override-count")).toHaveText(
    "0/1"
  );
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const asset =
          editor.world.getComponent(entity, "ModelRenderer")?.asset;
        return asset?.options?.materialOverrides?.["mesh/RobotMesh"] ?? null;
      })
    )
    .toBeNull();

  await page.getByTitle("Add entity").click();
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await openModelRenderer(page);

  await page.getByTestId("asset-folder-models-robot-glb-contents").click();
  await meshSubAsset.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await openModelRenderer(page);
  const glbDropzone = page.getByTestId("asset-ref-dropzone-glb").first();
  await glbDropzone.scrollIntoViewIfNeeded();
  await meshSubAsset.dragTo(glbDropzone);

  await expect(page.getByTestId("asset-ref-dropzone-glb").first()).toHaveAttribute(
    "data-uri",
    "asset:models-robot"
  );
  await expect(page.getByTestId("asset-ref-sub-label-glb").first()).toHaveText(
    "RobotMesh"
  );
  await expect(page.getByTestId("model-renderer-inspector")).not.toContainText(
    "mesh/RobotMesh"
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

test("reloads a saved GLB scene after the asset manifest is restored", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  const assetBaseName = `e2e-soldier-${Date.now()}`;
  const assetFileName = `${assetBaseName}.glb`;
  const assetPath = `models/${assetFileName}`;
  const assetId = `models-${assetBaseName}`;

  let delayManifest = false;
  await page.route(
    "**/api/assets/file/assets/asset-manifest.json",
    async (route) => {
      if (delayManifest) {
        await new Promise((resolve) => setTimeout(resolve, 750));
      }
      await route.continue();
    }
  );

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByTitle("Add assets").click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: assetFileName,
    mimeType: "model/gltf-binary",
    buffer: readFileSync(soldierGlbPath),
  });

  await expect
    .poll(
      async () => {
        const res = await request.get(
          "/api/assets/file/assets/asset-manifest.json"
        );
        if (!res.ok()) {
          return null;
        }
        const manifest = await res.json();
        return manifest.assets.find(
          (entry: { uri?: string }) => entry.uri === assetPath
        );
      },
      { timeout: 5_000 }
    )
    .toMatchObject({
      id: assetId,
      type: "glb",
      uri: assetPath,
    });

  await page.getByTestId("asset-folder-models").click();
  const soldierEntry = page.getByTestId(
    `asset-entry-models-${assetBaseName}-glb`
  );
  await expect(soldierEntry).toBeVisible();
  await soldierEntry.dragTo(page.getByTestId("viewport"));

  await expect
    .poll(async () =>
      page.evaluate((expectedName) => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return {
          name: editor.world.getComponent(entity, "Meta")?.name,
          asset: editor.world.getComponent(entity, "ModelRenderer")?.asset,
        };
      }, assetBaseName)
    )
    .toMatchObject({
      name: assetBaseName,
      asset: {
        uri: `asset:${assetId}`,
        sub: "",
      },
    });

  const sceneName = `GLB Reload ${Date.now()}`;
  page.once("dialog", async (dialog) => {
    expect(dialog.type()).toBe("prompt");
    await dialog.accept(sceneName);
  });
  await page.getByTitle("Save As...").click();
  await expect(page.getByTestId("scene-label")).toHaveText(sceneName);

  const sceneListRes = await request.get("/api/scenes");
  const sceneList = (await sceneListRes.json()) as {
    id: string;
    name: string;
  }[];
  const sceneId = sceneList.find((scene) => scene.name === sceneName)?.id;
  expect(sceneId).toBeDefined();

  const savedRes = await request.get(`/api/scenes/${sceneId}`);
  const saved = await savedRes.json();
  expect(
    saved.data.entities.find(
      (entity: { components: { Meta?: { name?: string } } }) =>
        entity.components.Meta?.name === assetBaseName
    )?.components.ModelRenderer
  ).toMatchObject({
    asset: {
      uri: `asset:${assetId}`,
      sub: "",
    },
  });

  delayManifest = true;
  await page.reload();
  await page.waitForFunction((expectedSceneName) => {
    const editor = (window as any).__editor;
    return editor?.store?.getSceneName?.() === expectedSceneName;
  }, sceneName);
  await expect(page.getByTestId("scene-label")).toHaveText(sceneName);

  await expect
    .poll(
      async () =>
        page.evaluate(({ expectedName, stableAssetId }) => {
          const editor = (window as any).__editor;
          let modelEntity: number | null = null;
          editor.world.forEachEntity((entity: number) => {
            const meta = editor.world.getComponent(entity, "Meta");
            if (meta?.name === expectedName) {
              modelEntity = entity;
            }
          });
          const entry = editor.assetManager.peek(`glb::asset:${stableAssetId}`);
          const obj =
            modelEntity === null ? undefined : editor.binding.get(modelEntity);
          let visibleMeshCount = 0;
          obj?.traverse((node: any) => {
            if (node.isMesh && node.visible) {
              visibleMeshCount++;
            }
          });
          return {
            manifestUri:
              editor.assetManifestStore.getEntry(stableAssetId)?.uri ?? null,
            assetStatus: entry?.status ?? null,
            assetError: entry?.error?.message ?? null,
            modelAsset:
              modelEntity === null
                ? null
                : editor.world.getComponent(modelEntity, "ModelRenderer")?.asset,
            bound: Boolean(obj),
            visibleMeshCount,
          };
        }, { expectedName: assetBaseName, stableAssetId: assetId }),
      { timeout: 8_000 }
    )
    .toMatchObject({
      manifestUri: assetPath,
      assetStatus: "ready",
      assetError: null,
      modelAsset: {
        uri: `asset:${assetId}`,
        sub: "",
      },
      bound: true,
      visibleMeshCount: expect.any(Number),
    });

  await expect
    .poll(async () =>
      page.evaluate((expectedName) => {
        const editor = (window as any).__editor;
        let modelEntity: number | null = null;
        editor.world.forEachEntity((entity: number) => {
          const meta = editor.world.getComponent(entity, "Meta");
          if (meta?.name === expectedName) {
            modelEntity = entity;
          }
        });
        const obj =
          modelEntity === null ? undefined : editor.binding.get(modelEntity);
        let visibleMeshCount = 0;
        obj?.traverse((node: any) => {
          if (node.isMesh && node.visible) {
            visibleMeshCount++;
          }
        });
        return visibleMeshCount;
      }, assetBaseName)
    )
    .toBeGreaterThan(0);
});

test("undoes and redoes model drops into the viewport", async ({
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
    });

  await page.getByTestId("asset-folder-models").click();
  const robotEntry = page.getByTestId("asset-entry-models-robot-glb");
  await expect(robotEntry).toBeVisible();
  await robotEntry.dragTo(page.getByTestId("viewport"));

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const transform = editor.world.getComponent(entity, "Transform3D");
        return {
          name: editor.world.getComponent(entity, "Meta")?.name,
          positionY: transform
            ? Math.round(transform.position[1] * 1000) / 1000
            : null,
          asset: editor.world.getComponent(entity, "ModelRenderer")?.asset,
        };
      })
    )
    .toMatchObject({
      name: "robot",
      positionY: 0,
      asset: {
        uri: "asset:models-robot",
        sub: "",
      },
    });

  await expect(page.getByTestId("toolbar-undo")).toBeEnabled();
  await page.getByTestId("toolbar-undo").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        return {
          selected: editor.store.getSelectedEntity(),
          hasRobot: Array.from(editor.world.entities()).some((entity) => {
            const meta = editor.world.getComponent(entity, "Meta");
            const model = editor.world.getComponent(entity, "ModelRenderer");
            return (
              meta?.name === "robot" &&
              model?.asset?.uri === "asset:models-robot" &&
              model.asset.sub === ""
            );
          }),
        };
      })
    )
    .toEqual({ selected: null, hasRobot: false });

  await expect(page.getByTestId("toolbar-redo")).toBeEnabled();
  await page.getByTestId("toolbar-redo").click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return {
          name: editor.world.getComponent(entity, "Meta")?.name,
          asset: editor.world.getComponent(entity, "ModelRenderer")?.asset,
        };
      })
    )
    .toMatchObject({
      name: "robot",
      asset: {
        uri: "asset:models-robot",
        sub: "",
      },
    });
});

test("creates, edits, textures, and applies material assets from the editor", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  const suffix = Date.now().toString(36);
  const materialName = `Studio Blue ${suffix}`;
  const materialSlug = `studio-blue-${suffix}`;
  const materialPath = `materials/${materialSlug}.material.json`;
  const materialId = `materials-${materialSlug}-material`;
  const materialStableUri = `asset:${materialId}`;
  const materialEntryTestId = `asset-entry-materials-${materialSlug}-material-json`;
  const textureName = `studio-albedo-${suffix}.png`;
  const texturePath = `textures/${textureName}`;
  const textureId = `textures-studio-albedo-${suffix}`;
  const textureStableUri = `asset:${textureId}`;

  await page.getByTestId("create-material-asset").click();
  await expect(page.getByTestId("create-material-dialog")).toBeVisible();
  await page.getByTestId("create-material-name-input").fill(materialName);
  await page.getByTestId("create-material-confirm").click();

  await expect(
    page.getByTestId("right-sidebar").getByTestId("material-asset-editor")
  ).toBeVisible();
  await expect(
    page
      .getByTestId("asset-browser")
      .locator('[data-testid="material-asset-editor"]')
  ).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/assets/file/${materialPath}`);
        return res.ok() ? await res.json() : null;
      },
      { timeout: 5_000 }
    )
    .toMatchObject({
      material: {
        kind: "standard",
        color: [0.8, 0.8, 0.8, 1],
      },
    });

  const colorInput = page
    .getByTestId("material-asset-fields")
    .locator('input[type="color"]')
    .first();
  await colorInput.evaluate((input) => {
    const el = input as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    valueSetter?.call(el, "#3366cc");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page
    .locator('[data-schema-field="roughness"] input[type="range"]')
    .last()
    .fill("0.25");
  await page.getByTestId("material-asset-save").click();

  await expect
    .poll(async () => {
      const res = await request.get(`/api/assets/file/${materialPath}`);
      return res.ok() ? await res.json() : null;
    })
    .toMatchObject({
      material: {
        color: [0.2, 0.4, 0.8, 1],
        roughness: 0.25,
      },
    });

  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return null;
      }
      const manifest = await res.json();
      return manifest.assets.find(
        (entry: { uri?: string }) => entry.uri === materialPath
      );
    })
    .toMatchObject({
      id: materialId,
      type: "material",
      uri: materialPath,
    });

  await page.getByTestId("asset-folder-materials").click();
  const materialEntry = page.getByTestId(materialEntryTestId);
  await expect(materialEntry).toBeVisible();

  await page.getByRole("button", { name: "Box", exact: true }).click();
  await expect(page.getByTestId("material-asset-editor")).toHaveCount(0);
  const meshMaterialSlot = page.getByTestId("mesh-renderer-material-slot");
  if (!(await meshMaterialSlot.isVisible().catch(() => false))) {
    await page.getByTestId("component-header-MeshRenderer").click();
  }
  await expect(meshMaterialSlot).toBeVisible();
  await page.getByTestId("mesh-renderer-material-slot-picker-button").click();
  await expect(
    page.getByTestId("mesh-renderer-material-slot-picker")
  ).toBeVisible();
  await expect(
    page.getByTestId("mesh-renderer-material-slot-picker")
  ).not.toContainText("asset:");
  await page
    .getByTestId("mesh-renderer-material-slot-picker-search")
    .fill(materialName);
  await page
    .getByTestId(`mesh-renderer-material-slot-picker-option-${materialId}`)
    .click();
  await expect(
    page.getByTestId("mesh-renderer-material-slot-picker")
  ).toHaveCount(0);
  await expect(page.getByTestId("mesh-renderer-material-summary")).toContainText(
    materialName
  );

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        return editor.world.getComponent(entity, "MeshRenderer").material;
      })
    )
    .toMatchObject({
      kind: "material",
      type: "material",
      uri: materialStableUri,
    });

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const material = editor.binding.get(entity)?.material;
        return material
          ? [material.color.r, material.color.g, material.color.b]
          : null;
      })
    )
    .toEqual([0.2, 0.4, 0.8]);

  await expect(materialEntry).toBeVisible();
  await materialEntry.click();
  await expect(
    page.getByTestId("right-sidebar").getByTestId("material-asset-editor")
  ).toBeVisible();
  const editedColorInput = page
    .getByTestId("material-asset-fields")
    .locator('input[type="color"]')
    .first();
  await editedColorInput.evaluate((input) => {
    const el = input as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    valueSetter?.call(el, "#ff3300");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByTestId("material-asset-save").click();

  await expect
    .poll(async () =>
      page.evaluate((stableUri) => {
        const editor = (window as any).__editor;
        const entry = editor.assetManager.peek(`material::${stableUri}`);
        return entry?.status === "ready"
          ? entry.asset.material.color
          : undefined;
      }, materialStableUri)
    )
    .toEqual([1, 0.2, 0, 1]);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const material = editor.binding.get(entity)?.material;
        return material
          ? [material.color.r, material.color.g, material.color.b]
          : null;
      })
    )
    .toEqual([1, 0.2, 0]);

  const materialFields = page.getByTestId("material-asset-fields");
  const baseColorTextureField = materialFields
    .locator('[data-schema-field="baseColorTexture"]')
    .first();
  await baseColorTextureField.scrollIntoViewIfNeeded();
  const textureDropzone = baseColorTextureField
    .getByTestId("asset-ref-dropzone-texture")
    .first();
  const textureChooserPromise = page.waitForEvent("filechooser");
  await textureDropzone.click();
  const textureChooser = await textureChooserPromise;
  await textureChooser.setFiles({
    name: textureName,
    mimeType: "image/png",
    buffer: onePixelPng,
  });
  await expect(textureDropzone).toHaveAttribute("data-uri", textureStableUri);
  await baseColorTextureField.getByLabel("Select texture asset").click();
  await expect(page.getByTestId("asset-ref-picker-texture")).toBeVisible();
  await expect(page.getByTestId("asset-ref-picker-texture")).not.toContainText(
    "asset:"
  );
  await page.getByTestId("asset-ref-picker-search-texture").fill(textureName);
  await page.getByTestId(`asset-ref-picker-option-${textureId}`).click();
  await expect(page.getByTestId("asset-ref-picker-texture")).toHaveCount(0);
  await expect(textureDropzone).toHaveAttribute("data-uri", textureStableUri);
  await page.getByTestId("material-asset-save").click();

  await expect
    .poll(async () => {
      const res = await request.get("/api/assets/file/assets/asset-manifest.json");
      if (!res.ok()) {
        return null;
      }
      const manifest = await res.json();
      return manifest.assets.find(
        (entry: { uri?: string }) => entry.uri === texturePath
      );
    })
    .toMatchObject({
      id: textureId,
      type: "texture",
      uri: texturePath,
    });

  await expect
    .poll(async () => {
      const res = await request.get(`/api/assets/file/${materialPath}`);
      return res.ok() ? await res.json() : null;
    })
    .toMatchObject({
      material: {
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: textureStableUri,
        },
      },
    });

  await expect
    .poll(async () =>
      page.evaluate((stableUri) => {
        const editor = (window as any).__editor;
        const entry = editor.assetManager.peek(`texture::${stableUri}`);
        return entry?.status;
      }, textureStableUri)
    )
    .toBe("ready");
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const material = editor.binding.get(entity)?.material;
        return Boolean(material?.map);
      })
    )
    .toBe(true);

  await baseColorTextureField.getByLabel("Clear texture").click();
  await page.getByTestId("material-asset-save").click();

  await expect
    .poll(async () => {
      const res = await request.get(`/api/assets/file/${materialPath}`);
      const material = res.ok() ? (await res.json()).material : undefined;
      return material?.baseColorTexture ?? null;
    })
    .toBeNull();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const entity = editor.store.getSelectedEntity();
        const material = editor.binding.get(entity)?.material;
        return Boolean(material?.map);
      })
    )
    .toBe(false);
});
