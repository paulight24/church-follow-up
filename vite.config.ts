import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      // Two entries: the app, and the tiny read-only screen used by
      // projectors, stream overlays and members' phones (src/screen-main.tsx).
      input: {
        main: path.resolve(__dirname, 'index.html'),
        screen: path.resolve(__dirname, 'screen.html'),
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
})
