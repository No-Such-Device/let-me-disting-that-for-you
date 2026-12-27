import { loadBuffer } from 'cheerio'

const blocks = new Set(['p', 'div', 'hr', 'li', 'td', 'th', 'pre', 'blockquote', 'dt', 'dd'])
const clean = text => text.replace(/\s+/g, ' ').trim()
const encodeText = text => encodeURIComponent(text).replaceAll('-', '%2D')

function sectionUrl(page, section, next, pageText, minky) {
  const { anchor, heading, text } = section
  if (anchor) return page + '#' + encodeURIComponent(anchor)

  // A bare heading may land on a menu item or a passing mention. Minky
  // generates its menus with JavaScript, so they aren't in the source text.
  const target = heading.toLowerCase()
  let fragment = encodeText(heading)
  if (minky || pageText.indexOf(target) !== pageText.lastIndexOf(target)) {
    if (minky && !section.parents.length && !text) return page
    // A text fragment's suffix must stay inside the first block.
    const context = text.split('\n', 1)[0] || next?.heading
    if (!context) return page
    fragment += ',-' + encodeText(context.split(' ').slice(0, 3).join(' '))
  }
  return page + '#:~:text=' + fragment
}

function tableLabels($, table) {
  const rows = $(table).find('tr')
  const columns = rows.first().children().toArray().map(cell => clean($(cell).text()))
  const setting = columns.indexOf('Setting')
  const description = columns.indexOf('Description')
  if (setting < 0 && (!columns.includes('Parameter') || description < 0)) return []

  const names = []
  for (const row of rows.slice(1)) {
    const cells = $(row).children()
    if (setting >= 0) {
      names.push(clean(cells.eq(setting).text()))
    } else {
      // mk3 parameters are numbered. Only short labels in Description are names.
      const label = clean(cells.eq(description).text()).replace(/\.$/, '')
      if (label.length <= 60 && !/^(When|Sets|Applies|Selects|Chooses)\b|[.,]/i.test(label)) {
        names.push(label)
      }
    }
  }
  return names.filter(Boolean)
}

function parameterLabels($, node, { vcv, minky }) {
  if (node.name === 'table' && $(node).hasClass('params')) return tableLabels($, node)
  if (vcv && node.name === 'b') {
    const label = clean($(node).text())
    const after = node.nextSibling?.data?.trim() ?? ''
    if (/^(:|and$|knobs?\b|switch\b|button\b|socket\b)/.test(after) || /^(Inputs?|Outputs?)$/.test(label)) {
      return [label]
    }
  }
  if (minky && node.name === 'li') {
    const label = /^(.{1,40}) - /.exec(clean($(node).text()))
    if (label) return [label[1]]
  }
  return []
}

function sectionsForPage($, root, url, options) {
  const { start, minky, vcv } = options
  const pageText = clean($('body').text()).toLowerCase()
  const page = url.split('#')[0]
  const sections = []
  const parents = []
  let current
  let pendingAnchor
  let finished = false

  function visit(node) {
    if (finished) return
    if (node.type === 'text') {
      if (node.data.trim()) pendingAnchor = undefined
      if (current) current.text += node.data.replace(/\s+/g, ' ')
      return
    }
    if (node.type !== 'tag') return
    const tag = node.name
    if (tag === 'a' && node.attribs.name) pendingAnchor = node.attribs.name
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1])
      const heading = clean($(node).text())
      if (!heading) return
      if (!current && !minky && heading !== start) return
      if (current && vcv && level <= 2) {
        finished = true
        return
      }
      const anchor = node.attribs.id || $(node).find('a[name]').attr('name') || pendingAnchor
      pendingAnchor = undefined
      parents.length = level - 1
      current = { heading, parents: parents.filter(Boolean), text: '', parameters: [], anchor }
      sections.push(current)
      parents.push(heading)
      return
    }

    if (current) {
      current.parameters.push(...parameterLabels($, node, options))
      if (blocks.has(tag)) current.text += '\n'
    }
    for (const child of node.children) visit(child)
    if (current && blocks.has(tag)) current.text += '\n'
  }

  root.find('script, style, iframe, nav, aside, footer, .subsubmenus, [hidden]').remove()
  root.find('br').replaceWith(' ')
  for (const list of root.find('ul:has(a[href^="#"])')) {
    const links = $(list).find('a[href^="#"]')
    if (links.text().replace(/\s/g, '') === $(list).text().replace(/\s/g, '')) {
      $(list).remove()
    }
  }
  visit(root[0])
  return sections.map((section, i) => {
    section.text = section.text.trim()
    const { heading, parents, parameters } = section
    const text = clean(section.text)
    return {
      heading, parents,
      text: text === 'Contents:' ? '' : text,
      parameters: [...new Set(parameters)],
      url: sectionUrl(page, section, sections[i + 1], pageText, minky),
    }
  })
}

// Supply raw responses in resolver order. Minky declares ISO-8859-1 in the HTML.
export function indexWeb(manual, pages) {
  const { id, products } = manual
  if (!pages.length || pages.length !== manual.pages.length) throw new Error('Missing pages for ' + id)
  const index = { ...manual, sections: [] }
  const mk3 = ['User Manual', 'Quick Reference', 'SD Card Playback', 'Calibration']
  const minky = id === 'minky-starshine'
  const vcv = id.endsWith('-vcv')
  const name = products[0].name.replace(/ for VCV Rack$/, '')
  for (const [i, url] of manual.pages.entries()) {
    const $ = loadBuffer(pages[i])
    const root = $(minky ? 'body' : '#content')
    const title = ' ' + clean($('title').text()).toLowerCase() + ' '
    // One Minky reference page has another product's title. Its menu and
    // the manual cover identify the source instead.
    const matches = minky ? $('script[src="menu.js"]').length : title.includes(` ${name.toLowerCase()} `)
    if (!root.length || !matches) {
      throw new Error('Expected manual for ' + name + ' at ' + url)
    }
    const notice = clean($('footer').text().split('|')[0])
    if (/©|copyright/i.test(notice)) index.copyright = notice
    const start = id === 'disting-mk3' ? mk3[i] : 'User Manual'
    const sections = sectionsForPage($, root, url, { minky, vcv, start })
    if (!sections.length || (!minky && !sections.some(s => s.text))) {
      throw new Error('Empty manual at ' + url)
    }
    if (minky && i === 0) {
      const cover = /Minky Starshine v(\d+(?:\.\d+)+) User Manual/i.exec(sections[0].heading)
      if (!cover) throw new Error('Missing Minky Starshine manual version')
      index.version = cover[1]
    }
    index.sections.push(...sections)
  }
  return index
}
