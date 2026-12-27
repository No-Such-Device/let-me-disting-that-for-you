import { createSearch } from './search.js'
import { firstOpening, replay, shareURL } from './share.js'

const form = document.querySelector('form')
const query = form.querySelector('input')
const product = form.querySelector('select')
const status = document.querySelector('[role=status]')
const results = document.querySelector('#results')
const more = document.querySelector('#more')
const retry = document.querySelector('#retry')
const share = document.querySelector('#share')
const preview = document.querySelector('#preview')
const copy = document.querySelector('#copy')
const address = document.querySelector('#address')
const skip = document.querySelector('#skip')
let search
let hits = []
let terms = []

function element(tag, text) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  return node
}

function highlighted(tag, text) {
  const node = element(tag)
  let start = 0
  for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (!terms.some(term => match[0].toLowerCase().startsWith(term))) continue
    node.append(text.slice(start, match.index), element('mark', match[0]))
    start = match.index + match[0].length
  }
  node.append(text.slice(start))
  return node
}

function result(hit) {
  const article = element('article')
  const meta = element('div')
  meta.className = 'meta'
  const source = element('div')
  for (const { id, name } of hit.products) {
    const label = element('b', name)
    if (id === 'disting-ex') label.className = 'ex'
    source.append(label)
  }
  if (hit.version) source.append(element('small', 'v' + hit.version))
  const destination = hit.page ? 'Page ' + hit.page : 'Section'
  const link = element('a', destination)
  link.href = hit.url
  link.setAttribute('aria-label', [destination, hit.heading, ...hit.products.map(p => p.name)].join(' · '))
  meta.append(source, link)
  const heading = highlighted('h2', hit.heading)
  if (hit.parents.length) heading.prepend(highlighted('span', hit.parents.join(' › ')))
  const count = hit.count + (hit.count === 1 ? ' match' : ' matches')
  article.append(meta, heading, highlighted('p', hit.snippet),
    element('small', hit.copyright ? count + ' · ' + hit.copyright : count))
  return article
}

function showBatch() {
  const start = results.childElementCount
  const batch = hits.slice(start, start + 20).map(result)
  results.append(...batch)
  more.hidden = results.childElementCount === hits.length
  if (start) batch[0].querySelector('a').focus()
  const total = hits.length + (hits.length === 1 ? ' result' : ' results')
  status.textContent = more.hidden ? total : results.childElementCount + ' of ' + total
}

function render() {
  const text = query.value.trim()
  share.hidden = !text
  address.hidden = true
  copy.textContent = 'Copy link'
  terms = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  hits = search(text, product.value)
  results.replaceChildren()
  more.hidden = true
  if (hits.length) showBatch()
  else if (!text) status.textContent = 'Try MIDI clock, delay or USB'
  else if (product.value) status.textContent = 'No matches in ' + product.selectedOptions[0].textContent + '. Try All products.'
  else status.textContent = 'No matches. Try a shorter search.'
}

function play(text, fromPreview = false) {
  results.replaceChildren()
  more.hidden = share.hidden = address.hidden = true
  status.textContent = 'Replaying · ' + product.selectedOptions[0].textContent
  replay(query, product, text, skipFocused => {
    render()
    if (skipFocused) {
      const next = fromPreview ? preview : results.querySelector('a') ?? query
      next.focus()
    }
  })
  if (fromPreview && !skip.hidden) skip.focus()
}

function openSearch() {
  const params = new URLSearchParams(location.search)
  const text = params.get('q') ?? ''
  query.value = text
  product.value = params.get('product') ?? ''
  if (product.selectedIndex < 0) {
    product.value = ''
    status.textContent = 'Product unavailable. Choose a product to search.'
    return
  }
  if (text.trim() && firstOpening(text, product.value)) play(text)
  else render()
}

async function load() {
  const retrying = !retry.hidden
  retry.hidden = true
  status.textContent = 'Loading manuals…'
  try {
    const response = await fetch('manuals.json')
    if (!response.ok) throw new Error()
    const manuals = await response.json()
    if (!manuals.length) throw new Error()
    search = createSearch(manuals)
    const products = manuals.flatMap(manual => manual.products)
    product.append(...products.map(p => new Option(p.name, p.id)))
  } catch {
    status.textContent = 'Could not load the manuals.'
    retry.hidden = false
    if (retrying) retry.focus()
    return
  }
  for (const field of form.elements) field.disabled = false
  openSearch()
  if (retrying) (skip.hidden ? query : skip).focus()
}

form.onsubmit = event => {
  event.preventDefault()
  if (skip.hidden) render()
  else skip.click()
}
preview.onclick = () => play(query.value, true)
copy.onclick = async () => {
  const url = shareURL(query.value, product.value)
  try {
    await navigator.clipboard.writeText(url)
    if (url === shareURL(query.value, product.value)) copy.textContent = 'Link copied'
  } catch {
    if (url !== shareURL(query.value, product.value)) return
    address.value = url
    address.hidden = false
    address.focus()
    address.select()
  }
}
query.oninput = product.onchange = render
more.onclick = showBatch
retry.onclick = load
load()
