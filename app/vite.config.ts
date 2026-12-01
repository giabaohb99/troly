/// <reference types="vitest/config" />
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs'
import { join, normalize, resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'

// Kho sách (QĐ-65): cmaps, phông chuẩn, wasm của pdf.js phục vụ ở /pdfjs/ cùng tên miền (CSP script-src 'self'),
// lấy thẳng từ node_modules: dev phục vụ qua middleware, build chép vào dist; không đưa vào git.
const PDFJS_DIR = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
const PDFJS_PARTS = ['cmaps', 'standard_fonts', 'wasm', 'iccs']
const PDFJS_TYPES: Record<string, string> = { '.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript' }

function pdfjsAssets(): Plugin {
  let outDir = 'dist'
  return {
    name: 'troly-pdfjs-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^[\\/]+/, '')
        const file = join(PDFJS_DIR, rel)
        if (!PDFJS_PARTS.some((p) => rel.startsWith(p)) || !file.startsWith(PDFJS_DIR) || !existsSync(file) || !statSync(file).isFile()) return next()
        const ext = rel.slice(rel.lastIndexOf('.'))
        res.setHeader('Content-Type', PDFJS_TYPES[ext] ?? 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      for (const part of PDFJS_PARTS) cpSync(join(PDFJS_DIR, part), join(outDir, 'pdfjs', part), { recursive: true })
    },
  }
}

// Trong container dev (docker-compose.dev.yml) api ở http://api:8000; chạy thẳng trên máy thì ở cổng 8200.
const apiTarget = process.env.API_PROXY_TARGET ?? (process.env.CHOKIDAR_USEPOLLING ? 'http://api:8000' : 'http://localhost:8200')

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  // Tệp service worker của MSW chỉ phục vụ ở chế độ API giả, không vào bản build.
  publicDir: mode === 'mock' ? 'mock-public' : 'public',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5190,
    // Mã trên ổ Windows gắn vào container: dò định kỳ thay vì chờ sự kiện đổi tệp.
    watch: { usePolling: Boolean(process.env.CHOKIDAR_USEPOLLING) },
    proxy: { '/api': apiTarget },
  },
  build: { sourcemap: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    env: { TZ: 'Asia/Ho_Chi_Minh' },
  },
}))
