import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  base: "./",
  plugins: [svelte(), tailwind()],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:8755",
      "/data": "http://127.0.0.1:8504",
      "/version.json": "http://127.0.0.1:8504",
      "/db-": "http://127.0.0.1:8504",
      "/chunks": "http://127.0.0.1:8504",
    },
  },
  build: { assetsDir: "sky-assets" },
});
