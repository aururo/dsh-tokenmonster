// Renders candidate forms (JSON) to PNGs for visual tuning.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'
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

const SIZE = Number(process.env.SIZE || 112)
const ZOOM = Number(process.env.ZOOM || 3)

function hexToRgb(hex) { const v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255] }
function color(form, ratio) {
  const p = form.palette || ['#ffffff']
  if (p.length === 1) return hexToRgb(p[0])
  const pos = Math.min(p.length - 1.001, Math.max(0, ratio) * (p.length - 1))
  const a = hexToRgb(p[Math.floor(pos)]); const b = hexToRgb(p[Math.floor(pos) + 1] ?? p[Math.floor(pos)])
  const m = pos - Math.floor(pos)
  return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * m))
}
function crc32(buf) {
  const table = []
  for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0 }
  let crc = 0xffffffff
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function writePng(path, width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) { raw[y * (width * 3 + 1)] = 0; rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]))
}

const forms = process.argv[2] === 'real' ? api.FORMS : JSON.parse(readFileSync(process.argv[2], 'utf8'))
mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })

for (const form of forms) {
  const px = SIZE * ZOOM
  const rgb = Buffer.alloc(px * px * 3)
  for (let i = 0; i < px * px; i += 1) { rgb[i * 3] = 8; rgb[i * 3 + 1] = 10; rgb[i * 3 + 2] = 16 }
  const buffer = new Float32Array((form.mirror ? 2 : 1) * form.grid.nx * form.grid.ny * 2)
  const count = api.project(form, 2.4, SIZE, SIZE, buffer, 0)
  let inside = 0
  for (let i = 0; i < count; i += 1) {
    const x = Math.round(buffer[i * 2] * ZOOM); const y = Math.round(buffer[i * 2 + 1] * ZOOM)
    if (x < 0 || y < 0 || x >= px - ZOOM || y >= px - ZOOM) continue
    inside += 1
    const [r, g, b] = color(form, ((buffer[i * 2 + 1] / SIZE) + 0.2) % 1)
    for (let dy = 0; dy < ZOOM; dy += 1) for (let dx = 0; dx < ZOOM; dx += 1) {
      const o = ((y + dy) * px + x + dx) * 3
      rgb[o] = Math.min(255, rgb[o] + r * 0.8); rgb[o + 1] = Math.min(255, rgb[o + 1] + g * 0.8); rgb[o + 2] = Math.min(255, rgb[o + 2] + b * 0.8)
    }
  }
  writePng(new URL(`../_preview/${form.id}.png`, import.meta.url), px, px, rgb)
  console.log(`${form.id}: ${inside}/${count} inside`)
}
