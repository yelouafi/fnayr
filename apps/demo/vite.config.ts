import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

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
});
