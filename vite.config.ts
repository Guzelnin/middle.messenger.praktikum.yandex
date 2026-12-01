import { defineConfig } from 'vitest/config'
import dotenv from 'dotenv'

dotenv.config()

export default defineConfig({
  server: {
    open: true,
    port: Number(process.env.PORT) || 3000,
    watch: {
      usePolling: true,
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
})
