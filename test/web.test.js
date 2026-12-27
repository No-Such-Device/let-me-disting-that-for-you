import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogue } from '../src/catalogue.js'
import { indexWeb } from '../src/web.js'

const manual = id => catalogue.find(m => m.id === id)
const page = (title, content) => Buffer.from(`
  <title>${title}</title><nav>Home</nav><div id="content">${content}</div>
  <footer> &copy; 2026 Expert Sleepers Ltd | <a>Privacy Policy</a></footer>`)
const hardware = content => page('Expert Sleepers ES-8 User Manual', `
  <div>Firmware version 1.1.0</div><h2>User Manual</h2>${content}`)

test('isolates manual text and preserves heading paths, anchors and inline spacing', () => {
  const source = manual('es-8')
  const result = indexWeb(source, [hardware(`
    <p>Contents:<ul><li><a href="#clock">Clock</a></ul>
    <a name="clock"></a><h3>Clock</h3>
    Sync <b>in</b>put<br>One<table><tr><td>two</td><td>three</td></tr></table>
    <script>ignore()</script><h4 id="rate">Rate</h4>48kHz
    <a name="power"><h3>Power</h3></a>Supply
    <h3>Line <a name="io">I/O</a></h3>Connect here`)])
  assert.equal(result.id, source.id)
  assert.deepEqual(result.products, source.products)
  assert.equal(result.copyright, '© 2026 Expert Sleepers Ltd')
  assert.ok(!('version' in result))
  assert.deepEqual(result.sections.map(s => s.text), ['', 'Sync input One two three', '48kHz', 'Supply', 'Connect here'])
  assert.deepEqual(result.sections[2].parents, ['User Manual', 'Clock'])
  assert.deepEqual(result.sections[3].parents, ['User Manual'])
  assert.deepEqual(result.sections.slice(1).map(s => s.url),
    ['clock', 'rate', 'power', 'io'].map(name => source.pages[0] + '#' + name))
})

test('decodes declared UTF-8 and skips hidden content and navigation inside the manual', () => {
  const bytes = hardware(`
    <nav>Menu</nav><div class="subsubmenus">Products</div>
    <h3>Réglages<br>USB</h3><span hidden>Old settings</span>±5 V &amp; 48 kHz`)
  const utf8 = Buffer.concat([Buffer.from('<meta charset="utf-8">'), bytes])
  const { sections } = indexWeb(manual('es-8'), [utf8])
  assert.deepEqual(sections.map(s => [s.heading, s.text]), [
    ['User Manual', ''], ['Réglages USB', '±5 V & 48 kHz'],
  ])
})

test('keeps mk3 algorithms, parameter labels and SD settings on their own pages', () => {
  const source = manual('disting-mk3')
  const result = indexWeb(source, [
    '<h2>User Manual</h2>Start',
    `<h2>Quick Reference</h2><h2>The Algorithms</h2>
     <p><a name="1a"></a><h3>1-a Adder</h3>
     <table class="params"><tr><th>Parameter<th>Min<th>Description
       <tr><td>0<td>0<td>Offset.<tr><td>1<td>1<td>Sets the scale.</table>
     <h3>Delay</h3>See Offset`,
    `<h2>SD Card Playback</h2><h3>Playlist</h3>
     <table class="params"><tr><th>Setting<th>Default<th>Description
       <tr><td>bendRange<td>2<td>Range.</table>`,
    '<h2>Calibration</h2>Calibrate',
  ].map(body => page('Expert Sleepers Disting mk3', body)))
  const find = heading => result.sections.find(s => s.heading === heading)
  assert.deepEqual(find('1-a Adder').parameters, ['Offset'])
  assert.equal(find('1-a Adder').url, source.pages[1] + '#1a')
  assert.deepEqual(find('Delay').parameters, [])
  assert.deepEqual(find('Playlist').parameters, ['bendRange'])
  assert.deepEqual(find('Playlist').parents, ['SD Card Playback'])
  assert.deepEqual(find('Calibration').parents, [])
  assert.deepEqual([...new Set(result.sections.map(s => s.url.split('#')[0]))], source.pages)
})

