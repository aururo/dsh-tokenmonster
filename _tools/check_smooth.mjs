// Smoothness acceptance: the swim's VELOCITY must be continuous.
//
// The position has been continuous since v2.12.0 — the hard clamp that
// teleported the head is gone. What the eye still catches is the velocity's
// own steps, and there were four of them:
//
//   1. the mood multiplier (0.35× … 2.2× of the cruise) landed in one frame
//   2. the heading's rate was `error / tau` — a pure lag — so a mood that
//      moved the TARGET spun the body up to the 220 °/s ceiling within one
//      frame and back down when the mood ended (441 °/s per frame)
//   3. the body's own rotation was 6× slower at a bound, as a switch
//   4. the scroll current was ±12 px/s, on and off in one frame
//
// The thresholds below are the DESIGN constants — the ramps the shipped
// code is built with — not fitted readings. The gate also asserts that the
// shipped code still uses these exact numbers, so the gate cannot drift
// away from the code and the code cannot drift away from the gate.
//
// 2.17.1 rewired the gate onto the SHIPPED frame sequence.
//
// It used to call `pickMood + stepMotion` and nothing else, so the chain,
// the footprint and the curtain's own displacement source were not in the
// measurement at all: the gate measured a program that does not ship. It
// also drove the real `Math.random`, so the exploration commits were a dice
// roll and the readings moved around the bounds from run to run.
//
// Now the gate goes through `stepFrame()` — the same function the stage's
// rAF loop calls — with the species' own body, its own head anchor and, for
// the curtain, its own chain. The swim's own step is read from
// `swimVector()`, which is the displacement each species' executor actually
// commands: the curtain is driven by the chain head, everything else by the
// heading and the speed.
//
// The new assertion is the curtain's: its corrected frames must be ZERO.
// Under the "chain head drives the whole body" architecture there is
// nothing that can change `motion.pos` outside the speed ramp, so a
// correction frame would mean some bypass came back.
//
// Usage: node _tools/check_smooth.mjs [path/to/client.js]
import assert from 'node:assert'
import path from 'node:path'
import { loadClient, makeRig, stepRig } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const DT = 1 / 60

/**
 * The design constants. They must equal the shipped ones — see below.
 */
const SPEED_ACCEL = 40 // px/s²
const TURN_ACCEL = 12 // rad/s²
const SCROLL_TAU = 0.25 // s
const PULL_RATE = 1.2 // px per frame, per coordinate
/**
 * The same rate as a vector: the pull-in corrects one coordinate at a
 * time, but the head can be corrected on both axes in the same frame.
 */
const PULL_VEC = PULL_RATE * Math.SQRT2
const MAX_TURN_RATE = 3.85 // rad/s

/** Float noise. The measured steps are exact by construction. */
const EPS = 1e-6

/** The fastest a body can cruise: 20 px/s × the fastest mood × the fastest species. */
const MAX_SPEED = 20 * 2.2 * 0.9

/**
 * The bound on the velocity's own step, px/s per frame.
 *
 * Three ramps can move the velocity at once:
 *
 *   · the speed ramp — SPEED_ACCEL · dt
 *   · the heading's rotation — the velocity turns with the body, so the
 *     direction can move by MAX_TURN_RATE · dt in one frame, and a
 *     velocity of v px/s changes by v · MAX_TURN_RATE · dt
 *   · the scroll current — it swings ±12 px/s, so the current's own rate
 *     is 24 / SCROLL_TAU px/s²
 */
const DV_BOUND = SPEED_ACCEL * DT + MAX_SPEED * MAX_TURN_RATE * DT + (24 / SCROLL_TAU) * DT

/**
 * A frame whose position was corrected by the pull-in or by the position
 * clamp is not the swim's own step: the pull-in drags the head back onto
 * the body's bound (a documented one-frame correction) and the clamp stops
 * a step that would have left the movement box. Both are counted, and
 * both are bounded together — in the dimension the shipped rate is stated
 * in (see the correction bound below).
 */
const CORRECTION_PX = 0.02

