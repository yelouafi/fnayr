import { expect, test, type Page } from "@playwright/test";

async function waitForEditor(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => {
    const editor = (window as any).__editor;
    return Boolean(editor?.projectFolder?.isOpen);
  });
}

async function projectedEntityCenter(page: Page, name: string) {
  return page.evaluate((entityName) => {
    const editor = (window as any).__editor;
    let target: number | null = null;
    editor.world.forEachEntity((entity: number) => {
      const meta = editor.world.getComponent(entity, "Meta");
      if (meta?.name === entityName) {
        target = entity;
      }
    });
    if (target === null) {
      throw new Error(`Missing entity ${entityName}`);
    }

    const object = editor.binding.get(target);
    if (!object) {
      throw new Error(`Entity ${entityName} has no render object`);
    }

    editor.camera.updateMatrixWorld(true);
    const point = object.position.clone();
    point.project(editor.camera);
    const rect = editor.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((point.x + 1) / 2) * rect.width,
      y: rect.top + ((-point.y + 1) / 2) * rect.height,
    };
  }, name);
}

function countSelectionBounds() {
  const editor = (window as any).__editor;
  let count = 0;
  editor.binding.scene.traverse((child: any) => {
    if (child.userData.editorSelectionBounds === true) {
      count++;
    }
  });
  return count;
}

test("selects scene objects from the viewport and clears on empty space", async ({
  page,
}) => {
  await waitForEditor(page);

  const boxPoint = await projectedEntityCenter(page, "Box");
  await page.mouse.click(boxPoint.x, boxPoint.y);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        const selected = editor.store.getSelectedEntity();
        return selected === null
          ? null
          : editor.world.getComponent(selected, "Meta")?.name;
      })
    )
    .toBe("Box");
  await expect(page.getByTestId("component-header-MeshRenderer")).toBeVisible();
  if (!(await page.getByTestId("mesh-renderer-inspector").isVisible())) {
    await page.getByTestId("component-header-MeshRenderer").click();
  }
  await expect(page.getByTestId("mesh-renderer-inspector")).toBeVisible();
  await expect(page.getByTestId("mesh-renderer-material-slot")).toBeVisible();
  await expect(page.getByTestId("mesh-renderer-material-summary")).toHaveText(
    "Material asset, Box Material"
  );
  await expect
    .poll(async () => page.evaluate(countSelectionBounds))
    .toBe(1);

  const viewport = page.getByTestId("viewport");
  const box = await viewport.boundingBox();
  if (!box) {
    throw new Error("Viewport was not measurable");
  }
  await page.mouse.click(box.x + 16, box.y + 16);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        let selectionBounds = 0;
        editor.binding.scene.traverse((child: any) => {
          if (child.userData.editorSelectionBounds === true) {
            selectionBounds++;
          }
        });
        return {
          selected: editor.store.getSelectedEntity(),
          selectionBounds,
        };
      })
    )
    .toEqual({ selected: null, selectionBounds: 0 });
  await expect(page.getByText("No selection", { exact: true })).toBeVisible();
});

test("updates transform tool mode, space, and snapping from editor controls", async ({
  page,
}) => {
  await waitForEditor(page);

  const toolbarLayout = await page.evaluate(() => {
    const titlebar = document
      .querySelector('[data-testid="editor-titlebar"]')
      ?.getBoundingClientRect();
    const left = document
      .querySelector('[data-testid="toolbar-left"]')
      ?.getBoundingClientRect();
    const center = document
      .querySelector('[data-testid="toolbar-center"]')
      ?.getBoundingClientRect();
    const right = document
      .querySelector('[data-testid="toolbar-right"]')
      ?.getBoundingClientRect();
    if (!titlebar || !left || !center || !right) {
      throw new Error("Missing toolbar layout");
    }
    return {
      centerGapLeft: center.left - left.right,
      centerGapRight: right.left - center.right,
      centerOffset: Math.abs(
        center.left + center.width / 2 - (titlebar.left + titlebar.width / 2)
      ),
    };
  });
  expect(toolbarLayout.centerGapLeft).toBeGreaterThan(0);
  expect(toolbarLayout.centerGapRight).toBeGreaterThan(0);
  expect(toolbarLayout.centerOffset).toBeLessThanOrEqual(1);

  await expect(page.getByTestId("transform-mode-translate")).toHaveAttribute(
    "aria-pressed",
    "true"
  );

  await page.keyboard.press("e");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        return editor.gizmo.getToolState().mode;
      })
    )
    .toBe("rotate");
  await expect(page.getByTestId("transform-mode-rotate")).toHaveAttribute(
    "aria-pressed",
    "true"
  );

  await page.getByTestId("transform-mode-scale").click();
  await page.getByTestId("transform-snap-select").selectOption("0.25");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        return {
          mode: editor.gizmo.getToolState().mode,
          snap: editor.gizmo.getToolState().snap.scale,
          controlsSnap: editor.gizmo.controls.scaleSnap,
        };
      })
    )
    .toEqual({ mode: "scale", snap: 0.25, controlsSnap: 0.25 });

  await page.getByTestId("transform-space-toggle").click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        return {
          controlsSpace: editor.gizmo.controls.space,
          stateSpace: editor.gizmo.getToolState().space,
        };
      })
    )
    .toEqual({ controlsSpace: "local", stateSpace: "local" });

  await page.getByTestId("transform-mode-translate").click();
  await page.getByTestId("transform-snap-select").selectOption("0.5");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        return {
          mode: editor.gizmo.getToolState().mode,
          snap: editor.gizmo.getToolState().snap.translate,
          controlsSnap: editor.gizmo.controls.translationSnap,
        };
      })
    )
    .toEqual({ mode: "translate", snap: 0.5, controlsSnap: 0.5 });
});

