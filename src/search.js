const word = /[\p{L}\p{N}]+/gu

function words(text) {
  return text.toLowerCase().match(word) ?? []
}

function normalize(text) {
  return words(text).join(' ')
}

// Keep the printed code searchable as well as the algorithm name.
function names(heading, id) {
  const full = normalize(heading)
  if (!id.startsWith('disting-')) return [full]
  const name = heading.replace(/^(?:[A-Z]-\d+|\d+-[a-z]|\d+\s+[–-])\s+/i, '')
  return name === heading ? [full] : [full, normalize(name)]
}

function prepare(section, id) {
  const heading = words(section.heading)
  const parents = section.parents.flatMap(parent => names(parent, id))
  const body = []
  const offsets = []
  for (const match of section.text.matchAll(word)) {
    body.push(match[0].toLowerCase())
    offsets.push(match.index)
  }
  return {
    section, heading, parents, body, offsets,
    titles: names(section.heading, id),
    parameters: section.parameters.map(normalize),
    // A leading space makes each prefix test a word-start test.
    searchable: ' ' + heading.join(' ') + ' ' + body.join(' '),
  }
}

function occurrences(tokens, terms) {
  let count = 0
  let whole
  let prefix
  let apart
  for (let i = 0; i < tokens.length; i++) {
    if (apart === undefined && terms.some(term => tokens[i].startsWith(term))) apart = i
    if (!tokens[i].startsWith(terms[0]) || i + terms.length > tokens.length) continue
    if (!terms.every((term, j) => tokens[i + j].startsWith(term))) continue
    count++
    prefix ??= i
    if (whole === undefined && terms.every((term, j) => tokens[i + j] === term)) whole = i
  }
  return { count, whole: whole !== undefined, index: whole ?? prefix ?? apart }
}

function rank(entry, phrase, heading, body) {
  const title = entry.titles.includes(phrase)
  if (title && !entry.section.continued) return 0
  if (entry.parameters.includes(phrase)) return 1
  if (title || entry.parents.includes(phrase)) return 2
  if (heading.whole) return 3
  if (body.whole) return 4
  if (heading.count || body.count) return 5
  return 6
}

function snippet(text, offset = 0) {
  const length = 180
  if (text.length <= length) return text
  // Leave about a third of the excerpt for context before the match.
  let start = Math.max(0, Math.min(offset - length / 3, text.length - length))
  let end = start + length
  const firstSpace = text.indexOf(' ', start)
  const lastSpace = text.lastIndexOf(' ', end)
  if (start && firstSpace >= start && firstSpace < offset) start = firstSpace + 1
  if (end < text.length && lastSpace > offset) end = lastSpace
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

// Supply each manual once, in catalogue order. Within each rank the scan
// preserves that order and the original page/section order.
export function createSearch(manuals) {
  const indexes = manuals.map(({ id, products, version, copyright, sections }) => ({
    products,
    attribution: { ...(version && { version }), ...(copyright && { copyright }) },
    entries: sections.map(section => prepare(section, id)),
  }))

  return function search(query, productId) {
    const terms = words(query)
    if (!terms.length) return []
    const phrase = terms.join(' ')
    const prefixes = terms.map(term => ' ' + term)
    const ranks = Array.from({ length: 7 }, () => [])
    for (const index of indexes) {
      const products = productId ? index.products.filter(p => p.id === productId) : index.products
      if (!products.length) continue
      for (const entry of index.entries) {
        if (!entry.parents.includes(phrase) &&
            !prefixes.every(prefix => entry.searchable.includes(prefix))) continue
        const heading = occurrences(entry.heading, terms)
        const body = occurrences(entry.body, terms)
        const { page, url, parents, text } = entry.section
        ranks[rank(entry, phrase, heading, body)].push({
          products, ...index.attribution, ...(page && { page }), url, parents,
          heading: entry.section.heading,
          count: (entry.section.continued ? 0 : heading.count) + body.count || 1,
          snippet: snippet(text || entry.section.heading, entry.offsets[body.index]),
        })
      }
    }
    return ranks.flat()
  }
}