const AREAS = [
  { name: '783×300', w: 783, h: 300 },
  { name: '1240×810', w: 1240, h: 810 },
]
const SPECIES_IDS = ['jelly', 'squid', 'manta', 'fish', 'moonjelly', 'octopus', 'bag', 'angel', 'skirt', 'kelp']
const SCENARIOS = [
  { name: 'quiet', pointer: false },
  { name: 'pointer', pointer: true },
  { name: 'typing', pointer: false, typing: true },
  { name: 'feeding', pointer: false, feedEvery: 60 },
  { name: 'scrolling', pointer: false, scroll: true },
]
const SECONDS = 120

const wrap = value => ((value + Math.PI * 3) % (Math.PI * 2)) - Math.PI

function pointerAt(t, area) {
  const slowX = area.w * 0.5 + 180 * Math.sin(0.21 * t)
  const slowY = area.h * 0.5 + 70 * Math.sin(0.37 * t + 1.1)
  const flick = t % 8
  const flickStrength = flick < 0.25 ? (0.25 - flick) * 900 : 0
  return { x: slowX + flickStrength * 6, y: slowY - flickStrength * 2.2 }
}

function run(api, species, scenario, area) {
  const AREA = { x: 0, y: 0, w: area.w, h: area.h, measured: true }
  const rig = makeRig(api, species.id, AREA, { seed: 0 })

  const out = {
    worstTurnRatio: { ratio: 0, dTurn: 0, turnAccel: 0, following: false },
    worstSpeed: 0,
    worstScroll: 0,
    worstDv: 0,
    worstDvFree: 0,
    worstSpeedRatio: { ratio: 0, dSpeed: 0, sBound: 0, following: false },
    worstChainVelRatio: { ratio: 0, dvHead: 0, headBound: 0, following: false },
    worstDvFreeRatio: { ratio: 0, dv: 0, bound: 0, following: false },
    worstCorrection: 0,
    worstCorrectionAxis: 0,
    corrections: 0,
    frames: 0,
  }

  let lastX = rig.motion.pos.x
  let lastY = rig.motion.pos.y
  let lastVX = 0
  let lastVY = 0
  let lastHeading = rig.motion.heading
  let lastTurnRate = 0
  let lastSpeed = null
  let lastScroll = 0
  let lastCorrected = false

  for (let i = 0; i < SECONDS * 60; i += 1) {
    const seconds = i * DT
    if (scenario.pointer) {
      const now = pointerAt(seconds, AREA)
      const prev = pointerAt(Math.max(0, seconds - DT), AREA)
      rig.motion.senses.pointer = { x: now.x, y: now.y, vx: (now.x - prev.x) / DT, vy: (now.y - prev.y) / DT }
      rig.motion.senses.pointerAt = seconds
    }
    if (scenario.typing && seconds % 1 < DT) rig.motion.senses.typedUntil = seconds + 2
    // a transcript drag: the current is ±12 px/s, switched on and off —
    // the scroll ramp's bound only means something if the current is
    // actually driven
    if (scenario.scroll) {
      const phase = seconds % 2
      rig.motion.senses.scrollAt = seconds
      rig.motion.senses.scrollVy = phase < 0.3 ? 12 : phase < 0.6 ? -12 : 0
    }
    const feedAt = scenario.feedEvery && seconds > 0 && seconds % scenario.feedEvery < DT ? seconds * 1000 : 0
    const isChain = rig.motion.locomotion === 'chain'
    const beforeVel = { x: rig.motion.headVel.x, y: rig.motion.headVel.y }
    const beforePos = { x: rig.motion.pos.x, y: rig.motion.pos.y }
    const beforeSpeed = rig.motion.speed || 0
    stepRig(rig, DT, seconds)
    // the frame's own accel: the client reads the regime from the mood the
    // frame ran with (motion.chasing — see chasingOf) and the wall factor
    // from the pre-move position — both are reconstructable here
    const preAccel = isChain ? api.curtainAccelOf({ box: rig.motion.box, band: rig.motion.band, pos: beforePos }, rig.motion.chasing) : null
    const preSpeed = beforeSpeed

    // the heading's rate, and how much that rate moved in one frame — held
    // against the regime's own ramp: the chase spins its rate twice as fast
    // (TURN_ACCEL × 3 for the chase, see the heading block in stepCurtainHead). The regime
    // is the one the frame ran with — the one pickMood resolved this frame.
    const turnRate = (wrap(rig.motion.heading - lastHeading) / DT) * (180 / Math.PI)
    const dTurn = Math.abs(turnRate - lastTurnRate)
    const turnAccel = (rig.motion.chasing ? 36 : 12) * DT * (180 / Math.PI)
    if (dTurn / turnAccel > out.worstTurnRatio.ratio) {
      out.worstTurnRatio = { ratio: dTurn / turnAccel, dTurn, turnAccel, chasing: rig.motion.chasing }
    }

    const vx = (rig.motion.pos.x - lastX) / DT
    const vy = (rig.motion.pos.y - lastY) / DT
    const dv = Math.hypot(vx - lastVX, vy - lastVY)
    if (dv > out.worstDv) out.worstDv = dv

    // the swim's own step, read from the executor that actually commands
    // it: the curtain is the chain head, the rest are heading + speed
    const swim = api.swimVector(rig.motion, DT)
    // The scroll current belongs to the motion machine: the curtain is driven
    // by its chain head and does not drift with the current at all, so its
    // scroll term is not part of the displacement the gate has to explain.
    const scrollY = isChain ? 0 : (rig.motion.scrollV || 0) * DT
    const corrX = rig.motion.pos.x - lastX - swim.x
    const corrY = rig.motion.pos.y - lastY - swim.y - scrollY
    const corr = Math.hypot(corrX, corrY)
    // The shipped rate is PER COORDINATE — client.js's pullIn moves one
    // coordinate at a time — so the correction is bounded per axis. The
    // two axes are corrected in the same frame often enough (a head
    // pulled in on both sides at once), and then the VECTOR is the larger
    // number: 1.2 px on x and 0.49 px on y is 1.298 px of movement.
    const corrAxis = Math.max(Math.abs(corrX), Math.abs(corrY))
    const corrected = corr > CORRECTION_PX
    if (corrected) {
      out.corrections += 1
      if (corr > out.worstCorrection) out.worstCorrection = corr
      if (corrAxis > out.worstCorrectionAxis) out.worstCorrectionAxis = corrAxis
    }
    // A correction pollutes TWO velocity steps: the one where the
    // correction is applied and the one where the velocity falls back
    // without it. Both belong to the correction, not to the swim.
    if (!corrected && !lastCorrected && dv > out.worstDvFree) {
      out.worstDvFree = dv
    }
    lastCorrected = corrected

    // the velocity's own step, held against the frame's own bound: the
    // regime's accel (the wall-multiplied one for the chain — the client
    // reads it from the post-step state), the speed's own turning, and the
    // scroll for the machine bodies
    const accel = isChain
      ? preAccel
      : rig.motion.chasing
        ? api.FOLLOW_ACCEL
        : api.SPEED_ACCEL
    const dvBound = accel * DT + preSpeed * api.MAX_TURN_RATE * DT + (isChain ? 0 : (24 / SCROLL_TAU) * DT)
    if (!corrected && !lastCorrected && dv / dvBound > out.worstDvFreeRatio.ratio) {
      out.worstDvFreeRatio = { ratio: dv / dvBound, dv, bound: dvBound, chasing: rig.motion.chasing }
    }
    if (dv > out.worstDv) out.worstDv = dv

    // the CHAIN head's velocity VECTOR change: the accel limiter's own
    // guarantee (|dv| ≤ accel·dt). The wall multiplier is read a half-frame
    // apart (the client computes it from the pre-move position, the gate
    // from the post-move one), so the bound carries 15% slack — a removed
    // limiter overshoots it tenfold.
    const dvHead = Math.hypot(rig.motion.headVel.x - beforeVel.x, rig.motion.headVel.y - beforeVel.y)
    if (isChain) {
      const headBound = accel * DT * 1.15
      if (dvHead / headBound > out.worstChainVelRatio.ratio) {
        out.worstChainVelRatio = { ratio: dvHead / headBound, dvHead, headBound, chasing: rig.motion.chasing }
      }
    }

    if (lastSpeed != null) {
      const dSpeed = Math.abs(rig.motion.speed - lastSpeed)
      // the machine bodies' speed ramp is exact and has no wall multiplier
      const sBound = (rig.motion.chasing ? api.FOLLOW_ACCEL : api.SPEED_ACCEL) * DT
      if (!isChain && dSpeed / sBound > out.worstSpeedRatio.ratio) {
        out.worstSpeedRatio = { ratio: dSpeed / sBound, dSpeed, sBound, chasing: rig.motion.chasing }
      }
      if (dSpeed > out.worstSpeed) out.worstSpeed = dSpeed
    }
    lastSpeed = rig.motion.speed
    const dScroll = Math.abs((rig.motion.scrollV || 0) - lastScroll)
    if (dScroll > out.worstScroll) out.worstScroll = dScroll
    lastScroll = rig.motion.scrollV || 0

    out.frames += 1
    lastX = rig.motion.pos.x
    lastY = rig.motion.pos.y
    lastVX = vx
    lastVY = vy
    lastHeading = rig.motion.heading
    lastTurnRate = turnRate
  }
  return out
}

