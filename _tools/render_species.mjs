// Renders every species at three rank tiers so the bodies can be
// inspected: white ink on a dark backing, MonsterStage's exact composition.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'
import { deflateSync } from 'node:zlib'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: (...a) => a, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [typeof v === 'function' ? v() : v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
  Map, Set, Float32Array, JSON,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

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

const CELL = 150
const SCALE = 3
const COLS = 3 // rank tiers: larva / mid / abyss
const ROWS = api.SPECIES.length
const W = CELL * SCALE * COLS
const H = CELL * SCALE * ROWS
const rgb = Buffer.alloc(W * H * 3)
for (let i = 0; i < W * H; i += 1) {
  rgb[i * 3] = 240
  rgb[i * 3 + 1] = 240
  rgb[i * 3 + 2] = 242
}

const TIERS = [0, 4, 8]
// one ink value per device pixel, strongest wins — exactly what paintInk does.
// (Summing the points instead would overstate the dense regions.)
const inked = new Float32Array(W * H)
api.SPECIES.forEach((species, row) => {
  // the stage paints the body turned by its bearing (plus the heading), so
  // the sheet has to turn it too — otherwise it shows the body space and
  // not the pose the user sees (the manta with its wings spread wide instead
  // of the wings it actually swims with). The turn shrinks the body by
  // ROT_FIT first, exactly as `paintInk` does.
  const yaw = species.bearing || 0
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const half = CELL / 2
  const ROT_FIT = 0.92
  TIERS.forEach((rank, col) => {
    const energy = rank / (api.FORMS.length - 1)
    const base = api.FORMS[rank]
    const points = species.body === 'jelly' ? base.points : api.pointsOf(species.body, energy)
    const form = { ...base, body: species.body, energy, size: 0.88 + 0.24 * energy, points }
    const buffer = new Float32Array(api.bufferLength(form))
    const count = api.project(form, 2.4, CELL, CELL, buffer, 0)
    const ox = col * CELL * SCALE
    const oy = row * CELL * SCALE
    for (let i = 0; i < count; i += 1) {
      const px = buffer[i * 3]
      const py = buffer[i * 3 + 1]
      const rx = half + (px - half) * ROT_FIT * cos - (py - half) * ROT_FIT * sin
      const ry = half + (px - half) * ROT_FIT * sin + (py - half) * ROT_FIT * cos
      const x = Math.round(rx * SCALE) + ox
      const y = Math.round(ry * SCALE) + oy
      const s = Math.max(0, Math.min(1, buffer[i * 3 + 2]))
      if (x < 0 || y < 0 || x >= W || y >= H) continue
      const k = y * W + x
      if (inked[k] < s) inked[k] = s
    }
    console.log(`${species.id} rank ${rank}: ${count} points`)
  })
})
for (let k = 0; k < W * H; k += 1) {
  if (inked[k] <= 0) continue
  const ink = Math.round(255 * inked[k] * 0.92)
  rgb[k * 3] -= ink
  rgb[k * 3 + 1] -= ink
  rgb[k * 3 + 2] -= ink
}

const outDir = new URL('../_preview/', import.meta.url)
mkdirSync(outDir, { recursive: true })
const file = new URL('species-v22.png', outDir)
writePng(file, W, H, rgb)
console.log('wrote', decodeURIComponent(file.pathname), `${W}x${H}`)
