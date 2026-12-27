import { test, expect } from '@playwright/test'

const input = page => page.getByRole('searchbox')
const product = page => page.getByRole('combobox')
const skip = page => page.getByRole('button', { name: 'Skip' })
const links = page => page.getByRole('article').getByRole('link').evaluateAll(list => list.map(a => a.href))

async function pause(page) {
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'))
}

async function copyLink(page, text, scope) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await product(page).selectOption(scope)
  await input(page).fill(text)
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible()
  const url = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  expect(url.searchParams.get('q')).toBe(text)
  expect(url.searchParams.get('product')).toBe(scope)
  return url.href
}

test('replays the real filtered search at the reviewed pace across a theme change', async ({ page, colorScheme }) => {
  const text = 'MIDI + clock & / #?'
  const url = await copyLink(page, text, 'disting-ex')
  const manual = await links(page)
  expect(manual.length).toBeGreaterThan(0)
  await pause(page)
  await page.goto(url)
  await expect(skip(page)).toBeVisible()
  await expect(product(page)).toHaveValue('disting-ex')
  await expect(page.locator('#pointer')).toBeVisible()
  await page.clock.runFor(490)
  await expect(input(page)).toHaveValue('')
  await page.clock.runFor(500)
  await expect(input(page)).toHaveValue(/^MIDI/)
  await page.emulateMedia({ colorScheme: colorScheme === 'dark' ? 'light' : 'dark' })
  await page.clock.runFor(400)
  await page.emulateMedia({ colorScheme })
  await page.clock.runFor(700)
  await expect(skip(page)).toBeHidden()
  await expect(input(page)).toHaveValue(text)
  await expect(product(page)).toBeEnabled()
  expect(await links(page)).toEqual(manual)
  await page.reload()
  await expect(input(page)).toBeEditable()
  expect(await links(page)).toEqual(manual)

  // Follow the real result URL, keeping the external navigation offline.
  await page.route('https://www.expert-sleepers.co.uk/**', route => route.fulfill({ body: 'Manual' }))
  await page.getByRole('article').first().getByRole('link').click()
  await expect(page).toHaveURL(manual[0])
  await page.goBack()
  await expect(input(page)).toBeEditable()
  expect(await links(page)).toEqual(manual)
})

test('skips either phase, remembers each scope, and replays in a fresh tab', async ({ page, context }) => {
  await pause(page)
  const all = await copyLink(page, 'Granulator', '')
  const manual = await links(page)
  await page.goto(all)
  await skip(page).click()
  await expect(page.getByRole('article').first().getByRole('link')).toBeFocused()
  await expect(input(page)).toHaveValue('Granulator')
  expect(await links(page)).toEqual(manual)

  const scoped = all + 'disting-nt'
  await page.goto(scoped)
  await expect(skip(page)).toBeVisible()
  await page.clock.runFor(800)
  await expect(input(page)).toHaveValue(/^Gra$/)
  await skip(page).click()
  await expect(product(page)).toHaveValue('disting-nt')
  await expect(input(page)).toHaveValue('Granulator')
  await page.reload()
  await expect(input(page)).toBeEditable()
  await page.goto(all)
  await expect(input(page)).toBeEditable()
  await expect(product(page)).toHaveValue('')
  expect(await links(page)).toEqual(manual)

  const other = await context.newPage()
  await other.goto(all)
  await expect(skip(other)).toBeVisible()
  await expect(input(other)).toHaveValue('')
})

test('reduced motion bypasses replay and records the opening', async ({ page }) => {
  await pause(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?q=USB&product=es-8')
  await expect(input(page)).toBeEditable()
  await expect(product(page)).toHaveValue('es-8')
  await expect(page.getByRole('article').first()).toContainText('ES-8')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  await expect(input(page)).toBeEditable()
  await page.getByRole('button', { name: 'Preview shared link' }).click()
  await expect(skip(page)).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(skip(page)).toBeHidden()
  await expect(input(page)).toHaveValue('USB')
})

test('keyboard preview hands focus to Skip and returns it after either exit', async ({ page }) => {
  await pause(page)
  await page.goto('/')
  await product(page).selectOption('disting-nt')
  await input(page).fill('Granulator')
  const manual = await links(page)
  const preview = page.getByRole('button', { name: 'Preview shared link' })
  await preview.focus()
  for (const exit of ['Enter', 'Escape', 'complete']) {
    await page.keyboard.press('Enter')
    await expect(skip(page)).toBeFocused()
    if (exit === 'complete') await page.clock.runFor(2100)
    else await page.keyboard.press(exit)
    await expect(preview).toBeFocused()
    expect(await links(page)).toEqual(manual)
  }
})

test('offers manual copying and remembers reloads when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('Storage disabled') } })
  })
  await pause(page)
  await page.goto('/?q=USB&product=es-8')
  await skip(page).click()
  await page.getByRole('button', { name: 'Copy link' }).click()
  const address = page.getByRole('textbox', { name: 'Shared link' })
  await expect(address).toHaveValue(page.url())
  await expect(address).toBeFocused()
  await page.reload()
  await expect(input(page)).toBeEditable()
  await expect(product(page)).toHaveValue('es-8')
  await expect(page.getByRole('article').first()).toContainText('ES-8')
})