console.log(`check_smooth — the swim's velocity must be continuous · ${CLIENT ? path.basename(CLIENT) : 'client.js'}\n`)

const { api } = loadClient(CLIENT)

const results = []
for (const area of AREAS) {
  for (const id of SPECIES_IDS) {
    const species = api.SPECIES.find(item => item.id === id)
    assert.ok(species, `unknown species ${id}`)
    for (const scenario of SCENARIOS) {
      results.push({ area: area.name, id, scenario: scenario.name, ...run(api, species, scenario, area) })
    }
  }
}

const label = r => `${r.area} ${r.id}/${r.scenario}`
const worse = (a, b, key) => (a[key] >= b[key] ? a : b)
const worseBy = (a, b, key) => (a[key].ratio >= b[key].ratio ? a : b)

// the readings come first: a failure below has to be readable
const turnBound = (TURN_ACCEL * DT * 180) / Math.PI
const scrollBound = (24 / SCROLL_TAU) * DT
const worstTurnRatio = results.reduce((a, b) => worseBy(a, b, 'worstTurnRatio'))
const worstSpeedRatio = results.reduce((a, b) => worseBy(a, b, 'worstSpeedRatio'))
const worstChainVel = results.reduce((a, b) => worseBy(a, b, 'worstChainVelRatio'))
const worstScroll = results.reduce((a, b) => worse(a, b, 'worstScroll'))
const worstFreeRatio = results.reduce((a, b) => worseBy(a, b, 'worstDvFreeRatio'))
const worstCorrection = results.reduce((a, b) => worse(a, b, 'worstCorrection'))
const worstDv = results.reduce((a, b) => worse(a, b, 'worstDv'))
const worstAxis = results.reduce((a, b) => worse(a, b, 'worstCorrectionAxis'))
const frames = results.reduce((sum, r) => sum + r.frames, 0)
const corrections = results.reduce((sum, r) => sum + r.corrections, 0)

