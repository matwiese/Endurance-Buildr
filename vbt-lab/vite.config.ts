import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// "npm run build"        -> normale Webapp in dist/ (für Server/Hosting)
// "npm run build:single" -> eine einzige HTML-Datei in dist-single/ (offline, ohne GymAware-Sync)
export default defineConfig(({ mode }) => ({
  plugins: mode === "single" ? [react(), viteSingleFile()] : [react()],
  base: "./",
  // ungenutzte optionale Abhängigkeiten von jsPDF nicht mitausliefern
  resolve: {
    alias: Object.fromEntries(["html2canvas", "dompurify", "canvg"].map((m) => [m, new URL("./src/ui/pdf/unused-stub.ts", import.meta.url).pathname])),
  },
  build: { outDir: mode === "single" ? "dist-single" : "dist" },
  server: { proxy: { "/api": "http://localhost:8787" } },
  test: { environment: "node" },
}));
