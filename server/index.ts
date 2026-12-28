import express from 'express'
import { buildApp } from './app.ts'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 3030)
const { app, store } = buildApp(process.env.DATA_DIR || '.data', dev)
if (dev) {
  const { createServer } = await import('vite')
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, proxy: {} },
    appType: 'spa',
  })
  app.use(vite.middlewares)
} else app.use(express.static('dist'))
const cleanup = setInterval(() => {
  try {
    store.clean()
  } catch {
    console.error('Guest cleanup failed')
  }
}, 60000)
cleanup.unref()
const server = app.listen(port, '127.0.0.1', () =>
  console.log('Udbhavi Studio running at http://127.0.0.1:' + port),
)

function shutdown() {
  clearInterval(cleanup)
  server.close(() => {
    store.db.close()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 30000).unref()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
