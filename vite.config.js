import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { natsContextPlugin } from './vite-plugin-nats-context.js'

export default defineConfig({
  plugins: [react(), natsContextPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // The dev server uses your local NATS contexts (with their credentials) and has no login
  // unless DASHBOARD_USERNAME/PASSWORD are set, so it listens on localhost only.
  // Set DEV_HOST=0.0.0.0 to expose it on your network on purpose.
  server: {
    host: process.env.DEV_HOST || 'localhost',
    port: 5173,
  },
  preview: {
    host: process.env.DEV_HOST || 'localhost',
    port: 5173,
  },
})
