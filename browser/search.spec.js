import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { catalogue } from '../src/catalogue.js'
import { createSearch } from '../src/search.js'

const manuals = JSON.parse(readFileSync(join(process.env.DATA_DIR ?? 'data', 'manuals.json')))
const search = createSearch(manuals)

test('searches all manuals and progressively exposes every page in order', async ({ page }) => {
  await page.goto('/')
  const product = page.getByRole('combobox')
  await expect(product).toBeEnabled()
  await expect(product).toHaveValue('')
  await expect(product.getByRole('option')).toHaveCount(manuals.flatMap(m => m.products).length + 1)
  await expect(page.getByRole('status')).toContainText('Try MIDI clock')
  await page.getByRole('searchbox').fill('Granulator')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const hits = search('Granulator')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(20)
  await expect(cards.first()).toContainText('disting NT')
  await expect(cards.first()).toContainText('v' + hits[0].version)
  await expect(cards.first()).toContainText(hits[0].copyright)
  await expect(cards.first()).toContainText(hits[0].snippet)
  await expect(cards.first().getByRole('heading')).toHaveText('Granulator')
  await expect(cards.first().getByRole('link')).toHaveAttribute('href', /\.pdf#page=\d+$/)
  const more = page.getByRole('button', { name: 'Show more results' })
  for (let i = 20; i < hits.length; i += 20) {
    await more.click()
    await expect(cards.nth(i).getByRole('link')).toBeFocused()
  }
  await expect(more).toBeHidden()
  await expect(cards).toHaveCount(hits.length)
  expect(await cards.getByRole('link').evaluateAll(links => links.map(a => a.href)))
    .toEqual(hits.map(hit => hit.url))
  await expect(cards.getByText('disting EX', { exact: true }).first()).toBeVisible()
  await product.selectOption('disting-ex')
  await expect(cards).toHaveCount(Math.min(20, search('Granulator', 'disting-ex').length))
  await expect(cards.getByText('disting NT', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
})

test('web sections omit unpublished versions and keep state through theme changes', async ({ page }) => {
  await page.goto('/')
  const input = page.getByRole('searchbox')
  const product = page.getByRole('combobox')
  await product.selectOption('es-8')
  await input.fill('USB')
  const first = page.getByRole('article').first()
  const hit = search('USB', 'es-8')[0]
  await expect(first.getByRole('link')).toHaveAttribute('href', hit.url)
  await expect(first.getByRole('heading')).toContainText(hit.heading)
  await expect(first).toContainText(hit.copyright)
  await expect(first).not.toContainText(/v\d|undefined|unknown/i)
  for (const [colorScheme, color] of [['dark', 'rgb(16, 21, 28)'], ['light', 'rgb(239, 244, 250)']]) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('body')).toHaveCSS('background-color', color)
    await expect(product).toHaveValue('es-8')
    await expect(input).toHaveValue('USB')
    await expect(first).toContainText(hit.snippet)
  }
  await input.fill('nosuchmatch123')
  await expect(page.getByRole('status')).toContainText('No matches in ES-8')
  await expect(first).toHaveCount(0)
  await input.clear()
  await expect(page.getByRole('status')).toContainText('Try MIDI clock')
})

test('recovers from an unavailable catalogue', async ({ page }) => {
  await page.route('**/manuals.json', route => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto('/')
  await expect(page.getByRole('searchbox')).toBeDisabled()
  await expect(page.getByRole('status')).toContainText('Could not load')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('searchbox')).toBeFocused()
})

test('keeps long product names clear of the manual link on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/')
  await page.getByRole('combobox').selectOption('silent-way-vcv')
  await page.getByRole('searchbox').fill('MIDI')
  const first = page.getByRole('article').first()
  await expect(first.getByRole('heading')).toContainText('CV To MIDI')
  const name = await first.getByText('Silent Way for VCV Rack').boundingBox()
  const link = await first.getByRole('link').boundingBox()
  expect(name.x + name.width).toBeLessThanOrEqual(link.x)
  expect(link.height).toBeGreaterThanOrEqual(44)
  expect(link.x + link.width).toBeLessThanOrEqual(320)
})

test('every catalogue filter finds its own labelled, attributed manual', async ({ page }) => {
  await page.goto('/')
  const input = page.getByRole('searchbox')
  const product = page.getByRole('combobox')
  const first = page.getByRole('article').first()
  const expected = catalogue.flatMap(m => m.products)
  await expect(product.getByRole('option')).toHaveText(['All products', ...expected.map(p => p.name)])
  for (const { id, name } of expected) {
    const manual = manuals.find(m => m.products.some(p => p.id === id))
    const sample = manual.sections.find(s => !s.continued && s.text && /[a-z]/i.test(s.heading))
    await product.selectOption(id)
    await input.fill(sample.heading)
    await expect(first.locator('b')).toHaveText(name)
    await expect(first.getByRole('link')).toHaveAttribute('href', sample.url)
    if (manual.version) await expect(first.locator('.meta small')).toHaveText('v' + manual.version)
    else await expect(first.locator('.meta small')).toHaveCount(0)
    if (manual.copyright) await expect(first).toContainText(manual.copyright)
  }
})

test('exact Feedback parameters precede every passing mention on repeated NT searches', async ({ page }) => {
  const nt = manuals.find(m => m.id === 'disting-nt')
  const matches = nt.sections.filter(s => /\bfeedback/i.test(s.heading + ' ' + s.text))
  const exact = matches.filter(s => s.parameters.includes('Feedback'))
  expect(exact.length).toBeGreaterThan(0)
  expect(matches.length).toBeGreaterThan(exact.length)

  await page.goto('/')
  await page.getByRole('combobox').selectOption(nt.id)
  const input = page.getByRole('searchbox')
  const cards = page.getByRole('article')
  const more = page.getByRole('button', { name: 'Show more results' })
  let previous
  for (const query of ['Feedback', 'feedback']) {
    await input.fill(query)
    for (let i = 20; i < matches.length; i += 20) await more.click()
    await expect(cards).toHaveCount(matches.length)
    await expect(more).toBeHidden()
    const actual = await cards.getByRole('link').evaluateAll(links => links.map(a => a.ariaLabel))
    const label = s => ['Page ' + s.page, s.heading, 'disting NT'].join(' · ')
    expect(actual.slice(0, exact.length)).toEqual(exact.map(label))
    expect([...actual].sort()).toEqual(matches.map(label).sort())
    if (previous) expect(actual).toEqual(previous)
    previous = actual
  }
})
