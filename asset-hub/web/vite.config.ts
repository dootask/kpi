import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const COMPRESS_EXTENSIONS = new Set([".js", ".mjs", ".css", ".html", ".svg", ".json"]);

function precompressPlugin(): Plugin {
  return {
    name: "asset-hub-precompress",
    apply: "build",
    closeBundle() {
      const outDir = path.resolve(__dirname, "dist");
      if (!fs.existsSync(outDir)) return;

      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
            continue;
          }
          const ext = path.extname(entry.name).toLowerCase();
          if (!COMPRESS_EXTENSIONS.has(ext)) continue;
          const raw = fs.readFileSync(full);
          if (raw.length < 256) continue;

          const gz = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
          if (gz.length < raw.length) {
            fs.writeFileSync(`${full}.gz`, gz);
          }
          const br = zlib.brotliCompressSync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
          });
          if (br.length < raw.length) {
            fs.writeFileSync(`${full}.br`, br);
          }
        }
      };

      walk(outDir);
    },
  };
}

export default defineConfig({
  base: "/apps/asset-hub/",
  plugins: [react(), tailwindcss(), precompressPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ["react", "react-dom", "react-router-dom"],
          radix: [
            "@radix-ui/react-accordion",
            "@radix-ui/react-alert-dialog",
            "@radix-ui/react-checkbox",
            "@radix-ui/react-dialog",
            "@radix-ui/react-label",
            "@radix-ui/react-popover",
            "@radix-ui/react-scroll-area",
            "@radix-ui/react-select",
            "@radix-ui/react-slot",
            "@radix-ui/react-switch",
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/apps/asset-hub/api": {
        target: "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
});
