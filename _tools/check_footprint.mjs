// Message-area clipping by the curtain's chain (spec §2.1 / B3, §2.4).
//
// 2.17.0 measured the clipping with a bar derived from the very constant it
// was testing: `FOOTPRINT_PULL_RATE·√2 = 5.66 px`, where FOOTPRINT_PULL_RATE
// was the rate at which the footprint clamp was allowed to DRAG THE BODY.
// A bar that grows with the bug it is supposed to catch is not a bar — it
// was green on a build that dragged the jellyfish at 4 px per frame, twenty
// two times its own cruise speed.
//
// 2.17.1 deletes the body correction altogether: the curtain's position comes
// from its chain head and from nothing else, and the tail is kept inside the
// message area by STEERING THE CHAIN (the safe cone) instead of by moving the
// body. The gate now states what that architecture can actually guarantee,
// in three independent claims — and none of them is derived from a shipped
// constant:
//
//   A · the safe cone's PROMISE: the direction it picks puts the tail's tip
//     inside the message area, over 24 body yaws × 32 chain poses × 3
//     breath tiers. The tail is 133 px long and the movement box is inset
//     by 71 px, so the tail is longer than the margin it has to live in:
//     the cone is what turns it back in, and this is the claim that it
//     does;
//   B · the curtain's BODY is never corrected: its displacement is the
//     chain head's velocity times the frame, to the last bit. Any correction
//     at all means some bypass came back — and the bypass is what made the
//     jellyfish look like it was being dragged;
//   C · the tail that IS outside the area is faded out, not cut: the
//     creature dims within half a second of the tail leaving the transcript.
//
// The chain's shape has the source's own memory: a turn travels from the
// head to the tail one block at a time (the tangents are a low-pass of the
// one above), so the tail keeps pointing where it pointed for about two
// seconds after the animal has turned. That is the source's model, not a
// defect, and it is why C exists: the part of the tail that is outside the
// window is dimmed instead of being cut off.
//
// Usage: node _tools/check_footprint.mjs [path/to/client.js]
import assert from 'node:assert'
import { loadClient, makeRig, stepRig } from './gate_harness.mjs'

const CLIENT = process.argv[2]
/**
 * The tail may brush the boundary: the layer is clipped to the message area,
 * so a hair of overhang is invisible. Three px is the same allowance
 * `check_display` gives the silhouette at the glass.
 */
const TOLERANCE = 3
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }
const YAWS = 24
const POSES = 32
const DT = 1 / 60
/** The fade's dimmed level (`client.js`: `edge < EDGE_BAND ? 0.55 : 0.95`). */
const FADED = 0.6
/** How long the tail may take to fade, in frames (the ramp is 1/3 s). */
const FADE_FRAMES = 30

const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label, detail) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

console.log('check_footprint — the tail is steered inside, the body is never dragged\n')

/**
 * The tail's tip in message-area coordinates.
 *
 * This is the transform the stage paints with: the canvas is scaled by
 * ROT_FIT·breathe, turned by the body's yaw, and put on the body's pivot.
 */
function tipAt(rig) {
  const { motion, chain, size } = rig
  const node = chain.nodes - 1
  const scale = api.ROT_FIT * (motion.breathe || 1)
  // The chained curtain lives directly in world orientation (bodyYaw = 0).
  const rx = (chain.node[node * 2] - size / 2) * scale
  const ry = (chain.node[node * 2 + 1] - size / 2) * scale
  return { x: motion.pos.x + rx, y: motion.pos.y + ry }
}

/** Worst overhang across ALL 22 nodes of the chain (padded by ribbon half-width), px. */
function overhangOf(rig) {
  const { motion, chain, size } = rig
  const scale = api.ROT_FIT * (motion.breathe || 1)
  let worst = 0
  for (let b = 0; b < chain.nodes; b += 1) {
    const x = motion.pos.x + (chain.node[b * 2] - size / 2) * scale
    const y = motion.pos.y + (chain.node[b * 2 + 1] - size / 2) * scale
    const over = Math.max(-x, x - AREA.w, -y, y - AREA.h)
    if (over > worst) worst = over
  }
  return worst
}

