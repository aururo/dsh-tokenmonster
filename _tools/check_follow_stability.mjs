// Follow stability — the P2 gate.
//
// The follow has to be a STEADY state, not a chase: the creature settles
// next to the cursor, keeps up with a cursor that moves, and lets go when
// the cursor goes quiet. The 2.17.0 measurement said it was none of those:
// a pointer parked 60 s on the animal was followed for 375-1230 frames out
// of 3600, the animal ended 79-127 px away, and it dithered inside a
// 50-156 px box.
//
// What this gate claims, for all ten species:
//   · a cursor parked in the follow band: the follow holds (≥ 95 % of the
//     frames), the animal settles at the keep distance, and it does not
//     oscillate (the last 20 s of the run fit in a 20 px box);
//   · a cursor that MOVES: the animal keeps up with it - the gap stays
//     inside the band and the animal does not fall behind;
//   · a cursor that goes quiet: the follow lets go (the mood expires) and
//     the animal goes back to roaming;
//   · a cursor that comes back: the follow takes hold again.
//
// The pointer is parked at a fixed place in the world: "the cursor stops
// moving" is the case the product has to get right, and it is the case the
// old rule got wrong (the old rule followed a FAR cursor and ignored a
// cursor that was lying on the animal).
//
// Usage: node _tools/check_follow_stability.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig, setPointer, visibleGap, animalGap, placePointerOutside } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }
const DT = 1 / 60

const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_follow_stability — the follow is a steady state\n')

/** The frame budget of the follow, in frames. */
const HOLD_FRAMES = 95
const PARK_SECONDS = 60
const MOVE_SECONDS = 30
const SETTLE_FRAMES = 20

/**
 * Drive one creature with a pointer that may be live, moving or stale.
 */
function drive(api, rig, seconds, pointer, { live = true, move = null } = {}) {
  const frames = Math.round(seconds / DT)
  const out = { frames: 0, followFrames: 0, gaps: [], ruleGaps: [], positions: [], distances: [], lastFollowAt: null }
  for (let i = 0; i < frames; i += 1) {
    rig.seconds += DT
    if (pointer) {
      const at = move ? move(rig.seconds) : pointer
      rig.motion.senses.pointer = { x: at.x, y: at.y, vx: 0, vy: 0 }
      if (live) rig.motion.senses.pointerAt = rig.seconds
      // two distances, two jobs:
      //   · `gaps` — to the nearest PAINTED part of the animal (the hull for
      //     the head-anchored bodies, the tail's tip for the curtain). This
      //     is the distance a person sees.
      //   · `ruleGaps` — to the body's LEADING EDGE, which is the distance
      //     the follow rule itself reads and the distance its band is
      //     stated in. A body that hangs by its head trails BEHIND the
      //     pivot, so the painted hull is further from the cursor than the
      //     leading edge is: comparing the painted distance against a band
      //     stated in leading-edge terms compares two different things.
      out.gaps.push(animalGap(api, rig, at))
      out.ruleGaps.push(visibleGap(api, rig.motion, at))
      out.distances.push(Math.hypot(at.x - rig.motion.pos.x, at.y - rig.motion.pos.y))
    }
    stepRig(rig, DT, rig.seconds)
    const mood = rig.motion.mood
    // the mood has to be ALIVE: an expired follow is still a follow-shaped
    // object on the motion, and counting it would count a creature that
    // stopped following as one that never let go
    if (rig.motion.following && mood && mood.kind === 'follow' && rig.seconds < mood.until) {
      out.followFrames += 1
      out.lastFollowAt = rig.seconds
    }
    out.frames += 1
    out.positions.push({ x: rig.motion.pos.x, y: rig.motion.pos.y })
  }
  return out
}

