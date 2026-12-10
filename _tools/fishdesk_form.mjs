// Ports fishdesk's form to JS and renders it, so the spec can quote real pixels.
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const N = 13000
const TILE = 420
const COLS = 3
const TIMES = [0, 1.5, 3]
const GAP = 8
const W = COLS * TILE + (COLS - 1) * GAP
const H = TILE

/* fishdesk: FISHdesk.py:53-92 */
const xs = new Float64Array(N)
const ys = new Float64Array(N)
for (let i = 0; i < N; i += 1) {
  xs[i] = N - i // x = arange(N, 0, -1)
  ys[i] = xs[i] / 235
}

function fishPoints(t) {
  const out = new Float32Array(N * 2)
  for (let i = 0; i < N; i += 1) {
    const x = xs[i]
    const y = ys[i]
    const k = (4 + Math.sin(y * 2 - t) * 3) * Math.cos(x / 29)
    const e = y / 8 - 13
    const d = Math.sqrt(k * k + e * e)
    const q = 3 * Math.sin(k * 2) + 0.3 / (k + Number.EPSILON) + Math.sin(y / 25) * k * (9 + 4 * Math.sin(e * 9 - d * 3 + t * 2))
    const c = d - t
    const localU = q + 30 * Math.cos(c) + 200
    const localV = q * Math.sin(c) + 39 * d - 220
    out[i * 2] = localU - 200
    out[i * 2 + 1] = -(localV - 220)
  }
  return out
}

const img = new Uint8Array(W * H * 3).fill(255)
const ink = (px, py) => {
  const x = Math.round(px)
  const y = Math.round(py)
  if (x < 0 || y < 0 || x >= W || y >= H) return
  const base = (y * W + x) * 3
  img[base] = 0
  img[base + 1] = 0
  img[base + 2] = 0
}

// the raw cloud has a few singular outliers (q ~ 0.3/k): frame by percentiles
const probe = fishPoints(0)
const us = Array.from({ length: N }, (_, i) => probe[i * 2]).sort((a, b) => a - b)
const vs = Array.from({ length: N }, (_, i) => probe[i * 2 + 1]).sort((a, b) => a - b)
const lo = Math.floor(N * 0.005)
const hi = N - lo - 1
const minU = us[lo]
const maxU = us[hi]
const minV = vs[lo]
const maxV = vs[hi]
const scale = 380 / Math.max(maxU - minU, maxV - minV)

TIMES.forEach((t, col) => {
  const pts = fishPoints(t)
  const offset = col * (TILE + GAP)
  for (let i = 0; i < N; i += 1) {
    ink(TILE / 2 + pts[i * 2] * scale + offset, TILE / 2 + pts[i * 2 + 1] * scale)
  }
})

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
for (let y = 0; y < H; y += 1) Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1)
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
writeFileSync(new URL('../_preview/fishdesk-form.png', import.meta.url), png)

console.log(JSON.stringify({
  points: N,
  bounds: { u: [Math.round(minU), Math.round(maxU)], v: [Math.round(minV), Math.round(maxV)] },
  bodySize: [Math.round(maxU - minU), Math.round(maxV - minV)],
  scale: Number(scale.toFixed(3)),
}, null, 2))
