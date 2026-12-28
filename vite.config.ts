import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  preview: { host: '0.0.0.0', port: 4173, strictPort: true, allowedHosts: true },
})
