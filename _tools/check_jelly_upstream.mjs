// Upstream-parity gate for the jellyfish: does the plugin still draw the
// source project's creature — and does it read the same way?
//
// The source project is E:/github/Cyber-Jellyfish-main (draw.py): it folds a
// 140×140 grid over x∈[-10000,10000], y∈[-46,200] into 19600 points with six
// formulae, then draws each point as one full-strength pixel on a 400×400
// screen at scale 1.8.
//
//   A. point cloud — the plugin's rank 0 must be that cloud, point for
//      point, in the same order: maxDelta ≤ 0.001 px. `verify_fidelity.mjs`
//      only compares the *formula* on 400 random samples, so a changed grid
//      or a changed sampling order would slip through it — this does not.
//
//   B. size — the plugin has to fit the creature's whole envelope into the
//      message area, so it is allowed to be smaller than the source's 1.8
//      scale; but not by more than 5%.
//
//   C. ink — the source inks every point at full strength, so the dense head
//      is a *solid* mass and the head/fringe difference is spatial, not
//      tonal. The plugin's density→alpha curve must keep that reading: the
//      head may not be the faintest part of the drawing.
//
// Thresholds (tokenmonster-jelly-upstream-plan.md §4):
//   point cloud   maxDelta ≤ 0.001 px
//   size          scale ratio ≥ 0.95 of the source project's
//   ink           head/fringe ink ratio ≥ 0.6, solid-pixel share ≥ 70%
//
// Usage: node _tools/check_jelly_upstream.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod = null
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: () => null, useEffect() {}, useRef: () => ({ current: null }), useState: v => [v, () => {}] })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, String, Map, Set, Float32Array, JSON, Array, Object, Error, isNaN, parseFloat, Date,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

/* ── the source project, transcribed line for line (draw.py:41-52) ── */
const SRC_SCALE = 1.8
const SRC_CENTER = 200
const SRC_GRID = 140
function original(x, y, t) {
  const k = 5 * Math.cos(x / 14) * Math.cos(y / 30)
  const e = y / 8 - 13
  const d = (k ** 2 + e ** 2) / 59 + 4
  const a = Math.atan2(e, k)
  const q = 60 - Math.sin(a * e) + k * (3 + (4 / d) * Math.sin(d ** 2 - 2 * t))
  const c = d / 2 + e / 99 - t / 18
  return {
    X: (q + 2 * d) * Math.sin(c) * SRC_SCALE + SRC_CENTER,
    Y: (q + 2 * d) * Math.cos(c) * SRC_SCALE + SRC_CENTER,
  }
}

const CANVAS = 400
const SIDE = 150
const TARGETS = {
  'pointCloud.maxDeltaPx': [0, 0.001],
  'size.scaleRatio': [0.95, Infinity],
  'ink.headFringeRatio': [0.6, Infinity],
  'ink.solidShare': [0.7, Infinity],
}

const form = { ...api.FORMS[0], body: 'jelly', energy: 0 }
const buf = new Float32Array(api.bufferLength(form))

/* ── A. the point cloud, point for point ───────────────────────────── */
let maxDelta = 0
let compared = 0
for (const t of [0, 2.4, 17.3]) {
  const count = api.rawShape(form, t, buf, 0)
  let i = 0
  for (let iy = 0; iy < SRC_GRID; iy += 1) {
    const y = -46 + (246 * iy) / (SRC_GRID - 1)
    for (let ix = 0; ix < SRC_GRID; ix += 1) {
      const x = -10000 + (20000 * ix) / (SRC_GRID - 1)
      const ref = original(x, y, t)
      // the plugin's raw space is the source's output space before ×1.8 + 200
      const dx = Math.abs(buf[i * 3] - (ref.X - SRC_CENTER) / SRC_SCALE)
      const dy = Math.abs(buf[i * 3 + 1] - (ref.Y - SRC_CENTER) / SRC_SCALE)
      maxDelta = Math.max(maxDelta, dx, dy)
      compared += 1
      i += 1
    }
  }
}