console.log(`worst heading-rate step   ${worstTurnRatio.worstTurnRatio.dTurn.toFixed(2)} °/s per frame (regime bound ${worstTurnRatio.worstTurnRatio.turnAccel.toFixed(2)}, ${worstTurnRatio.worstTurnRatio.chasing ? 'chase' : 'roam'}) · ${label(worstTurnRatio)}`)
console.log(
  `worst speed step          ${worstSpeedRatio.worstSpeedRatio.dSpeed.toFixed(3)} px/s per frame (regime bound ${worstSpeedRatio.worstSpeedRatio.sBound.toFixed(3)}, ${worstSpeedRatio.worstSpeedRatio.chasing ? 'chase' : 'roam'}) · ${label(worstSpeedRatio)}`,
)
console.log(`worst scroll step         ${worstScroll.worstScroll.toFixed(3)} px/s per frame (bound ${scrollBound.toFixed(3)}) · ${label(worstScroll)}`)
console.log(
  `worst velocity step       ${worstFreeRatio.worstDvFreeRatio.dv.toFixed(2)} px/s per frame (regime bound ${worstFreeRatio.worstDvFreeRatio.bound.toFixed(2)}, ${worstFreeRatio.worstDvFreeRatio.chasing ? 'chase' : 'roam'}) · ${label(worstFreeRatio)}`,
)
console.log(`worst correction (axis)   ${worstAxis.worstCorrectionAxis.toFixed(3)} px (bound ${PULL_RATE}) · ${label(worstAxis)}`)
console.log(`worst correction (vector) ${worstCorrection.worstCorrection.toFixed(3)} px (bound ${PULL_VEC.toFixed(3)}) · ${label(worstCorrection)}`)
console.log(`velocity step including the corrections ${worstDv.worstDv.toFixed(1)} px/s · corrected frames ${corrections} / ${frames}`)

