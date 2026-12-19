import { dimensions, verify, type Raster } from './engine.ts'
const signature = [137, 80, 78, 71, 13, 10, 26, 10]
const bytes = (s: string) => new TextEncoder().encode(s)
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n >>> 0
})
function crc(b: Uint8Array) {
  let n = 0xffffffff
  for (const v of b) n = table[(n ^ v) & 255] ^ (n >>> 8)
  return (n ^ 0xffffffff) >>> 0
}
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
function join(parts: Uint8Array[]) {
  const data = new Uint8Array(parts.reduce((sum, b) => sum + b.length, 0))
  let offset = 0
  for (const p of parts) {
    data.set(p, offset)
    offset += p.length
  }
  return data
}
function paeth(a: number, b: number, c: number) {
  const x = Math.abs(b - c),
    y = Math.abs(a - c),
    z = Math.abs(a + b - 2 * c)
  return x <= y && x <= z ? a : y <= z ? b : c
}
export type Inflate = (bytes: Uint8Array, max: number) => Promise<Uint8Array>
export async function readPNG(buf: Uint8Array, inflate: Inflate): Promise<Raster> {
  if (buf.length > 40_000_000 || signature.some((v, i) => buf[i] !== v))
    throw Error('请选择小于 40 MB 的 PNG 文件')
  let w = 0,
    h = 0,
    type = 0,
    pos = 8,
    ended = false
  const parts: Uint8Array[] = []
  let palette: Uint8Array | undefined, alpha: Uint8Array | undefined
  while (pos + 12 <= buf.length) {
    const size = view(buf).getUint32(pos),
      end = pos + 8 + size
    if (end + 4 > buf.length) throw Error('PNG 数据不完整')
    const kind = String.fromCharCode(...buf.subarray(pos + 4, pos + 8))
    if (crc(buf.subarray(pos + 4, end)) !== view(buf).getUint32(end)) throw Error('PNG 校验失败')
    const block = buf.subarray(pos + 8, end)
    if (!w && kind !== 'IHDR') throw Error('缺少 PNG 文件头')
    if (kind === 'IHDR') {
      if (w || size !== 13) throw Error('文件头异常')
      w = view(block).getUint32(0)
      h = view(block).getUint32(4)
      dimensions(w, h)
      type = block[9]
      if (block[8] !== 8 || ![0, 2, 3, 4, 6].includes(type) || block[10] || block[11] || block[12])
        throw Error('仅支持 8 位非交错静态 PNG')
    } else if (kind === 'IDAT') parts.push(block)
    else if (kind === 'IEND') {
      ended = true
      break
    } else if (kind === 'PLTE') palette = block
    else if (kind === 'tRNS') alpha = block
    else if (kind === 'acTL' || !(buf[pos + 4] & 32)) throw Error('不支持此 PNG 类型')
    pos = end + 4
  }
  if (!ended || !parts.length) throw Error('缺少 PNG 正文或结束标记')
  const channels = type === 6 ? 4 : type === 2 ? 3 : type === 4 ? 2 : 1
  const stride = w * channels,
    length = (stride + 1) * h
  const raw = await inflate(join(parts), length)
  if (raw.length !== length) throw Error('PNG 解压长度不符')
  const pixels = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1) + 1,
      f = raw[start - 1]
    if (f > 4) throw Error('未知 PNG 行过滤类型')
    for (let x = 0; x < stride; x++) {
      const i = start + x,
        left = x >= channels ? raw[i - channels] : 0,
        up = y ? raw[i - stride - 1] : 0,
        corner = x >= channels && y ? raw[i - stride - 1 - channels] : 0
      raw[i] +=
        f === 1
          ? left
          : f === 2
            ? up
            : f === 3
              ? (left + up) >>> 1
              : f === 4
                ? paeth(left, up, corner)
                : 0
    }
    for (let x = 0; x < w; x++) {
      const i = start + x * channels,
        j = (y * w + x) * 4,
        c = raw[i]
      if (type === 3) {
        if (!palette || c * 3 + 2 >= palette.length) throw Error('调色板无效')
        pixels[j] = palette[c * 3]
        pixels[j + 1] = palette[c * 3 + 1]
        pixels[j + 2] = palette[c * 3 + 2]
        pixels[j + 3] = alpha?.[c] ?? 255
      } else if (type === 0 || type === 4) {
        pixels[j] = pixels[j + 1] = pixels[j + 2] = c
        pixels[j + 3] = type === 4 ? raw[i + 1] : alpha && view(alpha).getUint16(0) === c ? 0 : 255
      } else {
        pixels[j] = c
        pixels[j + 1] = raw[i + 1]
        pixels[j + 2] = raw[i + 2]
        pixels[j + 3] =
          type === 6
            ? raw[i + 3]
            : alpha && [0, 1, 2].every((n) => view(alpha!).getUint16(n * 2) === raw[i + n])
              ? 0
              : 255
      }
    }
  }
  return { width: w, height: h, pixels }
}
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(data.length + 12)
  view(out).setUint32(0, data.length)
  out.set(bytes(type), 4)
  out.set(data, 8)
  view(out).setUint32(data.length + 8, crc(out.subarray(4, data.length + 8)))
  return out
}
export function encodePNG(r: Raster, compress: (b: Uint8Array) => Uint8Array) {
  verify(r)
  const h = new Uint8Array(13)
  view(h).setUint32(0, r.width)
  view(h).setUint32(4, r.height)
  h[8] = 8
  h[9] = 6
  const stride = r.width * 4,
    raw = new Uint8Array((stride + 1) * r.height)
  for (let y = 0; y < r.height; y++)
    raw.set(r.pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  return join([
    Uint8Array.from(signature),
    chunk('IHDR', h),
    chunk('IDAT', compress(raw)),
    chunk('IEND', new Uint8Array()),
  ])
}
