// The chain gate: the curtain's motion is the source script's node chain, and
// this is where the chain's mechanics are pinned.
//
// The source (`jellyfish2025`, @slandarer's MATLAB port) hangs 22 blocks of
// samples off 22 nodes. The head node chases the target
// (`baseM(1) += (Pos − baseM(1))/30`), each node's tangent is a low-pass of
// the one above it (`(T + [Dir; T(1:end−1)])/2`), and the nodes are walked out
// along those tangents at block lengths measured once from the body. Every
// block is a *rigid* rotation about its own anchor onto its node.
//
// What this gate claims:
//   A. the chain is the source's shape: 22 blocks over the curtain's 7601
//      samples, the first block 3600 samples as the source's `mi` has it;
//   B. the block lengths are constants: over 900 steps, the distance between
//      neighbouring nodes is still the length the chain was built with;
//   C. every block stays rigid: the pose rotates it, it never shears or tears
//      it (pairwise distances inside a block are preserved);
//   D. the head chases a target it is given, and the body follows it;
//   E. nothing snaps: at 60 fps, with a pointer crossing the canvas at a
//      plausible speed, no sample moves further in one frame than the
//      source's own model allows;
//   F. with nothing to chase the chain holds the pose it had — a lonely
//      creature does not twitch;
//   G. the whole body fits the sprite box with the head at its centre — which
//      is exactly what the 320 px canvas is for. The head may be anywhere in
//      the disc the stage allows, so the sweep covers the whole disc.
//
// Usage: node _tools/check_chain.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod = null
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: () => null, useEffect() {}, useRef: () => ({ current: null }), useState: v => [v, () => {}] })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, String, console, parseInt,
  Map, Set, Float32Array, Float64Array, JSON, Array, Object, Error, isNaN, parseFloat, Date,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

const SIZE = api.CANVAS_SIZE
const HALF = SIZE / 2
const DT = 1 / 60
/** How fast the pointer is assumed to cross the canvas, in px/s. */
const POINTER_SPEED = 600
/** The source's own lattice: 22 blocks, the first one 3600 samples. */
const BLOCKS = 22
const FIRST_BLOCK = 3600

const failures = []
const note = (label, ok, detail) => {
  if (!ok) failures.push(`${label}: ${detail}`)
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}

console.log(`check_chain — the curtain's chain, ${SIZE} px box\n`)

const form = { ...api.FORMS[0], body: 'jelly', energy: 0, points: api.FORMS[0].points }
const bufferLength = api.bufferLength(form)

// ── A. the chain is the source's ───────────────────────────────────────────
const edges = api.CURTAIN_BLOCKS
const nodes = edges.length - 1
const sizes = Array.from({ length: nodes }, (_, b) => edges[b + 1] - edges[b])
note('the chain has 22 blocks', nodes === BLOCKS, `${nodes} blocks`)
note('the blocks cover the whole curtain', edges[nodes] === api.CURTAIN.count, `${edges[nodes]} of ${api.CURTAIN.count} samples`)
note('the first block is the source’s 3600', sizes[0] === FIRST_BLOCK, `${sizes[0]} samples`)
note('no block is empty', sizes.every(size => size > 0), `sizes ${sizes[0]}…${sizes[nodes - 1]}`)
note('the last block is the source’s single sample', sizes[nodes - 1] === 1, `${sizes[nodes - 1]} sample(s)`)

const chain = api.createChain(form, SIZE, SIZE)
const lengths = Array.from(chain.length)
const reach = api.chainReach(chain)
note(
  'the chain keeps the lengths it was built with',
  lengths.slice(0, -1).every(len => len > 0) && Math.abs(lengths[nodes - 1]) === 0,
  `reach ${reach.toFixed(2)} px, shortest block ${Math.min(...lengths.slice(0, -1)).toFixed(2)} px`,
)
// The chain has to fit the box with room to move, or the tail is painted
// outside the canvas: the box is 320 px and the chain is what it was sized
// for (the plan's step B).
note(
  'the chain fits inside the sprite box',
  reach < SIZE * 0.75,
  `reach ${reach.toFixed(2)} px of a ${SIZE} px box`,
)

