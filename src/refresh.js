import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { catalogue } from './catalogue.js'
import { indexPdf } from './pdf.js'
import { createResolver, newer } from './resolve.js'
import { createSearch } from './search.js'
import { indexWeb } from './web.js'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const parts = version => version.split('.').map(Number)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function read(path) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

async function replace(path, contents) {
  const temp = path + '.' + randomUUID()
  try {
    await writeFile(temp, contents, { flush: true })
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

function validate(index, previous) {
  if (previous?.version && (!index.version || newer(parts(previous.version), parts(index.version)))) {
    throw new Error('Manual version went backwards')
  }
  if (index.id !== 'minky-starshine' && !index.copyright) throw new Error('Missing copyright')
  const pages = new Set(index.pages.map(url => url.split('#')[0]))
  for (const section of index.sections) {
    const { page, heading, url } = section
    if (!heading || !pages.has(url.split('#')[0])) throw new Error('Invalid section link')
    if (index.type === 'pdf' && (!(page >= 1 && page <= index.pageCount) ||
        url !== index.pages[0] + '#page=' + page)) throw new Error('Invalid PDF page')
  }
  // Quarantine unusually short replacements even if the parser accepted them.
  if (previous) {
    const headings = m => m.sections.filter(s => !s.continued).length
    const size = m => m.sections.reduce((n, s) => n + s.text.length, 0)
    const lostPages = index.type === 'pdf' ? index.pageCount < previous.pageCount * 0.8
      : index.pages.length < previous.pages.length
    if (lostPages || headings(index) < headings(previous) * 0.8 || size(index) < size(previous) * 0.8) {
      throw new Error('Manual lost pages, headings or text')
    }
  }
  const search = createSearch([index])
  const titles = index.sections.filter(s => !s.continued && /[\p{L}\p{N}]/u.test(s.heading))
  if (!titles.length || !index.sections.some(s => s.text)) throw new Error('Empty manual')
  for (const section of [titles[0], titles[Math.floor(titles.length / 2)], titles.at(-1)]) {
    if (!search(section.heading).some(hit => hit.url === section.url && hit.heading === section.heading)) {
      throw new Error('Cannot find ' + section.heading)
    }
  }
}

async function candidate(manual, previous, check, get) {
  if (manual.type === 'web') {
    const pages = []
    for (const url of manual.pages) {
      const bytes = Buffer.from(await (await get(url)).arrayBuffer())
      if (!/<\/html>/i.test(bytes.toString('latin1'))) throw new Error('Incomplete HTML at ' + url)
      pages.push(bytes)
    }
    return { index: indexWeb(manual, pages) }
  }

  const headers = {}
  const reusable = previous && same(previous.pages, manual.pages) && same(previous.products, manual.products)
  if (reusable && check?.etag) headers['If-None-Match'] = check.etag
  else if (reusable && check?.modified) headers['If-Modified-Since'] = check.modified
  const response = await get(manual.pages[0], headers)
  if (response.status === 304) return { index: previous, markers: check }
  const bytes = Buffer.from(await response.arrayBuffer())
  const markers = {
    etag: response.headers.get('etag'), modified: response.headers.get('last-modified'), sha256: hash(bytes),
  }
  const index = reusable && check?.sha256 === markers.sha256 ? previous : await indexPdf(manual, bytes)
  return { index, markers }
}

// One writer per data directory. Readers only need the complete manuals.json.
export async function refresh(dir, { sources = catalogue, request = fetch } = {}) {
  await mkdir(dir, { recursive: true })
  const state = join(dir, 'checks.json')
  const checks = JSON.parse(await read(state) ?? '{}')
  const bundle = join(dir, 'manuals.json')
  const published = await read(bundle)
  let fallback
  const updated = []
  const errors = []
  const manuals = []

  async function get(url, headers = {}) {
    const res = await request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(60000) })
    if (res.status === 304 && Object.keys(headers).length) return res
    if (res.status !== 200) throw new Error(url + ' returned ' + res.status)
    return res
  }
  const resolve = createResolver(async url => (await get(url)).text())
  for (const source of sources) {
    const { id } = source
    const path = join(dir, id + '.json')
    let previous
    try {
      const saved = await read(path)
      // An interrupted run or damaged file can invalidate the saved markers.
      // In that case keep the published copy available and fetch unconditionally.
      const check = saved && checks[id]?.indexHash === hash(saved) ? checks[id] : undefined
      if (check) {
        previous = JSON.parse(saved)
      } else if (published) {
        fallback ??= JSON.parse(published)
        previous = fallback.find(m => m.id === id)
      }
      const manual = await resolve(source)
      const { index, markers } = await candidate(manual, previous, check, get)
      const json = index === previous ? saved : JSON.stringify(index)
      if (!check || json !== saved) validate(index, previous)
      if (json !== saved) {
        await replace(path, json)
        updated.push(id)
      }
      checks[id] = { ...markers, indexHash: hash(json), checkedAt: Date.now() }
      manuals.push(index)
    } catch (error) {
      errors.push({ id, message: error.message })
      if (previous?.id === id && same(previous.products, source.products)) manuals.push(previous)
    }
  }
  const complete = manuals.length === sources.length
  if (complete) {
    const json = JSON.stringify(manuals)
    if (json !== published) await replace(bundle, json)
  }
  await replace(state, JSON.stringify(checks))
  return { updated, errors, complete }
}
