import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { catalogue } from './catalogue.js'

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

const products = new Map(catalogue.flatMap(m => m.products.map(p => [p.id, p.name])))

function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function searchPreview(html, query) {
  const params = new URLSearchParams(query)
  const q = params.get('q') ?? ''
  const product = params.get('product') ?? ''
  if (!q.trim() || q.length > 96 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(q)) return html
  if (product && !products.has(product)) return html

  // Give each share its own social URL without changing the SEO canonical.
  const scope = product
    ? `in the Expert Sleepers ${products.get(product)} manual`
    : 'across Expert Sleepers manuals'
  const preview = {
    description: `Replay a search for “${q.trim()}” ${scope}.`,
    url: 'https://lmdtfy.nosuch.dev/?' + new URLSearchParams({ q, product }),
  }
  return html.replace(/(<meta property="og:(description|url)" content=")[^"]*/g,
    (_, prefix, key) => prefix + escapeAttribute(preview[key]))
}

export function createSite(dir, run) {
  const files = new Map([
    ['/', ['index.html', 'text/html']],
    ['/preview.png', ['preview.png', 'image/png']],
    ['/site.css', ['site.css', 'text/css']],
    ['/src/app.js', ['src/app.js', 'text/javascript']],
    ['/src/search.js', ['src/search.js', 'text/javascript']],
    ['/src/share.js', ['src/share.js', 'text/javascript']],
    ['/manuals.json', [join(dir, 'manuals.json'), 'application/json']],
  ])

  const server = createServer(async (request, response) => {
    const path = request.url.split('?')[0]
    const file = files.get(path)
    if (!file) return response.writeHead(404).end()
    try {
      let body = await readFile(file[0])
      if (path === '/' && request.url !== '/') {
        response.setHeader('X-Robots-Tag', 'noindex')
        response.setHeader('Cache-Control', 'no-store')
        body = searchPreview(body.toString(), request.url.slice(1))
      }
      const type = file[1] === 'image/png' ? file[1] : file[1] + '; charset=utf-8'
      response.writeHead(200, { 'Content-Type': type }).end(body)
    } catch {
      response.writeHead(503).end()
    }
  })
  if (run) server.once('listening', () => schedule(server, dir, run))
  return server
}
