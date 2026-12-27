import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createSite } from '../src/server.js'

const day = 86_400_000
const now = Date.UTC(2026, 11, 27)

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'site-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  async function checked(time) {
    const path = join(dir, 'checks.json')
    await writeFile(path, '{}')
    await utimes(path, new Date(time), new Date(time))
  }
  async function start(run) {
    const server = createSite(dir, run)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(async () => {
      if (!server.listening) return
      server.close()
      await once(server, 'close')
    })
    const url = 'http://127.0.0.1:' + server.address().port
    return { server, get: path => fetch(url + path) }
  }
  return { checked, start, save: data => writeFile(join(dir, 'manuals.json'), data) }
}

test('one overdue check across many visits, then daily from completion and across restart', async t => {
  const { checked, start, save } = await setup(t)
  await save('["saved"]')
  await checked(now - 5 * day)
  const slow = Promise.withResolvers()
  let runs = 0
  const run = async () => {
    runs++
    await slow.promise
  }
  const { server, get } = await start(run)
  t.mock.timers.tick(1)
  assert.equal(runs, 1)
  for (const path of ['/?q=USB', '/site.css', '/src/app.js', '/src/search.js', '/src/share.js']) {
    assert.equal((await get(path)).status, 200)
  }
  for (const path of ['/checks.json', '/src/refresh.js', '/disting-nt.json']) {
    assert.equal((await get(path)).status, 404)
  }
  t.mock.timers.tick(2 * day)
  for (let i = 0; i < 3; i++) assert.deepEqual(await (await get('/manuals.json')).json(), ['saved'])
  assert.equal(runs, 1)
  await save('["updated"]')
  await checked(Date.now())
  slow.resolve()
  await setImmediate()
  assert.deepEqual(await (await get('/manuals.json')).json(), ['updated'])
  t.mock.timers.tick(day / 2)
  server.close()
  await once(server, 'close')
  const restarted = await start(run)
  assert.deepEqual(await (await restarted.get('/manuals.json')).json(), ['updated'])
  t.mock.timers.tick(day / 2 - 1)
  assert.equal(runs, 1)
  t.mock.timers.tick(1)
  assert.equal(runs, 2)
  await setImmediate()
  t.mock.timers.tick(day)
  assert.equal(runs, 3)
})

test('a worker error keeps the site available and the next check scheduled', async t => {
  const { start, save } = await setup(t)
  await save('["old"]')
  const log = t.mock.method(console, 'error', () => {})
  let runs = 0
  const { get } = await start(async () => {
    if (++runs === 1) throw new Error('offline')
  })
  t.mock.timers.tick(1)
  await setImmediate()
  assert.equal(log.mock.callCount(), 1)
  assert.deepEqual(await (await get('/manuals.json')).json(), ['old'])
  t.mock.timers.tick(day)
  assert.equal(runs, 2)
})

test('incomplete bootstrap retries on start even with recent checks', async t => {
  const { start, checked } = await setup(t)
  await checked(now)
  let runs = 0
  const run = async () => { runs++ }
  const { get } = await start(run)
  t.mock.timers.tick(1)
  assert.equal(runs, 1)
  assert.equal((await get('/manuals.json')).status, 503)
})

const home = 'https://lmdtfy.nosuch.dev/'

test('the initial HTML previews the site and serves its image before any manual refresh', async t => {
  const { start } = await setup(t)
  const { get } = await start()
  const response = await get('/')
  assert.equal(response.headers.get('x-robots-tag'), null)
  const head = (await response.text()).split('</head>')[0]
  assert.ok(head.includes(`<link rel="canonical" href="${home}">`))
  assert.match(head, /name="description" content="Search Expert Sleepers manuals/)
  assert.match(head, /property="og:title" content="Let me disting that for you"/)
  assert.match(head, /property="og:type" content="website"/)
  assert.match(head, /property="og:description" content="Search Expert Sleepers manuals/)
  assert.ok(head.includes(`property="og:url" content="${home}"`))
  assert.ok(head.includes(`property="og:image" content="${home}preview.png"`))
  assert.match(head, /property="og:image:alt" content="[^"]+"/)
  assert.match(head, /name="twitter:card" content="summary_large_image"/)

  const image = await get('/preview.png')
  assert.equal(image.headers.get('content-type'), 'image/png')
  const bytes = Buffer.from(await image.arrayBuffer())
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(bytes.readUInt32BE(16), 1200)
  assert.equal(bytes.readUInt32BE(20), 630)
})

test('social previews isolate and escape only the shared search and known filter', async t => {
  const { start } = await setup(t)
  const { get } = await start()
  const params = new URLSearchParams({ q: 'MIDI + "><script>$&</script> #?', product: 'disting-ex' })
  const response = await get('/?' + params + '&extra=secret')
  assert.equal(response.headers.get('x-robots-tag'), 'noindex')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const html = await response.text()
  assert.ok(html.includes(`<link rel="canonical" href="${home}">`))
  assert.ok(html.includes(`property="og:url" content="${home}?${params.toString().replace('&', '&amp;')}"`))
  assert.ok(html.includes('MIDI + &quot;&gt;&lt;script&gt;$&amp;&lt;/script&gt; #?”'))
  assert.match(html, /in the Expert Sleepers disting EX manual/)
  assert.doesNotMatch(html, /secret|<script>/)

  const all = await (await get('/?q=MIDI+clock&product=')).text()
  assert.match(all, /property="og:description" content="Replay a search for “MIDI clock” across Expert Sleepers/)
  const root = await (await get('/')).text()
  for (const query of ['q=+', 'q=abc&product=fake', 'q=ab%E2%80%AEcd', 'q=' + 'x'.repeat(500)]) {
    const fallback = await get('/?' + query)
    assert.equal(fallback.headers.get('x-robots-tag'), 'noindex')
    assert.equal(await fallback.text(), root)
  }
})
