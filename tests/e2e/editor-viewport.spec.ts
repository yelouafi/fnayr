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
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const editor = (window as any).__editor;
        return editor.binding.scene.children.filter(
          (child: any) => child.userData.editorSelectionBounds === true
        ).length;
      })
    )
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
        return {
          selected: editor.store.getSelectedEntity(),
          selectionBounds: editor.binding.scene.children.filter(
            (child: any) => child.userData.editorSelectionBounds === true
          ).length,
        };
      })
    )
    .toEqual({ selected: null, selectionBounds: 0 });
  await expect(page.getByText("No entity selected", { exact: true })).toBeVisible();
});
