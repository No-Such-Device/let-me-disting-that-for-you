import assert from 'node:assert/strict'
import test from 'node:test'
import { hardware, notice, pdf } from '../fixtures/pdf.js'
import { indexPdf } from '../src/pdf.js'

const manual = {
  id: 'disting-nt', type: 'pdf', products: [{ id: 'disting-nt', name: 'disting NT' }],
  pages: ['https://www.expert-sleepers.co.uk/downloads/manuals/disting_NT_user_manual_1.20.pdf'],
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
