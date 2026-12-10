// Smoothness probe for the TokenMonster client.
//
// What it measures
// -----------------
// The position is already continuous: the hard clamp that used to teleport
// the head is gone (v2.12.0). What is left is the velocity — the swim has
// speed steps, turn-rate steps and pull-in steps, and the eye reads those
// as "not smooth".
//
// So the probe measures the SECOND derivative of the position, and the
// second derivative of the body's own rotation:
//
//   v      — the velocity of the body, px/s
//   dV     — |v(n) − v(n−1)|, px/s per frame: the velocity's own step
//   turn   — the heading rate, °/s
//   dTurn  — |turn(n) − turn(n−1)|, °/s per frame
//   yaw    — the body's own rotation rate, °/s
//   dYaw   — |yaw(n) − yaw(n−1)|, °/s per frame
//   stall  — a frame where the body barely moves
//
// Every step is attributed to the state it happened in, EXCLUSIVELY — one
// cause per frame, in this priority order:
//
//   1. mood     — the mood changed: the speed multiplier switched, the
//                 target jumped, or the mood ended
//   2. clamp    — the position was clamped against the movement box, or
//                 released from it
//   3. wallEdge — the body entered or left the wall band (the push gate's
//                 binary switch)
//   4. pull     — the head was pulled in (the body's own bound moved under
//                 it)
//   5. wall     — inside the wall band, but not on its edge
//   6. other    — none of the above
//
// The attribution is exclusive on purpose: the old probe counted a frame
// under mood AND wall AND pull at the same time, so the three numbers
// could not be added up and nothing could be concluded from them.
//
// The attribution is also only counted for the frames that are actually
// EVENTS — a velocity step above DV_EVENT, a rate step above RATE_EVENT —
// because the ordinary turning of a swimming body is a step too, and it
// would drown out the events in the average.
//
// Everything runs on the shipped code: the real stepMotion() / pickMood()
// driven at 60 fps.
//
// Usage:
//   node _tools/smooth_probe.mjs [seconds] [area: all|host|message] [head|nohead]
//
// Environment:
//   TM_CLIENT   — the client.js to drive (default: the shipped one)
//   TM_SPECIES  — a comma-separated list of species ids to run
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const CLIENT = process.env.TM_CLIENT || fileURLToPath(new URL('../tokenmonster/client.js', import.meta.url))
const source = readFileSync(CLIENT, 'utf8')
const SECONDS = Number(process.argv[2] || 900)
const DT = 1 / 60
const CANVAS = 150
const TAU = Math.PI * 2

const AREAS = [
  { name: 'message 783×300', w: 783, h: 300 },
  { name: 'host column 1240×810', w: 1240, h: 810 },
]
// `all` (or an empty argument) means every area; anything else is matched
// as a substring of the area's name
const AREA_ARG = (process.argv[3] || '').toLowerCase()
const AREA_FILTER = AREA_ARG === 'all' ? '' : AREA_ARG
const HEAD_MODE = (process.argv[4] || 'head').toLowerCase()
const SPECIES_FILTER = (process.env.TM_SPECIES || '')
  .split(',')
  .map(part => part.trim())
  .filter(Boolean)

/**
 * A velocity step worth calling an event, px/s per frame.
 *
 * The swim moves the body about a third of a pixel per frame, so 3 px/s
 * (0.05 px per frame) is a fifth of one swim step — below that the body is
 * just turning.
 */
const DV_EVENT = 3
/**
 * A rate step worth calling an event, °/s per frame.
 *
 * A body turning at 200 °/s changes its rate by 30 °/s in half a frame
 * without anything visibly snapping; the old code changed it by up to
 * 441 °/s in one frame.
 */
const RATE_EVENT = 30

/**
 * The swim alone cannot move the body further than this in one frame, so a
 * bigger step is the pull-in moving the head.
 *
 * The bound is the shipped constant: CRUISE_SPEED 20 px/s × the slowest
 * factor 1 × the fastest mood 2.2 × the fastest species 0.9 → 39.6 px/s,
 * plus the scroll current's 12 px/s → 51.6 px/s → 0.86 px per frame.
 */
const PULL_STEP = 0.9

// deterministic randomness, so two runs of the same case are comparable
let seed = 20261206
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const realRandom = Math.random
Math.random = random

