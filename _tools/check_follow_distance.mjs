// The follow rule: a pointer NEAR the creature is followed, a pointer FAR
// away is not.
//
// The rule used to be the other way round - the pointer had to be far away
// before the creature chased it - and the gate pinned that wrong rule in
// place: its title was "a far pointer follows, a near one does not", and it
// asserted that a cursor 30 px from the visible body was IGNORED. A cursor
// resting on the animal was ignored while a cursor 200 px away was chased.
//
// What this gate claims:
//   · the band is a PROXIMITY band: inside FOLLOW_ENTER_DIST the creature
//     follows, outside FOLLOW_EXIT_DIST it lets go, and the hysteresis sits
//     OUTSIDE the enter distance - a band inside it would fall straight out
//     of it again on the next frame;
//   · the keep point is GEOMETRY - the cursor pushed back along the
//     body→cursor line by the distance the body itself reaches - and the
//     creature settles at the keep distance from the cursor;
//   · the rule is the same for all ten species, measured through the shipped
//     `stepFrame()`, with the curtain's own chain in the loop;
//   · the measurement is deterministic: the sandbox's Math.random is seeded
//     and rewound per creature, and the same scenario read twice reads the
//     same numbers.
//
// The band the creature actually ran with is read from the motion
// (`motion.followBand`): the constants are the DESIGN numbers, and a small
// window clamps them - a 200x80 transcript cannot host a 90 px band.
//
// Usage: node _tools/check_follow_distance.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig, setPointer, visibleGap, animalGap, placePointerOutside } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }
const DT = 1 / 60

const { api, source } = loadClient(CLIENT)

const ENTER = api.FOLLOW_ENTER_DIST
const EXIT = api.FOLLOW_EXIT_DIST
const KEEP = api.FOLLOW_KEEP_DIST

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_follow_distance — a near pointer follows, a far one does not\n')

// ── the shipped constants, read from the source AND from the module ─────────
note(source.includes(`const FOLLOW_ENTER_DIST = ${ENTER}`), `source pins FOLLOW_ENTER_DIST = ${ENTER}`)
note(source.includes(`const FOLLOW_EXIT_DIST = ${EXIT}`), `source pins FOLLOW_EXIT_DIST = ${EXIT}`)
note(source.includes(`const FOLLOW_KEEP_DIST = ${KEEP}`), `source pins FOLLOW_KEEP_DIST = ${KEEP}`)
note(source.includes(`const PET_GAP = ${api.PET_GAP}`), `source pins PET_GAP = ${api.PET_GAP}`)
note(EXIT > ENTER, `the release distance sits outside the enter distance (${EXIT} > ${ENTER})`)
note(KEEP < ENTER, `the keep distance sits inside the enter distance (${KEEP} < ${ENTER})`)

/**
 * Drive one creature for a while.
 *
 * The pointer is parked at a fixed place in the world; `live` decides whether
 * the sense is refreshed every frame (a cursor the stage is still tracking)
 * or whether it goes stale (the mouse stopped moving, or left the window).
 */
function drive(api, rig, seconds, pointer, live) {
  const frames = Math.round(seconds / DT)
  const out = { frames: 0, followFrames: 0, minGap: Infinity, lastGap: null, positions: [], releasedOnce: false }
  for (let i = 0; i < frames; i += 1) {
    rig.seconds += DT
    if (pointer) {
      rig.motion.senses.pointer = pointer
      if (live) rig.motion.senses.pointerAt = rig.seconds
    }
    stepRig(rig, DT, rig.seconds)
    if (pointer) {
      const gap = animalGap(api, rig, pointer)
      if (gap < out.minGap) out.minGap = gap
      out.lastGap = gap
      // the release is an EVENT, not a state to end a run in: a sprinting
      // creature that released past the band may legitimately re-arm when its
      // roam carries it back inside it (the band is a proximity band)
      if (!rig.motion.following && gap >= (rig.motion.followBand ? rig.motion.followBand.exit : api.FOLLOW_EXIT_DIST)) out.releasedOnce = true
    }
    const mood = rig.motion.mood
    // the mood has to be ALIVE: an expired follow is still a follow-shaped
    // object on the motion, and counting it would count a creature that
    // stopped following as one that never let go
    if (rig.motion.following && mood && mood.kind === 'follow' && rig.seconds < mood.until) out.followFrames += 1
    out.frames += 1
    out.positions.push({ x: rig.motion.pos.x, y: rig.motion.pos.y })
  }
  return out
}

/** The bounding box of the positions of the last `seconds`, in px. */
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
  return { w: x1 - x0, h: y1 - y0, span: Math.max(x1 - x0, y1 - y0) }
}

