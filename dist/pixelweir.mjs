// src/cli.ts
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync, deflateSync } from "node:zlib";

// src/engine.ts
var maxPixels = 84e5;
var defaults = { threshold: 24, ignore: [] };
function dimensions(w, h) {
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 || w > 16384 || h > 16384 || w * h > maxPixels)
    throw Error("图片最大 840 万像素，单边不超过 16384 像素");
}
function verify(r) {
  dimensions(r.width, r.height);
  if (!(r.pixels instanceof Uint8Array) || r.pixels.length !== r.width * r.height * 4)
    throw Error("RGBA 长度不匹配");
}
function policy(input, w, h) {
  const raw = input;
  if (!Number.isInteger(raw?.threshold) || raw.threshold < 0 || raw.threshold > 255)
    throw Error("阈值应为 0 至 255 的整数");
  if (!Array.isArray(raw.ignore) || raw.ignore.length > 64) throw Error("最多支持 64 个忽略区域");
  const ignore = raw.ignore.map((r) => {
    if (!r || ![r.x, r.y, r.w, r.h].every(Number.isSafeInteger) || r.x < 0 || r.y < 0 || r.w <= 0 || r.h <= 0 || r.x + r.w > w || r.y + r.h > h)
      throw Error("忽略区域必须是画布内的正整数尺寸矩形");
    return { x: r.x, y: r.y, w: r.w, h: r.h };
  });
  return { threshold: raw.threshold, ignore };
}
function white(s, i, c) {
  return 255 - Math.round((255 - s[i + c]) * s[i + 3] / 255);
}
function findGroups(mask, w, h, count) {
  const groups = [];
  let components = 0;
  const queue = new Int32Array(count);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1) continue;
    components++;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, tail = 1;
    queue[0] = i;
    mask[i] = 3;
    for (let j = 0; j < tail; j++) {
      const p = queue[j], x = p % w, y = Math.floor(p / w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
          const q = v * w + u;
          if (mask[q] === 1) {
            mask[q] = 3;
            queue[tail++] = q;
          }
        }
      }
    }
    if (groups.length === 100 && groups[99].pixels >= tail) continue;
    const component = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, pixels: tail };
    const index = groups.findIndex((g) => tail > g.pixels);
    groups.splice(index < 0 ? groups.length : index, 0, component);
    if (groups.length > 100) groups.pop();
  }
  return { groups, components };
}
function compare(a, b, options = defaults) {
  verify(a);
  verify(b);
  const w = a.width, h = a.height;
  if (b.width !== w || b.height !== h) throw Error("尺寸不一致。请使用同尺寸截图，不进行拉伸或裁剪。");
  const settings = policy(options, w, h);
  const mask = new Uint8Array(w * h);
  for (const r of settings.ignore)
    for (let y = r.y; y < r.y + r.h; y++) mask.fill(2, y * w + r.x, y * w + r.x + r.w);
  const pixels = new Uint8Array(w * h * 4);
  let ignored = 0, changed = 0, peak = 0;
  for (let i = 0; i < mask.length; i++) {
    const k = i * 4;
    let delta = 0, gray = 0;
    for (let c = 0; c < 3; c++) {
      const x = white(a.pixels, k, c), y = white(b.pixels, k, c);
      delta = Math.max(delta, Math.abs(x - y));
      gray += y;
    }
    const shade = Math.round(151 + gray * 97 / 765);
    if (mask[i] === 2) {
      ignored++;
      pixels[k] = 105;
      pixels[k + 1] = 128;
      pixels[k + 2] = 160;
    } else {
      peak = Math.max(peak, delta);
      if (delta > settings.threshold) {
        mask[i] = 1;
        changed++;
        pixels[k] = 233;
        pixels[k + 1] = 36;
        pixels[k + 2] = 78;
      } else {
        pixels[k] = shade;
        pixels[k + 1] = shade;
        pixels[k + 2] = shade;
      }
    }
    pixels[k + 3] = 255;
  }
  const examined = mask.length - ignored;
  if (!examined) throw Error("全部像素都被忽略，无法比较");
  const { groups, components } = findGroups(mask, w, h, changed);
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
      percent: changed / examined * 100,
      components,
      groups
    }
  };
}

