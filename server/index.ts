import express from 'express'
import { buildApp } from './app.ts'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 3030)
const { app } = buildApp(process.env.DATA_DIR || '.data', dev)
if (dev) {
  const { createServer } = await import('vite')
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, proxy: {} },
    appType: 'spa',
  })
  app.use(vite.middlewares)
} else app.use(express.static('dist'))
app.listen(port, '127.0.0.1', () => console.log('Udbhavi Studio running at http://127.0.0.1:' + port))
