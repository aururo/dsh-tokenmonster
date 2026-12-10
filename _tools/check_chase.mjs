// The creature sprints to a pointer that comes near (spec §需求1).
//
// The real-device request: "鼠标在距离物种特定距离则物种加速游向鼠标".
// 2.19.0 widened the follow band to 240 px in / 360 px out (clamped to the
// area's diagonal for small transcripts) and gave the chase its own speed —
// the curtain 200 px/s, the others min(150, cruise + 2.6 px/s per px of
// room) — its own acceleration (520 / 220 px/s²) and its own lag
// (CHAIN_CHASE_TAU 0.45 s / FOLLOW_HEADING_TAU 0.3 s).
//
// 2.19.1 narrows the band to 120 px in / 180 px out and makes the
// hysteresis latch live-only. The real window (1286×673) holds a transcript
// of about 1000×470, and the 240 px band covered 29 % of it. The latch
// outlived the pointer that armed it: a mouse that had come near once was
// answered from the RELEASE distance — 360–400 px — for as long as the
// creature stayed inside it (measured: 8 s and more). And read as the
// regime, the latch handed the chase's lag and speed cap to the roam: the
// curtain roamed at 100–178 px/s against its own 17–40 once its pointer
// had rested.
//
// What this gate claims, for the jelly (chain) and the fish (machine):
//   · a pointer 50 / 90 / 110 px away — inside the band — is reached and
//     settled in front of within the bars below: the sprint, not the drift;
//   · the chase really sprints: the 110 px run peaks at SPRINT_PEAK;
//   · a pointer 240 px away — past the release — does not start a chase;
//   · the latch is live-only: after the pointer has rested, a pointer
//     between the enter and the exit edge does not re-arm the follow, and
//     one inside the enter edge does;
//   · a creature whose pointer has rested roams at its own pace — the roam
//     that follows a chase stays under ROAM_TOP;
//   · the same run read twice reads the same numbers.
//
// Usage: node _tools/check_chase.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig, setPointer, animalGap, placePointerOutside } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const DT = 1 / 60
const { api } = loadClient(CLIENT)

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_chase — the creature sprints to a near pointer\n')

const area = { x: 0, y: 0, w: 783, h: 300, measured: true }
const round = n => Math.round(n / DT)
/** The follow mood is what the creature is running with. */
const chasing = rig => !!rig.motion.mood && rig.seconds < rig.motion.mood.until && rig.motion.mood.kind === 'follow'

