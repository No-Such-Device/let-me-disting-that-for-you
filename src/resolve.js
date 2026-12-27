import { selectAll } from 'css-select'
import { textContent } from 'domutils'
import { base } from './catalogue.js'
import { parseHtml } from './html.js'

const origins = new Set([new URL(base).origin, 'https://expert-sleepers.co.uk'])

async function fetchText(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(url + ' returned ' + response.status)
  return response.text()
}

function pdfLinks(html, listing) {
  const document = parseHtml(html)
  const links = selectAll('a[href]', document).map(a => a.attribs.href)
  if (listing === base + 'downloads.html') {
    for (const script of selectAll('script', document)) {
      const call = /^\s*trackedLink\(\s*["']([^"']+\.pdf)["']\s*\);?\s*$/
      const file = call.exec(textContent(script))?.[1]
      if (file) links.push('downloads/' + file)
    }
  }
  const paths = new Set()
  for (const href of links) {
    if (!URL.canParse(href, listing)) continue
    const url = new URL(href, listing)
    if (origins.has(url.origin)) paths.add(url.pathname.slice(1))
  }
  return paths
}

export function newer(parts, current) {
  for (const [i, part] of parts.entries()) {
    if (part !== current[i]) return current[i] === undefined || part > current[i]
  }
  return false
}

function latestPdf({ id, path }, paths) {
  const [prefix, suffix] = path.split('{version}')
  if (!suffix && paths.has(path)) return base + path

  let latest
  let version = []
  for (const candidate of paths) {
    if (!suffix || !candidate.startsWith(prefix) || !candidate.endsWith(suffix)) continue
    const value = candidate.slice(prefix.length, -suffix.length)
    if (!/^\d+(?:[._]\d+)+$/.test(value)) continue
    const parts = value.split(/[._]/).map(Number)
    if (newer(parts, version)) {
      latest = candidate
      version = parts
    }
  }
  if (!latest) throw new Error('Missing official manual link for ' + id)
  return base + latest
}

function menuLinks(script) {
  const links = script.matchAll(/^\s*document\.write\(\s*['"]<a href=([\w-]+\.html)>/gm)
  return Array.from(links, match => match[1])
}

async function minkyPages(root, read) {
  const main = menuLinks(await read(root + 'menu.js'))
  const reference = menuLinks(await read(root + 'ref_menu.js'))
  if (!main.includes('index.html') || !main.includes('reference.html') ||
      !reference.includes('reference.html') || reference.length < 2) {
    throw new Error('Missing manual pages in Minky Starshine menus')
  }
  const files = main.flatMap(file => file === 'reference.html' ? reference : [file])
  return [...new Set(files)].map(file => file === 'index.html' ? root : root + file)
}

// Create once per refresh so software manuals share one downloads listing.
export function createResolver(read = fetchText) {
  const listings = new Map()
  return async function resolve(manual) {
    const { id, type, products, listing } = manual
    let pages
    if (type === 'pdf') {
      if (!listings.has(listing)) {
        listings.set(listing, read(listing).then(html => pdfLinks(html, listing)))
      }
      pages = [latestPdf(manual, await listings.get(listing))]
    } else if (id === 'minky-starshine') {
      pages = await minkyPages(manual.pages[0], read)
    } else {
      pages = manual.pages
    }
    return { id, type, products, pages }
  }
}
