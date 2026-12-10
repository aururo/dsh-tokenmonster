// Checks whether the plugin reproduces the source project's jellyfish transform,
// and renders the original next to the plugin's first rank for comparison.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'
import { deflateSync } from 'node:zlib'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: (...a) => a, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [typeof v === 'function' ? v : v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

/* ── the source project, transcribed line for line (draw.py:41-52) ── */
const SCALE = 1.8
const CENTER = 200
function original(x, y, t) {
  const k = 5 * Math.cos(x / 14) * Math.cos(y / 30)
  const e = y / 8 - 13
  const d = (k ** 2 + e ** 2) / 59 + 4
  const a = Math.atan2(e, k)
  const q = 60 - Math.sin(a * e) + k * (3 + (4 / d) * Math.sin(d ** 2 - 2 * t))
  const c = d / 2 + e / 99 - t / 18
  return {
    X: (q + 2 * d) * Math.sin(c) * SCALE + CENTER,
    Y: (q + 2 * d) * Math.cos(c) * SCALE + CENTER,
  }
}

/* ── 1. numeric equivalence: same formula, same inputs ── */
const sampleForm = { ...api.FORMS[0], body: 'jelly', energy: 0 }
const buf = new Float32Array(40000)
let maxDelta = 0
let compared = 0
let seed = 7
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
for (let i = 0; i < 400; i += 1) {
  const x = -10000 + rnd() * 20000
  const y = -46 + rnd() * 246
  const t = rnd() * 20
  const ref = original(x, y, t)
  const got = api.rawShape({ ...sampleForm, id: `probe-${i}`, grid: { x0: x, x1: x, y0: y, y1: y, nx: 2, ny: 2 }, points: 1 }, t, buf, 0)
  if (got !== 1) continue
  const dx = Math.abs((buf[0] * SCALE + CENTER) - ref.X)
  const dy = Math.abs((buf[1] * SCALE + CENTER) - ref.Y)
  maxDelta = Math.max(maxDelta, dx, dy)
  compared += 1
}

/* ── 2. sampling: how many points and over what window ── */
const originalPoints = 140 * 140
const larva = api.FORMS[0]

/* ── 3. side by side render (original drawing rules vs plugin stage 1) ── */
const W = 400
const H = 400
const GAP = 16
const img = new Uint8Array((W * 2 + GAP) * H * 3)
for (let i = 0; i < W * 2 + GAP; i += 1) {
  for (let j = 0; j < H; j += 1) {
    const base = (j * (W * 2 + GAP) + i) * 3
    const gutter = i >= W && i < W + GAP
    const shade = gutter ? 232 : 255
    img[base] = shade
    img[base + 1] = shade
    img[base + 2] = shade
  }
}
const plot = (x, y, offset, value) => {
  const px = Math.round(x) + offset
  const py = Math.round(y)
  if (px < 0 || py < 0 || px >= W || py >= H) return
  const base = (py * (W * 2 + GAP) + px + (offset ? W + GAP : 0)) * 3
  img[base] = value
  img[base + 1] = value
  img[base + 2] = value
}

// left: the source project, exactly as it draws
const T = 2.4
for (let iy = 0; iy < 140; iy += 1) {
  const y = -46 + (246 * iy) / 139
  for (let ix = 0; ix < 140; ix += 1) {
    const x = -10000 + (20000 * ix) / 139
    const { X, Y } = original(x, y, T)
    if (X >= 0 && X < W && Y >= 0 && Y < H) plot(X, Y, 0, 0)
  }
}

// right: the plugin's rank 1, through the framing + deformation layer but
// *without* ink shading — this panel is about the transform, and the shading
// pass is a deliberate presentation change (see README)
const form = { ...larva, body: 'jelly', energy: 0 }
const scratch = new Float32Array(40000)
const count = api.projectBody(form, T, W, H, scratch, 0)
for (let i = 0; i < count; i += 1) plot(scratch[i * 3], scratch[i * 3 + 1], 1, 0)

function crc32(input) {
  const table = []
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (const byte of input) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
const width = W * 2 + GAP
const raw = Buffer.alloc((width * 3 + 1) * H)
for (let y = 0; y < H; y += 1) {
  raw[y * (width * 3 + 1)] = 0
  Buffer.from(img.buffer, y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1)
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.concat([(() => { const b = Buffer.alloc(4); b.writeUInt32BE(width); return b })(), (() => { const b = Buffer.alloc(4); b.writeUInt32BE(H); return b })(), Buffer.from([8, 2, 0, 0, 0])])),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
])
mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/fidelity.png', import.meta.url), png)

console.log(JSON.stringify({
  compared,
  maxDelta: Number(maxDelta.toExponential(3)),
  originalPoints,
  pluginPoints: larva.points,
  originalGrid: '140×140 over x∈[-10000,10000], y∈[-46,200]',
  pluginGrid: `${larva.grid.nx}×${larva.grid.ny} over x∈[${larva.grid.x0},${larva.grid.x1}], y∈[${larva.grid.y0},${larva.grid.y1}]`,
  pluginScale: 'auto-fit (2%–98% 分位)',
  leftIsOriginalPixels: true,
}, null, 2))
