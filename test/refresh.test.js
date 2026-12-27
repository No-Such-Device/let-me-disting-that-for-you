import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { hardware } from '../fixtures/pdf.js'
import { base, catalogue } from '../src/catalogue.js'
import { refresh } from '../src/refresh.js'
import { createSearch } from '../src/search.js'

const nt = catalogue[0]
const web = catalogue.find(m => m.id === 'es-8')
const pdfUrl = version => base + nt.path.replace('{version}', version)
const listing = version => new Response('<a href="' + pdfUrl(version) + '">Manual</a>')
const html = text => `<html><title>ES-8 User Manual</title><div id="content">
  <h2>User Manual</h2><h3>Setup</h3>${text}</div><footer>© Expert Sleepers</footer></html>`

async function setup(t, sources = [nt, web]) {
  const dir = await mkdtemp(join(tmpdir(), 'manuals-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const requests = []
  const responses = new Map([
    [nt.listing, () => listing('1.20')],
    [pdfUrl('1.20'), () => new Response(hardware(), { headers: { etag: '"a"' } })],
    [web.pages[0], () => new Response(html('Clock in'))],
  ])
  async function request(url, { headers }) {
    requests.push([url, headers])
    return responses.get(url)()
  }
  const run = () => refresh(dir, { sources, request })
  const read = async name => JSON.parse(await readFile(join(dir, name), 'utf8'))
  const inode = async name => (await stat(join(dir, name))).ino
  return { dir, requests, responses, run, read, inode }
}

test('restart uses saved validators and leaves every unchanged index untouched', async t => {
  const { run, read, inode, requests, responses } = await setup(t)
  assert.deepEqual((await run()).updated, [nt.id, web.id])
  const names = ['disting-nt.json', 'es-8.json', 'manuals.json']
  const before = await Promise.all(names.map(inode))
  const checks = await read('checks.json')
  assert.ok(checks[nt.id].checkedAt && checks[web.id].checkedAt)
  responses.set(pdfUrl('1.20'), () => new Response(null, { status: 304 }))
  responses.set(web.pages[0], () => new Response(html('Clock  <b>in</b>')))
  assert.deepEqual(await run(), { updated: [], errors: [], complete: true })
  assert.deepEqual(requests.at(-2), [pdfUrl('1.20'), { 'If-None-Match': '"a"' }])
  assert.deepEqual(await Promise.all(names.map(inode)), before)

  const date = 'Mon, 30 Nov 2026 11:55:06 GMT'
  responses.set(pdfUrl('1.20'), () => new Response(hardware(), { headers: { 'Last-Modified': date } }))
  assert.deepEqual((await run()).updated, [])
  assert.equal(await inode(names[0]), before[0])
  responses.set(pdfUrl('1.20'), () => new Response(hardware({ version: '1.20.0' })))
  assert.equal((await run()).errors.length, 1)
  assert.deepEqual(requests.at(-2)[1], { 'If-Modified-Since': date })
  assert.equal(await inode(names[0]), before[0])
})

test('same-name replacements, changed links, and version rollback', async t => {
  const { run, read, requests, responses } = await setup(t, [nt])
  await run()
  const replacement = Buffer.from(hardware().toString('latin1').replace('Level', 'Pitch'), 'latin1')
  responses.set(pdfUrl('1.20'), () => new Response(replacement, { headers: { etag: '"b"' } }))
  assert.deepEqual((await run()).updated, [nt.id])
  assert.equal(createSearch(await read('manuals.json'))('Pitch').length, 1)
  for (const version of ['1.21', '1.9']) {
    responses.set(nt.listing, () => listing(version))
    responses.set(pdfUrl(version), () => new Response(hardware({ version })))
    const result = await run()
    assert.deepEqual(requests.at(-1), [pdfUrl(version), {}])
    assert.equal(result.errors.length, version === '1.21' ? 0 : 1)
    const [index] = await read('manuals.json')
    assert.equal(index.version, '1.21')
    assert.equal(index.sections[0].url, pdfUrl('1.21') + '#page=4')
  }
})

test('partial bootstrap never publishes a partial catalogue and retries missing manuals', async t => {
  const { run, read, responses } = await setup(t)
  responses.set(nt.listing, () => new Response('offline', { status: 503 }))
  const first = await run()
  assert.equal(first.complete, false)
  assert.deepEqual(first.updated, [web.id])
  await assert.rejects(read('manuals.json'), { code: 'ENOENT' })
  responses.set(nt.listing, () => listing('1.20'))
  assert.deepEqual(await run(), { updated: [nt.id], errors: [], complete: true })
  assert.deepEqual((await read('manuals.json')).map(m => m.id), [nt.id, web.id])
})

test('failed checks keep good bytes and markers while another shared manual updates', async t => {
  const shared = { ...web, products: [...web.products, { id: 'second', name: 'Second' }] }
  const { run, read, responses, requests } = await setup(t, [nt, shared])
  await run()
  const saved = await read('disting-nt.json')
  const check = (await read('checks.json'))[nt.id]
  for (const [i, bad] of [
    () => { throw Error('offline') },
    () => new Response(hardware().subarray(0, -50)),
    () => new Response(hardware({ footer: 'Page 8' }), { headers: { etag: '"bad"' } }),
  ].entries()) {
    responses.set(pdfUrl('1.20'), bad)
    responses.set(web.pages[0], () => new Response(html('Clock out ' + i)))
    const result = await run()
    assert.deepEqual(result.updated, [web.id])
    assert.equal(result.errors[0].id, nt.id)
    assert.equal(result.complete, true)
    assert.equal(requests.at(-2)[1]['If-None-Match'], '"a"')
    assert.equal((await read('checks.json'))[nt.id].checkedAt, check.checkedAt)
    assert.deepEqual(await read('disting-nt.json'), saved)
    const manuals = await read('manuals.json')
    assert.deepEqual(manuals[0], saved)
    const search = createSearch(manuals)
    for (const scope of [undefined, 'second', web.id]) {
      const hits = search('Clock out ' + i, scope)
      assert.equal(hits.length, 1)
      assert.equal(hits[0].products.length, scope ? 1 : 2)
    }
  }
})

test('rejects incomplete HTML, lost headings and a missing companion page', async t => {
  const mk3 = catalogue.find(m => m.id === 'disting-mk3')
  const { run, read, responses } = await setup(t, [web, mk3])
  const headings = ['User Manual', 'Quick Reference', 'SD Card Playback', 'Calibration']
  mk3.pages.forEach((url, i) => responses.set(url, () => new Response(
    html('Controls').replace('ES-8', 'disting mk3').replace('<h2>User Manual', '<h2>' + headings[i]))))
  assert.equal((await run()).complete, true)
  const before = await read('manuals.json')
  responses.set(mk3.pages[2], () => new Response('', { status: 404 }))
  for (const bad of [html('Clock').split('</div>')[0], html('Clock').replace('<h3>Setup</h3>', '')]) {
    responses.set(web.pages[0], () => new Response(bad))
    assert.deepEqual((await run()).errors.map(e => e.id), [web.id, mk3.id])
    assert.deepEqual(await read('manuals.json'), before)
  }
})

test('a damaged index cannot enter the catalogue with a good independent update', async t => {
  const { dir, run, read, requests, responses } = await setup(t)
  await run()
  const [good] = await read('manuals.json')
  await writeFile(join(dir, 'disting-nt.json'), JSON.stringify({ ...good, sections: [] }))
  responses.set(pdfUrl('1.20'), () => new Response(null, { status: 503 }))
  responses.set(web.pages[0], () => new Response(html('Clock reset')))
  assert.deepEqual((await run()).updated, [web.id])
  assert.deepEqual(requests.at(-2)[1], {})
  const manuals = await read('manuals.json')
  assert.equal(manuals[0].sections.length, good.sections.length)
  assert.equal(createSearch(manuals)('reset').length, 1)
  responses.set(pdfUrl('1.20'), () => new Response(hardware()))
  assert.deepEqual((await run()).updated, [nt.id])
  assert.deepEqual(await read('disting-nt.json'), good)
})