// ── B/C. one run: the lengths hold, the blocks stay rigid ──────────────────
const nodeGapError = { worst: 0, at: '' }
const rigidError = { worst: 0, at: '' }
const posed = new Float32Array(bufferLength)
/** Sample indices of one block, for the rigidity probe (200 of them, spread). */
const probeBlock = Math.floor(nodes / 2)
const probeSamples = []
for (let i = edges[probeBlock]; i < edges[probeBlock + 1]; i += Math.max(1, Math.floor(sizes[probeBlock] / 200))) probeSamples.push(i)

const rigidDistance = (out, a, b) => Math.hypot(out[a * 3] - out[b * 3], out[a * 3 + 1] - out[b * 3 + 1])
const before = new Float32Array(bufferLength)
// the same body, framed and *not* posed: the reference the pose rotates
api.projectBody(form, 2.4, SIZE, SIZE, before, 0)
const reference = new Map()
for (let a = 0; a < probeSamples.length; a += 1) {
  for (let b = a + 1; b < probeSamples.length; b += 1) {
    reference.set(`${a}:${b}`, rigidDistance(before, probeSamples[a], probeSamples[b]))
  }
}

let steps = 0
for (let step = 0; step < 900; step += 1) {
  const t = step * DT
  // the pointer orbits the box, which exercises every tangent direction
  const target = {
    x: HALF + Math.cos(t * 1.1) * HALF * 0.8,
    y: HALF + Math.sin(t * 0.7) * HALF * 0.8,
  }
  api.stepChain(chain, DT, target)
  steps += 1
  // B: the nodes sit at the block lengths, always
  for (let b = 1; b < nodes; b += 1) {
    const gap = Math.hypot(chain.node[b * 2] - chain.node[(b - 1) * 2], chain.node[b * 2 + 1] - chain.node[(b - 1) * 2 + 1])
    const error = Math.abs(gap - chain.length[b - 1])
    if (error > nodeGapError.worst) {
      nodeGapError.worst = error
      nodeGapError.at = `step ${step}, block ${b} (${gap.toFixed(3)} vs ${chain.length[b - 1].toFixed(3)})`
    }
  }
  if (step % 90 !== 0) continue
  // C: the pose is a rigid rotation per block
  api.project({ ...form, chain }, 2.4, SIZE, SIZE, posed, 0)
  for (let a = 0; a < probeSamples.length; a += 1) {
    for (let b = a + 1; b < probeSamples.length; b += 1) {
      const now = rigidDistance(posed, probeSamples[a], probeSamples[b])
      const error = Math.abs(now - reference.get(`${a}:${b}`))
      if (error > rigidError.worst) {
        rigidError.worst = error
        rigidError.at = `step ${step}, samples ${probeSamples[a]}/${probeSamples[b]} (${now.toFixed(3)} vs ${reference.get(`${a}:${b}`).toFixed(3)})`
      }
    }
  }
}
note('the nodes sit at the block lengths', nodeGapError.worst < 1e-6, `worst gap error ${nodeGapError.worst.toExponential(2)} px at ${nodeGapError.at}`)
note('every block stays rigid (no shear, no tear)', rigidError.worst < 1e-3, `worst pairwise error ${rigidError.worst.toExponential(2)} px at ${rigidError.at}`)