// src/png.ts
var signature = [137, 80, 78, 71, 13, 10, 26, 10];
var bytes = (s) => new TextEncoder().encode(s);
var table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n >>> 1 ^ (n & 1 ? 3988292384 : 0);
  return n >>> 0;
});
function crc(b) {
  let n = 4294967295;
  for (const v of b) n = table[(n ^ v) & 255] ^ n >>> 8;
  return (n ^ 4294967295) >>> 0;
}
var view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
function join(parts) {
  const data = new Uint8Array(parts.reduce((sum, b) => sum + b.length, 0));
  let offset = 0;
  for (const p of parts) {
    data.set(p, offset);
    offset += p.length;
  }
  return data;
}
function paeth(a, b, c) {
  const x = Math.abs(b - c), y = Math.abs(a - c), z = Math.abs(a + b - 2 * c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}
async function readPNG(buf, inflate) {
  if (buf.length > 4e7 || signature.some((v, i) => buf[i] !== v))
    throw Error("请选择小于 40 MB 的 PNG 文件");
  let w = 0, h = 0, type = 0, pos = 8, ended = false;
  const parts = [];
  let palette, alpha;
  while (pos + 12 <= buf.length) {
    const size = view(buf).getUint32(pos), end = pos + 8 + size;
    if (end + 4 > buf.length) throw Error("PNG 数据不完整");
    const kind = String.fromCharCode(...buf.subarray(pos + 4, pos + 8));
    if (crc(buf.subarray(pos + 4, end)) !== view(buf).getUint32(end)) throw Error("PNG 校验失败");
    const block = buf.subarray(pos + 8, end);
    if (!w && kind !== "IHDR") throw Error("缺少 PNG 文件头");
    if (kind === "IHDR") {
      if (w || size !== 13) throw Error("文件头异常");
      w = view(block).getUint32(0);
      h = view(block).getUint32(4);
      dimensions(w, h);
      type = block[9];
      if (block[8] !== 8 || ![0, 2, 3, 4, 6].includes(type) || block[10] || block[11] || block[12])
        throw Error("仅支持 8 位非交错静态 PNG");
    } else if (kind === "IDAT") parts.push(block);
    else if (kind === "IEND") {
      ended = true;
      break;
    } else if (kind === "PLTE") palette = block;
    else if (kind === "tRNS") alpha = block;
    else if (kind === "acTL" || !(buf[pos + 4] & 32)) throw Error("不支持此 PNG 类型");
    pos = end + 4;
  }
  if (!ended || !parts.length) throw Error("缺少 PNG 正文或结束标记");
  const channels = type === 6 ? 4 : type === 2 ? 3 : type === 4 ? 2 : 1;
  const stride = w * channels, length = (stride + 1) * h;
  const raw = await inflate(join(parts), length);
  if (raw.length !== length) throw Error("PNG 解压长度不符");
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1) + 1, f = raw[start - 1];
    if (f > 4) throw Error("未知 PNG 行过滤类型");
    for (let x = 0; x < stride; x++) {
      const i = start + x, left2 = x >= channels ? raw[i - channels] : 0, up = y ? raw[i - stride - 1] : 0, corner = x >= channels && y ? raw[i - stride - 1 - channels] : 0;
      raw[i] += f === 1 ? left2 : f === 2 ? up : f === 3 ? left2 + up >>> 1 : f === 4 ? paeth(left2, up, corner) : 0;
    }
    for (let x = 0; x < w; x++) {
      const i = start + x * channels, j = (y * w + x) * 4, c = raw[i];
      if (type === 3) {
        if (!palette || c * 3 + 2 >= palette.length) throw Error("调色板无效");
        pixels[j] = palette[c * 3];
        pixels[j + 1] = palette[c * 3 + 1];
        pixels[j + 2] = palette[c * 3 + 2];
        pixels[j + 3] = alpha?.[c] ?? 255;
      } else if (type === 0 || type === 4) {
        pixels[j] = pixels[j + 1] = pixels[j + 2] = c;
        pixels[j + 3] = type === 4 ? raw[i + 1] : alpha && view(alpha).getUint16(0) === c ? 0 : 255;
      } else {
        pixels[j] = c;
        pixels[j + 1] = raw[i + 1];
        pixels[j + 2] = raw[i + 2];
        pixels[j + 3] = type === 6 ? raw[i + 3] : alpha && [0, 1, 2].every((n) => view(alpha).getUint16(n * 2) === raw[i + n]) ? 0 : 255;
      }
    }
  }
  return { width: w, height: h, pixels };
}
function chunk(type, data) {
  const out = new Uint8Array(data.length + 12);
  view(out).setUint32(0, data.length);
  out.set(bytes(type), 4);
  out.set(data, 8);
  view(out).setUint32(data.length + 8, crc(out.subarray(4, data.length + 8)));
  return out;
}
function encodePNG(r, compress) {
  verify(r);
  const h = new Uint8Array(13);
  view(h).setUint32(0, r.width);
  view(h).setUint32(4, r.height);
  h[8] = 8;
  h[9] = 6;
  const stride = r.width * 4, raw = new Uint8Array((stride + 1) * r.height);
  for (let y = 0; y < r.height; y++)
    raw.set(r.pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return join([
    Uint8Array.from(signature),
    chunk("IHDR", h),
    chunk("IDAT", compress(raw)),
    chunk("IEND", new Uint8Array())
  ]);
}

// src/cli.ts
var help = "node dist/pixelweir.mjs BEFORE.png AFTER.png [--rules rules.json] [--diff out.png] [--max-changed N]";
var [left, right, ...args] = process.argv.slice(2);
if (left === "--help") console.log(help);
else
  try {
    if (!left || !right) throw Error(help);
    let opts = defaults, output = "", cap = Infinity;
    while (args.length) {
      const key = args.shift(), val = args.shift();
      if (!val) throw Error(help);
      if (key === "--rules") opts = JSON.parse(readFileSync(val, "utf8"));
      else if (key === "--diff") output = val;
      else if (key === "--max-changed" && /^\d+$/.test(val) && Number.isSafeInteger(Number(val)))
        cap = Number(val);
      else throw Error(help);
    }
    const read = (path) => readPNG(readFileSync(path), async (b, maxOutputLength) => inflateSync(b, { maxOutputLength }));
    const result = compare(await read(left), await read(right), opts);
    if (output)
      writeFileSync(
        output,
        encodePNG(result.image, (b) => deflateSync(b)),
        { flag: "wx" }
      );
    console.log(JSON.stringify(result.report, null, 2));
    if (result.report.changed > cap) process.exitCode = 2;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
