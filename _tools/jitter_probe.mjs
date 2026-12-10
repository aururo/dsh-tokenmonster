// Jitter and roaming-area probe for the TokenMonster client.
//
// Why this exists
// ---------------
// Two complaints came out of a real-machine run:
//   · the creature still jitters;
//   · it stays in the lower part of the message area and never goes up.
//
// Both are quantitative, so both are measured here on the *shipped* code:
// the real `stepMotion()` / `pickMood()` are driven at 60 fps with the real
// interaction senses (a pointer path a human would produce, hunger after
// five minutes without a feed) and the trajectory is scored.
//
// What it reports per scenario
//   · step      — per-frame displacement: p50 / p95 / p99 / max, and how many
//                 frames jumped further than a few frames' worth of cruising
//                 (the cruise is 20 px/s ⇒ 0.33 px per frame, so a 4 px step
//                 means the body moved twelve frames' worth in one frame)
//   · turn      — heading change per second, p99
//   · moods     — how often the interaction mood changed
//   · where     — the share of the time spent in the lower third of the
//                 movement box, and the mean height
//
// Usage: node _tools/jitter_probe.mjs [seconds]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const SECONDS = Number(process.argv[2] || 900)
const DT = 1 / 60
const CANVAS = 150
const TAU = Math.PI * 2

/**
 * Two areas.
 *
 * `message` is the host's message column (783×300) — the area the coverage
 * gate uses.
 *
 * `host` is what the real machine actually measures: the host's scroll body
 * (`[data-conversation-scroll]`) holds the transcript **and** the composer
 * seat, so its rect runs from the top of the column to the bottom of the
 * composer — about 1240×810. The movement box is then inset 65.55 px, and
 * its lower part sits behind the composer.
 */
const AREAS = [
  { name: 'message 783×300', w: 783, h: 300, composerH: 0 },
  // The host's scroll body holds the transcript AND the composer seat, so the
  // bottom ~180 px of the area is the input box itself — whatever the creature
  // does down there is behind the composer and invisible to the user.
  { name: 'host column 1240×810', w: 1240, h: 810, composerH: 180 },
]

/**
 * Optional area filter: `node jitter_probe.mjs 900 host` runs only the real
 * machine's column, `... 900 message` only the transcript-sized one. The
 * probe writes its report to `_tools/out/jitter_probe_<area>.txt` as UTF-8,
 * because a long run's stdout does not survive a background task.
 */
const AREA_FILTER = (process.argv[3] || '').toLowerCase()
const AREA_TAG = AREA_FILTER === 'host' ? 'host' : AREA_FILTER === 'message' ? 'message' : 'all'
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out')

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
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))
  return sorted[index]
}

const wrap = value => ((value + Math.PI * 3) % TAU) - Math.PI

/**
 * A pointer path a human would produce: a slow drift across the message
 * area (≈120 px/s, under the 200 px/s "slow" threshold the curiosity mood
 * wants) plus a fast sweep every eight seconds (over the 900 px/s startle
 * threshold).
 */
function pointerAt(t, area) {
  const slowX = area.w * 0.5 + 180 * Math.sin(0.21 * t)
  const slowY = area.h * 0.5 + 70 * Math.sin(0.37 * t + 1.1)
  const flick = t % 8
  const flickStrength = flick < 0.25 ? (0.25 - flick) * 900 : 0
  return {
    x: slowX + flickStrength * 6,
    y: slowY - flickStrength * 2.2,
  }
}