// ── D. the head chases, the body follows ───────────────────────────────────
const chase = api.createChain(form, SIZE, SIZE)
const target = { x: SIZE - 20, y: 20 }
const startError = Math.hypot(chase.node[0] - target.x, chase.node[1] - target.y)
const errors = {}
let leanAt4s = 0
for (let step = 1; step <= 720; step += 1) {
  api.stepChain(chase, DT, target)
  const seconds = step * DT
  if (step === Math.round(api.CURTAIN_TAU / DT)) errors.tau = Math.hypot(chase.node[0] - target.x, chase.node[1] - target.y)
  if (step === 60) errors.one = Math.hypot(chase.node[0] - target.x, chase.node[1] - target.y)
  if (step === 240) {
    errors.four = Math.hypot(chase.node[0] - target.x, chase.node[1] - target.y)
    // while the head is still travelling, the body is dragged behind it
    const tx = chase.node[(nodes - 1) * 2]
    const ty = chase.node[(nodes - 1) * 2 + 1]
    leanAt4s = (chase.node[0] - target.x) * (tx - chase.node[0]) + (chase.node[1] - target.y) * (ty - chase.node[1])
  }
  void seconds
}
const headError = Math.hypot(chase.node[0] - target.x, chase.node[1] - target.y)
// the source's `/30` per frame at 16 fps is a first-order lag of 1.875 s: one
// time constant in, the head has covered 1 − 1/e = 63.2 % of the distance it
// started with. That is the constant the port converted, so this is where the
// conversion is pinned.
const covered = 1 - errors.tau / startError
note('the head reaches its target', headError < 1, `${headError.toFixed(2)} px after 12 s (bar 1)`)
note(
  'the head lags by the source’s 1.875 s time constant',
  Math.abs(covered - (1 - Math.exp(-1))) < 0.01,
  `one τ in, it covered ${(covered * 100).toFixed(1)} % of ${startError.toFixed(1)} px (1 − 1/e = 63.2 %); residual 1 s ${errors.one.toFixed(1)} px, 4 s ${errors.four.toFixed(1)} px`,
)
// the tail node is the last one; the body has to have swung towards the
// target, not stayed where it started
const tail = { x: chase.node[(nodes - 1) * 2], y: chase.node[(nodes - 1) * 2 + 1] }
const tailToHead = Math.hypot(tail.x - chase.node[0], tail.y - chase.node[1])
// The bell leads toward the target, so the tentacles trail BEHIND the head
// along -(target - head): `(head - target) · (tail - head) > 0`.
const tailBehind = (chase.node[0] - target.x) * (tail.x - chase.node[0]) + (chase.node[1] - target.y) * (tail.y - chase.node[1])
note('the body trails off the head', Math.abs(tailToHead - reach) < 1, `head→tail ${tailToHead.toFixed(2)} px, reach ${reach.toFixed(2)} px`)
note(
  'the tentacles trail behind the leading bell',
  leanAt4s / (errors.four * reach) >= 0.9 && tailBehind >= 0,
  `cos ${(leanAt4s / (errors.four * reach)).toFixed(3)} at 4 s (bar 0.9): bell leads toward target and tentacles trail behind along -dir`,
)

// ── E. nothing snaps ──────────────────────────────────────────────────────
const sweep = api.createChain(form, SIZE, SIZE)
// start from the settled pose, so the first frames are swimming and not the
// initial jump from the body's own anchor to the head's start
for (let step = 0; step < 720; step += 1) api.stepChain(sweep, DT, { x: HALF, y: HALF })
const sweepBuffer = new Float32Array(bufferLength)
let worstStep = 0
let worstStepAt = ''
let previous = null
const SWEEP_STEPS = 240
for (let step = 0; step < SWEEP_STEPS; step += 1) {
  const t = step * DT
  // a pointer crossing the canvas corner to corner at POINTER_SPEED
  const span = SIZE * 1.6
  const target = {
    x: 8 + ((t * POINTER_SPEED) % span),
    y: 8 + ((t * POINTER_SPEED * 0.6) % span),
  }
  api.stepChain(sweep, DT, target)
  const count = api.project({ ...form, chain: sweep }, 2.4, SIZE, SIZE, sweepBuffer, 0)
  if (previous) {
    for (let i = 0; i < count; i += 1) {
      const moved = Math.hypot(sweepBuffer[i * 3] - previous[i * 3], sweepBuffer[i * 3 + 1] - previous[i * 3 + 1])
      if (moved > worstStep) {
        worstStep = moved
        worstStepAt = `step ${step}, sample ${i}`
      }
    }
  }
  previous = Float32Array.from(sweepBuffer.subarray(0, count * 3))
}
// The model's own bound: a frame moves the head by at most
// POINTER_SPEED·DT, and every sample is carried rigidly by its block, so the
// worst a sample can move is the head's step plus the rotation's arc across
// the block. The bar is the head's step with room for the arc.
const headStep = POINTER_SPEED * DT
note(
  'no sample snaps in one frame',
  worstStep < headStep * 4,
  `worst ${worstStep.toFixed(2)} px/frame at ${worstStepAt} (bar ${(headStep * 4).toFixed(1)} = 4 × the head's ${headStep.toFixed(1)} px step)`,
)

