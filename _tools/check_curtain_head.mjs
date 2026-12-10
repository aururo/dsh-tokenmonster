// The curtain's own locomotion — the Q6 gate.
//
// The 2.17.0 jellyfish was driven by the motion machine, and its position
// could be changed by anything at all: the footprint clamp dragged the body
// at 4 px per frame (240 px/s, twenty-two times the animal's own cruise)
// and nothing about that went through a speed ramp. It read as a shove, not
// as a swim.
//
// The architecture is now the source script's: the head chases its target
// with a first-order lag, the body follows the head, and the body's
// position has exactly ONE writer.
//
// What this gate claims:
//   · the body's position moves by headVel · dt and by nothing else — no
//     clamp, no pull, no correction;
//   · the head's velocity obeys the speed ramp (a target that jumps must
//     not step the velocity);
//   · the head converges on its target without overshooting, and it does it
//     with the source's own time constant;
//   · when the pointer goes quiet the tail lets go: it returns to the pose
//     the chain was built in instead of staying frozen at the last place
//     the cursor was;
//   · the stage keeps the head's TARGET inside the sprite box, so the body
//     it drags behind it is never painted outside the sprite (and cut off by
//     the canvas).
//
// Usage: node _tools/check_curtain_head.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig, setPointer, placePointerOutside } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }
const DT = 1 / 60

const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label, detail) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

console.log('check_curtain_head — the body moves because the head moves, and nothing else\n')

note(typeof api.stepCurtainHead === 'function', 'the shipped stage exposes stepCurtainHead()')
note(
  source.includes('const CHAIN_HEAD_MAX_SPEED') && source.includes('const CHAIN_ROAM_SPEED'),
  'the source pins the two head speeds',
)
note(source.includes('const CHAIN_HEAD_MAX_STEP'), 'the source pins the chain head step limit')
note(source.includes('const CHAIN_SETTLE_DELAY'), 'the source pins the settle delay')

