// The jelly's swim must be alive.
//
// The real-device report was "水母有点发呆". Measured on the shipped 2.18.0
// code, the roam stalled, for three separate reasons:
//
//   1. the curtain took its roam direction from the heading field BEFORE any
//      wall steering, so it could point straight into a corner; the roam
//      target then clamped onto the wall, fell on top of the body, and the
//      head sat at 0.5 px/s for 18–23 s. Five of six runs (two windows ×
//      three seeds × 120 s) spent 12–33 % of the time like that;
//   2. an exploration destination hugging its grid cell's border had the
//      head creeping across that border for 3–4 s at the end of a commit;
//   3. the roam's velocity target could jump 180° in a frame, and the
//      velocity can only change at SPEED_ACCEL — so every such jump was a
//      stop and a reverse, every 0.7 s (74 reversals in 120 s).
//
// The fix is the roam of today (see roamWaypoint): follow the heading field
// while it leads into open water; where it runs into a wall, walk a way of
// the rectangle to its end; every waypoint is inside the inner rectangle and
// at least CURTAIN_ROAM_REACH away, so the speed never falls below the
// roam's own pulse. Two earlier shapes of the fix are recorded here so they
// are not tried again: a push away from the walls (the line where the push
// balances the field is a sink the animal creeps into, and sliding along it
// only moves the failure: 121 px of path for 4 px of ground in 6 s), and
// ending a walk as soon as the field "leads inside again" (with an 80 px
// lookahead that is 80 px from any wall the field points into: an 80 px
// loop round a corner, a lap every 10 s).
//
// What this gate claims:
//   · with everything on (the exploration commits included), the jelly never
//     stalls: no frame is slower than STILL_SPEED px/s for longer than
//     LONGEST_STILL, and such frames stay under STILL_SHARE of a run;
//   · with the exploration commits off (the roam alone — a commit U-turn is
//     a deliberate move, not a loiter), the roam never loiters: any
//     LOITER_WINDOW window covers at least LOITER_NET px of ground, however
//     much path it swims;
//   · it never whips: the direction of the head's velocity turns at most
//     WHIP_TURN (99th percentile) while moving — a U-turn is an arc at
//     CURTAIN_ROAM_TURN_RATE;
//   · it never bounces: two reversals of the velocity on one axis are never
//     less than MIN_REVERSAL_GAP apart;
//   · the source keeps the fixes: the roam is the follow/walk pair, read
//     before the soft-wall block; the curtain's exploration destinations are
//     held off their cell's borders; the roam's velocity target is
//     rate-limited and a chase is not; the head's target is not clamped;
//   · the measurement is deterministic: the same roam read twice reads the
//     same numbers.
//
// Usage: node _tools/check_jelly_vitality.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig, clearPointer } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const DT = 1 / 60
const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

// ── the bars ───────────────────────────────────────────────────────────────
/** A frame slower than this, in px/s, counts as standing still. */
const STILL_SPEED = 3
/** Share of frames that may stand still, over a whole run. */
const STILL_SHARE = 0.02
/** No single still episode may last longer than this, in seconds. */
const LONGEST_STILL = 1.0
/** Every window of this many seconds of the roam alone must cover … */
const LOITER_WINDOW = 6
/** … at least this much ground, in px. */
const LOITER_NET = 30
/**
 * The 99th percentile of the velocity direction's turn rate (over the frames
 * moving faster than WHIP_SPEED) may not exceed this, in degrees per second.
 * The roam's own cap is CURTAIN_ROAM_TURN_RATE = 57.3°/s.
 */
const WHIP_TURN = 66
const WHIP_SPEED = 8
/**
 * Two reversals of the velocity on one axis may never be closer than this,
 * in seconds.
 */
const MIN_REVERSAL_GAP = 1.5
/**
 * A reversal counts only once the velocity on that axis has run faster than
 * this, in px/s, in both directions (a hysteresis: a roam heading that sits
 * near an axis makes that axis's small component wobble through zero, and
 * that is not a turn).
 */
const REVERSAL_SPEED = 8
const SECONDS = 120
const AREAS = [
  { name: '1100×700', area: { x: 0, y: 0, w: 1100, h: 700, measured: true } },
  { name: '783×300', area: { x: 0, y: 0, w: 783, h: 300, measured: true } },
]
const SEEDS = [0, 1, 2]

console.log('check_jelly_vitality — the jelly never stalls while roaming\n')

/**
 * One run: the still share, the longest still episode; and, with the
 * exploration commits off, the least ground any LOITER_WINDOW window covers,
 * the 99th percentile of the velocity direction's turn rate, and the
 * shortest gap between two reversals of the velocity on one axis.
 */
