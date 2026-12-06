// PLANTILLA: pendiente de validación de Danilo.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

declare const process: { env: Record<string, string | undefined> } // sin @types/node

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Los datos y la voz los da el servidor de modules/entrevista (npm run grabado, con PUERTO=8791).
  server: {
    port: 5180,
    proxy: Object.fromEntries(['/api', '/informe', '/demo'].map((r) => [r, process.env.API_ENTREVISTA ?? 'http://localhost:8791'])),
  },
})
