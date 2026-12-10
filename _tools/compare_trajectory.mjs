// Replays fishdesk's locomotion model against the plugin's current drift,
// draws both paths and reports their statistics.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'
import { deflateSync } from 'node:zlib'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: () => null, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [typeof v === 'function' ? v : v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

const AREA = { x: 0, y: 0, w: 700, h: 400 }
const SECONDS = 300
const DT = 1 / 60
const BUFFER = 120

/**
 * Proposed model: smooth heading field + first-order lag + soft boundary.
 * Constants are the ones proposed for the plugin (message-area scale).
 */
function simulateProposed({ speed = 12, lag = 0.9, band = 90 } = {}) {
  const A = [0.95, 0.34]
  const W = [0.052, 0.131]
  const P = [1.7, 4.2]
  let x = AREA.w / 2
  let y = AREA.h / 2
  let heading = 0
  const path = [[x, y]]
  let arc = 0
  let curv = 0
  const dt = DT
  for (let i = 0; i < SECONDS * 60; i += 1) {
    const t = i * dt
    // smooth desired heading: two sines, never white noise
    let desired = A[0] * Math.sin(W[0] * t + P[0]) + A[1] * Math.sin(W[1] * t + P[1]) + 0.021 * t

    // soft boundary: rotate the desired heading toward the centre inside the band
    const inset = Math.min(x, y, AREA.w - x, AREA.h - y)
    if (inset < band) {
      const inward = Math.atan2(AREA.h / 2 - y, AREA.w / 2 - x)
      let bare = ((inward - desired + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      // only correct while actually heading at the wall
      if (Math.abs(bare) > Math.PI * 0.35) {
        const push = Math.min(1, (1 - inset / band) ** 1.5)
        desired += bare * push
      }
    }

    let diff = ((desired - heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI
    heading += diff * Math.min(1, dt / lag)
    const step = speed * dt
    x += Math.cos(heading) * step
    y += Math.sin(heading) * step
    x = Math.min(AREA.w - 8, Math.max(8, x))
    y = Math.min(AREA.h - 8, Math.max(8, y))
    arc += step
    curv += Math.abs(diff)
    if (i % 12 === 0) path.push([x, y])
  }
  return { path, arc: Math.round(arc), turn: curv / (SECONDS * 60) }
}

function simulateCurrent(seed = 37.5) {
  const motion = api.createMotion({ ...AREA, measured: true })
  motion.seed = seed
  const path = [[motion.pos.x, motion.pos.y]]
  let speedSum = 0
  let turnSum = 0
  let lastAngle = null
  // the body keeps no velocity vector: it is a heading plus a speed, so the
  // velocity has to be read off the position (motion.vel was removed when
  // the model moved to the heading field)
  let px = motion.pos.x
  let py = motion.pos.y
  for (let i = 0; i < SECONDS * 60; i += 1) {
    api.stepMotion(motion, DT, i * DT, 0)
    const vx = (motion.pos.x - px) / DT
    const vy = (motion.pos.y - py) / DT
    speedSum += Math.hypot(vx, vy)
    if (i % 12 === 0) path.push([motion.pos.x, motion.pos.y])
    const a = Math.atan2(vy, vx)
    if (lastAngle !== null) {
      let diff = a - lastAngle
      diff = ((diff + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      turnSum += Math.abs(diff)
    }
    lastAngle = a
    px = motion.pos.x
    py = motion.pos.y
  }
  return { path, meanSpeed: speedSum / (SECONDS * 60), meanTurnPerFrame: turnSum / (SECONDS * 60) }
}

const fish = simulateProposed({})
const current = simulateCurrent()

/* draw both paths: left fishdesk model, right current model */
const TILE_W = 700
const TILE_H = 400
const GAP = 10
const W = TILE_W * 2 + GAP
const H = TILE_H
const img = new Uint8Array(W * H * 3).fill(255)
const dot = (x, y, col, offset) => {
  const px = Math.round(x) + offset
  const py = Math.round(y)
  if (px < offset || py < 0 || px >= offset + TILE_W || py >= TILE_H) return
  const base = (py * W + px) * 3
  img[base] = col
  img[base + 1] = col
  img[base + 2] = col
}
const frame = offset => {
  for (let x = 0; x < TILE_W; x += 1) {
    dot(x, 0, 220, offset)
    dot(x, TILE_H - 1, 220, offset)
  }
  for (let y = 0; y < TILE_H; y += 1) {
    dot(0, y, 220, offset)
    dot(TILE_W - 1, y, 220, offset)
  }
}
frame(0)
frame(TILE_W + GAP)

let prev = null
for (const [x, y] of fish.path) {
  if (prev) {
    const steps = Math.ceil(Math.hypot(x - prev[0], y - prev[1]))
    for (let s = 0; s <= steps; s += 1) {
      const px = prev[0] + ((x - prev[0]) * s) / Math.max(1, steps)
      const py = prev[1] + ((y - prev[1]) * s) / Math.max(1, steps)
      for (let ox = -1; ox <= 1; ox += 1) for (let oy = -1; oy <= 1; oy += 1) dot(px + ox, py + oy, 40, 0)
    }
  }
  prev = [x, y]
}
prev = null
for (const [x, y] of current.path) {
  if (prev) {
    const steps = Math.ceil(Math.hypot(x - prev[0], y - prev[1]))
    for (let s = 0; s <= steps; s += 1) {
      const px = prev[0] + ((x - prev[0]) * s) / Math.max(1, steps)
      const py = prev[1] + ((y - prev[1]) * s) / Math.max(1, steps)
      for (let ox = -1; ox <= 1; ox += 1) for (let oy = -1; oy <= 1; oy += 1) dot(px + ox, py + oy, 40, TILE_W + GAP)
    }
  }
  prev = [x, y]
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
const raw = Buffer.alloc((W * 3 + 1) * H)
for (let y = 0; y < H; y += 1) {
  Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1)
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.concat([
    (() => { const b = Buffer.alloc(4); b.writeUInt32BE(W); return b })(),
    (() => { const b = Buffer.alloc(4); b.writeUInt32BE(H); return b })(),
    Buffer.from([8, 2, 0, 0, 0]),
  ])),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
])
mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/trajectory-compare.png', import.meta.url), png)

console.log(JSON.stringify({
  fishdesk: {
    speedPxPerSec: fish.speed,
    meanHeadingErrorPerFrame: Number((fish.turn * 180 / Math.PI).toFixed(3)),

    points: fish.path.length,
    arcPx: fish.arc,
  },
  current: {
    meanSpeedPxPerSec: Number(current.meanSpeed.toFixed(2)),
    meanTurningPerFrame: Number((current.meanTurnPerFrame * 180 / Math.PI).toFixed(3)),
    points: current.path.length,
  },
}, null, 2))
