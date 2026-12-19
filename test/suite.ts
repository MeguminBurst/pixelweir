import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { deflateSync, inflateSync } from 'node:zlib'
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { compare, policy, rectangle, type Raster, dimensions } from '../src/engine.ts'
import { encodePNG, readPNG } from '../src/png.ts'

const white = (width: number, height = 1): Raster => ({
  width,
  height,
  pixels: new Uint8Array(width * height * 4).fill(255),
})
function dots(w: number, h: number, list: number[]) {
  const r = white(w, h)
  for (const i of list) r.pixels[i * 4] = 0
  return r
}
const decode = (b: Uint8Array) =>
  readPNG(b, async (bytes, maxOutputLength) => inflateSync(bytes, { maxOutputLength }))
const encode = (r: Raster) => encodePNG(r, (b) => deflateSync(b))
test('identical images, no mutations', () => {
  const a = white(4),
    { report } = compare(a, a)
  assert.deepEqual(a, white(4))
  assert.equal(report.changed, 0)
  assert.equal(report.peak, 0)
  assert.deepEqual(report.groups, [])
})
test('strict single-channel threshold', () => {
  const b = white(2)
  b.pixels[1] -= 24
  b.pixels[6] -= 25
  const { report } = compare(white(2), b)
  assert.equal(report.changed, 1)
  assert.equal(report.peak, 25)
  assert.equal(report.groups[0].x, 1)
})
test('alpha is flattened on white before measuring', () => {
  const b = dots(2, 1, [0, 1])
  b.pixels[3] = 0
  b.pixels[7] = 128
  const { report } = compare(white(2), b)
  assert.equal(report.peak, 128)
  assert.equal(report.changed, 1)
})
test('overlap counts once and changes denominator', () => {
  const { report, image } = compare(white(5), dots(5, 1, [0, 1, 2, 4]), {
    threshold: 0,
    ignore: [
      { x: 0, y: 0, w: 2, h: 1 },
      { x: 1, y: 0, w: 2, h: 1 },
    ],
  })
  assert.equal(report.ignored, 3)
  assert.equal(report.examined, 2)
  assert.equal(report.percent, 50)
  assert.deepEqual([...image.pixels.slice(0, 4)], [105, 128, 160, 255])
  assert.deepEqual([...image.pixels.slice(-4)], [233, 36, 78, 255])
})
test('reject invalid or complete exclusions', () => {
  for (const x of [-1, 0.5, 1])
    assert.throws(() => policy({ threshold: 0, ignore: [{ x, y: 0, w: 1, h: 1 }] }, 1, 1))
  assert.throws(() =>
    compare(white(1), white(1), { threshold: 255, ignore: [{ x: 0, y: 0, w: 1, h: 1 }] }),
  )
  for (const threshold of [-1, 1.4, 256, '3'])
    assert.throws(() => policy({ threshold, ignore: [] }, 3, 2))
})
test('limits and length checks', () => {
  assert.throws(() => dimensions(16385, 1))
  assert.throws(() => dimensions(4096, 4096))
  assert.throws(() => compare(white(2), white(1, 2)))
  assert.throws(() => compare({ ...white(1), width: 2 }, white(2)))
})
test('opposite corners normalized', () => {
  assert.deepEqual(rectangle([7.5, 6], [2.4, -1], 7, 9), { x: 2, y: 0, w: 5, h: 6 })
})
test('8-way adjacency, no wrapping across row ends', () => {
  const { report } = compare(white(5, 3), dots(5, 3, [0, 4, 5, 11]))
  assert.deepEqual(report.groups, [
    { x: 0, y: 0, w: 2, h: 3, pixels: 3 },
    { x: 4, y: 0, w: 1, h: 1, pixels: 1 },
  ])
})
test('largest 100 retained stably, total uncapped', () => {
  const { report } = compare(
    white(203),
    dots(203, 1, [...Array.from({ length: 102 }, (_, i) => i * 2), 201]),
  )
  assert.equal(report.components, 101)
  assert.equal(report.groups.length, 100)
  assert.equal(report.groups[0].pixels, 3)
  assert.equal(report.groups.at(-1)?.x, 196)
})
test('seeded cross-check against a set-based reference', () => {
  let state = 773
  function roll() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state >>> 16
  }
  for (let t = 0; t < 150; t++) {
    const w = 1 + (roll() % 14),
      h = 1 + (roll() % 12)
    const marked = new Set(Array.from({ length: w * h }, (_, i) => i).filter(() => roll() % 3 === 0))
    const { report } = compare(white(w, h), dots(w, h, [...marked]))
    assert.equal(report.changed, marked.size)
    const sizes: number[] = []
    while (marked.size) {
      const start = marked.values().next().value!
      marked.delete(start)
      const cluster = [start]
      for (const p of cluster)
        for (const q of marked) {
          if (Math.abs((p % w) - (q % w)) <= 1 && Math.abs(Math.floor(p / w) - Math.floor(q / w)) <= 1) {
            cluster.push(q)
            marked.delete(q)
          }
        }
      sizes.push(cluster.length)
    }
    assert.equal(report.components, sizes.length)
    assert.deepEqual(
      report.groups.map((g) => g.pixels),
      sizes.sort((a, b) => b - a),
    )
  }
})
test('PNG preserves raw RGBA including invisible colors', async () => {
  const r = white(17, 5)
  r.pixels.forEach((_, i) => (r.pixels[i] = i * 13))
  assert.deepEqual(await decode(encode(r)), r)
})
test('bad checksum, truncation, unknown magic', async () => {
  const b = encode(white(3))
  await assert.rejects(decode(b.slice(0, -1)))
  b[18] ^= 1
  await assert.rejects(decode(b))
  await assert.rejects(decode(new Uint8Array(0)))
})
const cli = (...args: string[]) =>
  spawnSync(
    process.execPath,
    ['dist/pixelweir.mjs', 'examples/before.png', 'examples/after.png', ...args],
    { encoding: 'utf8' },
  )
test('bundled CLI passes at inclusive budget', () => {
  const result = cli('--max-changed', '23149')
  assert.equal(result.status, 0)
  const r = JSON.parse(result.stdout)
  assert.equal(r.changed, 23149)
  assert.equal(r.components, 12)
  assert.equal(r.examined, 620000)
})
test('rule file changes count and failing budget still returns report', () => {
  const result = cli('--rules', 'examples/ignore-clock.json', '--max-changed', '22991')
  assert.equal(result.status, 2)
  const r = JSON.parse(result.stdout)
  assert.equal(r.changed, 22992)
  assert.equal(r.components, 10)
  assert.equal(r.ignored, 4324)
})
test('invalid CLI arguments', () => assert.equal(cli('--max-changed', '-1').status, 1))
test('output is a valid PNG and cannot be overwritten', async () => {
  const dir = mkdtempSync('./.test-'),
    path = dir + '/diff.png'
  try {
    assert.equal(cli('--diff', path).status, 0)
    assert.equal((await decode(readFileSync(path))).width, 1000)
    assert.equal(cli('--diff', path).status, 1)
  } finally {
    unlinkSync(path)
    rmdirSync(dir)
  }
})