function roam(area, seed, explore) {
  const rig = makeRig(api, 'jelly', area, { seed })
  // the roam-alone runs drop the exploration commits BEFORE the warm-up: a
  // commit fired during it would own the head for its whole budget (up to
  // 55 s) and pass itself off as the roam's own doing
  if (!explore) rig.motion.explore = false
  // warm up on the real pose: the first frames measure the extent the roam
  // rule will read
  for (let i = 0; i < Math.round(2 / DT); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  let still = 0
  let longest = 0
  let episode = 0
  const state = [0, 0]
  const lastFlip = [null, null]
  let minGap = Infinity
  const axis = (value, at) => {
    if (Math.abs(value) < REVERSAL_SPEED) return
    const next = Math.sign(value)
    if (state[at] !== 0 && next !== state[at]) {
      if (lastFlip[at] !== null) minGap = Math.min(minGap, rig.seconds - lastFlip[at])
      lastFlip[at] = rig.seconds
    }
    state[at] = next
  }
  const rates = []
  const turnRates = []
  let lastAngle = null
  let lastHeading = rig.motion.heading
  let speedMin = Infinity
  let speedMax = 0
  let breatheMin = Infinity
  let breatheMax = 0
  const tailTrail = []
  const tailWindow = Math.round(3 / DT)
  let tailSwing = 0
  const trail = []
  const window = Math.round(LOITER_WINDOW / DT)
  let leastNet = Infinity
  const total = Math.round(SECONDS / DT)
  for (let i = 0; i < total; i += 1) {
    rig.seconds += DT
    clearPointer(rig)
    stepRig(rig, DT, rig.seconds)
    const m = rig.motion
    if (m.speed < STILL_SPEED) {
      still += 1
      episode += DT
      if (episode > longest) longest = episode
    } else {
      episode = 0
    }
    axis(m.headVel.x, 0)
    axis(m.headVel.y, 1)
    if (!explore) {
      if (m.speed >= WHIP_SPEED) {
        const angle = Math.atan2(m.headVel.y, m.headVel.x)
        if (lastAngle !== null) {
          let d = angle - lastAngle
          while (d > Math.PI) d -= 2 * Math.PI
          while (d < -Math.PI) d += 2 * Math.PI
          rates.push(Math.abs(d) / DT)
        }
        lastAngle = angle
      } else {
        lastAngle = null
      }
      // the swim's expression (spec §需求5): the propulsion pulse rides the
      // speed, the bell squeezes with it (the breathe term), the tail tip
      // swings relative to the head, and the roam actually turns
      speedMin = Math.min(speedMin, m.speed)
      speedMax = Math.max(speedMax, m.speed)
      breatheMin = Math.min(breatheMin, m.breathe)
      breatheMax = Math.max(breatheMax, m.breathe)
      const last = (rig.chain.nodes - 1) * 2
      const hx = rig.chain.node[0]
      const hy = rig.chain.node[1]
      const tx = rig.chain.node[last] - hx
      const ty = rig.chain.node[last + 1] - hy
      tailTrail.push({ x: tx, y: ty })
      if (tailTrail.length > tailWindow) {
        tailTrail.shift()
        for (const p of tailTrail) tailSwing = Math.max(tailSwing, Math.hypot(p.x - tailTrail[0].x, p.y - tailTrail[0].y))
      }
      let d = rig.motion.heading - lastHeading
      while (d > Math.PI) d -= 2 * Math.PI
      while (d < -Math.PI) d += 2 * Math.PI
      lastHeading = rig.motion.heading
      turnRates.push(Math.abs(d) / DT)
      trail.push({ x: m.pos.x, y: m.pos.y })
      if (trail.length > window) {
        trail.shift()
        const a = trail[0]
        const b = trail[trail.length - 1]
        leastNet = Math.min(leastNet, Math.hypot(b.x - a.x, b.y - a.y))
      }
    }
  }
  rates.sort((a, b) => a - b)
  const p99 = rates.length ? rates[Math.min(rates.length - 1, Math.floor(rates.length * 0.99))] : 0
  turnRates.sort((a, b) => a - b)
  const turnP95 = turnRates.length ? turnRates[Math.min(turnRates.length - 1, Math.floor(turnRates.length * 0.95))] : 0
  return {
    share: still / total,
    longest,
    leastNet,
    p99: (p99 * 180) / Math.PI,
    minGap,
    speedPP: speedMax - speedMin,
    breathePP: breatheMax - breatheMin,
    tailSwing,
    turnP95: (turnP95 * 180) / Math.PI,
  }
}

// ── 1. the stall, with everything on ───────────────────────────────────────
let worstShare = 0
let worstLongest = 0
for (const { name, area } of AREAS) {
  for (const seed of SEEDS) {
    const run = roam(area, seed, true)
    worstShare = Math.max(worstShare, run.share)
    worstLongest = Math.max(worstLongest, run.longest)
    note(
      run.share <= STILL_SHARE && run.longest <= LONGEST_STILL,
      `${name} seed ${seed} (all behaviour): still ${(run.share * 100).toFixed(2)}% of ${SECONDS}s (bar ${(STILL_SHARE * 100).toFixed(0)}%), longest still ${run.longest.toFixed(2)}s (bar ${LONGEST_STILL.toFixed(1)}s)`,
    )
  }
}
console.log(`  (worst across runs: still ${(worstShare * 100).toFixed(2)}%, longest ${worstLongest.toFixed(2)}s)`)

// ── 2. the roam alone: no loiter, no whip, no bounce ───────────────────────
let worstNet = Infinity
let worstP99 = 0
let worstGap = Infinity
for (const { name, area } of AREAS) {
  for (const seed of SEEDS) {
    const run = roam(area, seed, false)
    worstNet = Math.min(worstNet, run.leastNet)
    worstP99 = Math.max(worstP99, run.p99)
    worstGap = Math.min(worstGap, run.minGap)
    note(
      run.leastNet >= LOITER_NET && run.p99 <= WHIP_TURN && run.minGap >= MIN_REVERSAL_GAP,
      `${name} seed ${seed} (roam alone): least ground in ${LOITER_WINDOW}s ${run.leastNet.toFixed(0)}px (bar ${LOITER_NET}), turn p99 ${run.p99.toFixed(1)}°/s (bar ${WHIP_TURN}), closest reversals ${run.minGap.toFixed(2)}s apart (bar ${MIN_REVERSAL_GAP})`,
    )
  }
}
console.log(`  (worst across runs: least ground ${worstNet.toFixed(0)}px, turn p99 ${worstP99.toFixed(1)}°/s, closest reversals ${worstGap.toFixed(2)}s apart)`)

// ── 2.5. the swim is expressive (spec §需求5) ───────────────────────────────
//    The propulsion pulse rides the speed (contract-and-glide), the bell
//    squeezes with it, the tail tip swings relative to the head, and the
//    roam actually turns. Measured on the same roam-alone runs: the speed
//    swings 34 px/s between jet and glide, the breathe 21 %, the tail tip
//    sweeps 240 px in three seconds, the turn rate's 95th percentile 57°/s.
const PULSE_PP = 25
const BREATHE_PP = 0.12
const TAIL_SWING = 60
const TURN_P95 = 20
{
  let worstPP = Infinity
  let worstBreathe = Infinity
  let worstTail = Infinity
  let worstTurn = Infinity
  for (const { area } of AREAS) {
    for (const seed of SEEDS) {
      const run = roam(area, seed, false)
      worstPP = Math.min(worstPP, run.speedPP)
      worstBreathe = Math.min(worstBreathe, run.breathePP)
      worstTail = Math.min(worstTail, run.tailSwing)
      worstTurn = Math.min(worstTurn, run.turnP95)
    }
  }
  note(worstPP >= PULSE_PP, `the propulsion pulse rides the speed (least p-p ${worstPP.toFixed(1)} px/s, bar ${PULSE_PP})`)
  note(worstBreathe >= BREATHE_PP, `the bell squeezes with the pulse (least breathe p-p ${(worstBreathe * 100).toFixed(1)}%, bar ${(BREATHE_PP * 100).toFixed(0)}%)`)
  note(worstTail >= TAIL_SWING, `the tail tip swings behind the head (least 3s swing ${worstTail.toFixed(0)}px, bar ${TAIL_SWING})`)
  note(worstTurn >= TURN_P95, `the roam actually turns (least turn p95 ${worstTurn.toFixed(1)}°/s, bar ${TURN_P95})`)
}

// ── 3. the source keeps the fixes ──────────────────────────────────────────
{
  const roamAt = source.indexOf('roamWaypoint(motion, desired + 0.35 * Math.sin(0.5 * seconds))')
  const steerAt = source.indexOf('soft walls: correct the heading')
  note(roamAt > 0 && steerAt > 0 && roamAt < steerAt, 'the roam is read before the soft-wall block')
  note(
    source.includes('Math.atan2(walk.uy, walk.ux)') && source.includes('motion.roamWalk = best ?'),
    'the roam is the follow/walk pair, and a walk is held to its end',
  )
  note(source.includes('cellInterior(exploreTarget(motion), area)'), "the curtain's exploration destinations are held off their cell's borders")
  note(
    source.includes('chasing ? Infinity : CURTAIN_ROAM_TURN_RATE') && source.includes('const chasing = motion.chasing'),
    "the roam's velocity target is rate-limited, a chase is not, and the regime is the mood's",
  )
  note(!source.includes('curtainRoamDirection'), 'no wall push drives the roam (the follow/walk pair replaces it)')
  note(
    !source.includes('const tx = Math.min(box.x1, Math.max(box.x0, target.x)') &&
      source.includes('pos.x = Math.min(box.x1 + 2, Math.max(box.x0 - 2, pos.x))'),
    "the head's target is not clamped; the position clamp is the net",
  )
}

// ── 4. the measurement is deterministic ────────────────────────────────────
{
  const first = roam(AREAS[0].area, 0, false)
  const again = roam(AREAS[0].area, 0, false)
  note(
    Math.abs(first.share - again.share) < 1e-9 &&
      Math.abs(first.longest - again.longest) < 1e-9 &&
      Math.abs(first.leastNet - again.leastNet) < 1e-9 &&
      Math.abs(first.p99 - again.p99) < 1e-9 &&
      Math.abs(first.minGap - again.minGap) < 1e-9,
    'the same roam read twice reads the same numbers',
  )
}

console.log('')
if (failures.length) {
  console.log(`check_jelly_vitality FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_jelly_vitality PASSED')