/** A creature mid-transcript, with a second of roam behind it. */
function rested(speciesId) {
  const rig = makeRig(api, speciesId, area, { seed: 0 })
  rig.motion.pos.x = area.w / 2
  rig.motion.pos.y = area.h / 2
  for (let i = 0; i < round(1); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  return rig
}

/**
 * The mouse arrives `dist` px to the right with the first frame and then
 * rests where it is.
 *
 * The settle: arrived at the keep and slow (chain), or at the keep (machine)
 * — while the follow mood is alive.
 */
function chase(speciesId, dist) {
  const rig = rested(speciesId)
  const px = Math.min(area.w - 20, rig.motion.pos.x + dist)
  const chain = rig.motion.locomotion === 'chain'
  let peak = 0
  let settleAt = -1
  let still = 0
  for (let i = 0; i < round(8); i += 1) {
    rig.seconds += DT
    setPointer(rig, px, rig.motion.pos.y, { live: i === 0 })
    stepRig(rig, DT, rig.seconds)
    const gap = animalGap(api, rig, { x: px, y: rig.motion.pos.y })
    if (chasing(rig)) peak = Math.max(peak, rig.motion.speed)
    const arrived = chasing(rig) && (chain ? rig.motion.speed < 6 : gap <= rig.motion.followBand.keep + 12)
    still = arrived ? still + 1 : 0
    if (still >= 12 && settleAt < 0) settleAt = rig.seconds - 1
  }
  return { settleAt, peak }
}

/**
 * The mouse comes near once (60 px in front of the body, live for half a
 * second) and then RESTS where it is for six seconds. Does a live pointer
 * `outside` px from the leading edge re-arm the follow?
 */
function rearms(speciesId, outside) {
  const rig = rested(speciesId)
  for (let i = 0; i < round(0.5); i += 1) {
    rig.seconds += DT
    const p = placePointerOutside(api, rig, 60)
    setPointer(rig, p.x, p.y, { live: true })
    stepRig(rig, DT, rig.seconds)
  }
  const rest = { x: rig.motion.senses.pointer.x, y: rig.motion.senses.pointer.y }
  for (let i = 0; i < round(6); i += 1) {
    rig.seconds += DT
    setPointer(rig, rest.x, rest.y, { live: false })
    stepRig(rig, DT, rig.seconds)
  }
  const p = placePointerOutside(api, rig, outside)
  let armed = false
  for (let i = 0; i < round(0.3); i += 1) {
    rig.seconds += DT
    setPointer(rig, p.x, p.y, { live: true })
    stepRig(rig, DT, rig.seconds)
    if (chasing(rig)) armed = true
  }
  return armed
}

// ── 1. the arrival table ───────────────────────────────────────────────────
{
  const bars = { 50: 1.5, 90: 2.5, 110: 3.0 }
  for (const id of ['jelly', 'fish']) {
    for (const dist of [50, 90, 110]) {
      const run = chase(id, dist)
      note(
        run.settleAt > 0 && run.settleAt <= bars[dist],
        `${id}: a pointer ${dist}px away is settled in ${run.settleAt > 0 ? run.settleAt.toFixed(2) : 'no'}s (bar ${bars[dist]}s)`,
      )
    }
  }
}

// ── 2. the chase sprints ───────────────────────────────────────────────────
{
  const SPRINT_PEAK = 70
  for (const id of ['jelly', 'fish']) {
    const run = chase(id, 110)
    // the roam cruises at 13–20 px/s; a 110 px run is too short to reach
    // the cap (200 / 150 px/s), so the bar is a sprint and not the cap
    note(run.peak >= SPRINT_PEAK, `${id}: the 110px chase really sprints (peak ${run.peak.toFixed(0)} px/s, bar ${SPRINT_PEAK}; cap ${id === 'jelly' ? api.CHAIN_HEAD_MAX_SPEED : api.FOLLOW_SPRINT_CAP})`)
  }
}

// ── 3. the band: a pointer beyond it does not START a chase ────────────────
{
  for (const id of ['jelly', 'fish']) {
    const rig = rested(id)
    const px = Math.min(area.w - 20, rig.motion.pos.x + 240)
    let chased = false
    // the immediate sprint is what the band forbids: a roam that walks INTO
    // the enter band re-arms the follow by design (the band is a proximity
    // band), so only the first half-second is a fair test
    for (let i = 0; i < round(0.5); i += 1) {
      rig.seconds += DT
      setPointer(rig, px, rig.motion.pos.y, { live: true })
      stepRig(rig, DT, rig.seconds)
      if (chasing(rig)) chased = true
    }
    note(!chased, `${id}: a live pointer 240px away (past the ${api.FOLLOW_EXIT_DIST}px release) does not start a chase`)
  }
}

// ── 4. the latch is live-only ──────────────────────────────────────────────
{
  const enter = api.FOLLOW_ENTER_DIST
  const mid = (api.FOLLOW_ENTER_DIST + api.FOLLOW_EXIT_DIST) / 2
  for (const id of ['jelly', 'fish']) {
    note(!rearms(id, mid), `${id}: after the mouse rested, a pointer ${mid}px from the body does not re-arm the follow`)
    note(rearms(id, enter - 10), `${id}: …and one ${enter - 10}px from the body (inside the enter edge) does`)
  }
}

// ── 5. the roam that follows a chase is the roam ───────────────────────────
{
  const ROAM_TOP = { jelly: 60, fish: 30 }
  for (const id of ['jelly', 'fish']) {
    const rig = rested(id)
    for (let i = 0; i < round(0.5); i += 1) {
      rig.seconds += DT
      const p = placePointerOutside(api, rig, 60)
      setPointer(rig, p.x, p.y, { live: true })
      stepRig(rig, DT, rig.seconds)
    }
    const rest = { x: rig.motion.senses.pointer.x, y: rig.motion.senses.pointer.y }
    const lastMove = rig.seconds
    // the follow's mood may outlive its pointer by FOLLOW_HOLD and still be
    // braking to a stop; what must be the roam's is everything after that
    const roamFrom = lastMove + api.FOLLOW_HOLD + 0.5
    let worst = 0
    for (let i = 0; i < round(10); i += 1) {
      rig.seconds += DT
      setPointer(rig, rest.x, rest.y, { live: false })
      stepRig(rig, DT, rig.seconds)
      if (rig.seconds >= roamFrom) worst = Math.max(worst, rig.motion.speed)
    }
    note(worst <= ROAM_TOP[id], `${id}: with the mouse at rest the creature roams at its own pace (worst ${worst.toFixed(1)} px/s, bar ${ROAM_TOP[id]})`)
  }
}

// ── 6. determinism ─────────────────────────────────────────────────────────
{
  const run = () => {
    const r = chase('jelly', 110)
    return `${r.settleAt.toFixed(3)}@${r.peak.toFixed(3)}`
  }
  note(run() === run(), 'the same chase read twice reads the same numbers')
}

console.log('')
if (failures.length) {
  console.log(`check_chase FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_chase PASSED')
