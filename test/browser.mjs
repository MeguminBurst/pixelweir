import { launch } from '../scripts/chrome.mjs'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
mkdirSync('artifacts', { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 980 }, offline: true })
  const errors = [],
    network = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) network.push(r.url())
  })
  page.setDefaultTimeout(6000)
  const url = new URL('../dist/PixelWeir.html', import.meta.url).href
  await page.goto(url)
  const ready = () =>
    page.waitForFunction(() => document.getElementById('percent').textContent === '3.734%', null, {
      timeout: 5000,
    })
  await ready()
  await page.screenshot({ path: 'artifacts/preview.png' })
  await page.screenshot({ path: 'docs/preview.jpg', quality: 91 })
  assert.equal(await page.innerText('#regions'), '12')
  const box = await page.locator('#stage').boundingBox()
  const move = (x, y) => page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 5 })
  await move(0.76, 0.5)
  await page.mouse.down()
  await move(0.25, 0.5)
  await page.mouse.up()
  assert.match(await page.innerText('#modeText'), /25%/)
  await page.keyboard.press('ArrowRight')
  assert.match(await page.innerText('#modeText'), /26%/)
  await page.click('#diff')
  await page.locator('#groups button').nth(1).click()
  assert.match(await page.innerText('#bounds'), /230 × 54/)
  await page.screenshot({ path: 'artifacts/diff.png' })
  await page.click('#ignore')
  await move(0.96, 0.12)
  await page.mouse.down()
  await move(0.86, 0.03)
  await page.mouse.up()
  assert.equal(await page.innerText('#regions'), '10')
  assert.match(await page.innerText('#counts'), /22,992/)
  await page.click('#reset')
  assert.equal(await page.innerText('#regions'), '12')
  await page.locator('#threshold').press('End')
  assert.equal(await page.innerText('#regions'), '0')
  await page.click('#rules')
  await page.fill('#configText', readFileSync('examples/ignore-clock.json', 'utf8'))
  await page.click('#apply')
  assert.equal(await page.innerText('#regions'), '10')
  const download = async (id) => {
    const wait = page.waitForEvent('download')
    await page.click('#' + id)
    return (await wait).path()
  }
  const report = JSON.parse(readFileSync(await download('json'), 'utf8'))
  assert.equal(report.changed, 22992)
  const file = await download('png')
  assert.ok(readFileSync(file).length > 2000)
  await page.click('#load')
  await page.setInputFiles('#a', 'examples/before.png')
  await page.setInputFiles('#b', {
    name: 'wrong.png',
    mimeType: 'image/png',
    buffer: Buffer.from('broken'),
  })
  await page.click('#compare')
  await page.waitForSelector('#err:not(:empty)')
  assert.equal(await page.innerText('#regions'), '10')
  await page.setInputFiles('#b', 'examples/after.png')
  await page.click('#compare')
  await page.waitForSelector('#import', { state: 'hidden' })
  assert.equal(await page.innerText('#regions'), '12')
  for (const width of [1120, 975, 808, 640, 390, 340]) {
    await page.setViewportSize({ width, height: 850 })
    await page.reload()
    await ready()
    await page.screenshot({ path: 'artifacts/width-' + width + '.png', fullPage: true })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      'overflow ' + width,
    )
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(network, [])
  console.log('Offline browser checks passed for seven viewport widths')
} finally {
  await browser.close()
}