const mod = { factory: null }
const sandbox = {
  window: {
    __ModuleLoader__: {
      load: spec => {
        mod.factory = spec.factory(() => ({
          createElement: () => null,
          useEffect() {},
          useRef: () => ({ current: null }),
          useState: v => [v, () => {}],
        }))
      },
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    devicePixelRatio: 2,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
  },
  document: {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    documentElement: {},
    querySelector: () => null,
  },
  navigator: { language: 'zh-CN' },
  performance,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  Math,
  Number,
  String,
  Map,
  Set,
  Float32Array,
  JSON,
  console,
  parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.factory.__internals

const percentile = (values, q) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * values.length)))
  return sorted[index]
}
const wrap = value => ((value + Math.PI * 3) % TAU) - Math.PI

function pointerAt(t, area) {
  const slowX = area.w * 0.5 + 180 * Math.sin(0.21 * t)
  const slowY = area.h * 0.5 + 70 * Math.sin(0.37 * t + 1.1)
  const flick = t % 8
  const flickStrength = flick < 0.25 ? (0.25 - flick) * 900 : 0
  return { x: slowX + flickStrength * 6, y: slowY - flickStrength * 2.2 }
}

const CAUSES = ['mood', 'clamp', 'wallEdge', 'pull', 'wall', 'other']