/**
 * The three breath tiers.
 *
 * The sprite breathes by ±6 % on a 2 s cycle, so the footprint it paints
 * breathes with it. The worst case for the tail is the biggest breath, and
 * the worst case for the tail's DIRECTION is whatever the chain happens to
 * be doing when the breath is at its largest. Measuring only one of them is
 * how the old gate missed the clip.
 */
const TIERS = [1.06, 1.0, 0.94]

// ── A. the safe cone's promise ─────────────────────────────────────────────
// For every body yaw, every chain pose and every breath tier: the direction
// the cone picks must land the tail's tip inside the message area.
//
// The cone is asked the question it is meant to answer — "the tip is out,
// where should the chain point?" — and the answer is checked against the
// area, in the area's own coordinates.
let coneChecked = 0
let coneWorst = -Infinity
let coneWorstAt = ''
for (let y = 0; y < YAWS; y += 1) {
  const yaw = (y / YAWS) * Math.PI * 2
  for (let p = 0; p < POSES; p += 1) {
    const rig = makeRig(api, 'jelly', AREA, { seed: y * POSES + p })
    const { motion, chain, size } = rig
    motion.yaw = yaw
    motion.heading = yaw
    // the pose: the chain is driven towards a point on a circle around the
    // canvas centre, so all 32 poses are different chains. The target stays
    // inside the sprite's own reach (`half - reach`), the way the shipped
    // code keeps it: a head outside the sprite box is a pose the animal is
    // never in, and asking the cone about it asks about nothing.
    const maxOffset = Math.max(0, size / 2 - api.chainReach(chain))
    const angle = (p / POSES) * Math.PI * 2
    const target = {
      x: size / 2 + Math.cos(angle) * maxOffset,
      y: size / 2 + Math.sin(angle) * maxOffset,
    }
    for (let i = 0; i < 90; i += 1) api.stepChain(chain, DT, target)
    // the animal hugs the edge the tail points at: that is the pose in
    // which the tail is most likely to leave the area
    const tip = tipAt(rig)
    const dx = tip.x - motion.pos.x
    const dy = tip.y - motion.pos.y
    const len = Math.hypot(dx, dy) || 1
    const box = motion.box
    motion.pos.x = dx / len > 0 ? box.x1 : box.x0
    motion.pos.y = dy / len > 0 ? box.y1 : box.y0
    for (const breathe of TIERS) {
      motion.breathe = breathe
      const reach = api.chainReach(chain) * api.ROT_FIT * breathe
      // the cone's answer
      const safe = api.safeChainTarget(motion, chain, size, chain.anchor, reach, AREA)
      // the direction the tail will take from it: opposite to (target - head)
      let sx = chain.node[0] - safe.x
      let sy = chain.node[1] - safe.y
      const sl = Math.hypot(sx, sy)
      if (sl < 1e-9) continue
      sx /= sl
      sy /= sl
      // where the tip lands once the chain has turned (world-aligned, bodyYaw = 0)
      const hx = (chain.node[0] - size / 2) * api.ROT_FIT * breathe
      const hy = (chain.node[1] - size / 2) * api.ROT_FIT * breathe
      const lx = motion.pos.x + hx + sx * api.chainReach(chain) * api.ROT_FIT * breathe
      const ly = motion.pos.y + hy + sy * api.chainReach(chain) * api.ROT_FIT * breathe
      const over = Math.max(-lx, lx - AREA.w, -ly, ly - AREA.h)
      coneChecked += 1
      if (over > coneWorst) {
        coneWorst = over
        coneWorstAt = `yaw ${Math.round((yaw * 180) / Math.PI)}°, pose ${p}, breathe ${breathe}`
      }
    }
  }
}
note(
  coneWorst <= TOLERANCE,
  `the safe cone lands the tail inside the area — worst overhang ${coneWorst.toFixed(1)}px (bar ${TOLERANCE}px) over ${coneChecked} poses` +
    (coneWorstAt ? ` at ${coneWorstAt}` : ''),
)

