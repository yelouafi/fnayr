import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command:
        'rm -rf .e2e-data && mkdir -p .e2e-data && FNAYR_DATA_DIR="$PWD/.e2e-data" PORT=3009 pnpm --filter @fnayr/server dev',
      url: "http://127.0.0.1:3009/api/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command:
        "pnpm --filter @fnayr/demo exec vite --host 127.0.0.1 --port 5173",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
