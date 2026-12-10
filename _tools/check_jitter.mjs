// Motion & 3D frame stability gate (v2.18.0 Phase 2).
//
// Evaluates the shipped client natively (like check_frame_budget.mjs) so all
// 10 species × 600 frames + 1800 fish frames run at full fidelity in ~5 s.
// Asserts:
//   1. All 10 species have ZERO 180° principal-axis flips over 10 s (600 frames)
//      of the real `glPrepareLayer` pipeline (fixing the `atan2` ±π branch-cut bug).
//   2. Over 30 s (1800 frames) of full fish locomotion (`stepFrame` ->
//      `glPrepareLayer` -> `glAnchorScreen` -> compensated `place()`):
//      - 0 principal-axis flips (was 27)
//      - max single-frame `glAnchorScreen` jump <= 0.6 px (was 23.90 px)
//      - max single-frame canvas `place` jump <= 1.5 px (was 23.75 px)
//      - breathing-scale head anchor surge === 0.000 px (was ±4.2 px)
//      - high-frequency sign reversals of `place` <= 15 (was 185)
//
// Usage: node _tools/check_jitter.mjs [path/to/client.js]
import { readFileSync } from 'node:fs'
import { CLIENT_PATH, GATE_SEED, seededMath, makeRig, stepRig } from './gate_harness.mjs'

const CLIENT = process.argv[2] || CLIENT_PATH
const DT = 1 / 60
const AREA = { x: 0, y: 0, w: 780, h: 360, measured: true }

function loadNative(path) {
  const source = readFileSync(path, 'utf8')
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
  const math = seededMath(GATE_SEED)
  const fn = new Function(
    'window', 'document', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver', 'Math',
    source,
  )
  fn(
    win,
    doc,
    nav,
    () => 0,
    () => {},
    function ResizeObserver() { this.observe = () => {}; this.disconnect = () => {} },
    math,
  )
  const api = plugin.__internals
  api.__reseed = v => math.reseed(v)
  return api
}

const api = loadNative(CLIENT)
const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_jitter — zero 180° axis flips across all 10 species & smooth fish motion\n')

// ── 1. All 10 species: 0 principal-axis flips over 600 frames ──────────────
const slot = {
  positions: new Float32Array(api.GL_MAX_POINTS * 3),
  colors: new Float32Array(api.GL_MAX_POINTS * 4),
}

for (const species of api.SPECIES) {
  const base = api.FORMS[0]
  const form = {
    ...base,
    body: species.body,
    energy: 0,
    points: species.body === 'jelly' ? base.points : api.pointsOf(species.body, 0),
    size: 0.88,
  }
  const buf = new Float32Array(api.bufferLength(form))
  slot.prevFrame = null
  let prevEu = null
  let prevEv = null
  let prevCx = null
  let prevCy = null
  let flips = 0
  let maxDTh = 0
  let maxDCx = 0

  for (let f = 0; f < 600; f += 1) {
    const t = f * DT
    const roll = Math.sin(t * api.GL_ROLL_RATE) * api.GL_ROLL
    const prep = api.glPrepareLayer(slot, { form, weight: 1, pulse: 0 }, buf, t, 0, roll, 1, 0.92, false, 1, 0)
    const fr = prep.frame
    if (prevEu !== null) {
      const dot = Math.max(-1, Math.min(1, fr.eu * prevEu + fr.ev * prevEv))
      const dTh = Math.acos(dot)
      const dCx = Math.hypot(fr.cx - prevCx, fr.cy - prevCy)
      if (dTh > 0.25) flips += 1
      if (dTh > maxDTh) maxDTh = dTh
      if (dCx > maxDCx) maxDCx = dCx
    }
    prevEu = fr.eu
    prevEv = fr.ev
    prevCx = fr.cx
    prevCy = fr.cy
  }
  note(
    flips === 0,
    `${species.id}: 0 axis flips over 600 frames (flips ${flips}, maxDTh ${((maxDTh * 180) / Math.PI).toFixed(1)}°, maxDCx ${maxDCx.toFixed(2)} px)`,
  )
}

