import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' so it works on any GitHub Pages path (user.github.io/repo/)
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'esnext', chunkSizeWarningLimit: 4000 },
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
})
