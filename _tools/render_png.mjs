// Renders the real projection into PNG files so form quality can be inspected.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { deflateSync } from 'node:zlib'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: (...a) => a, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [typeof v === 'function' ? v() : v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/** The shipped palette's colour at a ratio, as bytes. */
function paletteColor(form, ratio) {
  const css = String(api.paletteColor(form, ratio))
  if (css.startsWith('#')) {
    const v = parseInt(css.slice(1), 16)
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  }
  const parts = css.replace(/^rgba?\(/, '').replace(/\)$/, '').split(',').map(Number)
  return [parts[0], parts[1], parts[2]]
}

function crc32(buf) {
  let c
  const table = []
  for (let n = 0; n < 256; n += 1) {
    c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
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

function writePng(path, width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
  writeFileSync(path, png)
}

const SIZE = Number(process.argv[2] || 92)
const SCALE = Number(process.argv[3] || 4)
const outDir = new URL('../_preview/', import.meta.url)
mkdirSync(outDir, { recursive: true })

for (const tier of api.FORMS) {
  // a tier is not a creature: the preview needs a species (body) and a
  // rank (energy) on top of the tier's own geometry — the gates build
  // their forms the same way
  const form = { ...tier, body: 'jelly', energy: 0.5, points: tier.points, size: 1 }
  const px = SIZE * SCALE
  const rgb = Buffer.alloc(px * px * 3)
  // dark backing so the neon strokes read like they do on the host's dark theme
  for (let i = 0; i < px * px; i += 1) {
    rgb[i * 3] = 8
    rgb[i * 3 + 1] = 10
    rgb[i * 3 + 2] = 16
  }
  // the shipped contract: bufferLength() floats, three per point
  const buffer = new Float32Array(api.bufferLength(form))
  const count = api.project(form, 2.4, SIZE, SIZE, buffer, 0)
  for (let i = 0; i < count; i += 1) {
    const x = Math.round(buffer[i * 3] * SCALE)
    const y = Math.round(buffer[i * 3 + 1] * SCALE)
    if (x < 0 || y < 0 || x >= px - SCALE || y >= px - SCALE) continue
    const [r, g, b] = paletteColor(form, (((buffer[i * 3 + 1] / SIZE) + 0.2) % 1))
    for (let dy = 0; dy < SCALE; dy += 1) {
      for (let dx = 0; dx < SCALE; dx += 1) {
        const o = ((y + dy) * px + x + dx) * 3
        rgb[o] = Math.min(255, rgb[o] + r * 0.85)
        rgb[o + 1] = Math.min(255, rgb[o + 1] + g * 0.85)
        rgb[o + 2] = Math.min(255, rgb[o + 2] + b * 0.85)
      }
    }
  }
  const file = new URL(`${form.id}.png`, outDir)
  writePng(file, px, px, rgb)
  console.log('wrote', decodeURIComponent(file.pathname), `${count} points`)
}
