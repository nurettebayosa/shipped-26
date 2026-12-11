import { defineConfig } from "vite";
import netlify from "@netlify/vite-plugin";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [netlify({ edgeFunctions: { enabled: false } })],
  build: { rollupOptions: { input: { main: resolve(import.meta.dirname, "index.html"), privacy: resolve(import.meta.dirname, "privacy.html") } } },
});
