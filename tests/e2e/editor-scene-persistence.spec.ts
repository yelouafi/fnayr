import { expect, test, type Page } from "@playwright/test";

async function waitForEditor(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => {
    const editor = (window as any).__editor;
    return Boolean(editor?.projectFolder?.isOpen);
  });
}

test("saves and reloads authored scene entities without the editor viewport camera", async ({
  page,
  request,
}) => {
  await waitForEditor(page);

  await expect(page.getByTestId("scene-label")).toHaveText("Untitled");
  await expect(page.getByText("Editor Camera", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Main Camera", { exact: true })).toBeVisible();

  await page.evaluate(() => {
    const editor = (window as any).__editor;
    const entity = editor.world.createEntity();
    editor.world.setComponent(entity, "Meta", { name: "Persisted Cube" });
    editor.world.setComponent(entity, "Transform3D", {
      position: [2, 3, 4],
      rotation: [0, 0, 0, 1],
      scale: [1.5, 1, 0.5],
    });
    editor.world.setComponent(entity, "MeshRenderer", {
      geometry: { kind: "box", width: 2, height: 1, depth: 3 },
      material: {
        kind: "standard",
        color: [0.1, 0.2, 0.3, 1],
        roughness: 0.25,
        metalness: 0.75,
      },
      castShadow: false,
      receiveShadow: false,
    });
    editor.store.selectEntity(entity);
  });

  await expect(page.getByText("Persisted Cube", { exact: true })).toBeVisible();
  await expect(page.getByTestId("scene-label")).toHaveText("Untitled *");

  const sceneName = `Persistence ${Date.now()}`;
  page.once("dialog", async (dialog) => {
    expect(dialog.type()).toBe("prompt");
    await dialog.accept(sceneName);
  });
  await page.getByTitle("Save As...").click();
  await expect(page.getByTestId("scene-label")).toHaveText(sceneName);
  await expect(page.getByTitle("Scene saved")).toBeDisabled();

  await expect
    .poll(
      async () => {
        const res = await request.get("/api/scenes");
        if (!res.ok()) {
          return null;
        }
        const scenes = (await res.json()) as { id: string; name: string }[];
        return scenes.find((scene) => scene.name === sceneName) ?? null;
      },
      { timeout: 5_000 }
    )
    .not.toBeNull();

  const sceneListRes = await request.get("/api/scenes");
  const sceneList = (await sceneListRes.json()) as {
    id: string;
    name: string;
  }[];
  const sceneId = sceneList.find((scene) => scene.name === sceneName)?.id;
  expect(sceneId).toBeDefined();

  const savedRes = await request.get(`/api/scenes/${sceneId}`);
  const saved = await savedRes.json();
  const savedNames = saved.data.entities.map(
    (entity: { components: { Meta?: { name?: string } } }) =>
      entity.components.Meta?.name
  );
  expect(saved.data.resources).toBeUndefined();
  expect(savedNames).not.toContain("Editor Camera");
  expect(savedNames).toEqual(
    expect.arrayContaining(["Main Camera", "Persisted Cube"])
  );
  expect(
    saved.data.entities.find(
      (entity: { components: { Meta?: { name?: string } } }) =>
        entity.components.Meta?.name === "Persisted Cube"
    )?.components
  ).toMatchObject({
    Transform3D: {
      position: [2, 3, 4],
      scale: [1.5, 1, 0.5],
    },
    MeshRenderer: {
      geometry: { kind: "box", width: 2, height: 1, depth: 3 },
      material: {
        kind: "standard",
        color: [0.1, 0.2, 0.3, 1],
      },
    },
  });

  await page.evaluate(() => {
    const editor = (window as any).__editor;
    editor.world.forEachEntity((entity: number) => {
      const meta = editor.world.getComponent(entity, "Meta");
      if (meta?.name !== "Main Camera") {
        return;
      }
      const camera = editor.world.getComponent(entity, "PerspectiveCamera");
      if (camera) {
        editor.world.setComponent(entity, "PerspectiveCamera", {
          ...camera,
          fov: 55,
        });
      }
    });
  });
  await expect(page.getByTestId("scene-label")).toHaveText(`${sceneName} *`);
  await page.getByTitle("Save (Ctrl+S)").click();
  await expect(page.getByTestId("scene-label")).toHaveText(sceneName);
  await expect(page.getByTitle("Scene saved")).toBeDisabled();

  const updatedSavedRes = await request.get(`/api/scenes/${sceneId}`);
  const updatedSaved = await updatedSavedRes.json();
  expect(
    updatedSaved.data.entities.find(
      (entity: { components: { Meta?: { name?: string } } }) =>
        entity.components.Meta?.name === "Main Camera"
    )?.components.PerspectiveCamera
  ).toMatchObject({
    fov: 55,
  });

  await page.evaluate(() => {
    const editor = (window as any).__editor;
    const toDestroy: number[] = [];
    editor.world.forEachEntity((entity: number) => {
      const meta = editor.world.getComponent(entity, "Meta");
      if (meta?.name === "Persisted Cube") {
        toDestroy.push(entity);
      }
      if (meta?.name === "Main Camera") {
        const camera = editor.world.getMut(entity, "PerspectiveCamera");
        if (camera) {
          camera.fov = 20;
        }
      }
    });
    for (const entity of toDestroy) {
      editor.world.destroyEntity(entity);
    }
  });
  await expect(page.getByText("Persisted Cube", { exact: true })).toHaveCount(0);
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
  await expect(page.getByTitle("Scene saved")).toBeDisabled();

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const result = {
          hasEditorCameraEntity: false,
          mainCameraFov: null as number | null,
          cube: null as unknown,
        };
        editor.world.forEachEntity((entity: number) => {
          const meta = editor.world.getComponent(entity, "Meta");
          if (meta?.name === "Editor Camera") {
            result.hasEditorCameraEntity = true;
          }
          if (meta?.name === "Main Camera") {
            result.mainCameraFov =
              editor.world.getComponent(entity, "PerspectiveCamera")?.fov ??
              null;
          }
          if (meta?.name === "Persisted Cube") {
            result.cube = {
              transform: editor.world.getComponent(entity, "Transform3D"),
              renderer: editor.world.getComponent(entity, "MeshRenderer"),
            };
          }
        });
        return result;
      })
    )
    .toMatchObject({
      hasEditorCameraEntity: false,
      mainCameraFov: 55,
      cube: {
        transform: {
          position: [2, 3, 4],
          scale: [1.5, 1, 0.5],
        },
        renderer: {
          geometry: { kind: "box", width: 2, height: 1, depth: 3 },
          material: {
            color: [0.1, 0.2, 0.3, 1],
            roughness: 0.25,
            metalness: 0.75,
          },
        },
      },
    });
});

test("shows runtime asset diagnostics for selected model assets", async ({
  page,
}) => {
  await waitForEditor(page);

  await page.evaluate(() => {
    const editor = (window as any).__editor;
    const entity = editor.world.createEntity();
    editor.world.setComponent(entity, "Meta", { name: "Broken Model" });
    editor.world.setComponent(entity, "Transform3D", {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    editor.world.setComponent(entity, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "missing-loader",
        uri: "asset:models-missing",
        sub: "",
        options: {},
      },
    });
    editor.store.selectEntity(entity);
  });

  const summary = page.getByTestId("asset-diagnostics-summary-ModelRenderer");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("Error");

  await summary.click();
  const diagnostics = page.getByTestId("asset-diagnostics");
  await expect(diagnostics).toBeVisible();
  await expect(diagnostics).toContainText("missing-loader:asset:models-missing");
  await expect(diagnostics).toContainText(
    'No loader registered for asset type "missing-loader"'
  );
  await expect(page.getByTitle("Retry asset")).toBeEnabled();
});
