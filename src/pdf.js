import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const sameLine = (a, b) => b && Math.abs(a.y - b.y) < 1
const compact = text => text.replace(/\s/g, '')
const clean = text => text.replace(/\s+/g, ' ').trim()

// Keep PDF reading order. In tables a wrapped cell can precede the next
// column's first line. Sorting the entire page by baseline would split names.
function textOf(items) {
  let result = ''
  let previous
  for (const item of items) {
    // Font changes can split a word at a ligature or its final letter.
    if (previous) {
      const wrapped = previous.text.endsWith('-') && item.y < previous.y && item.x <= previous.x + 1
      const adjacent = sameLine(previous, item) && item.x >= previous.x &&
        item.x - previous.right <= item.height * 0.13
      if (!wrapped && !adjacent) result += ' '
    }
    result += item.text
    previous = item
  }
  return clean(result)
}

async function readPage(doc, number) {
  const page = await doc.getPage(number)
  const { items } = await page.getTextContent()
  page.cleanup()
  return items.filter(item => item.str.trim()).map(item => {
    const [, , , , x, y] = item.transform
    return { text: item.str, x, y, right: x + item.width, height: item.height }
  }).filter(item => {
    if (item.y < 85 && /^Page \d+$/.test(item.text)) {
      if (item.text !== 'Page ' + number) throw new Error('Wrong printed page number on page ' + number)
      return false
    }
    return !(item.y < 50 && item.text === String(number))
  })
}

async function bookmarks(doc) {
  const headings = []
  async function visit(nodes, parents) {
    for (const node of nodes) {
      const dest = typeof node.dest === 'string' ? await doc.getDestination(node.dest) : node.dest
      const page = await doc.getPageIndex(dest[0]) + 1
      const heading = clean(node.title)
      headings.push({ page, heading, parents, top: dest[3] })
      await visit(node.items, [...parents, heading])
    }
  }
  await visit(await doc.getOutline() ?? [], [])
  return headings
}

// Older software manuals indent their contents by level, with page numbers
// right-aligned. Some encode the tab before a page number as an exclamation.
function contents(pages) {
  const headings = []
  const parents = []
  let start = pages.length
  for (let page = 3; page < start; page++) {
    const items = pages[page]
    let label = []
    for (const item of items) {
      if (item.text === 'Contents' && !label.length) continue
      if (item.x < 480 || !/^\d+$/.test(item.text)) {
        label.push(item)
        continue
      }
      if (label.at(-1)?.text === '!') label.pop()
      if (!label.length) throw new Error('Missing contents label')
      const number = Number(item.text)
      if (number <= page || number >= pages.length) throw new Error('Invalid contents destination')
      if (!headings.length) start = number
      const heading = textOf(label)
      while (parents.length && parents.at(-1).x >= label[0].x - 1) parents.pop()
      headings.push({ page: number, heading, parents: parents.map(parent => parent.heading) })
      parents.push({ x: label[0].x, heading })
      label = []
    }
    if (label.length) throw new Error('Incomplete contents page ' + page)
  }
  return headings
}

function locate(items, { page, heading, top }, from) {
  const target = compact(heading)
  for (let i = from; i < items.length; i++) {
    const item = items[i]
    if (top != null && (item.y > top + 1 || item.y < top - 40)) continue
    let label = ''
    for (let j = i; j < items.length; j++) {
      label += compact(items[j].text)
      if (label === target) return { start: i, end: j + 1 }
      if (!target.startsWith(label)) break
    }
  }
  throw new Error('Missing heading on page ' + page + ' — ' + heading)
}

function metadata(manual, pages, first) {
  const cover = textOf(pages[1])
  const notice = textOf(pages[2]).match(/Copyright © [\d–-]+ Expert Sleepers(?: Ltd)?\. All rights reserved\./i)
  const version = /(?:\bversion |\brevision |\bv)(\d+(?:\.\d+)+)\b/i.exec(cover)?.[1]
  const edition = /_(\d+(?:[._]\d+)+)(?:_manual)?\.pdf$/.exec(manual.pages[0])?.[1]
  if (!/user manual/i.test(cover) || !version || (edition && edition.replaceAll('_', '.') !== version)) {
    throw new Error('Unexpected manual version for ' + manual.id)
  }
  if (!notice) throw new Error('Missing copyright for ' + manual.id)

  // Several hardware covers use artwork for the model name. Their first
  // sentence identifies the product, before any mentions of related models.
  const intro = textOf(pages[first]).split('.')[0]
  const name = manual.products[0].name.toLowerCase()
  const identity = (cover + ' ' + intro).toLowerCase().replace(/[^a-z0-9-]+/g, ' ')
  if (!(' ' + identity + ' ').includes(' ' + name + ' ')) {
    throw new Error('Expected manual for ' + name)
  }
  return { version, copyright: notice[0] }
}

