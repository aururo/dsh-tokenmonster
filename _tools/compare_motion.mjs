// Compares the source project's undulation with the plugin's, frame by frame,
// and reports the drift statistics for the roaming path.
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

const TILE = 400
const COLS = 3
const TIMES = [0, 2, 4]
const GAP = 8
const width = COLS * TILE + (COLS - 1) * GAP
const height = TILE * 2 + GAP

const img = new Uint8Array(width * height * 3).fill(255)
const ink = (x, y, col) => {
  const px = Math.round(x)
  const py = Math.round(y)
  if (px < 0 || py < 0 || px >= width || py >= height) return
  const base = (py * width + px) * 3
  img[base] = col
  img[base + 1] = col
  img[base + 2] = col
}

/* the source project, transcribed */
function original(x, y, t, tileX, tileY) {
  const k = 5 * Math.cos(x / 14) * Math.cos(y / 30)
  const e = y / 8 - 13
  const d = (k ** 2 + e ** 2) / 59 + 4
  const a = Math.atan2(e, k)
  const q = 60 - Math.sin(a * e) + k * (3 + (4 / d) * Math.sin(d ** 2 - 2 * t))
  const c = d / 2 + e / 99 - t / 18
  return {
    X: (q + 2 * d) * Math.sin(c) * 1.8 + TILE / 2 + tileX,
    Y: (q + 2 * d) * Math.cos(c) * 1.8 + TILE / 2 + tileY,
  }
}

// top row: the source
TIMES.forEach((t, col) => {
  const tileX = col * (TILE + GAP)
  for (let iy = 0; iy < 140; iy += 1) {
    const y = -46 + (246 * iy) / 139
    for (let ix = 0; ix < 140; ix += 1) {
      const x = -10000 + (20000 * ix) / 139
      const { X, Y } = original(x, y, t, tileX, 0)
      if (X >= tileX && X < tileX + TILE && Y >= 0 && Y < TILE) ink(X, Y, 0)
    }
  }
})

// bottom row: the plugin's jellyfish, through its own projection
const form = { ...api.FORMS[0], body: 'jelly', energy: 0 }
const scratch = new Float32Array(40000)
TIMES.forEach((t, col) => {
  const tileX = col * (TILE + GAP)
  const tileY = TILE + GAP
  const count = api.project(form, t, TILE, TILE, scratch, 0)
  for (let i = 0; i < count; i += 1) {
    const x = scratch[i * 2] + tileX
    const y = scratch[i * 2 + 1] + tileY
    if (x >= tileX && x < tileX + TILE && y >= tileY && y < tileY + TILE) ink(x, y, 0)
  }
})

/* drift statistics for the roaming path */
const area = { x: 0, y: 0, w: 760, h: 420, measured: true }
const motion = api.createMotion(area)
motion.seed = 37.5
let distance = 0
let peak = 0
let sum = 0
const dt = 1 / 60
let prev = { ...motion.pos }
const quarters = new Set()
for (let i = 0; i < 600 * 60; i += 1) {
  api.stepMotion(motion, dt, i * dt, 0)
  distance += Math.hypot(motion.pos.x - prev.x, motion.pos.y - prev.y)
  prev = { ...motion.pos }
  const speed = Math.hypot(motion.vel.x, motion.vel.y)
  peak = Math.max(peak, speed)
  sum += speed
  quarters.add(`${motion.pos.x < area.w / 2 ? 'L' : 'R'}${motion.pos.y < area.h / 2 ? 'T' : 'B'}`)
}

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
const raw = Buffer.alloc((width * 3 + 1) * height)
for (let y = 0; y < height; y += 1) {
  Buffer.from(img.buffer, y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1)
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.concat([
    (() => { const b = Buffer.alloc(4); b.writeUInt32BE(width); return b })(),
    (() => { const b = Buffer.alloc(4); b.writeUInt32BE(height); return b })(),
    Buffer.from([8, 2, 0, 0, 0]),
  ])),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
])
mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/motion-compare.png', import.meta.url), png)

console.log(JSON.stringify({
  frames: TIMES,
  meanSpeed: Number((sum / (600 * 60)).toFixed(2)),
  peakSpeed: Number(peak.toFixed(1)),
  travelledIn10min: Math.round(distance),
  quartersVisited: quarters.size,
}, null, 2))