test('VCV manual excludes the introduction and following sales section', () => {
  const source = manual('silent-way-vcv')
  const result = indexWeb(source, [page('Silent Way', `
    <h2>Introduction</h2>Buy now<p><a name="manual"></a><h2>User Manual</h2>
    <div><h3>CV-To-MIDI &amp; more</h3></div>
    <div><b>Clock</b>: send pulses. Use the <b>Scale</b> knob.</div>
    <h2>Pricing</h2>Subscribe`)])
  assert.equal(result.sections.length, 2)
  assert.equal(result.sections[0].url, source.pages[0])
  const section = result.sections[1]
  assert.equal(section.text, 'Clock: send pulses. Use the Scale knob.')
  assert.deepEqual(section.parameters, ['Clock', 'Scale'])
  assert.equal(section.url, source.pages[0].split('#')[0] + '#:~:text=CV%2DTo%2DMIDI%20%26%20more')
})

test('Minky uses the cover version, original encoding and distinct repeated heading links', () => {
  const source = manual('minky-starshine')
  const url = source.pages[0] + 'ref_requirements.html'
  const minky = html => Buffer.from('<meta charset="ISO-8859-1"><script src="menu.js"></script>' + html, 'latin1')
  const result = indexWeb({ ...source, pages: [...source.pages, url] }, [
    minky('<h1>Expert Sleepers<br>Minky Starshine<br>v1.0.7<br>User Manual</h1>'),
    minky(`<title>Augustus Loop User Manual</title><h1>Reference</h1>
      <h2>Installation<h2><h3>Windows</h3>Copy the file.
      <h2>System requirements</h2><h3>Windows</h3>Requires a PC.
      <h2>Misc</h2><ul><li>Pitch - ±2 semitones</ul>`),
  ])
  assert.equal(result.version, '1.0.7')
  assert.ok(!('copyright' in result))
  assert.ok(result.sections.every(s => s.heading))
  const windows = result.sections.filter(s => s.heading === 'Windows')
  assert.equal(windows.length, 2)
  assert.notEqual(windows[0].url, windows[1].url)
  assert.equal(windows[1].url, url + '#:~:text=Windows,-Requires%20a%20PC.')
  assert.deepEqual(result.sections.at(-1).parameters, ['Pitch'])
  assert.equal(result.sections.at(-1).text, 'Pitch - ±2 semitones')
})

test('fails closed on incomplete downloads or a missing manual boundary', () => {
  assert.throws(() => indexWeb(manual('disting-mk3'), [hardware('Partial')]), /pages/)
  assert.throws(() => indexWeb(manual('encoders-vcv'), [page('Encoders', '<h2>Introduction</h2>Buy')]), /manual/i)
  assert.throws(() => indexWeb(manual('es-8'), [hardware('')]), /empty/i)
  assert.throws(() => indexWeb(manual('es-8'), [page('ES-3', '<h2>User Manual</h2>Setup')]), /ES-8/i)
})

test('disambiguates earlier mentions without consuming the next paragraph', () => {
  const result = indexWeb(manual('es-8'), [hardware(`
    <ul><li>See <a href="#setup">Output sockets</a> below.</li></ul>
    <h3>Output sockets</h3>Jack connections.<p>More detail.</p>`)])
  assert.equal(result.sections[0].text, 'See Output sockets below.')
  assert.equal(result.sections[1].url, manual('es-8').pages[0] +
    '#:~:text=Output%20sockets,-Jack%20connections.')
})

test('uses the page for a heading-only Minky cover and rejects unrelated companion pages', () => {
  const source = manual('minky-starshine')
  const cover = Buffer.from('<script src="menu.js"></script><h1>Minky Starshine v1.2 User Manual</h1>')
  assert.equal(indexWeb(source, [cover]).sections[0].url, source.pages[0])
  const pages = [...source.pages, source.pages[0] + 'intro.html']
  assert.throws(() => indexWeb({ ...source, pages }, [cover, Buffer.from('<h1>Error</h1>')]), /Expected manual/)
})
