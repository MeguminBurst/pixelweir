import { readFileSync, writeFileSync } from 'node:fs'
import { inflateSync, deflateSync } from 'node:zlib'
import { compare, defaults } from './engine.ts'
import { readPNG, encodePNG } from './png.ts'
const help =
  'node dist/pixelweir.mjs BEFORE.png AFTER.png [--rules rules.json] [--diff out.png] [--max-changed N]'
const [left, right, ...args] = process.argv.slice(2)
if (left === '--help') console.log(help)
else
  try {
    if (!left || !right) throw Error(help)
    let opts = defaults,
      output = '',
      cap = Infinity
    while (args.length) {
      const key = args.shift(),
        val = args.shift()
      if (!val) throw Error(help)
      if (key === '--rules') opts = JSON.parse(readFileSync(val, 'utf8'))
      else if (key === '--diff') output = val
      else if (key === '--max-changed' && /^\d+$/.test(val) && Number.isSafeInteger(Number(val)))
        cap = Number(val)
      else throw Error(help)
    }
    const read = (path: string) =>
      readPNG(readFileSync(path), async (b, maxOutputLength) => inflateSync(b, { maxOutputLength }))
    const result = compare(await read(left), await read(right), opts)
    if (output)
      writeFileSync(
        output,
        encodePNG(result.image, (b) => deflateSync(b)),
        { flag: 'wx' },
      )
    console.log(JSON.stringify(result.report, null, 2))
    if (result.report.changed > cap) process.exitCode = 2
  } catch (err) {
    console.error((err as Error).message)
    process.exitCode = 1
  }