function run(species, scenario, areaSpec) {
  const AREA = { x: 0, y: 0, w: areaSpec.w, h: areaSpec.h, measured: true }
  const motion = api.createMotion(AREA)
  motion.cruiseMul = species.speed || 1
  motion.explore = species.explore !== false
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
  const head = anchor ? { anchor, bearing: species.bearing } : null

  // hunger: the creature has not been fed for a long time
  if (scenario.hungry) {
    motion.lastFeedSeen = 0
    motion.createdAt = 0
  }

  const steps = []
  const turns = []
  const heights = []
  let moodChanges = 0
  let lastMood = null
  let lastHeading = motion.heading
  let lastX = motion.pos.x
  let lastY = motion.pos.y
  let atEdgeSpikes = 0
  let behindComposer = 0

  const frames = Math.round(SECONDS / DT)
  for (let i = 0; i < frames; i += 1) {
    const seconds = i * DT
    if (scenario.pointer) {
      const now = pointerAt(seconds, AREA)
      const prev = pointerAt(Math.max(0, seconds - DT), AREA)
      motion.senses.pointer = {
        x: now.x,
        y: now.y,
        vx: (now.x - prev.x) / DT,
        vy: (now.y - prev.y) / DT,
      }
      motion.senses.pointerAt = seconds
    }
    // typing: the host re-arms `typedUntil` on every keystroke, so a typist
    // keeps the anticipate mood alive indefinitely
    if (scenario.typing && seconds % 1 < DT) {
      motion.senses.typedUntil = seconds + 2
    }
    api.pickMood(motion, seconds)
    const mood = motion.mood ? motion.mood.kind : null
    if (mood !== lastMood) {
      if (lastMood !== null) moodChanges += 1
      lastMood = mood
    }
    // feeding: a meal every `feedEvery` seconds, in the host's own unit (ms)
    const feedAt = scenario.feedEvery && seconds > 0 && seconds % scenario.feedEvery < DT
      ? seconds * 1000
      : 0
    api.stepMotion(motion, DT, seconds, feedAt, head)
    const step = Math.hypot(motion.pos.x - lastX, motion.pos.y - lastY)
    steps.push(step)
    const cruise = 20 * (species.speed || 1) * DT
    if (step > cruise * 6) {
      // a spike while the body is pinned against the movement box is the
      // clamp teleporting it; anywhere else it is something else
      const near =
        Math.min(motion.pos.x - motion.box.x0, motion.box.x1 - motion.pos.x,
                 motion.pos.y - motion.box.y0, motion.box.y1 - motion.pos.y) < 4
      if (near) atEdgeSpikes += 1
    }
    turns.push(Math.abs(wrap(motion.heading - lastHeading)) / DT)
    heights.push(motion.pos.y)
    if (areaSpec.composerH && motion.pos.y > areaSpec.h - areaSpec.composerH) behindComposer += 1
    lastHeading = motion.heading
    lastX = motion.pos.x
    lastY = motion.pos.y
  }

  const box = motion.box
  const third = (box.y1 - box.y0) / 3
  const lowerShare = heights.filter(y => y > box.y1 - third).length / heights.length
  const meanY = heights.reduce((a, b) => a + b, 0) / heights.length
  const cruise = 20 * (species.speed || 1) * DT

  return {
    p50: percentile(steps, 0.5),
    p95: percentile(steps, 0.95),
    p99: percentile(steps, 0.99),
    max: Math.max(...steps),
    spikes: steps.filter(s => s > cruise * 6).length,
    spikesPerMinute: (steps.filter(s => s > cruise * 6).length / SECONDS) * 60,
    atEdgeSpikesPerMinute: (atEdgeSpikes / SECONDS) * 60,
    turnP99: percentile(turns, 0.99),
    turnMax: Math.max(...turns),
    moodsPerMinute: (moodChanges / SECONDS) * 60,
    lowerShare,
    behindShare: behindComposer / heights.length,
    meanY,
    box: { y0: box.y0, y1: box.y1 },
  }
}

const SPECIES = api.SPECIES
const SCENARIOS = [
  { name: 'quiet (no pointer, not hungry)', pointer: false, hungry: false },
  { name: 'pointer (a hand in the message area)', pointer: true, hungry: false },
  { name: 'hungry (five minutes without a feed)', pointer: false, hungry: true },
  { name: 'pointer + hungry', pointer: true, hungry: true },
  { name: 'typing (the user is at the keyboard)', pointer: false, hungry: false, typing: true },
  { name: 'feeding (a meal every 60 s)', pointer: false, hungry: false, feedEvery: 60 },
  { name: 'typing + feeding', pointer: false, hungry: false, typing: true, feedEvery: 60 },
]

const lines = []
const say = text => {
  lines.push(text)
  console.log(text)
}

say(`jitter_probe — ${SECONDS}s per case\n`)
say(
  '  area            species   scenario                       step p50/p95/p99/max (px)  spikes/min (at edge)  turn p99 (°/s)  moods/min  bottom-third  behind-composer  mean y',
)

for (const areaSpec of AREAS) {
  if (AREA_FILTER && !areaSpec.name.toLowerCase().includes(AREA_FILTER)) continue
  for (const species of SPECIES) {
    for (const scenario of SCENARIOS) {
      const r = run(species, scenario, areaSpec)
      say(
        `  ${areaSpec.name.padEnd(15)} ${species.id.padEnd(9)} ${scenario.name.padEnd(30)} ` +
          `${r.p50.toFixed(2)}/${r.p95.toFixed(2)}/${r.p99.toFixed(2)}/${r.max.toFixed(1)}` +
          `        ${r.spikesPerMinute.toFixed(1).padStart(5)} (${r.atEdgeSpikesPerMinute.toFixed(1).padStart(5)})      ` +
          `${((r.turnP99 * 180) / Math.PI).toFixed(0).padStart(8)}      ` +
          `${r.moodsPerMinute.toFixed(1).padStart(6)}     ` +
          `${(r.lowerShare * 100).toFixed(0).padStart(6)}%      ` +
          `${(r.behindShare * 100).toFixed(0).padStart(6)}%       ` +
          `${r.meanY.toFixed(0).padStart(5)}  (box y ${r.box.y0.toFixed(0)}–${r.box.y1.toFixed(0)})`,
      )
    }
  }
  say('')
}

mkdirSync(OUT_DIR, { recursive: true })
const outFile = path.join(OUT_DIR, `jitter_probe_${AREA_TAG}.txt`)
writeFileSync(outFile, lines.join('\n') + '\n', 'utf8')
console.log(`\nreport written to ${outFile}`)

Math.random = realRandom
