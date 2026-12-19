export type Raster = { width: number; height: number; pixels: Uint8Array }
export type Box = { x: number; y: number; w: number; h: number }
export type Group = Box & { pixels: number }
export type Policy = { threshold: number; ignore: Box[] }
export const maxPixels = 8_400_000
export const defaults: Policy = { threshold: 24, ignore: [] }
export function dimensions(w: number, h: number) {
  if (
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w < 1 ||
    h < 1 ||
    w > 16384 ||
    h > 16384 ||
    w * h > maxPixels
  )
    throw Error('图片最大 840 万像素，单边不超过 16384 像素')
}
export function verify(r: Raster) {
  dimensions(r.width, r.height)
  if (!(r.pixels instanceof Uint8Array) || r.pixels.length !== r.width * r.height * 4)
    throw Error('RGBA 长度不匹配')
}
export function policy(input: unknown, w: number, h: number): Policy {
  const raw = input as Policy
  if (!Number.isInteger(raw?.threshold) || raw.threshold < 0 || raw.threshold > 255)
    throw Error('阈值应为 0 至 255 的整数')
  if (!Array.isArray(raw.ignore) || raw.ignore.length > 64) throw Error('最多支持 64 个忽略区域')
  const ignore = raw.ignore.map((r) => {
    if (
      !r ||
      ![r.x, r.y, r.w, r.h].every(Number.isSafeInteger) ||
      r.x < 0 ||
      r.y < 0 ||
      r.w <= 0 ||
      r.h <= 0 ||
      r.x + r.w > w ||
      r.y + r.h > h
    )
      throw Error('忽略区域必须是画布内的正整数尺寸矩形')
    return { x: r.x, y: r.y, w: r.w, h: r.h }
  })
  return { threshold: raw.threshold, ignore }
}
function white(s: Uint8Array, i: number, c: number) {
  return 255 - Math.round(((255 - s[i + c]) * s[i + 3]) / 255)
}
// Only retain the largest 100 components, but count every pixel and component.
function findGroups(mask: Uint8Array, w: number, h: number, count: number) {
  const groups: Group[] = []
  let components = 0
  const queue = new Int32Array(count)
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1) continue
    components++
    let x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0,
      tail = 1
    queue[0] = i
    mask[i] = 3
    for (let j = 0; j < tail; j++) {
      const p = queue[j],
        x = p % w,
        y = Math.floor(p / w)
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const q = v * w + u
          if (mask[q] === 1) {
            mask[q] = 3
            queue[tail++] = q
          }
        }
      }
    }
    if (groups.length === 100 && groups[99].pixels >= tail) continue
    const component = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, pixels: tail }
    const index = groups.findIndex((g) => tail > g.pixels)
    groups.splice(index < 0 ? groups.length : index, 0, component)
    if (groups.length > 100) groups.pop()
  }
  return { groups, components }
}
export function compare(a: Raster, b: Raster, options: Policy = defaults) {
  verify(a)
  verify(b)
  const w = a.width,
    h = a.height
  if (b.width !== w || b.height !== h) throw Error('尺寸不一致。请使用同尺寸截图，不进行拉伸或裁剪。')
  const settings = policy(options, w, h)
  const mask = new Uint8Array(w * h)
  for (const r of settings.ignore)
    for (let y = r.y; y < r.y + r.h; y++) mask.fill(2, y * w + r.x, y * w + r.x + r.w)
  const pixels = new Uint8Array(w * h * 4)
  let ignored = 0,
    changed = 0,
    peak = 0
  for (let i = 0; i < mask.length; i++) {
    const k = i * 4
    let delta = 0,
      gray = 0
    for (let c = 0; c < 3; c++) {
      const x = white(a.pixels, k, c),
        y = white(b.pixels, k, c)
      delta = Math.max(delta, Math.abs(x - y))
      gray += y
    }
    const shade = Math.round(151 + (gray * 97) / 765)
    if (mask[i] === 2) {
      ignored++
      pixels[k] = 105
      pixels[k + 1] = 128
      pixels[k + 2] = 160
    } else {
      peak = Math.max(peak, delta)
      if (delta > settings.threshold) {
        mask[i] = 1
        changed++
        pixels[k] = 233
        pixels[k + 1] = 36
        pixels[k + 2] = 78
      } else {
        pixels[k] = shade
        pixels[k + 1] = shade
        pixels[k + 2] = shade
      }
    }
    pixels[k + 3] = 255
  }
  const examined = mask.length - ignored
  if (!examined) throw Error('全部像素都被忽略，无法比较')
  const { groups, components } = findGroups(mask, w, h, changed)
  return {
    image: { width: w, height: h, pixels },
    report: {
      width: w,
      height: h,
      settings,
      examined,
      ignored,
      changed,
      peak,
      percent: (changed / examined) * 100,
      components,
      groups,
    },
  }
}
export type Result = ReturnType<typeof compare>
export function rectangle(a: [number, number], b: [number, number], w: number, h: number): Box {
  const x = Math.max(0, Math.min(w - 1, Math.floor(Math.min(a[0], b[0])))),
    y = Math.max(0, Math.min(h - 1, Math.floor(Math.min(a[1], b[1]))))
  return {
    x,
    y,
    w: Math.max(1, Math.min(w, Math.ceil(Math.max(a[0], b[0]))) - x),
    h: Math.max(1, Math.min(h, Math.ceil(Math.max(a[1], b[1]))) - y),
  }
}
