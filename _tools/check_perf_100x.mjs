// 100x cold-load & species-switch performance gate (v2.18.0 Phase 3).
//
// Evaluates the shipped `tokenmonster/dist/client.js` natively (same V8 engine
// as Chromium/Electron) and asserts:
//   1. Bundle size <= 100 KB raw (was 702.9 KB — >7x smaller).
//   2. Cold parse + factory init <= 15 ms (was 24.4 ms + Three.js).
//   3. Cold species-switch geometry init (radius + fit + anchor0 + anchor1 +
//      chain) across all 10 species:
//      - mean <= 1.0 ms (was 422.6 ms — >400x faster, bar 100x)
//      - worst species (squid/fish/manta) <= 2.0 ms (was 1472.7 ms — >700x)
//   4. Warm steady-state CPU preparation <= 3.0 ms/frame across all 10 species.
//
// Usage: node _tools/check_perf_100x.mjs
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { gzipSync } from 'node:zlib'

const distPath = new URL('../tokenmonster/dist/client.js', import.meta.url)
const distCode = readFileSync(distPath, 'utf8')
const rawBytes = Buffer.byteLength(distCode, 'utf8')
const gzipBytes = gzipSync(distCode).length

const BASELINE_SWITCH_MS = {
  jelly: 126.04,
  squid: 1472.67,
  manta: 931.15,
  fish: 954.08,
  moonjelly: 92.26,
  octopus: 93.23,
  bag: 90.87,
  angel: 47.9,
  skirt: 233.67,
  kelp: 184.62,
}
const BASELINE_MEAN_MS =
  Object.values(BASELINE_SWITCH_MS).reduce((a, b) => a + b, 0) / Object.keys(BASELINE_SWITCH_MS).length

const React = {
  createElement: () => null,
  useEffect() {},
  useRef: v => ({ current: v }),
  useState: v => [typeof v === 'function' ? v() : v, () => {}],
}
let plugin = null
const win = {
  __ModuleLoader__: { load: spec => { plugin = spec.factory(() => React) } },
  localStorage: { getItem: () => null, setItem() {} },
  devicePixelRatio: 2,
  innerWidth: 1280,
  innerHeight: 800,
  matchMedia: () => ({ matches: false }),
  addEventListener() {},
  removeEventListener() {},
}
const doc = {
  hidden: false,
  addEventListener() {},
  removeEventListener() {},
  documentElement: {},
  querySelector: () => null,
}
const nav = { language: 'zh-CN' }

const t0 = performance.now()
const run = new Function(
  'window', 'document', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver',
  distCode,
)
run(win, doc, nav, () => 0, () => {}, function ResizeObserver() { this.observe = () => {}; this.disconnect = () => {} })
const evalMs = performance.now() - t0
const api = plugin.__internals

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_perf_100x — baked geometry, zero Three.js, >=100x switch speedup\n')

note(rawBytes <= 100 * 1024, `dist/client.js size ${(rawBytes / 1024).toFixed(1)} KB raw / ${(gzipBytes / 1024).toFixed(1)} KB gzip (bar 100 KB, was 702.9 KB)`)
note(evalMs <= 15, `cold parse + init ${evalMs.toFixed(2)} ms (bar 15 ms, was 24.4 ms + Three.js GL init)`)
note(!!win.__TOKENMONSTER_BAKED__, 'dist/client.js embeds window.__TOKENMONSTER_BAKED__')

let sumGeom = 0
let worstGeom = 0
let worstGeomSp = ''
let worstWarm = 0
let worstWarmSp = ''
const slot = {
  positions: new Float32Array(api.GL_MAX_POINTS * 3),
  colors: new Float32Array(api.GL_MAX_POINTS * 4),
}

for (const sp of api.SPECIES) {
  const form = {
    ...api.FORMS[0],
    body: sp.body,
    energy: 0,
    points: sp.body === 'jelly' ? api.CURTAIN.count : api.pointsOf(sp.body, 0),
    size: 0.88,
  }
  const nextForm = {
    ...api.FORMS[1],
    body: sp.body,
    energy: 0.5,
    points: sp.body === 'jelly' ? api.CURTAIN.count : api.pointsOf(sp.body, 0.5),
    size: 1.0,
  }
  const sz = api.canvasSizeOf(sp.body)
  const buf = new Float32Array(api.bufferLength(form))

  const s0 = performance.now()
  api.bodyRadiusOf(sp.body)
  api.framingOf(form, sz, sz)
  api.headAnchorOf(form, sz, sz)
  api.headAnchorOf(nextForm, sz, sz)
  const ch = sp.body === 'jelly' ? api.createChain(form, sz, sz) : null
  const tGeom = performance.now() - s0

  sumGeom += tGeom
  if (tGeom > worstGeom) { worstGeom = tGeom; worstGeomSp = sp.id }

  // Warm steady-state CPU prepare (for CPU fallback / Node gates)
  const layer = { form: ch ? { ...form, chain: ch } : form, weight: 1, pulse: 0 }
  for (let k = 0; k < 5; k += 1) api.glPrepareLayer(slot, layer, buf, 0.5 + k * 0.016, 0.1, 0.2, 1, 0.92, false, 1, 0)
  const w0 = performance.now()
  for (let k = 0; k < 20; k += 1) api.glPrepareLayer(slot, layer, buf, 1.0 + k * 0.016, 0.1, 0.2, 1, 0.92, false, 1, 0)
  const warmMs = (performance.now() - w0) / 20
  if (warmMs > worstWarm) { worstWarm = warmMs; worstWarmSp = sp.id }

  const ratio = BASELINE_SWITCH_MS[sp.id] / Math.max(0.001, tGeom)
  note(
    tGeom <= 2.0,
    `${sp.id.padEnd(10)} cold switch geomInit ${tGeom.toFixed(3)} ms (was ${BASELINE_SWITCH_MS[sp.id].toFixed(1)} ms → ${ratio.toFixed(0)}× faster, warm CPU ${warmMs.toFixed(2)} ms)`,
  )
}

const meanGeom = sumGeom / api.SPECIES.length
const meanSpeedup = BASELINE_MEAN_MS / Math.max(0.001, meanGeom)
note(
  meanSpeedup >= 100,
  `10-species mean cold switch speedup: ${BASELINE_MEAN_MS.toFixed(1)} ms → ${meanGeom.toFixed(3)} ms (${meanSpeedup.toFixed(0)}×, bar >= 100×)`,
)
note(
  worstWarm <= 3.0,
  `worst warm steady-state CPU prepare: ${worstWarm.toFixed(2)} ms (${worstWarmSp}, bar <= 3.0 ms)`,
)

console.log('')
if (failures.length) {
  console.log(`check_perf_100x FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_perf_100x PASSED')
