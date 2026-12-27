import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/site.css', ['site.css', 'text/css']],
  ['/src/app.js', ['src/app.js', 'text/javascript']],
  ['/src/search.js', ['src/search.js', 'text/javascript']],
  ['/src/share.js', ['src/share.js', 'text/javascript']],
  ['/manuals.json', [join(process.env.DATA_DIR ?? 'data', 'manuals.json'), 'application/json']],
])

const port = Number(process.env.PORT ?? 8080)
createServer(async (request, response) => {
  const file = files.get(request.url.split('?')[0])
  if (!file) return response.writeHead(404).end()
  try {
    const bytes = await readFile(file[0])
    response.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(bytes)
  } catch {
    response.writeHead(503).end()
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port))