function run(species, scenario, areaSpec, withHead) {
  const AREA = { x: 0, y: 0, w: areaSpec.w, h: areaSpec.h, measured: true }
  const motion = api.createMotion(AREA)
  motion.cruiseMul = species.speed || 1
  motion.explore = species.explore !== false
  // The harness clock starts at zero: `createdAt` must agree with the
  // seconds the probe feeds, or the feed never registers (the shipped
  // client uses performance.now() on both sides, and the probe's sandbox
  // `performance` is the real one — a clock of ~12 000 s against a feed
  // at 60 s means the feed is never "newer than the last one seen").
  motion.createdAt = 0
  motion.lastFeedSeen = 0
  const rank = api.FORMS.length - 1
  const energy = rank / (api.FORMS.length - 1)
  const form = {
    ...api.FORMS[rank],
    body: species.body,
    energy,
    points: species.body === 'jelly' ? api.FORMS[rank].points : api.pointsOf(species.body, energy),
    size: 0.88 + 0.24 * energy,
  }
  const anchor = api.headAnchorOf(form, CANVAS, CANVAS)
  const head = withHead && anchor ? { anchor, bearing: species.bearing } : null

  const vel = []
  const dvec = []
  const dturn = []
  const dyaw = []
  let stalls = 0

  // attribution: the total |Δ| each cause owns, and how many frames it owned
  const share = { mood: 0, clamp: 0, wallEdge: 0, pull: 0, wall: 0, other: 0 }
  const frames = { mood: 0, clamp: 0, wallEdge: 0, pull: 0, wall: 0, other: 0 }
  // the event rates, independent of the attribution
  let moodSwitches = 0
  let wallEdges = 0
  let pullFrames = 0
  let clampFrames = 0
  let dvEvents = 0
  let dTurnEvents = 0
  let dYawEvents = 0
  let worst = { d: 0, cause: '—', mood: '—', inset: 0, pulling: false }
  let worstTurn = 0
  let worstYaw = 0

  let lastMood = null
  let lastHeading = motion.heading
  let lastYaw = motion.yaw
  let lastX = motion.pos.x
  let lastY = motion.pos.y
  let lastVX = 0
  let lastVY = 0
  let lastTurn = 0
  let lastYawRate = 0
  let lastInBand = false
  let lastAtBound = false
  let lastPulling = false

  const frameCount = Math.round(SECONDS / DT)
  for (let i = 0; i < frameCount; i += 1) {
    const seconds = i * DT
    if (scenario.pointer) {
      const now = pointerAt(seconds, AREA)
      const prev = pointerAt(Math.max(0, seconds - DT), AREA)
      motion.senses.pointer = { x: now.x, y: now.y, vx: (now.x - prev.x) / DT, vy: (now.y - prev.y) / DT }
      motion.senses.pointerAt = seconds
    }
    if (scenario.typing && seconds % 1 < DT) motion.senses.typedUntil = seconds + 2
    const moodBefore = motion.mood ? motion.mood.kind : null
    api.pickMood(motion, seconds)
    const moodPicked = motion.mood ? motion.mood.kind : null
    const feedAt = scenario.feedEvery && seconds > 0 && seconds % scenario.feedEvery < DT ? seconds * 1000 : 0
    api.stepMotion(motion, DT, seconds, feedAt, head)
    const moodAfter = motion.mood ? motion.mood.kind : null

    const vx = (motion.pos.x - lastX) / DT
    const vy = (motion.pos.y - lastY) / DT
    const speed = Math.hypot(vx, vy)
    const dv = Math.hypot(vx - lastVX, vy - lastVY)
    const turnRate = (wrap(motion.heading - lastHeading) / DT) * (180 / Math.PI)
    const dturnStep = Math.abs(turnRate - lastTurn)
    const yawRate = (wrap(motion.yaw - lastYaw) / DT) * (180 / Math.PI)
    const dyawStep = Math.abs(yawRate - lastYawRate)

    vel.push(speed)
    dvec.push(dv)
    dturn.push(dturnStep)
    dyaw.push(dyawStep)
    if (speed < 20 * (species.speed || 1) * 0.2) stalls += 1

    // ── the state of this frame ──
    const box = motion.box
    const inset = Math.min(
      motion.pos.x - box.x0, box.x1 - motion.pos.x,
      motion.pos.y - box.y0, box.y1 - motion.pos.y,
    )
    const inBand = inset < motion.band
    const atBound =
      motion.pos.x === box.x0 - 2 || motion.pos.x === box.x1 + 2 ||
      motion.pos.y === box.y0 - 2 || motion.pos.y === box.y1 + 2
    const pulling = !!motion.pulling
    const moved = Math.hypot(motion.pos.x - lastX, motion.pos.y - lastY)

    const moodSwitched = moodPicked !== moodBefore || moodAfter !== moodPicked
    if (moodSwitched) moodSwitches += 1
    const bandEdge = inBand !== lastInBand
    if (bandEdge) wallEdges += 1
    if (pulling) pullFrames += 1
    if (atBound || (lastAtBound && !atBound)) clampFrames += 1

    // ── the exclusive attribution, for the EVENT frames only ──
    if (dv > DV_EVENT) {
      dvEvents += 1
      let cause = 'other'
      if (moodSwitched) cause = 'mood'
      else if (atBound || (lastAtBound && !atBound)) cause = 'clamp'
      else if (bandEdge) cause = 'wallEdge'
      else if (pulling !== lastPulling || moved > PULL_STEP) cause = 'pull'
      else if (inBand) cause = 'wall'
      share[cause] += dv
      frames[cause] += 1

      if (dv > worst.d) {
        worst = { d: dv, cause, mood: moodAfter || '—', inset, pulling }
      }
    }
    if (dturnStep > RATE_EVENT) dTurnEvents += 1
    if (dyawStep > RATE_EVENT) dYawEvents += 1
    if (dturnStep > worstTurn) worstTurn = dturnStep
    if (dyawStep > worstYaw) worstYaw = dyawStep

    lastMood = moodAfter
    lastHeading = motion.heading
    lastYaw = motion.yaw
    lastX = motion.pos.x
    lastY = motion.pos.y
    lastVX = vx
    lastVY = vy
    lastTurn = turnRate
    lastYawRate = yawRate
    lastInBand = inBand
    lastAtBound = atBound
    lastPulling = pulling
  }

  const perMinute = count => (count / SECONDS) * 60
  const totalShare = CAUSES.reduce((sum, cause) => sum + share[cause], 0) || 1
  return {
    v50: percentile(vel, 0.5),
    v95: percentile(vel, 0.95),
    dv50: percentile(dvec, 0.5),
    dv95: percentile(dvec, 0.95),
    dv99: percentile(dvec, 0.99),
    dvMax: Math.max(...dvec),
    dvMean: dvec.reduce((a, b) => a + b, 0) / dvec.length,
    dturn95: percentile(dturn, 0.95),
    dturn99: percentile(dturn, 0.99),
    dturnMax: Math.max(...dturn),
    dyaw95: percentile(dyaw, 0.95),
    dyaw99: percentile(dyaw, 0.99),
    dyawMax: Math.max(...dyaw),
    share,
    totalShare,
    frames,
    moodSwitches: perMinute(moodSwitches),
    wallEdges: perMinute(wallEdges),
    pullFrames: perMinute(pullFrames),
    clampFrames: perMinute(clampFrames),
    dvEvents: perMinute(dvEvents),
    dTurnEvents: perMinute(dTurnEvents),
    dYawEvents: perMinute(dYawEvents),
    stallsPerMinute: perMinute(stalls),
    worst,
    worstTurn,
    worstYaw,
  }
}

