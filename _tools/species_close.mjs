// One species, one rank, four moments, big enough to judge the silhouette.
//
//   node _tools/species_close.mjs <speciesId> [rank] [outfile]
//
// The canvas is the plugin's real one (150 px) — the stage paints on a 150 px
// canvas, so anything drawn bigger hides the gaps the user actually sees.
// The panel is upscaled ×2 nearest-neighbour for the eye, and the four
// moments sit side by side so a moving body can be read as a moving body.
//
// The pose is the one the user sees: the body turned by its `bearing` (plus
// the heading, which is 0 at rest) and shrunk by ROT_FIT first, exactly as
// `paintInk` does.
//
// The four moments are 0 / 0.9 / 1.8 / 2.7 s — a bit over one body cycle for
// the fastest swimmers, and enough to see whether the body leads or trails.
//
// Writes a PNG (no image library: deflate + hand-rolled chunks).
import { readFileSync, writeFileSync } from 'node:fs'
import vm from 'node:vm'
import { deflateSync } from 'node:zlib'

const SRC = new URL('../tokenmonster/client.js', import.meta.url)
const CELL = 150
const UPS = 2
const TIMES = [0, 0.9, 1.8, 2.7]
const ID = process.argv[2] || 'manta'
const RANK = Number(process.argv[3] || 4)
const OUT =
  process.argv[4] ||
  new URL(`../_preview/close-${ID}-r${RANK}.png`, import.meta.url).pathname.replace(/^\//, '')

const source = readFileSync(SRC, 'utf8')
let mod = null
const sandbox = {
  window: {
    __ModuleLoader__: {
      load: spec => {
        mod = spec.factory(() => ({
          createElement: () => null,
          useEffect() {},
          useRef: () => ({ current: null }),
          useState: v => [v, () => {}],
        }))
      },
    },
  },
  document: {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    documentElement: {},
    querySelector: () => null,
  },
  navigator: { language: 'zh-CN' },
  performance,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  Math,
  Number,
  String,
  Map,
  Set,
  Float32Array,
  Uint8ClampedArray,
  JSON,
  console,
  parseInt,
  Array,
  Object,
  Error,
  isNaN,
  parseFloat,
  Date,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()
function crc32(buf) {
  let crc = 0xffffffff
  for (const byte of buf) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}
function writePng(path, width, height, data) {
  const rawBuf = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    rawBuf[y * (width * 3 + 1)] = 0
    data.copy(rawBuf, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(rawBuf, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

const W = CELL * UPS * TIMES.length
const H = CELL * UPS
const rgb = Buffer.alloc(W * H * 3)
for (let i = 0; i < W * H; i += 1) {
  rgb[i * 3] = 8
  rgb[i * 3 + 1] = 10
  rgb[i * 3 + 2] = 14
}

const species = api.SPECIES.find(s => s.id === ID)
if (!species) throw new Error(`unknown species: ${ID}`)
const base = api.FORMS[RANK]
const energy = RANK / (api.FORMS.length - 1)
const points = ID === 'jelly' ? base.points : api.pointsOf(ID, energy)
const form = { ...base, body: ID, energy, points, size: 0.88 + 0.24 * energy }
const buf = new Float64Array(api.bufferLength(form) * 3)
// the stage paints the body rotated by `bearing` (plus the heading); at rest
// the heading is 0, so the on-screen pose is the body turned by its bearing.
const yaw = species.bearing || 0
const cos = Math.cos(yaw)
const sin = Math.sin(yaw)
const half = CELL / 2
const ROT_FIT = 0.92

for (let col = 0; col < TIMES.length; col += 1) {
  const t = TIMES[col]
  const n = api.project(form, t, CELL, CELL, buf, 0)
  for (let i = 0; i < n; i += 1) {
    const x = buf[i * 3]
    const y = buf[i * 3 + 1]
    const rx = half + (x - half) * ROT_FIT * cos - (y - half) * ROT_FIT * sin
    const ry = half + (x - half) * ROT_FIT * sin + (y - half) * ROT_FIT * cos
    if (rx < 0 || ry < 0 || rx >= CELL || ry >= CELL) continue
    const s = Math.max(0, Math.min(1, buf[i * 3 + 2]))
    const g = Math.round(28 + 220 * s)
    const px = Math.floor(rx) * UPS
    const py = Math.floor(ry) * UPS
    // the moments sit side by side: the row is the moment's own row, the
    // column is the moment's block. (Getting this wrong writes the later
    // moments past the bottom of the buffer, and the sheet comes out with
    // only the first moment drawn.)
    for (let dy = 0; dy < UPS; dy += 1) {
      for (let dx = 0; dx < UPS; dx += 1) {
        const k = ((py + dy) * W + col * CELL * UPS + px + dx) * 3
        rgb[k] = g
        rgb[k + 1] = g
        rgb[k + 2] = Math.min(255, g + 10)
      }
    }
  }
}

writePng(OUT, W, H, rgb)
console.log(
  `wrote ${OUT} ${W} x ${H} · ${ID} rank ${RANK} · times ${TIMES.join(', ')} · bearing ${((yaw * 180) / Math.PI).toFixed(1)}°`,
)
