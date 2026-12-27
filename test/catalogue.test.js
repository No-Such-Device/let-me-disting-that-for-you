import assert from 'node:assert/strict'
import test from 'node:test'
import { base, catalogue } from '../src/catalogue.js'
import { createResolver } from '../src/resolve.js'

const manual = id => catalogue.find(entry => entry.id === id)

test('catalogue has unique stable filters and only current English manual sources', () => {
  assert.equal(catalogue.filter(m => m.type === 'pdf').length, 30)
  assert.equal(catalogue.filter(m => m.type === 'web').length, 22)
  const products = catalogue.flatMap(m => m.products)
  assert.equal(new Set(products.map(p => p.id)).size, products.length)
  assert.equal(new Set(catalogue.map(m => m.id)).size, catalogue.length)
  assert.equal(new Set(catalogue.map(m => m.path ?? m.pages[0])).size, catalogue.length)
  for (const entry of catalogue) {
    assert.ok(entry.products.length)
    for (const url of entry.pages ?? [entry.listing]) {
      assert.ok(url.startsWith(base))
      assert.doesNotMatch(url, /_ja|legacy_downloads|xfadelooper2|scripting/)
    }
  }
  assert.deepEqual(products.filter(p => p.name.startsWith('disting ')).map(p => p.name),
    ['disting NT', 'disting EX', 'disting mk4', 'disting mk3', 'disting mk2'])
  assert.equal(manual('usamo').type, 'web')
  assert.equal(manual('usamo-plugin').type, 'pdf')
  assert.equal(manual('silent-way').type, 'pdf')
  assert.equal(manual('silent-way-vcv').type, 'web')
})

test('picks the highest linked manual numerically, isolated from firmware and other models', async () => {
  const resolve = createResolver(async () => `
    <a href="downloads/manuals/disting_NT_user_manual_1.10.pdf">Firmware 1.11</a>
    <a href="downloads/manuals/disting_NT_user_manual_1.10.2.pdf"></a>
    <a href="downloads/manuals/disting_NT_user_manual_1.9.pdf"></a>
    <a href="downloads/manuals/disting_NT_user_manual_1.10.pdf"></a>
    <a href="downloads/manuals/disting_EX_user_manual_2.0.pdf"></a>
    <a href="downloads/manuals/disting_user_manual_4.28.pdf"></a>
    <a href="downloads/manuals/disting_NT_lua_scripting_3.0.pdf"></a>
    <a href="downloads/manuals/disting_NT_user_manual_5.0_ja.pdf"></a>
    <a href="https://example.org/downloads/manuals/disting_NT_user_manual_6.0.pdf"></a>
    <!-- <a href="downloads/manuals/disting_NT_user_manual_7.0.pdf"></a> -->
  `)
  for (const [id, file] of [
    ['disting-nt', 'disting_NT_user_manual_1.10.2.pdf'],
    ['disting-ex', 'disting_EX_user_manual_2.0.pdf'],
    ['disting-mk4', 'disting_user_manual_4.28.pdf'],
  ]) {
    assert.deepEqual((await resolve(manual(id))).pages, [base + 'downloads/manuals/' + file])
  }
})

test('only current software listing is read, once per refresh, without executing scripts', async () => {
  let reads = 0
  const resolve = createResolver(async url => {
    assert.equal(url, base + 'downloads.html')
    reads++
    return `
      <script>throw Error("do not run")</script>
      <script>trackedLink("manuals/silentway_2_11_0_manual.pdf");</script>
      <script>trackedLink("manuals/silentway_2_9_0_manual.pdf");</script>
      <script>trackedLink("meringue_2_1_0_manual.pdf");</script>
      <a href="legacy_downloads.html">Archives</a>
    `
  })
  const [silentWay, meringue] = await Promise.all(['silent-way', 'meringue'].map(id => resolve(manual(id))))
  assert.equal(reads, 1)
  assert.deepEqual(silentWay.pages, [base + 'downloads/manuals/silentway_2_11_0_manual.pdf'])
  assert.deepEqual(meringue.pages, [base + 'downloads/meringue_2_1_0_manual.pdf'])
  await assert.rejects(resolve(manual('usamo-plugin')), /Missing official manual/)
})

test('a fixed filename must still be listed, and shared products use one source', async () => {
  const entry = manual('es-10')
  const resolve = createResolver(async () => '<a href="/downloads/manuals/es10_manual.pdf">Manual</a>')
  const products = [...entry.products, { id: 'second', name: 'Second model' }]
  const result = await resolve({ ...entry, products })
  assert.deepEqual(result.pages, [base + 'downloads/manuals/es10_manual.pdf'])
  assert.deepEqual(result.products, products)
  await assert.rejects(resolve(manual('amelia')), /Missing official manual/)
})

test('includes mk3 companion pages and unique Minky menu entries in reading order', async () => {
  const root = base + 'minkystarshine/manual/'
  const resolve = createResolver(async url => {
    const files = url === root + 'menu.js'
      ? ['index', 'intro', 'reference']
      : ['reference', 'ref_filter', '../outside']
    return files.map(f => "document.write( '<a href=" + f + ".html>Link</a>' );").join('\n')
  })
  assert.deepEqual((await resolve(manual('disting-mk3'))).pages,
    ['usermanual', 'algorithms', 'sdplayback', 'calibration'].map(s => base + 'distingmk3' + s + '.html'))
  assert.deepEqual((await resolve(manual('minky-starshine'))).pages,
    [root, root + 'intro.html', root + 'reference.html', root + 'ref_filter.html'])
  const broken = createResolver(async () => '')
  await assert.rejects(broken(manual('minky-starshine')), /Missing manual pages/)
})