function bboxOf(positions, seconds) {
  const tail = positions.slice(-Math.round(seconds / DT))
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const p of tail) {
    if (p.x < x0) x0 = p.x
    if (p.x > x1) x1 = p.x
    if (p.y < y0) y0 = p.y
    if (p.y > y1) y1 = p.y
  }
  return Math.max(x1 - x0, y1 - y0)
}

const results = []
let band = null

for (const species of api.SPECIES) {
  const id = species.id

  // ── 1. a cursor parked in the band ────────────────────────────────────────
  const rig = makeRig(api, id, AREA)
  for (let i = 0; i < 120; i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  const parked = placePointerOutside(api, rig, 60)
  setPointer(rig, parked.x, parked.y, { live: false })
  const run = drive(api, rig, PARK_SECONDS, { x: parked.x, y: parked.y })
  band = rig.motion.followBand || band
  const share = run.followFrames / run.frames
  const span = bboxOf(run.positions, 20)
  const settled = run.gaps[run.gaps.length - 1]
  note(
    share >= 0.95,
    `${id}: the follow holds for ${(share * 100).toFixed(1)}% of ${PARK_SECONDS}s (bar ${HOLD_FRAMES}%)`,
  )
  note(
    Math.abs(settled - band.keep) <= 10,
    `${id}: it settles ${settled.toFixed(1)}px from the cursor (keep ${band.keep.toFixed(1)}px ± 10)`,
  )
  note(span <= 20, `${id}: it does not oscillate — last 20s span ${span.toFixed(1)}px (bar 20px)`)

  // ── 2. a cursor that moves: the animal keeps up ───────────────────────────
  //    The cursor oscillates around a FIXED point in the world, at the keep
  //    distance from where the animal is. The circle used to be centred on
  //    the animal's own position, so the cursor could never get away from it:
  //    the gap was constant by construction and the measurement was vacuous
  //    (and it was never even recorded — the pointer argument was null, so
  //    the gap list was empty and the reading was -Infinity).
  //
  //    The cursor starts INSIDE the band, not far away: the rule is "follow
  //    when the pointer is near", so an animal that ignores a pointer 300 px
  //    off is behaving correctly, and a scenario that starts there measures
  //    the wrong thing.
  const mover = makeRig(api, id, AREA)
  for (let i = 0; i < 120; i += 1) {
    mover.seconds += DT
    stepRig(mover, DT, mover.seconds)
  }
  const box = mover.motion.box
  const side = Math.min(box.x1 - box.x0, box.y1 - box.y0)
  const enter = Math.min(api.FOLLOW_ENTER_DIST, Math.max(24, side * 0.3))
  const keep = Math.min(api.FOLLOW_KEEP_DIST, enter * 0.4)
  const lead = mover.motion.extent ? mover.motion.extent.keepLead : 0
  const orbitX = mover.motion.pos.x + keep + lead
  const orbitY = mover.motion.pos.y
  // the cursor's swing around that point: 50 px at 0.6 rad/s is a hand
  // moving at 30 px/s
  const amplitude = 50
  const omega = 0.6
  const orbit = t => ({
    x: orbitX + Math.cos(t * omega) * amplitude,
    y: orbitY + Math.sin(t * omega) * amplitude,
  })
  const moving = drive(api, mover, MOVE_SECONDS, { x: orbitX, y: orbitY }, { move: orbit })
  const gaps = moving.ruleGaps.slice(-600)
  const worstGap = gaps.length ? Math.max(...gaps) : Infinity
  const worstPainted = Math.max(...moving.gaps.slice(-600))
  note(
    gaps.length > 0 && worstGap <= band.exit,
    `${id}: it keeps up with a moving cursor — worst gap ${worstGap.toFixed(0)}px (band ${band.exit.toFixed(0)}px, painted ${worstPainted.toFixed(0)}px)`,
  )

  // ── 3. a cursor that goes quiet: the follow lets go ───────────────────────
  //    The sense goes stale when the mouse stops moving. The follow stops
  //    being refreshed after FOLLOW_HOLD, and the mood it left behind lives
  //    another FOLLOW_HOLD - so the animal lets go within 2 × FOLLOW_HOLD of
  //    the mouse going still, and goes back to roaming.
  const stale = makeRig(api, id, AREA)
  for (let i = 0; i < 120; i += 1) {
    stale.seconds += DT
    stepRig(stale, DT, stale.seconds)
  }
  const quiet = placePointerOutside(api, stale, 60)
  setPointer(stale, quiet.x, quiet.y, { live: false })
  drive(api, stale, 5, { x: quiet.x, y: quiet.y })
  const staleAt = stale.seconds
  const released = drive(api, stale, 2 * api.FOLLOW_HOLD + 2, { x: quiet.x, y: quiet.y }, { live: false })
  const heldFor = released.lastFollowAt == null ? 0 : released.lastFollowAt - staleAt
  note(
    heldFor <= 2 * api.FOLLOW_HOLD + 0.5,
    `${id}: a cursor that stops moving releases the follow after ${heldFor.toFixed(1)}s (bar ${(2 * api.FOLLOW_HOLD + 0.5).toFixed(1)}s)`,
  )
  // and the animal goes back to roaming: it moves again
  const before = released.positions[released.positions.length - 1]
  const roam = drive(api, stale, 10, { x: quiet.x, y: quiet.y }, { live: false })
  const after = roam.positions[roam.positions.length - 1]
  const moved = Math.hypot(after.x - before.x, after.y - before.y)
  note(moved > 5, `${id}: it goes back to roaming (${moved.toFixed(0)}px in 10s)`)

  // ── 4. a cursor that comes back: the follow takes hold again ─────────────
  const back = makeRig(api, id, AREA)
  for (let i = 0; i < 120; i += 1) {
    back.seconds += DT
    stepRig(back, DT, back.seconds)
  }
  const again = placePointerOutside(api, back, 60)
  setPointer(back, again.x, again.y, { live: false })
  drive(api, back, 3, { x: again.x, y: again.y }, { live: false })
  const returned = drive(api, back, 3, { x: again.x, y: again.y })
  note(
    returned.followFrames / returned.frames > 0.95,
    `${id}: a cursor that comes back is followed again (${((returned.followFrames / returned.frames) * 100).toFixed(0)}% of the frames)`,
  )

  results.push({ id, share, settled, span })
}

// ── 5. the curtain's keep point, in open water ──────────────────────────────
//    The bell is held a whole tail's length short of the cursor: keep +
//    keepLead from the pivot. §1's cursor is put 60 px in front of a
//    creature that starts low in a 300 px transcript, which lands it in the
//    band where every mood's target is clamped onto the roam's rectangle —
//    and a bell aiming AT the cursor still stopped 41 px short of it (20 px
//    painted). The clamp held it there, not the keep point, and the falsify
//    case that removes the keep point stayed green (since 2.17.1). Here the
//    cursor is in open water, where only the keep point can hold the bell
//    back.
{
  const OPEN = { x: 0, y: 0, w: 1000, h: 700, measured: true }
  const rig = makeRig(api, 'jelly', OPEN, { seed: 0 })
  for (let i = 0; i < 120; i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  const cursor = placePointerOutside(api, rig, 60)
  const run = drive(api, rig, 5, { x: cursor.x, y: cursor.y })
  const bell = run.distances[run.distances.length - 1]
  const keepPoint = (rig.motion.followBand ? rig.motion.followBand.keep : band.keep) + (rig.motion.extent ? rig.motion.extent.keepLead : 0)
  note(
    Math.abs(bell - keepPoint) <= 10,
    `jelly: in open water the bell stops a keep point short of the cursor (${bell.toFixed(1)}px from it, keep point ${keepPoint.toFixed(1)}px ± 10)`,
  )
}

console.log('')
if (failures.length) {
  console.log(`check_follow_stability FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_follow_stability PASSED')
