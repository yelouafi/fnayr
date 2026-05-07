import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const appRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [tailwindcss(), react()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:3009",
    },
    watch: {
      ignored: [
        "**/public/textures/**",
        "**/public/models/**",
        "**/public/videos/**",
        "**/public/audio/**",
        "**/public/assets/**",
        "**/data/**",
      ],
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(appRoot, "index.html"),
        demo: resolve(appRoot, "demo.html"),
      },
    },
  },
});