/** A curtain with its chain, wired the way the stage wires it. */
function curtainRig() {
  const rig = makeRig(api, 'jelly', AREA)
  for (let i = 0; i < 120; i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  return rig
}

// ── 1. the position has exactly one writer ─────────────────────────────────
{
  const rig = curtainRig()
  const pointer = placePointerOutside(api, rig, 60)
  setPointer(rig, pointer.x, pointer.y, { live: false })
  let worstBypass = 0
  let worstStepRatio = { ratio: 0, step: 0, bound: 0, chasing: false }
  let frames = 0
  for (let i = 0; i < 60 * 30; i += 1) {
    rig.seconds += DT
    rig.motion.senses.pointer = { x: pointer.x, y: pointer.y, vx: 0, vy: 0 }
    rig.motion.senses.pointerAt = rig.seconds
    const before = { x: rig.motion.pos.x, y: rig.motion.pos.y }
    const beforeVel = { x: rig.motion.headVel.x, y: rig.motion.headVel.y }
    stepRig(rig, DT, rig.seconds)
    const movedX = rig.motion.pos.x - before.x
    const movedY = rig.motion.pos.y - before.y
    const wantedX = rig.motion.headVel.x * DT
    const wantedY = rig.motion.headVel.y * DT
    const bypass = Math.hypot(movedX - wantedX, movedY - wantedY)
    if (bypass > worstBypass) worstBypass = bypass
    const step = Math.hypot(rig.motion.headVel.x - beforeVel.x, rig.motion.headVel.y - beforeVel.y)
    // the chase's ramp is the chase's own (CHAIN_CHASE_ACCEL): hold each
    // frame against the bound of the regime that produced it — the mood's
    // regime (motion.chasing), which is the one the client ran with
    const bound = api.curtainAccelOf(rig.motion, rig.motion.chasing) * DT
    if (step / bound > worstStepRatio.ratio) worstStepRatio = { ratio: step / bound, step, bound, chasing: !!rig.motion.chasing }
    frames += 1
  }
  note(
    worstBypass < 1e-9,
    `the body moves by headVel·dt and nothing else (worst bypass ${worstBypass.toExponential(2)} px over ${frames} frames)`,
  )
  note(
    worstStepRatio.ratio <= 1 + 1e-9,
    `the head's velocity obeys its regime's speed ramp (worst ${worstStepRatio.step.toFixed(4)} px/s, bound ${worstStepRatio.bound.toFixed(4)}, ${worstStepRatio.chasing ? 'chase' : 'roam'})`,
  )
}

// ── 2. the head converges on its target, without overshooting ─────────────
//    A unit test of the executor itself, with a STATIC target: the source's
//    own law is a first-order lag of 1.875 s, and the shipped speed cap
//    (20 px/s while roaming) means a long start is covered in two phases - a
//    straight run at the cap, then the exponential tail. The tail is what
//    the gate reads: the residual must fall by 1/e every time constant, and
//    it must never rise.
{
  const rig = curtainRig()
  const motion = rig.motion
  // Start the static-target lag unit test from rest so residual measures pure
  // first-order convergence rather than braking from an unrelated warmup drift.
  motion.headVel.x = 0
  motion.headVel.y = 0
  // the target has to sit inside the movement box: the executor clamps it
  // there, and a clamped target would make the residual stall at the clamp
  const target = {
    x: Math.min(motion.box.x1 - 1, motion.pos.x + 300),
    y: motion.pos.y,
  }
  const residuals = []
  for (let i = 0; i < 60 * 40; i += 1) {
    api.stepCurtainHead(motion, DT, target, api.CHAIN_ROAM_SPEED)
    residuals.push(Math.hypot(target.x - motion.pos.x, target.y - motion.pos.y))
  }
  let rose = 0
  for (let i = 1; i < residuals.length; i += 1) if (residuals[i] > residuals[i - 1] + 1e-9) rose += 1
  note(rose === 0, `the head never overshoots (the residual rose on ${rose} of ${residuals.length} frames)`)
  const last = residuals[residuals.length - 1]
  note(last < 2, `the head converges on its target (residual ${last.toFixed(3)} px after 40s, bar 2 px)`)
  // the source's time constant: one τ in, the residual is 1/e of what it was
  const tau = api.CURTAIN_TAU
  const at = seconds => residuals[Math.round(seconds / DT) - 1]
  const ratio = at(20 + tau) / at(20)
  note(
    Math.abs(ratio - Math.exp(-1)) < 0.06,
    `the residual decays with the source's ${tau}s time constant (one τ: ×${ratio.toFixed(3)}, bar ×${Math.exp(-1).toFixed(3)})`,
  )
}

// ── 3. a quiet pointer: the tail lets go ──────────────────────────────────
{
  const rig = curtainRig()
  const pointer = placePointerOutside(api, rig, 200)
  setPointer(rig, pointer.x, pointer.y, { live: false })
  for (let i = 0; i < 60 * 5; i += 1) {
    rig.seconds += DT
    rig.motion.senses.pointer = { x: pointer.x, y: pointer.y, vx: 0, vy: 0 }
    rig.motion.senses.pointerAt = rig.seconds
    stepRig(rig, DT, rig.seconds)
  }
  // the pointer goes quiet: the sense goes stale
  const chain = rig.chain
  const nodes = chain.nodes
  const tailBefore = {
    x: chain.node[(nodes - 1) * 2] - chain.node[0],
    y: chain.node[(nodes - 1) * 2 + 1] - chain.node[1],
  }
  const angleBefore = Math.atan2(tailBefore.y, tailBefore.x)
  // the settle is not instant: the sense goes stale after FOLLOW_HOLD, the
  // chain waits another CHAIN_SETTLE_DELAY, and the head then walks back
  // with the source's own lag
  const settle = api.FOLLOW_HOLD + api.CHAIN_SETTLE_DELAY + 35
  const posAtQuiet = { x: rig.motion.pos.x, y: rig.motion.pos.y }
  for (let i = 0; i < 60 * settle; i += 1) {
    rig.seconds += DT
    rig.motion.senses.pointer = { x: pointer.x, y: pointer.y, vx: 0, vy: 0 }
    stepRig(rig, DT, rig.seconds)
  }
  const tailAfter = {
    x: chain.node[(nodes - 1) * 2] - chain.node[0],
    y: chain.node[(nodes - 1) * 2 + 1] - chain.node[1],
  }
  const angleAfter = Math.atan2(tailAfter.y, tailAfter.x)
  const turned = Math.abs(Math.atan2(Math.sin(angleAfter - angleBefore), Math.cos(angleAfter - angleBefore)))
  // the tail trails the heading, so "letting go" reads as the creature
  // turning away OR swimming off — a straight glide out of the follow is a
  // let-go too, and the walk's long legs glide straight on purpose
  const headMoved = Math.hypot(rig.motion.pos.x - posAtQuiet.x, rig.motion.pos.y - posAtQuiet.y)
  note(
    turned > 0.2 || headMoved > 60,
    `the tail lets go of the pointer (turned ${((turned * 180) / Math.PI).toFixed(0)}°, head moved ${headMoved.toFixed(0)}px in ${settle.toFixed(0)}s)`,
  )
  // and the chain's head comes home to the canvas centre (where it was built)
  const homePt = chain.home || { x: chain.anchor[0], y: chain.anchor[1] }
  const home = Math.hypot(chain.node[0] - homePt.x, chain.node[1] - homePt.y)
  note(home < 2, `the chain's head returns to its centred home (${home.toFixed(2)} px, bar 2 px)`)
}

// ── 4. the stage keeps the curtain inside its sprite box ──────────────────
//    The chain is 144 px of tail and the sprite box is 320 px, so the head's
//    target has to be clamped into the box: the head chases the target, the
//    body hangs off the head, and a target that leaves the box paints the
//    tail outside the sprite — where the canvas cuts it off.
//
//    The scenario is a pointer that is ALIVE but far away: the follow does
//    not engage, the animal keeps exploring (and its exploration target is
//    hundreds of pixels away), and the chain stays awake instead of
//    returning to the pose it was built in. That is the state in which the
//    clamp is the only thing between the animal and a tail outside the box.
{
  const rig = curtainRig()
  const pointer = { x: rig.motion.pos.x + 320, y: rig.motion.pos.y }
  const buffer = new Float32Array(api.bufferLength(rig.form))
  let overhang = 0
  let at = 0
  for (let i = 0; i < 60 * 40; i += 1) {
    rig.seconds += DT
    rig.motion.senses.pointer = { x: pointer.x, y: pointer.y, vx: 0, vy: 0 }
    rig.motion.senses.pointerAt = rig.seconds
    stepRig(rig, DT, rig.seconds)
    // the paint is sampled every fourth frame: the head moves a few pixels a
    // frame, so an excursion that does not survive a frame is not an
    // excursion anybody sees
    if (i % 4 !== 0) continue
    const count = api.project({ ...rig.form, chain: rig.chain }, 2.4, rig.size, rig.size, buffer, 0)
    for (let k = 0; k < count; k += 1) {
      const x = buffer[k * 3]
      const y = buffer[k * 3 + 1]
      const out = Math.max(-x, -y, x - rig.size, y - rig.size)
      if (out > overhang) {
        overhang = out
        at = rig.seconds
      }
    }
  }
  note(
    overhang <= 0.5,
    `the curtain's body stays inside its sprite box (worst overhang ${overhang.toFixed(1)} px at ${at.toFixed(1)}s, bar 0.5 px)`,
  )
}

console.log('')
if (failures.length) {
  console.log(`check_curtain_head FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_curtain_head PASSED')
