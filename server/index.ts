import { openPostgres } from './postgres.ts'
import { buildApp, clientFiles } from './app.ts'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 3030)
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.')
const { app, store } = buildApp(openPostgres(process.env.DATABASE_URL), dev)
if (dev) {
  const { createServer } = await import('vite')
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, proxy: {} },
    appType: 'spa',
  })
  app.use(vite.middlewares)
} else app.use(clientFiles())
const server = app.listen(port, '127.0.0.1', () =>
  console.log('Udbhavi Studio running at http://127.0.0.1:' + port),
)

function shutdown() {
  server.close(async () => {
    await store.close()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 30000).unref()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
