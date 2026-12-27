import assert from 'node:assert/strict'
import test from 'node:test'
import { createSearch } from '../src/search.js'

const nt = { id: 'disting-nt', name: 'disting NT' }
const ex = { id: 'disting-ex', name: 'disting EX' }
const copyright = '© Expert Sleepers'

function pdf(product, sections) {
  return { id: product.id, products: [product], version: '1.2', copyright,
    sections: sections.map(([page, heading, text, extra]) => ({
      page, heading, parents: [], text, parameters: [],
      url: 'https://example.org/' + product.id + '.pdf#page=' + page,
      ...extra,
    })) }
}

test('ranks exact names before inherited headings and mentions, with stable ties', () => {
  const search = createSearch([
    pdf(nt, [
      [2, 'Pitch', 'Clock setting and the clock.'],
      [3, 'Controls', 'Pulses', { parents: ['Clock'] }],
      [4, 'Clock', 'Sync to MIDI'],
      [5, 'Clock', 'More details', { continued: true }],
      [6, 'Setup', 'Clockable delay'],
      [7, 'Reset clock', ''],
      [8, 'Mix', 'Clock 0 1', { parameters: ['Clock'] }],
      [8, 'Delay', 'Internal Clock'],
    ]),
    pdf(ex, [[1, '2 – Clock', 'External'], [2, 'Other', 'The clock']]),
  ])
  const results = search('clock')
  assert.deepEqual(results.map(r => [r.products[0].id, r.page]), [
    [nt.id, 4], [ex.id, 1], [nt.id, 8], [nt.id, 3], [nt.id, 5],
    [nt.id, 7], [nt.id, 2], [nt.id, 8], [ex.id, 2], [nt.id, 6],
  ])
  assert.deepEqual(results[2].products, [nt])
  assert.equal(results[2].version, '1.2')
  assert.equal(results[2].copyright, copyright)
  assert.equal(results[2].url, 'https://example.org/disting-nt.pdf#page=8')
  assert.equal(results[2].count, 1)
  assert.equal(results[6].count, 2)
  assert.deepEqual(results[3].parents, ['Clock'])
  assert.ok(results.every(r => r.snippet && r.count > 0))
  assert.deepEqual(search('CLOCK'), results)
  for (const product of [nt, ex]) {
    assert.deepEqual(search('clock', product.id), results.filter(r => r.products[0].id === product.id))
  }
  assert.deepEqual(search('clock', 'unknown'), [])
})

test('matches prefixes at word starts across the section, preserving phrase priority', () => {
  const search = createSearch([pdf(nt, [
    [1, 'Pitch', 'The octave is set by V/Oct.'],
    [2, 'Setup', 'A pitch octave.'],
    [3, 'Intro', 'The pitch. Oct, then pitch/Oct.'],
    [4, 'Notes', 'An octopus in a concert pitch example.'],
    [5, 'Other', 'Octave and repitch.'],
    [6, 'Voltage', 'Input +5V or 5V, I2C'],
    [7, 'Multisample', 'Polyphony'],
  ])])
  const results = search('  PITCH – Oct! ')
  assert.deepEqual(results.map(r => r.page), [3, 2, 1, 4])
  assert.equal(results[0].count, 2)
  assert.equal(results[0].snippet, 'The pitch. Oct, then pitch/Oct.')
  assert.equal(search('V/oct')[0].page, 1)
  assert.equal(search('+5v')[0].count, 2)
  assert.equal(search('I2C')[0].page, 6)
  assert.equal(search('pit oct').length, 4)
  for (const query of ['', '  ', '++/', 'sample', 'pitch I2C']) assert.deepEqual(search(query), [])
})

test('recognizes disting algorithm codes while keeping codes searchable', () => {
  for (const [id, code] of [['disting-mk4', 'A-7'], ['disting-mk3', '1-a'], ['disting-ex', '11 –']]) {
    const search = createSearch([pdf({ id, name: id }, [
      [1, 'General', 'Comparator', { parameters: ['Comparator'] }],
      [2, code + ' Comparator', 'Signal'],
      [3, 'Input', 'Signal', { parents: [code + ' Comparator'] }],
      [4, 'Comparator (legacy)', 'Signal'],
    ])])
    assert.deepEqual(search('Comparator').map(r => r.page), [2, 1, 3, 4])
    assert.equal(search(code + ' Comparator')[0].page, 2)
  }
})

test('inherits exact names without counting headings again on every page', () => {
  const search = createSearch([pdf(ex, [
    [1, '11 – Granulator', 'Granulator setup'],
    [2, '11 – Granulator', 'The granulator', { continued: true }],
    [2, 'Effects', 'Delay', { parents: ['11 – Granulator'] }],
    [3, 'Notes', 'Routing', { parents: ['Granulator reference'] }],
  ])])
  assert.deepEqual(search('granulator').map(r => [r.page, r.heading, r.count]), [
    [1, '11 – Granulator', 2], [2, '11 – Granulator', 1], [2, 'Effects', 1],
  ])
  assert.deepEqual(search('granulator reference').map(r => r.page), [3])
})

test('shows a shared web section once and keeps only the selected product label when filtered', () => {
  const products = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }]
  const url = 'https://example.org/manual.html#io'
  const search = createSearch([{ id: 'shared', products, sections: [
    { heading: 'I/O', parents: [], text: 'Input', parameters: [], url },
  ] }])
  const results = search('input')
  assert.equal(results.length, 1)
  assert.deepEqual(results[0].products, products)
  assert.equal(results[0].url, url)
  assert.ok(!('version' in results[0]))
  assert.ok(!('copyright' in results[0]))
  for (const product of products) {
    assert.deepEqual(search('input', product.id), [{ ...results[0], products: [product] }])
  }
})

test('returns every page, with original text around the best match', () => {
  const body = 'Clockwise. ' + 'Signal. '.repeat(90) + 'Set the CLOCK! ' + 'More. '.repeat(70)
  const search = createSearch([pdf(nt, Array.from({ length: 1200 }, (_, i) => [i + 1, 'Timing', body]))])
  const results = search('clock')
  assert.equal(results.length, 1200)
  assert.equal(results.at(-1).page, 1200)
  assert.equal(results[0].count, 2)
  assert.match(results[0].snippet, /^….*Set the CLOCK!.*…$/)
  assert.ok(results[0].snippet.length <= 200)
})
