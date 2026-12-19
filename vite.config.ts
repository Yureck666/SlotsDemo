import { defineConfig } from "vite";
import path from "node:path";

export default defineConfig({
  base: "/SlotsDemo/",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    host: true,
    strictPort: true,
  },
});