/* ── B. the size ───────────────────────────────────────────────────── */
const framing = api.framingOf(form, SIDE, SIDE)
const pluginScale = framing.scale
const sourceScale = (SRC_SCALE * SIDE) / 400
const scaleRatio = pluginScale / sourceScale

/* ── C. the ink ────────────────────────────────────────────────────── */
function inkStats(count, buf2) {
  const hits = new Int32Array(CANVAS * CANVAS)
  for (let i = 0; i < count; i += 1) {
    const x = buf2[i * 3]
    const y = buf2[i * 3 + 1]
    if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) continue
    hits[Math.floor(y) * CANVAS + Math.floor(x)] += 1
  }
  const hs = []
  let inked = 0
  for (const h of hits) if (h > 0) { inked += 1; hs.push(h) }
  hs.sort((a, b) => a - b)
  const alpha = h => (h <= 3 ? 1 : Math.pow(3 / h, 0.3))
  const mean = arr => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0)
  const head = hs.slice(Math.floor(hs.length * 0.9))
  const fringe = hs.slice(0, Math.floor(hs.length * 0.3))
  let solid = 0
  for (const h of hs) if (alpha(h) >= 0.9) solid += 1
  return {
    inked,
    solid,
    headFringeRatio: mean(head.map(alpha)) / Math.max(1e-6, mean(fringe.map(alpha))),
    solidShare: solid / Math.max(1, inked),
  }
}
const count = api.projectBody(form, 2.4, CANVAS, CANVAS, buf, 0)
const ink = inkStats(count, buf)

// the source project's own ink: every point full strength, so every inked
// pixel counts as solid
const srcHits = new Int32Array(CANVAS * CANVAS)
for (let iy = 0; iy < SRC_GRID; iy += 1) {
  const y = -46 + (246 * iy) / (SRC_GRID - 1)
  for (let ix = 0; ix < SRC_GRID; ix += 1) {
    const x = -10000 + (20000 * ix) / (SRC_GRID - 1)
    const { X, Y } = original(x, y, 2.4)
    if (X < 0 || Y < 0 || X >= CANVAS || Y >= CANVAS) continue
    srcHits[Math.floor(Y) * CANVAS + Math.floor(X)] += 1
  }
}
let srcInked = 0
for (const h of srcHits) if (h > 0) srcInked += 1

// the share that matters: of the source project's solid pixels, how many stay
// solid in the plugin (the source inks every point at full strength)
const solidShare = ink.solid / Math.max(1, srcInked)

const metrics = {
  'pointCloud.maxDeltaPx': maxDelta,
  'size.scaleRatio': scaleRatio,
  'ink.headFringeRatio': ink.headFringeRatio,
  'ink.solidShare': solidShare,
}

console.log(`upstream-parity gate · jellyfish vs E:/github/Cyber-Jellyfish-main (draw.py)`)
console.log(`A · point cloud: ${compared} points compared over t = 0 / 2.4 / 17.3 s, maxDelta ${maxDelta.toExponential(3)} px`)
console.log(`B · size: plugin scale ${pluginScale.toFixed(4)} on a ${SIDE} px canvas vs the source's ${sourceScale.toFixed(4)} (1.8 on 400 px) → ratio ${scaleRatio.toFixed(3)}`)
console.log(`C · ink: plugin inked ${ink.inked} px (source ${srcInked} px) · solid ${ink.solid} px = ${(100 * solidShare).toFixed(1)}% of the source's · head/fringe ink ratio ${ink.headFringeRatio.toFixed(3)}`)
console.log('')
let failed = 0
for (const [key, [lo, hi]] of Object.entries(TARGETS)) {
  const value = metrics[key]
  const ok = value !== undefined && value >= lo && value <= hi
  if (!ok) failed += 1
  console.log(`  ${ok ? 'PASS' : 'MISS'}  ${key.padEnd(26)} value=${typeof value === 'number' ? value.toFixed(4) : value}  target=[${lo}, ${hi}]`)
}
console.log(failed ? `\n${failed} target(s) not met yet` : '\nall targets met')
if (failed) process.exitCode = 1