test("shows model renderer summary and edits shadow settings", async ({
  page,
}) => {
  await waitForEditor(page);

  const entity = await page.evaluate(() => {
    const editor = (window as any).__editor;
    editor.assetManifestStore.setManifest({
      version: 1,
      assets: [
        {
          id: "models-test-robot",
          type: "glb",
          uri: "models/TestRobot.glb",
          label: "Test Robot",
          tags: [],
          dependencies: [],
          meta: {
            gltf: {
              version: 1,
              subAssets: [
                {
                  id: "node/Root",
                  kind: "node",
                  index: 0,
                  label: "Root",
                  mesh: 0,
                },
                {
                  id: "mesh/Body",
                  kind: "mesh",
                  index: 0,
                  label: "Body",
                  materialIndices: [0],
                },
                {
                  id: "material/Paint",
                  kind: "material",
                  index: 0,
                  label: "Paint",
                },
              ],
            },
          },
        },
      ],
    });

    const model = editor.world.createEntity();
    editor.world.setComponent(model, "Meta", { name: "Inspector Robot" });
    editor.world.setComponent(model, "Transform3D", {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    editor.world.setComponent(model, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "asset:models-test-robot",
        sub: "node/Root",
        options: {
          materialOverrides: {
            "mesh/Body": {
              kind: "material",
              type: "material",
              uri: "asset:materials-painted",
            },
          },
        },
      },
      castShadow: false,
      receiveShadow: false,
    });
    editor.store.focusEntityComponent(model, "ModelRenderer");
    return model;
  });

  await expect(page.getByTestId("model-renderer-inspector")).toBeVisible();
  await expect(page.getByTestId("model-renderer-asset-label")).toHaveText(
    "Test Robot"
  );
  await expect(page.getByTestId("model-renderer-summary")).not.toContainText(
    "asset:"
  );
  await expect(page.getByTestId("model-renderer-source")).toHaveText(
    "models/TestRobot.glb"
  );
  await expect(page.getByTestId("model-renderer-sub")).toHaveText("Root");
  await expect(page.getByTestId("model-renderer-summary")).not.toContainText(
    "node/Root"
  );
  await expect(page.getByTestId("model-renderer-mesh-count")).toHaveText("1");
  await expect(page.getByTestId("model-renderer-material-count")).toHaveText(
    "1"
  );
  await expect(page.getByTestId("model-renderer-override-count")).toHaveText(
    "1/1"
  );
  await expect(page.getByTestId("model-material-overrides")).toBeVisible();
  await expect(page.getByTestId("model-material-override-count")).toHaveText(
    "1/1"
  );
  await expect(
    page.getByTestId("model-material-override-mesh-Body")
  ).toContainText("Body");
  await expect(
    page.getByTestId("model-material-override-mesh-Body")
  ).toContainText("Paint");
  await expect(
    page.getByTestId("model-material-override-mesh-Body")
  ).not.toContainText("mesh/Body");
  await expect(
    page.getByTestId("model-material-override-summary-mesh-Body")
  ).toContainText("Material asset");

  await page.getByTestId("model-renderer-cast-shadow").check();
  await page.getByTestId("model-renderer-receive-shadow").check();

  await expect
    .poll(() =>
      page.evaluate((model) => {
        const editor = (window as any).__editor;
        const renderer = editor.world.getComponent(model, "ModelRenderer");
        return {
          castShadow: renderer.castShadow,
          receiveShadow: renderer.receiveShadow,
        };
      }, entity)
    )
    .toEqual({ castShadow: true, receiveShadow: true });
});
