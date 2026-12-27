import assert from 'node:assert/strict'
import test from 'node:test'
import { indexPdf } from '../src/pdf.js'

const manual = {
  id: 'disting-nt', type: 'pdf', products: [{ id: 'disting-nt', name: 'disting NT' }],
  pages: ['https://www.expert-sleepers.co.uk/downloads/manuals/disting_NT_user_manual_1.20.pdf'],
}
const notice = 'Copyright © 2026 Expert Sleepers Ltd. All rights reserved.'

// Generate small PDFs in memory so the tests exercise the real extractor
// without downloading or storing any publisher files.
function pdf(pages, outline = []) {
  const kids = pages.map((_, i) => (4 + i * 2) + ' 0 R').join(' ')
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${outline.length ? '/Outlines 3 0 R' : ''} >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] /MediaBox [0 0 600 800]
      /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica
      /Encoding /WinAnsiEncoding >> >> >> >>`,
    outline.length ? '<< /Type /Outlines /First 16 0 R /Last 16 0 R /Count 3 >>' : 'null',
  ]
  for (const page of pages) {
    const stream = page.map(([x, y, text]) => `BT /F1 11 Tf ${x} ${y} Td (${text}) Tj ET\n`).join('')
    objects.push(`<< /Type /Page /Parent 2 0 R /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`)
  }
  objects.push(...outline)
  let source = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, object] of objects.entries()) {
    offsets.push(String(source.length).padStart(10, '0') + ' 00000 n ')
    source += `${i + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = source.length
  source += `xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(source, 'latin1')
}

function hardware({ model = 'disting NT', version = '1.20', copyright = notice, heading = 'Mix' } = {}) {
  return pdf([
    [[60, 700, 'User Manual Version ' + version]],
    [[60, 600, copyright]],
    [[60, 700, 'Table of Contents'], [60, 600, 'Mix']],
    [[60, 730, 'Granulator'], [60, 700, 'Congratulations on your purchase of the ' + model + '.'],
      [60, 650, 'Mix'], [60, 550, heading],
      [77, 510, 'Name'], [150, 510, 'Min'], [200, 510, 'Max'], [300, 510, 'Description'],
      [77, 490, 'Input'], [77, 477, 'gain'], [150, 490, '0'], [200, 490, '10'], [300, 490, 'Level'],
      [480, 45, 'Page 4']],
    [[300, 730, 'Continued description'], [77, 700, 'Delay'], [150, 700, '0'], [200, 700, '20'],
      [77, 670, 'or'], [150, 670, '0'], [200, 670, '100'],
      [60, 500, 'Control'], [77, 470, 'Ignore'], [150, 470, '0'],
      [100, 410, 'Name'], [170, 410, 'Min'], [210, 410, 'Max'], [300, 410, 'Description'],
      [60, 390, '1'], [90, 390, 'Rate'], [170, 390, '-1'], [210, 390, '1'], [300, 390, 'Speed']],
    [[480, 45, 'Page 6']],
  ], [
    '<< /Title (Granulator) /Parent 3 0 R /Dest [10 0 R /XYZ 60 745 0] /First 17 0 R /Last 18 0 R /Count 2 >>',
    '<< /Title (Mix) /Parent 16 0 R /Dest [10 0 R /XYZ 60 565 0] /Next 18 0 R >>',
    '<< /Title (Control) /Parent 16 0 R /Dest [12 0 R /XYZ 60 515 0] /Prev 17 0 R >>',
  ])
}

test('uses bookmark positions, keeps page boundaries and scopes table continuations', async () => {
  const bytes = hardware()
  const result = await indexPdf(manual, bytes)
  assert.deepEqual(await indexPdf(manual, bytes), result)
  assert.equal(result.version, '1.20')
  assert.equal(result.copyright, notice)
  assert.equal(result.pageCount, 6)
  assert.deepEqual(result.sections.map(s => [s.page, s.heading, s.continued, s.parameters]), [
    [4, 'Granulator', false, []], [4, 'Mix', false, ['Input gain']],
    [5, 'Mix', true, ['Delay']], [5, 'Control', false, ['Rate']],
  ])
  assert.match(result.sections[0].text, /NT\. Mix$/)
  assert.doesNotMatch(result.sections[1].text, /Page 4|Continued/)
  assert.match(result.sections[2].text, /^Continued description/)
  assert.deepEqual(result.sections[2].parents, ['Granulator'])
  assert.equal(result.sections[2].url, manual.pages[0] + '#page=5')
})

test('reads software contents indentation, multi-page entries and a split word', async () => {
  const source = { ...manual, pages: ['https://example.org/example_2_1_0_manual.pdf'],
    products: [{ id: 'example', name: 'Example' }], id: 'example' }
  const result = await indexPdf(source, pdf([
    [[60, 700, 'Example v2.1.0 User Manual']], [[60, 600, notice]],
    [[60, 720, 'Contents'], [60, 700, 'Setup'], [510, 700, '5']],
    [[85, 700, 'Offset'], [150, 700, '!'], [510, 700, '5']],
    [[60, 720, 'Setup'], [60, 700, 'Offset'], [60, 650, 'The plug-in fi'], [122, 650, 'le']],
  ]))
  assert.equal(result.version, '2.1.0')
  assert.deepEqual(result.sections.map(s => [s.heading, s.parents]), [['Setup', []], ['Offset', ['Setup']]])
  assert.equal(result.sections[1].text, 'The plug-in file')
})

test('rejects truncated, unrelated or inconsistent manuals', async () => {
  await assert.rejects(indexPdf(manual, Buffer.from('html')), /Invalid/)
  await assert.rejects(indexPdf(manual, hardware().subarray(0, -50)), /truncated/)
  await assert.rejects(indexPdf(manual, hardware({ model: 'disting EX' })), /Expected manual/)
  await assert.rejects(indexPdf(manual, hardware({ version: '1.19' })), /version/)
  await assert.rejects(indexPdf(manual, hardware({ copyright: 'Unknown' })), /copyright/)
  await assert.rejects(indexPdf(manual, hardware({ heading: 'Other' })), /Missing heading/)
})

test('distinguishes centred setting names and numbered labels from value lists', async () => {
  const source = { ...manual, pages: ['https://example.org/fixed_manual.pdf'] }
  const result = await indexPdf(source, pdf([
    [[60, 720, 'disting NT User Manual Revision 1.0']], [[60, 600, notice]],
    [[60, 720, 'Contents'], [60, 680, 'Settings'], [520, 680, '4']],
    [[60, 720, 'Settings'],
      [60, 690, 'Setting'], [110, 690, 'Function'], [180, 690, 'Default'],
      [60, 660, '1'], [100, 667, 'MIDI clock'], [100, 653, 'divisor'], [180, 660, '12'],
      [60, 600, 'Value'], [110, 600, 'Name'], [220, 600, 'Description'],
      [60, 575, '0'], [100, 575, 'Off'], [220, 575, 'Disable'],
      [60, 510, 'Parameter'], [140, 510, 'Min'], [190, 510, 'Max'],
      [240, 510, 'Default'], [320, 510, 'Description'],
      [60, 490, '0'], [140, 490, '0'], [190, 490, '1'], [240, 490, '0'], [320, 490, 'Z Mode.'],
      [60, 470, '1'], [140, 470, '0'], [190, 470, '1'], [240, 470, '0'], [320, 470, 'Sets the rate.']],
  ]))
  assert.equal(result.version, '1.0')
  assert.deepEqual(result.sections[0].parameters, ['MIDI clock divisor', 'Z Mode'])
})