/** A fresh creature, warmed up so its extent is measured on a real pose. */
function settle(api, speciesId, seconds = 2) {
  const rig = makeRig(api, speciesId, AREA)
  for (let i = 0; i < Math.round(seconds / DT); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  return rig
}

const results = []
// the band the creatures actually ran with (the window clamps the design
// numbers) - read from the motion, not recomputed here
let band = null

for (const species of api.SPECIES) {
  const id = species.id

  // ── 1. a pointer 30 px outside the visible body is followed ───────────────
  {
    const rig = settle(api, id)
    const place = placePointerOutside(api, rig, 30)
    setPointer(rig, place.x, place.y, { live: false })
    const run = drive(api, rig, 2, { x: place.x, y: place.y }, true)
    const gap = visibleGap(api, rig.motion, { x: place.x, y: place.y })
    band = rig.motion.followBand || band
    note(
      rig.motion.following && run.followFrames > 0 && gap <= band.enter,
      `${id}: a pointer 30px outside the visible body is followed (gap ${gap.toFixed(0)}px, band ${band.enter.toFixed(0)}px)`,
    )
  }

  // ── 2. a pointer 200 px outside the visible body is not followed ──────────
  {
    const rig = settle(api, id)
    const place = placePointerOutside(api, rig, band.exit + 60)
    setPointer(rig, place.x, place.y, { live: false })
    const run = drive(api, rig, 2, { x: place.x, y: place.y }, true)
    const gap = visibleGap(api, rig.motion, { x: place.x, y: place.y })
    note(
      !rig.motion.following && run.followFrames === 0 && gap >= band.exit,
      `${id}: a pointer past the release distance is left alone (gap ${gap.toFixed(0)}px, band ${band.exit.toFixed(0)}px)`,
    )
  }

  // ── 3. the hysteresis band: inside it the follow holds, past it it lets go ─
  {
    const rig = settle(api, id)
    const near = placePointerOutside(api, rig, 30)
    setPointer(rig, near.x, near.y, { live: false })
    drive(api, rig, 1, { x: near.x, y: near.y }, true)
    const held = rig.motion.following
    const middle = placePointerOutside(api, rig, (band.enter + band.exit) / 2)
    setPointer(rig, middle.x, middle.y, { live: false })
    const bandRun = drive(api, rig, 2, { x: middle.x, y: middle.y }, true)
    const stillHeld = rig.motion.following && bandRun.followFrames === bandRun.frames
    const far = placePointerOutside(api, rig, band.exit + 20)
    setPointer(rig, far.x, far.y, { live: false })
    const run3 = drive(api, rig, 2, { x: far.x, y: far.y }, true)
    // the release is an EVENT: a sprinting creature that released past the
    // band may re-arm when its roam carries it back inside it — that is the
    // proximity band working, not the release failing
    note(
      held && stillHeld && run3.releasedOnce,
      `${id}: the hysteresis band holds the follow and releases past it`,
    )
  }

  // ── 4. the settle: the creature stops at the keep distance ───────────────
  //    A live pointer parked in the band, 60 s: the creature swims in and
  //    stays at the keep distance from the cursor, without oscillating.
  {
    const rig = settle(api, id)
    const place = placePointerOutside(api, rig, 60)
    setPointer(rig, place.x, place.y, { live: false })
    const run = drive(api, rig, 60, { x: place.x, y: place.y }, true)
    const box = bboxOf(run.positions, 20)
    const share = run.followFrames / run.frames
    const gap = run.lastGap
    note(
      share >= 0.95,
      `${id}: the follow holds for ${(share * 100).toFixed(1)}% of 60s (bar 95%)`,
    )
    note(
      Math.abs(gap - band.keep) <= 10,
      `${id}: it settles ${gap.toFixed(1)}px from the cursor (keep ${band.keep.toFixed(1)}px ± 10)`,
    )
    note(
      box.span <= 20,
      `${id}: it does not oscillate — last 20s span ${box.span.toFixed(1)}px (bar 20px)`,
    )
    note(run.minGap >= 0, `${id}: it never covers the cursor (closest ${run.minGap.toFixed(1)}px)`)
    results.push({ id, share, gap, span: box.span, minGap: run.minGap })
  }

  // ── 5. the curtain goes through its chain ────────────────────────────────
  if (species.body === 'jelly') {
    const rig = settle(api, id)
    note(rig.chain != null && rig.motion.locomotion === 'chain', `${id}: the curtain is driven by a real chain`)
    const before = rig.chain ? rig.chain.node[0] : 0
    const place = placePointerOutside(api, rig, 60)
    setPointer(rig, place.x, place.y, { live: false })
    drive(api, rig, 5, { x: place.x, y: place.y }, true)
    note(rig.chain && rig.chain.node[0] !== before, `${id}: the chain head moves while the curtain follows`)
  }
}

// ── 6. the measurement is deterministic ─────────────────────────────────────
{
  const again = []
  for (const species of api.SPECIES) {
    const rig = settle(api, species.id)
    const place = placePointerOutside(api, rig, 60)
    setPointer(rig, place.x, place.y, { live: false })
    const run = drive(api, rig, 60, { x: place.x, y: place.y }, true)
    again.push({ id: species.id, share: run.followFrames / run.frames, gap: run.lastGap })
  }
  const same = again.every((row, i) => {
    const first = results[i]
    return first.id === row.id && Math.abs(first.share - row.share) < 1e-9 && Math.abs(first.gap - row.gap) < 1e-6
  })
  note(same, 'the same scenario read twice reads the same numbers (the sandbox random is seeded)')
}

console.log('')
if (failures.length) {
  console.log(`check_follow_distance FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_follow_distance PASSED')
