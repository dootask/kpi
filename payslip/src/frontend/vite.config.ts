import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const COMPRESSIBLE_EXTS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.html',
  '.svg',
  '.wasm',
  '.json',
])

function precompressPlugin(outDir = 'dist', minBytes = 512): Plugin {
  return {
    name: 'payslip-precompress',
    apply: 'build',
    closeBundle() {
      const root = path.resolve(import.meta.dirname, outDir)
      if (!fs.existsSync(root)) return
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            walk(full)
            continue
          }
          const ext = path.extname(entry.name).toLowerCase()
          if (!COMPRESSIBLE_EXTS.has(ext)) continue
          const buf = fs.readFileSync(full)
          if (buf.length < minBytes) continue
          const br = zlib.brotliCompressSync(buf, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
          })
          if (br.length < buf.length) fs.writeFileSync(`${full}.br`, br)
          const gz = zlib.gzipSync(buf, { level: 9 })
          if (gz.length < buf.length) fs.writeFileSync(`${full}.gz`, gz)
        }
      }
      walk(root)
    },
  }
}

export default defineConfig({
  base: '/apps/payslip/',
  plugins: [react(), tailwindcss(), precompressPlugin('dist')],
  resolve: {
    alias: {
      '#': path.resolve(import.meta.dirname, 'src'),
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/apps/payslip/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor'
          }
        },
      },
    },
  },
})
