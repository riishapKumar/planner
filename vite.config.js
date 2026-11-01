import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Worktrees may share node_modules, but their optimized source graphs differ.
  cacheDir: '.vite',
  plugins: [react()],
  test: {
    exclude: ['e2e/**', 'node_modules/**', 'dist/**', '.vite/**', 'playwright-report/**', 'test-results/**'],
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.js',
  },
})
