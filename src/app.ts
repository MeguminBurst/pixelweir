import {
  compare,
  defaults,
  policy,
  rectangle,
  type Policy,
  type Raster,
  type Result,
  type Box,
} from './engine.ts'
import { readPNG, type Inflate } from './png.ts'
declare const BEFORE: string, AFTER: string
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => $<HTMLInputElement>(id)
const dialog = (id: string) => $<HTMLDialogElement>(id)
const surface = $<HTMLCanvasElement>('surface'),
  stage = $('stage')
const slider = input('threshold'),
  source = $<HTMLTextAreaElement>('configText')
const modes = ['wipe', 'diff', 'base', 'candidate'] as const
type Mode = (typeof modes)[number]
let mode: Mode = 'wipe',
  split = 76,
  mark = false,
  active = 0,
  timer = 0
let a: Raster, b: Raster, result: Result
let left: HTMLCanvasElement, right: HTMLCanvasElement, map: HTMLCanvasElement
let drag: { pointer: number; from: [number, number] } | undefined
const inflate: Inflate = async (bytes, max) => {
  const input = new Blob([Uint8Array.from(bytes)]).stream()
  const stream = input.pipeThrough(new DecompressionStream('deflate')).getReader()
  const out = new Uint8Array(max)
  let offset = 0
  while (true) {
    const { done, value } = await stream.read()
    if (done) break
    if (offset + value.length > max) {
      await stream.cancel()
      throw Error('解压数据超出图像尺寸')
    }
    out.set(value, offset)
    offset += value.length
  }
  return out.subarray(0, offset)
}
const num = (x: number) => x.toLocaleString('en-US')
function notify(s: string) {
  $('notice').textContent = s
  $('notice').hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => ($('notice').hidden = true), 4100)
}
function canvas(r: Raster) {
  const target = document.createElement('canvas')
  target.width = r.width
  target.height = r.height
  const ctx = target.getContext('2d')!
  ctx.putImageData(new ImageData(new Uint8ClampedArray(r.pixels), r.width, r.height), 0, 0)
  return target
}
function download(name: string, payload: Blob | object) {
  const blob =
    payload instanceof Blob
      ? payload
      : new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 2500)
}
function toggle(k: Mode) {
  mode = k
  for (const key of modes) $(key).setAttribute('aria-pressed', String(mode === key))
  paint()
}
function paint() {
  const ctx = surface.getContext('2d')!
  const { width: w, height: h } = surface
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  if (mode !== 'wipe') ctx.drawImage(mode === 'base' ? left : mode === 'candidate' ? right : map, 0, 0)
  else {
    ctx.drawImage(right, 0, 0)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, Math.round((w * split) / 100), h)
    ctx.clip()
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(left, 0, 0)
    ctx.restore()
  }
  $('divider').hidden = mark || mode !== 'wipe'
  $('divider').style.left = split + '%'
  $('modeText').textContent = mark
    ? '从任意角落拖动，框选忽略区域'
    : mode === 'wipe'
      ? '左 A / 右 B　·　拖动分隔线　' + split + '%'
      : mode === 'base'
        ? '基线 A'
        : mode === 'candidate'
          ? '候选 B'
          : '红色为变化　·　蓝色为忽略区域'
}
function position(box: Box) {
  const w = a.width,
    h = a.height
  return {
    left: (box.x / w) * 100 + '%',
    top: (box.y / h) * 100 + '%',
    width: (box.w / w) * 100 + '%',
    height: (box.h / h) * 100 + '%',
  }
}
function crop(src: HTMLCanvasElement, target: HTMLCanvasElement, box: Box) {
  target.width = 460
  target.height = 150
  const ctx = target.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, target.width, target.height)
  const zoom = Math.min(14, target.width / (box.w + 12), target.height / (box.h + 12))
  const ox = Math.max(
    target.width - src.width * zoom,
    Math.min(0, target.width / 2 - (box.x + box.w / 2) * zoom),
  )
  const oy = Math.max(
    target.height - src.height * zoom,
    Math.min(0, target.height / 2 - (box.y + box.h / 2) * zoom),
  )
  ctx.imageSmoothingEnabled = zoom < 2
  ctx.drawImage(src, ox, oy, src.width * zoom, src.height * zoom)
}
function locate(i: number) {
  active = i
  const host = $('overlays')
  host.replaceChildren()
  function place(b: Box, kind: string) {
    const d = document.createElement('div')
    d.className = kind
    Object.assign(d.style, position(b))
    host.appendChild(d)
  }
  result.report.settings.ignore.forEach((b) => place(b, 'region'))
  const box = result.report.groups[i]
  document.querySelector<HTMLElement>('.detail')!.hidden = !box
  $('groups')
    .querySelectorAll('button')
    .forEach((el, k) => el.setAttribute('aria-pressed', String(k === i)))
  if (!box) return
  place(box, 'focus')
  $('bounds').textContent = `(${box.x}, ${box.y})　·　${box.w} × ${box.h} px`
  crop(left, $<HTMLCanvasElement>('cropA'), box)
  crop(right, $<HTMLCanvasElement>('cropB'), box)
}
function render() {
  const r = result.report,
    settings = r.settings
  slider.value = String(settings.threshold)
  $('amount').textContent = slider.value
  $('dims').textContent = r.width + ' × ' + r.height + ' px'
  $('summary').textContent = r.changed ? '发现变化' : '未发现变化'
  $('summary').className = r.changed ? 'alert' : 'ok'
  $('percent').textContent = (r.changed > 0 && r.percent < 0.001 ? '<0.001' : r.percent.toFixed(3)) + '%'
  $('track').firstElementChild!.setAttribute('style', 'width:' + r.percent + '%')
  $('counts').innerHTML = [
    ['差异像素', r.changed],
    ['参与比较', r.examined],
    ['已忽略', r.ignored],
    ['最大色差', r.peak],
  ]
    .map(([k, v]) => `<div><span>${k}</span><b>${num(Number(v))}</b></div>`)
    .join('')
  $('ignoredCount').textContent = String(settings.ignore.length)
  $<HTMLButtonElement>('reset').disabled = !settings.ignore.length
  $('areas').innerHTML =
    settings.ignore
      .map((rect, i) => `<button title="移除此区域">区域 ${i + 1}　${rect.w} × ${rect.h}　×</button>`)
      .join('') || '<p>可框选时间、头像等动态内容。</p>'
  $('areas')
    .querySelectorAll('button')
    .forEach(
      (el, i) =>
        (el.onclick = () =>
          recompute({ ...settings, ignore: settings.ignore.filter((_, index) => i !== index) })),
    )
  $('regions').textContent = String(r.components)
  $('groups').innerHTML =
    r.groups
      .map(
        (g, i) =>
          `<button><span>${String(i + 1).padStart(2, '0')}</span><div><b>${num(g.pixels)} px</b><small>x ${g.x}　y ${g.y}</small></div><em>${g.w} × ${g.h}</em></button>`,
      )
      .join('') || '<p>当前阈值下没有变化区域。</p>'
  $('groups')
    .querySelectorAll('button')
    .forEach(
      (el, i) =>
        (el.onclick = () => {
          locate(i)
          if (innerWidth < 950) $('stage').scrollIntoView({ block: 'center', behavior: 'smooth' })
        }),
    )
  $('groups').scrollTop = 0
  $('limit').textContent = r.components > 100 ? '仅列出面积最大的 100 项，统计包含全部变化。' : ''
  locate(r.changed ? 0 : -1)
  paint()
}
function recompute(settings: Policy) {
  const next = compare(a, b, settings)
  const heat = canvas(next.image)
  result = next
  map = heat
  render()
}
function install(first: Raster, second: Raster, description: string) {
  const pair = compare(first, second, defaults)
  const l = canvas(first),
    r = canvas(second),
    m = canvas(pair.image)
  a = first
  b = second
  result = pair
  left = l
  right = r
  map = m
  surface.width = a.width
  surface.height = a.height
  stage.style.width = 'min(100%, ' + Math.max(1, (a.width / a.height) * 570) + 'px)'
  $('description').textContent = description
  split = 76
  finishMark()
  toggle('wipe')
  render()
}
async function demo() {
  const decode = (s: string) =>
    readPNG(
      Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
      inflate,
    )
  install(
    await decode(BEFORE),
    await decode(AFTER),
    '示例 · Stillwater　/　旅行手记首页　·　两个设计版本',
  )
}
function finishMark() {
  mark = false
  drag = undefined
  $('draft').hidden = true
  stage.classList.remove('mark')
  $('ignore').setAttribute('aria-pressed', 'false')
}
function point(ev: PointerEvent): [number, number] {
  const box = stage.getBoundingClientRect()
  return [
    Math.max(0, Math.min(a.width, ((ev.clientX - box.left) * a.width) / box.width)),
    Math.max(0, Math.min(a.height, ((ev.clientY - box.top) * a.height) / box.height)),
  ]
}
function move(ev: PointerEvent) {
  if (!drag || ev.pointerId !== drag.pointer) return
  const to = point(ev)
  if (mark) {
    const rect = rectangle(drag.from, to, a.width, a.height)
    $('draft').hidden = false
    Object.assign($('draft').style, position(rect))
  } else {
    split = Math.round((to[0] * 100) / a.width)
    paint()
  }
}
stage.onpointerdown = (ev) => {
  if (ev.button !== 0 || drag || (!mark && mode !== 'wipe')) return
  stage.focus({ preventScroll: true })
  stage.setPointerCapture(ev.pointerId)
  drag = { pointer: ev.pointerId, from: point(ev) }
  move(ev)
}
stage.onpointermove = move
stage.onpointerup = (ev) => {
  if (!drag || ev.pointerId !== drag.pointer) return
  const box = rectangle(drag.from, point(ev), a.width, a.height)
  move(ev)
  drag = undefined
  if (mark) {
    finishMark()
    try {
      const settings = result.report.settings
      recompute({ ...settings, ignore: [...settings.ignore, box] })
    } catch (error) {
      notify((error as Error).message)
      paint()
    }
  }
}
stage.onpointercancel = () => {
  finishMark()
  paint()
}
stage.onkeydown = (ev) => {
  if (ev.key === 'Escape') {
    finishMark()
    paint()
    return
  }
  if (mark || mode !== 'wipe') return
  if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
    ev.preventDefault()
    split = Math.max(0, Math.min(100, split + (ev.key === 'ArrowLeft' ? -1 : 1)))
    paint()
  }
}
for (const k of modes)
  $(k).onclick = () => {
    finishMark()
    toggle(k)
  }