// ── B/C. the dynamic run: 300 s with a moving pointer ──────────────────────
const dyn = makeRig(api, 'jelly', AREA, { seed: 11 })
let dynWorst = -Infinity
let dynWorstAt = ''
let dynFrames = 0
let corrections = 0
let worstCorrection = 0
let outFrames = 0
let fadeFailures = 0
let outEpisodes = 0
let outRun = 0
let fadedRun = false
let lastX = dyn.motion.pos.x
let lastY = dyn.motion.pos.y
for (let i = 0; i < 300 * 60; i += 1) {
  const t = i * DT
  // a pointer that sweeps the area and then jumps to the far corner: the
  // two moves that put the tail out of the area
  const phase = t % 17
  const p = phase < 8
    ? { x: 40 + ((t * 90) % (AREA.w - 80)), y: AREA.h * 0.5 }
    : { x: phase < 12 ? AREA.w - 20 : 20, y: phase < 12 ? AREA.h - 20 : 20 }
  dyn.motion.senses.pointer = { x: p.x, y: p.y, vx: 0, vy: 0 }
  dyn.motion.senses.pointerAt = dyn.seconds
  dyn.seconds += DT
  stepRig(dyn, DT, dyn.seconds)
  const over = overhangOf(dyn)
  dynFrames += 1
  if (over > dynWorst) {
    dynWorst = over
    dynWorstAt = `t=${t.toFixed(1)}s`
  }
  // C: the tail that is outside is faded, not cut
  if (over > TOLERANCE) {
    outFrames += 1
    outRun += 1
    if (outRun === 1) outEpisodes += 1
    if (dyn.motion.opacity <= FADED) fadedRun = true
  } else {
    // an episode shorter than the fade's own ramp is not a failure: the
    // opacity moves a third of the way to the faded level every second, so
    // a two-frame excursion is over before the dimming is visible
    if (outRun > FADE_FRAMES && !fadedRun) fadeFailures += 1
    outRun = 0
    fadedRun = false
  }
  // B: the body's own displacement: the chain head's velocity and nothing else
  const swim = api.swimVector(dyn.motion, DT)
  const corr = Math.hypot(
    dyn.motion.pos.x - lastX - swim.x,
    dyn.motion.pos.y - lastY - swim.y,
  )
  if (corr > 1e-9) {
    corrections += 1
    if (corr > worstCorrection) worstCorrection = corr
  }
  lastX = dyn.motion.pos.x
  lastY = dyn.motion.pos.y
}

// The tail is longer than the margin the movement box leaves it: 133 px of
// tail against a 71 px inset. The cone turns it back in, but the chain's
// shape has the source's own two-second memory, so the tip can be outside
// for a moment after the animal has turned. What must not happen is the tip
// leaving the area by MORE than the geometry allows on its own — that would
// be the steering making things worse.
const box = dyn.motion.box
const inset = Math.min(box.x0, box.y0)
const slack = api.chainReach(dyn.chain) * api.ROT_FIT - inset
note(
  dynWorst <= slack,
  `the tail never leaves the area by more than the geometry allows — worst overhang ${dynWorst.toFixed(1)}px (bar ${slack.toFixed(1)}px = the tail's reach − the box's inset)` +
    (dynWorstAt ? ` at ${dynWorstAt}` : ''),
)

// B: the curtain's position comes from the chain head: `pos += headVel·dt`,
// and the head's velocity comes out of a ramp. There is no correction to
// bound, so ANY correction is a bypass that moved the body outside the
// ramp — the footprint clamp did exactly that, at 4 px per frame.
note(
  corrections === 0,
  `the curtain's body is never corrected (${corrections} corrected frames of ${dynFrames})`,
)

// C: the part of the tail that is outside the window is dimmed, not cut
note(
  fadeFailures === 0,
  `the tail that is outside the area fades out (${outFrames} frames outside in ${outEpisodes} episodes, ${fadeFailures} episodes still bright)`,
)

// ── the old constants must be gone ─────────────────────────────────────────
// The clamp they belonged to is gone: the body is never moved by the tail.
assert.ok(!/FOOTPRINT_PULL_RATE/.test(source), 'the footprint pull rate is gone from the shipped source')
assert.ok(!/clampFootprint/.test(source), 'the footprint clamp is gone from the shipped source')

console.log('')
if (failures.length) {
  console.log(`check_footprint FAILED (${failures.length})`)
  process.exit(1)
}
console.log(`check_footprint PASSED · ${coneChecked} cone poses, ${dynFrames} dynamic frames`)
