import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Reuse the runtime across editor releases. PDF, OCR and Word stay on demand.
          groups: [{ name: 'runtime', test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler|zod)[\\/]/ }],
        },
      },
    },
  },
  server: {
    fs: {
      strict: true,
      deny: ['.env', '.env.*', '*.{crt,pem,key,sqlite,db}', '**/.git/**', '**/.data/**', '**/server/**'],
    },
  },
})