// 1. the heading's rate may only move by its regime's bound
assert.ok(
  results.every(r => r.worstTurnRatio.ratio <= 1 + EPS),
  `the heading's rate must not move by more than its regime's ramp allows: ` +
    results
      .filter(r => r.worstTurnRatio.ratio > 1 + EPS)
      .map(r => `${label(r)} ${r.worstTurnRatio.dTurn.toFixed(1)}/${r.worstTurnRatio.turnAccel.toFixed(1)} (${r.worstTurnRatio.chasing ? 'chase' : 'roam'})`)
      .join(', '),
)

// 2. the swim's speed may only move by its regime's ramp bound: the machine
//    bodies' speed ramp (SPEED_ACCEL roam, FOLLOW_ACCEL chase), and the
//    chain head's own accel-limiter guarantee (its vector change) — the
//    chase sprints at four-five times the roam's ramp on purpose (spec §需求1)
assert.ok(
  results.every(r => r.worstSpeedRatio.ratio <= 1 + EPS),
  `the machine bodies' speed must not move by more than their regime's ramp allows: ` +
    results
      .filter(r => r.worstSpeedRatio.ratio > 1 + EPS)
      .map(r => `${label(r)} ${r.worstSpeedRatio.dSpeed.toFixed(2)}/${r.worstSpeedRatio.sBound.toFixed(2)} (${r.worstSpeedRatio.chasing ? 'chase' : 'roam'})`)
      .join(', '),
)
assert.ok(
  results.every(r => r.worstChainVelRatio.ratio <= 1 + EPS),
  `the chain head's velocity must not move by more than its accel limiter allows: ` +
    results
      .filter(r => r.worstChainVelRatio.ratio > 1 + EPS)
      .map(r => `${label(r)} ${r.worstChainVelRatio.dvHead.toFixed(2)}/${r.worstChainVelRatio.headBound.toFixed(2)} (${r.worstChainVelRatio.chasing ? 'chase' : 'roam'})`)
      .join(', '),
)

// 3. the scroll current may only move by its own ramp's bound
assert.ok(
  results.every(r => r.worstScroll <= scrollBound + EPS),
  `the scroll current must not move by more than ${scrollBound.toFixed(3)} px/s per frame: ` +
    results.filter(r => r.worstScroll > scrollBound + EPS).map(r => `${label(r)} ${r.worstScroll.toFixed(3)}`).join(', '),
)

// 4. the velocity's own step, on the frames the swim owns — against the
//    regime's own bound: the ramp's accel, the velocity's own turning (a
//    fast body turning hard changes its velocity fast), and the scroll
assert.ok(
  results.every(r => r.worstDvFreeRatio.ratio <= 1 + EPS),
  `the velocity must not move by more than its regime's bound allows: ` +
    results
      .filter(r => r.worstDvFreeRatio.ratio > 1 + EPS)
      .map(r => `${label(r)} ${r.worstDvFreeRatio.dv.toFixed(1)}/${r.worstDvFreeRatio.bound.toFixed(1)} (${r.worstDvFreeRatio.chasing ? 'chase' : 'roam'})`)
      .join(', '),
)

