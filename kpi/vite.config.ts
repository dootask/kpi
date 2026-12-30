import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const COMPRESSIBLE_EXTS = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".svg",
  ".json",
  ".txt",
  ".xml",
  ".ico",
  ".wasm",
])

function precompressPlugin(minBytes = 256): Plugin {
  let outDir = "dist"

  const walk = (dir: string, files: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath, files)
      } else if (entry.isFile()) {
        files.push(fullPath)
      }
    }
    return files
  }

  return {
    name: "precompress-br-gz",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      if (!fs.existsSync(outDir)) return
      for (const filePath of walk(outDir)) {
        const ext = path.extname(filePath).toLowerCase()
        if (!COMPRESSIBLE_EXTS.has(ext)) continue
        const raw = fs.readFileSync(filePath)
        if (raw.length < minBytes) continue

        const br = zlib.brotliCompressSync(raw, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
          },
        })
        if (br.length < raw.length) {
          fs.writeFileSync(`${filePath}.br`, br)
        }

        const gz = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION })
        if (gz.length < raw.length) {
          fs.writeFileSync(`${filePath}.gz`, gz)
        }
      }
    },
  }
}

function normalizeBase(raw?: string): string {
  if (!raw || raw === "/") return "/"
  const trimmed = raw.replace(/^\/+|\/+$/g, "")
  return trimmed ? `/${trimmed}/` : "/"
}

export default defineConfig(({ command }) => {
  const configuredBase = process.env.VITE_BASE_PATH
  const base =
    command === "build"
      ? normalizeBase(configuredBase ?? "/apps/kpi")
      : normalizeBase(configuredBase ?? "/")

  return {
    base,
    plugins: [react(), tailwindcss(), precompressPlugin()],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "."),
      },
    },
    server: {
      port: 3000,
      proxy: {
        "/apps/kpi/api": {
          target: "http://localhost:8080",
          changeOrigin: true,
          rewrite: p => p.replace(/^\/apps\/kpi/, ""),
        },
        "/api": {
          target: "http://localhost:8080",
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: "dist",
      assetsDir: "assets",
      sourcemap: false,
      target: "es2020",
    },
  }
})
