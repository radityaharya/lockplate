import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const openbaoTarget = process.env.OPENBAO_URL ?? 'http://127.0.0.1:8200'
const { version } = JSON.parse(readFileSync(path.join(__dirname, 'package.json'), 'utf8')) as {
  version: string
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/v1': {
        target: openbaoTarget,
        changeOrigin: true,
      },
      '/legacy-ui': {
        target: openbaoTarget,
        changeOrigin: true,
        rewrite: (reqPath) => reqPath.replace(/^\/legacy-ui/, '/ui'),
      },
    },
  },
})