$('ignore').onclick = () => {
  if (mark) finishMark()
  else {
    mark = true
    stage.classList.add('mark')
    $('ignore').setAttribute('aria-pressed', 'true')
    stage.focus({ preventScroll: true })
  }
  paint()
}
$('reset').onclick = () => recompute({ ...result.report.settings, ignore: [] })
$('clear').onclick = () => locate(-1)
slider.oninput = () => {
  $('amount').textContent = slider.value
}
slider.onchange = () => recompute({ ...result.report.settings, threshold: slider.valueAsNumber })
$('demo').onclick = () => demo().catch((e) => notify(e.message))
$('json').onclick = () => download('pixelweir-report.json', result.report)
$('png').onclick = () =>
  map.toBlob((data) => {
    if (data) download('pixelweir-diff.png', data)
  })
$('load').onclick = () => {
  input('a').value = input('b').value = ''
  $('err').textContent = ''
  dialog('import').showModal()
}
async function read(id: string) {
  const file = input(id).files?.[0]
  if (!file) throw Error('请选择两张 PNG')
  if (file.size > 40000000) throw Error('单张图片不超过 40 MB')
  return readPNG(new Uint8Array(await file.arrayBuffer()), inflate)
}
$('compare').onclick = async () => {
  const button = $<HTMLButtonElement>('compare'),
    dlg = dialog('import')
  button.disabled = true
  try {
    const first = await read('a'),
      second = await read('b')
    if (!dlg.open) return
    install(first, second, '本地截图　·　基线 A 与候选 B　·　不记录文件名')
    dlg.close()
  } catch (err) {
    $('err').textContent = (err as Error).message
  } finally {
    button.disabled = false
  }
}
$('rules').onclick = () => {
  source.value = JSON.stringify(result.report.settings, null, 2)
  $('invalid').textContent = ''
  dialog('config').showModal()
}
$('downloadRules').onclick = () => download('pixelweir-rules.json', result.report.settings)
$('apply').onclick = () => {
  try {
    recompute(policy(JSON.parse(source.value), a.width, a.height))
    dialog('config').close()
  } catch (err) {
    $('invalid').textContent = (err as Error).message
  }
}
document
  .querySelectorAll<HTMLButtonElement>('.close')
  .forEach((b) => (b.onclick = () => b.closest('dialog')!.close()))
demo().catch((e) => notify(e.message))