// ── F. with nothing to chase, the chain holds ─────────────────────────────
const idle = api.createChain(form, SIZE, SIZE)
for (let step = 0; step < 720; step += 1) api.stepChain(idle, DT, { x: HALF, y: HALF })
const heldNode = Float64Array.from(idle.node)
const heldTheta = Float64Array.from(idle.theta)
let holdDrift = 0
for (let step = 0; step < 600; step += 1) {
  api.stepChain(idle, DT, { x: idle.node[0], y: idle.node[1] })
  for (let k = 0; k < idle.node.length; k += 1) holdDrift = Math.max(holdDrift, Math.abs(idle.node[k] - heldNode[k]))
  for (let b = 0; b < idle.theta.length; b += 1) holdDrift = Math.max(holdDrift, Math.abs(idle.theta[b] - heldTheta[b]))
}
note('a chain with nothing to chase holds still', holdDrift < 1e-9, `worst drift ${holdDrift.toExponential(2)} px over 10 s`)

// ── G. the painted body fits its box at every REACHABLE head position ────
// The stage limits the chain head to a radius that keeps head + full reach
// inside the sprite, so the centre and the four extremes are the whole space.
// It is not: the head can be anywhere in that disc, and the chain can be
// pointing in any direction while it is there. So the sweep covers the whole
// disc — a ring at the limit, a ring halfway in, and the centre — and the
// body has to fit the box from every one of them.
const maxOffset = Math.max(0, HALF - reach)
const RING = 24
const headTargets = [{ x: HALF, y: HALF }]
for (let k = 0; k < RING; k += 1) {
  const angle = (k / RING) * Math.PI * 2
  headTargets.push({
    x: HALF + Math.cos(angle) * maxOffset,
    y: HALF + Math.sin(angle) * maxOffset,
  })
  headTargets.push({
    x: HALF + Math.cos(angle) * (maxOffset / 2),
    y: HALF + Math.sin(angle) * (maxOffset / 2),
  })
}
let off = 0
let worstOff = 0
let fitCount = 0
let boxW = 0
let boxH = 0
for (const target of headTargets) {
  const centred = api.createChain(form, SIZE, SIZE)
  for (let step = 0; step < 720; step += 1) api.stepChain(centred, DT, target)
  const framed = new Float32Array(bufferLength)
  fitCount = api.project({ ...form, chain: centred }, 2.4, SIZE, SIZE, framed, 0)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < fitCount; i += 1) {
    const x = framed[i * 3]
    const y = framed[i * 3 + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) {
      off += 1
      worstOff = Math.max(worstOff, -x, -y, x - SIZE, y - SIZE)
    }
  }
  boxW = Math.max(boxW, x1 - x0)
  boxH = Math.max(boxH, y1 - y0)
}
note(
  'the body fits the box at every reachable head position',
  off === 0,
  `${off} of ${fitCount}×${headTargets.length} samples outside (worst ${worstOff.toFixed(1)} px), bbox ${boxW.toFixed(0)}×${boxH.toFixed(0)} px in a ${SIZE} px box`,
)

// ── H. the chain is deterministic ─────────────────────────────────────────
const runOnce = () => {
  const c = api.createChain(form, SIZE, SIZE)
  for (let step = 0; step < 180; step += 1) {
    api.stepChain(c, DT, { x: 40 + ((step * 7) % 240), y: 40 + ((step * 11) % 240) })
  }
  return { node: Array.from(c.node), theta: Array.from(c.theta) }
}
const a = runOnce()
const b = runOnce()
note('the chain is deterministic', JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b) ? 'two runs, identical numbers' : 'two runs disagree')

console.log('')
if (failures.length) {
  console.error(`check_chain FAILED (${failures.length})`)
  for (const line of failures) console.error(`  · ${line}`)
  process.exit(1)
}
console.log('check_chain PASSED')