import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5173,
    // le front lit les fichiers de ../deployments
    fs: { allow: [".."] },
  },
});
