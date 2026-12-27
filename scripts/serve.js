import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { createSite } from '../src/server.js'

const preview = process.argv.includes('--preview')
const host = preview ? '127.0.0.1' : process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 8080)

async function refresh() {
  // Keep PDF parsing and indexing off the HTTP event loop.
  const worker = new Worker(new URL('./refresh.js', import.meta.url))
  const [code] = await once(worker, 'exit')
  if (code) throw new Error('Refresh exited with code ' + code)
}

const site = createSite(process.env.DATA_DIR ?? 'data', preview ? undefined : refresh)
site.listen(port, host, () => console.log('http://' + host + ':' + site.address().port))