const SPECIES = api.SPECIES.filter(species => !SPECIES_FILTER.length || SPECIES_FILTER.includes(species.id))
const SCENARIOS = [
  { name: 'quiet', pointer: false },
  { name: 'pointer', pointer: true },
  { name: 'hungry', pointer: false, hungry: true },
  { name: 'pointer + hungry', pointer: true, hungry: true },
  { name: 'typing', pointer: false, typing: true },
  { name: 'feeding', pointer: false, feedEvery: 60 },
  { name: 'typing + feeding', pointer: false, typing: true, feedEvery: 60 },
]

const lines = []
const say = text => {
  lines.push(text)
  console.log(text)
}

say(`smooth_probe — ${SECONDS}s per case · ${HEAD_MODE} · ${path.basename(CLIENT)}\n`)
say(
  '  area            species   scenario                    v p50/p95 (px/s)   dV p50/p95/p99/max (px/s per frame)  dTurn p95/p99/max (°/s per frame)   dYaw p95/p99/max (°/s per frame)   events/min: mood/wallEdge/pull/clamp   >3 px/s: n/min   >30°/s: turn/min yaw/min   stalls/min   worst dV (cause)',
)

for (const areaSpec of AREAS) {
  if (AREA_FILTER && !areaSpec.name.toLowerCase().includes(AREA_FILTER)) continue
  for (const species of SPECIES) {
    for (const scenario of SCENARIOS) {
      const r = run(species, scenario, areaSpec, HEAD_MODE !== 'nohead')
      const order = CAUSES.map(cause =>
        `${cause} ${((100 * r.share[cause]) / r.totalShare).toFixed(0)}%`).join('  ')
      say(
        `  ${areaSpec.name.padEnd(15)} ${species.id.padEnd(9)} ${scenario.name.padEnd(24)} ` +
          `${r.v50.toFixed(1).padStart(5)}/${r.v95.toFixed(1).padStart(5)}      ` +
          `${r.dv50.toFixed(2).padStart(5)}/${r.dv95.toFixed(2).padStart(5)}/${r.dv99.toFixed(2).padStart(5)}/${r.dvMax.toFixed(1).padStart(6)}` +
          `     ${r.dvMean.toFixed(2).padStart(5)}` +
          `     ${r.dturn95.toFixed(1).padStart(5)}/${r.dturn99.toFixed(1).padStart(5)}/${r.dturnMax.toFixed(1).padStart(5)}` +
          `    ${r.dyaw95.toFixed(1).padStart(5)}/${r.dyaw99.toFixed(1).padStart(5)}/${r.dyawMax.toFixed(1).padStart(5)}` +
          `     ${r.moodSwitches.toFixed(1).padStart(5)}/${r.wallEdges.toFixed(1).padStart(5)}/${r.pullFrames.toFixed(0).padStart(4)}/${r.clampFrames.toFixed(0).padStart(4)}` +
          `      ${r.dvEvents.toFixed(1).padStart(6)}` +
          `      ${r.dTurnEvents.toFixed(1).padStart(6)}/${r.dYawEvents.toFixed(1).padStart(5)}` +
          `     ${r.stallsPerMinute.toFixed(1).padStart(6)}` +
          `    ${r.worst.d.toFixed(1)} (${r.worst.cause})`,
      )
      say(`      ${order}`)
    }
  }
  say('')
}

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out')
mkdirSync(OUT_DIR, { recursive: true })
const outFile = path.join(OUT_DIR, `smooth_probe_${AREA_FILTER || 'all'}_${HEAD_MODE}_${path.basename(CLIENT, '.js')}.txt`)
writeFileSync(outFile, lines.join('\n') + '\n', 'utf8')
console.log(`\nreport written to ${outFile}`)

Math.random = realRandom