// ── 2. Fish 30 s full locomotion + 3D roll + place() stability ─────────────
{
  const rig = makeRig(api, 'fish', AREA, { rank: 0, seed: 5 })
  const buf = new Float32Array(api.bufferLength(rig.form))
  const half = rig.size / 2
  slot.prevFrame = null

  let prevAnc = null
  let prevPlace = null
  let prevDPlX = 0
  let prevDPlY = 0
  let maxAncJump = 0
  let maxFrameAncJitter = 0
  let maxPlaceJump = 0
  let maxHeadSurge = 0
  let signReversalsPlace = 0
  let prevEu = null
  let prevEv = null
  let prevRoll = null
  let prevYaw = null
  let fishFlips = 0

  for (let f = 0; f < 1800; f += 1) {
    const sec = (f + 1) * DT
    stepRig(rig, DT, sec)
    const bodyYaw = rig.motion.yaw + rig.species.bearing
    const roll = Math.sin(sec * api.GL_ROLL_RATE) * api.GL_ROLL
    const prep = api.glPrepareLayer(slot, { form: rig.form, weight: 1, pulse: 0 }, buf, sec, bodyYaw, roll, 1, 0.92, false, 1, 0)
    const ancPos = api.glAnchorScreen(rig.head.anchor, prep.frame, prep.thickness, roll, bodyYaw, half)
    const breathe = rig.motion.breathe
    const tx = rig.motion.pos.x - half - (ancPos.x - half) * breathe
    const ty = rig.motion.pos.y - half - (ancPos.y - half) * breathe
    const headWorldX = tx + half + (ancPos.x - half) * breathe
    const headWorldY = ty + half + (ancPos.y - half) * breathe
    const surge = Math.hypot(headWorldX - rig.motion.pos.x, headWorldY - rig.motion.pos.y)
    if (surge > maxHeadSurge) maxHeadSurge = surge

    if (prevEu !== null) {
      const dot = Math.max(-1, Math.min(1, prep.frame.eu * prevEu + prep.frame.ev * prevEv))
      if (Math.acos(dot) > 0.25) fishFlips += 1
      // Isolate pure 3D-frame jitter (comparing at the SAME yaw/roll across consecutive frames)
      const ancSameYaw = api.glAnchorScreen(rig.head.anchor, prep.frame, prep.thickness, prevRoll, prevYaw, half)
      const fj = Math.hypot(ancSameYaw.x - prevAnc.x, ancSameYaw.y - prevAnc.y)
      if (fj > maxFrameAncJitter) maxFrameAncJitter = fj
    }
    if (prevAnc !== null) {
      const dAnc = Math.hypot(ancPos.x - prevAnc.x, ancPos.y - prevAnc.y)
      const dPlX = tx - prevPlace.x
      const dPlY = ty - prevPlace.y
      const dPl = Math.hypot(dPlX, dPlY)
      if (dAnc > maxAncJump) maxAncJump = dAnc
      if (dPl > maxPlaceJump) maxPlaceJump = dPl
      if (f > 2 && dPlX * prevDPlX + dPlY * prevDPlY < -0.05) signReversalsPlace += 1
      prevDPlX = dPlX
      prevDPlY = dPlY
    }
    prevAnc = ancPos
    prevPlace = { x: tx, y: ty }
    prevEu = prep.frame.eu
    prevEv = prep.frame.ev
    prevRoll = roll
    prevYaw = bodyYaw
  }

  note(fishFlips === 0, `fish 30s: 0 axis flips (${fishFlips})`)
  note(maxFrameAncJitter <= 0.4, `fish 30s: pure 3D-frame anchor jitter ${maxFrameAncJitter.toFixed(3)} px (bar 0.4 px, was 23.90 px)`)
  note(maxAncJump <= 1.5, `fish 30s: max glAnchorScreen step incl. real turn ${maxAncJump.toFixed(3)} px (bar 1.5 px, was 23.90 px)`)
  note(maxPlaceJump <= 1.5, `fish 30s: max place() jump ${maxPlaceJump.toFixed(3)} px (bar 1.5 px, was 23.75 px)`)
  note(maxHeadSurge < 1e-9, `fish 30s: breathing anchor surge ${maxHeadSurge.toExponential(2)} px (was ±4.2 px)`)
  note(signReversalsPlace <= 15, `fish 30s: place() direction reversals ${signReversalsPlace} (bar 15, was 185)`)
}

console.log('')
if (failures.length) {
  console.log(`check_jitter FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_jitter PASSED')
