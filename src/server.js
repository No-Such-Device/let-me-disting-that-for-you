import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'

const day = 24 * 60 * 60 * 1000

function schedule(server, dir, run) {
  // checks.json is replaced once per completed pass, even on partial failure.
  // Individual successful check times stay independent of this schedule.
  const last = existsSync(join(dir, 'manuals.json'))
    ? statSync(join(dir, 'checks.json'), { throwIfNoEntry: false })?.mtimeMs
    : undefined
  const delay = last ? Math.max(0, Math.min(day, last + day - Date.now())) : 0
  let timer
  if (delay) timer = setTimeout(check, delay)
  else check()
  server.once('close', () => clearTimeout(timer))

  async function check() {
    try {
      await run()
    } catch (error) {
      console.error('Manual refresh failed', error)
    }
    if (server.listening) timer = setTimeout(check, day)
  }
}

export function createSite(dir, run) {
  const files = new Map([
    ['/', ['index.html', 'text/html']],
    ['/site.css', ['site.css', 'text/css']],
    ['/src/app.js', ['src/app.js', 'text/javascript']],
    ['/src/search.js', ['src/search.js', 'text/javascript']],
    ['/src/share.js', ['src/share.js', 'text/javascript']],
    ['/manuals.json', [join(dir, 'manuals.json'), 'application/json']],
  ])

  const server = createServer(async (request, response) => {
    const file = files.get(request.url.split('?')[0])
    if (!file) return response.writeHead(404).end()
    try {
      const bytes = await readFile(file[0])
      response.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(bytes)
    } catch {
      response.writeHead(503).end()
    }
  })
  if (run) server.once('listening', () => schedule(server, dir, run))
  return server
}
