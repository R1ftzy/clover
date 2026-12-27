import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // `npm run dev` uses a running `clover serve`.
  server: { proxy: { '/api': 'http://127.0.0.1:8130' } },
})