function sectionsFor(manual, pages, headings) {
  const sections = []
  let current
  let column
  let next = 0
  for (let page = headings[0].page; page < pages.length; page++) {
    const items = pages[page]
    let from = 0
    function append(end) {
      const body = items.slice(from, end)
      if (!current || (!body.length && current.page !== page)) return
      const result = readParameters(body, column)
      column = result.column
      const { heading, parents } = current
      sections.push({
        page, heading, parents, text: textOf(body), parameters: result.parameters,
        continued: current.page !== page, url: manual.pages[0] + '#page=' + page,
      })
    }
    while (headings[next]?.page === page) {
      const heading = headings[next++]
      const { start, end } = locate(items, heading, from)
      append(start)
      current = heading
      from = end
      column = undefined
    }
    append(items.length)
  }
  if (next !== headings.length || !sections.some(section => section.text)) {
    throw new Error('Incomplete manual for ' + manual.id)
  }
  return sections
}

// The mk4 and some EX tables give a parameter number, then a short label
// or a full sentence in Description. Only promote labels to exact names.
function numberedLabel(items, i) {
  const row = items.slice(i, i + 5)
  if (row.length !== 5 || !row.every(cell => sameLine(row[0], cell))) return
  const label = row[4].text.replace(/\.$/, '')
  if (label.length <= 60 && !/^(When|Sets|Applies|Selects|Chooses)\b|[.,]/i.test(label)) return label
}

function isNameColumn(cell, next) {
  switch (cell.text) {
    case 'Name': return ['Min', 'Range', 'Default', 'Value', 'Value range', 'Description'].includes(next.text)
    case 'Setting': return ['Default', 'Description', 'Value range'].includes(next.text)
    case 'Function': return next.text.startsWith('Default') // FH-1
    default: return false
  }
}

function readParameters(items, column) {
  const names = new Set()
  for (let i = 0; i < items.length; i++) {
    const cell = items[i]
    const next = items[i + 1]
    if (sameLine(cell, next)) {
      if (cell.text === 'Parameter' && next.text === 'Min' && items[i + 2]?.text === 'Max') {
        column = { numbered: true }
        i += 4
        continue
      }
      if (isNameColumn(cell, next)) {
        // Exclude value lists (Value / Name / Description) and presets.
        if (cell.text === 'Name' && next.text === 'Description' &&
            (sameLine(cell, items[i - 1]) || sameLine(cell, items[i + 2]))) {
          column = undefined
          continue
        }
        column = { header: cell.x }
        while (sameLine(cell, items[i + 1])) i++
        continue
      }
    }
    if (!column) continue
    if (column.numbered) {
      if (/^\d+$/.test(cell.text) && sameLine(cell, next) && cell.x < next.x) {
        const label = numberedLabel(items, i)
        if (label) names.add(label)
        i += 4
      }
      continue
    }

    // Column headers may be centred above left-aligned values. Learn
    // the actual left edge from the first row, ignoring numeric IDs.
    if (cell.x > column.header + 1 || (column.left != null && Math.abs(cell.x - column.left) > 1)) continue
    let end = i + 1
    while (items[end] && Math.abs(items[end].x - cell.x) < 1 && items[end].y < cell.y) end++
    // Some tables centre values vertically beside a multi-line name.
    const value = items[end]
    if (!value || value.x <= column.header || value.y > cell.y + 2 ||
        value.y < items[end - 1].y - 2) continue
    const label = textOf(items.slice(i, end))
    if (!/[a-z]/i.test(label) || label === 'or' || label === '<none>' || label.length > 60) continue
    column.left = cell.x
    names.add(label)
    i = end - 1
  }
  return { parameters: [...names], column }
}

export async function indexPdf(manual, bytes) {
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  if (data.toString('ascii', 0, 5) !== '%PDF-' || !data.subarray(-1024).includes('%%EOF')) {
    throw new Error('Invalid or truncated PDF for ' + manual.id)
  }
  const task = getDocument({ data: new Uint8Array(data), stopAtErrors: true, verbosity: 0 })
  try {
    const doc = await task.promise
    const pages = [null]
    for (let n = 1; n <= doc.numPages; n++) pages.push(await readPage(doc, n))
    const outline = await bookmarks(doc)
    const title = outline.find(h => h.page === 1)
    if (title) locate(pages[1], title, 0)
    const headings = outline.length ? outline.filter(h => h.page > 2) : contents(pages)
    if (!headings.length || !pages[headings[0].page]) throw new Error('Missing manual headings')
    return {
      ...manual, ...metadata(manual, pages, headings[0].page),
      pageCount: doc.numPages, sections: sectionsFor(manual, pages, headings),
    }
  } finally {
    await task.destroy()
  }
}
