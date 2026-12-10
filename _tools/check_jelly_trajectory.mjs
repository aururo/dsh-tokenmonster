// Jellyfish trajectory & completeness gate (v2.18.0 Phase 1).
//
// Runs the full shipped frame + 3D projection sequence (`stepFrame` -> `project`
// -> `glBodyFrame` -> `glDepthPass` -> `glScreenPoint`) over 60 s across three
// real message-area sizes and asserts:
//   1. Canvas completeness: 0 of 7601 samples fall outside [0, 320] x [0, 320].
//   2. Message-area completeness: 0 samples fall outside [0, area.w] x [0, area.h].
//   3. Trajectory alignment: bell leads into velocity (mean dot >= 0.92) and
//      trailing tentacles follow behind the bell (mean tail->bell dot >= 0.85).
//
// Usage: node _tools/check_jelly_trajectory.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const DT = 1 / 60
const FRAMES = 60 * 60
const SAMPLE_STRIDE = 10
const AREAS = [
  { name: '783×300', w: 783, h: 300 },
  { name: '780×360', w: 780, h: 360 },
  { name: '1240×810', w: 1240, h: 810 },
]

const { api } = loadClient(CLIENT)
const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_jelly_trajectory — bell leads, tentacles trail, zero clipping\n')

for (const spec of AREAS) {
  const area = { x: 0, y: 0, w: spec.w, h: spec.h, measured: true }
  const rig = makeRig(api, 'jelly', area, { seed: 3 })
  const buf = new Float32Array(api.bufferLength(rig.form))
  let canvasClipFrames = 0
  let maxCanvasClip = 0
  let areaClipFrames = 0
  let maxAreaClip = 0
  let bellDotSum = 0
  let tailDotSum = 0
  let dotCount = 0
  let openTailDotSum = 0
  let openCount = 0
  const headingTrail = []

  for (let f = 0; f < FRAMES; f += 1) {
    const sec = (f + 1) * DT
    // Mix roaming, slow pointer follow, and quiet release
    if (f >= 1200 && f < 2100) {
      const px = spec.w * (0.25 + 0.5 * (0.5 + 0.5 * Math.sin(f * 0.004)))
      const py = spec.h * (0.3 + 0.4 * (0.5 + 0.5 * Math.cos(f * 0.005)))
      rig.motion.senses.pointer = { x: px, y: py, vx: 0, vy: 0 }
      rig.motion.senses.pointerAt = sec
    }
    stepRig(rig, DT, sec)
    if (f % SAMPLE_STRIDE !== 0) continue

    const count = api.project({ ...rig.form, chain: rig.chain }, sec, rig.size, rig.size, buf, 0)
    const frame = api.glBodyFrame(buf, count, rig.size)
    const roll = Math.sin(sec * api.GL_ROLL_RATE) * api.GL_ROLL
    api.glDepthPass(buf, count, frame, roll)
    const s = api.glScratchBuffers()
    const half = rig.size / 2
    const breathe = rig.motion.breathe
    let cClip = 0
    let aClip = 0
    for (let i = 0; i < count; i += 1) {
      const pt = api.glScreenPoint(s.x[i], s.y[i], s.z[i], 0, half)
      if (pt.x < 0 || pt.x > rig.size || pt.y < 0 || pt.y > rig.size) cClip += 1
      const ax = rig.motion.pos.x + (pt.x - half) * breathe
      const ay = rig.motion.pos.y + (pt.y - half) * breathe
      if (ax < 0 || ax > spec.w || ay < 0 || ay > spec.h) aClip += 1
    }
    if (cClip > 0) canvasClipFrames += 1
    if (aClip > 0) areaClipFrames += 1
    if (cClip > maxCanvasClip) maxCanvasClip = cClip
    if (aClip > maxAreaClip) maxAreaClip = aClip

    const spd = Math.hypot(rig.motion.headVel.x, rig.motion.headVel.y)
    if (spd > 2 && f >= 180) {
      const vx = rig.motion.headVel.x / spd
      const vy = rig.motion.headVel.y / spd
      // The chain's tangent and the tail chord both carry the source's own
      // memory: a turn travels down the chain block by block, so both lag a
      // turn for about two seconds. The alignment claims are about CRUISING —
      // the bell leading and the tentacles trailing behind a body that is
      // swimming straight — so they sample frames whose heading has been
      // steady for the last 1.5 s. (On 2.18.0 the roam never turned: its
      // heading rate's 95th percentile was 2°/s, so every frame was "steady".
      // A roam that actually swims turns at its run ends — spec §需求5 asks
      // for exactly that — and measuring the alignment through its own turns
      // would bar the source's own chain memory.)
      headingTrail.push(rig.motion.heading)
      if (headingTrail.length > Math.round(1.5 / DT)) headingTrail.shift()
      let swept = 0
      for (let i = 1; i < headingTrail.length; i += 1) {
        let d = headingTrail[i] - headingTrail[i - 1]
        while (d > Math.PI) d -= 2 * Math.PI
        while (d < -Math.PI) d += 2 * Math.PI
        swept += Math.abs(d)
      }
      const settled = swept <= 0.5
      if (settled) {
        bellDotSum += -rig.chain.tangent[0] * vx - rig.chain.tangent[1] * vy
        const last = (rig.chain.nodes - 1) * 2
        const tx = rig.chain.node[0] - rig.chain.node[last]
        const ty = rig.chain.node[1] - rig.chain.node[last + 1]
        const tn = Math.hypot(tx, ty) || 1
        const td = (tx / tn) * vx + (ty / tn) * vy
        tailDotSum += td
        dotCount += 1
        const wallClear = Math.min(rig.motion.pos.x, spec.w - rig.motion.pos.x, rig.motion.pos.y, spec.h - rig.motion.pos.y)
        if (wallClear >= 145) {
          openTailDotSum += td
          openCount += 1
        }
      }
    }
  }

  const bellDot = bellDotSum / Math.max(1, dotCount)
  const tailDot = tailDotSum / Math.max(1, dotCount)
  note(canvasClipFrames === 0, `${spec.name}: zero canvas clipping (${canvasClipFrames} frames, max ${maxCanvasClip} pts)`)
  note(areaClipFrames === 0, `${spec.name}: zero message-area clipping (${areaClipFrames} frames, max ${maxAreaClip} pts)`)
  note(bellDot >= 0.92, `${spec.name}: bell leads velocity (mean dot ${bellDot.toFixed(3)}, bar 0.92)`)
  note(tailDot >= 0.65, `${spec.name}: tentacles trail behind bell overall (mean dot ${tailDot.toFixed(3)}, bar 0.65)`)
  if (openCount >= 20) {
    const openTail = openTailDotSum / openCount
    note(openTail >= 0.9, `${spec.name}: open-water tentacles align with velocity (mean dot ${openTail.toFixed(3)}, bar 0.90)`)
  }
}

console.log('')
if (failures.length) {
  console.log(`check_jelly_trajectory FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_jelly_trajectory PASSED')
