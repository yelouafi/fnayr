import { expect, test, type Page } from "@playwright/test";

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64"
);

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