// 5. and the correction that IS allowed (the pull-in) stays within its rate.
//
// The rate is PER COORDINATE: client.js's pullIn brings ONE coordinate
// back inside its range, at no more than PULL_RATE. The gate used to
// compare the VECTOR against that per-coordinate constant — so a head
// pulled in on both axes at once (1.2 px on x, 0.49 px on y: 1.298 px of
// movement) went red on a frame that obeyed the shipped contract. It
// went red on about a third of the runs: the scenario is random
// (stepMotion draws from Math.random), so the reading moved around the
// bound.
//
// The thresholds are unchanged — PULL_RATE is still the design constant
// (and the gate still asserts the shipped code uses exactly this number)
// — but they now live in the dimension the constant is stated in:
//
//   · per axis: PULL_RATE          (one coordinate at a time)
//   · as a vector: PULL_RATE·√2    (both axes corrected at once)
assert.ok(
  results.every(r => r.worstCorrectionAxis <= PULL_RATE + EPS),
  `the pull-in must not move the head by more than ${PULL_RATE} px on one axis in one frame: ` +
    results.filter(r => r.worstCorrectionAxis > PULL_RATE + EPS).map(r => `${label(r)} ${r.worstCorrectionAxis.toFixed(3)}`).join(', '),
)
assert.ok(
  results.every(r => r.worstCorrection <= PULL_VEC + EPS),
  `the head's correction must not move it by more than ${PULL_VEC.toFixed(3)} px in one frame (both axes at once): ` +
    results.filter(r => r.worstCorrection > PULL_VEC + EPS).map(r => `${label(r)} ${r.worstCorrection.toFixed(3)}`).join(', '),
)

// 6. the curtain is driven by its chain head and by NOTHING else.
//
// Its position is `pos += headVel · dt`, and the head's velocity comes out
// of a ramp, so there is no correction to bound: every corrected frame
// would be a bypass that changes the body outside the ramp — which is
// exactly the bug this gate is here to keep gone (the footprint clamp
// dragged the jellyfish at 4 px per frame, twenty-two times its cruise).
const curtain = results.filter(r => r.id === 'jelly')
for (const r of curtain) {
  console.log(`  ${label(r).padEnd(28)} corrected frames ${r.corrections} / ${r.frames}`)
}
assert.ok(
  curtain.every(r => r.corrections === 0),
  `the curtain's body must never be corrected — every correction is a bypass of the speed ramp: ` +
    curtain.filter(r => r.corrections !== 0).map(r => `${label(r)} ${r.corrections}`).join(', '),
)

// 7. the gate's thresholds are the shipped design constants — the gate
//    cannot drift away from the code, and the code cannot drift away from
//    the gate
assert.strictEqual(
  api.SPEED_ACCEL,
  SPEED_ACCEL,
  `the shipped SPEED_ACCEL must be ${SPEED_ACCEL} (the gate's threshold is derived from it), got ${api.SPEED_ACCEL}`,
)
assert.strictEqual(
  api.TURN_ACCEL,
  TURN_ACCEL,
  `the shipped TURN_ACCEL must be ${TURN_ACCEL} (the gate's threshold is derived from it), got ${api.TURN_ACCEL}`,
)
assert.strictEqual(
  api.SCROLL_TAU,
  SCROLL_TAU,
  `the shipped SCROLL_TAU must be ${SCROLL_TAU} (the gate's threshold is derived from it), got ${api.SCROLL_TAU}`,
)
assert.strictEqual(
  api.PULL_RATE,
  PULL_RATE,
  `the shipped PULL_RATE must be ${PULL_RATE}, got ${api.PULL_RATE}`,
)

console.log('\nsmoothness checks passed')
