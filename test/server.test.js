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
