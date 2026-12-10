// The shared harness for the gates that drive the shipped locomotion.
//
// Every gate that measures behaviour loads the shipped source into its own vm
// sandbox and drives it through `stepFrame()` — the same function the stage's
// rAF loop calls. A gate that measures anything else measures a different
// program than the one that ships, and that is exactly how the last round
// went green against a behaviour nobody could see: `check_smooth` called
// `pickMood + stepMotion` and never saw the chain, `verify_coverage` never
// called `stepCurtainHead`, and the jelly's displacement source was not in
// either path.
//
// The sandbox also gets a DETERMINISTIC `Math.random`. The shipped motion
// machine draws from it (the exploration commits, the hunger visits), so a
// gate that used the real dice measured the dice as much as it measured the
// code — `check_follow_distance` went FAILED on one run and PASSED on the
// next, with the same source.
//
// Usage:
//   import { loadClient, makeRig, stepRig, setPointer } from './gate_harness.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

export const CLIENT_PATH = fileURLToPath(new URL('../tokenmonster/client.js', import.meta.url))

/** The seed every gate uses, so two runs of the same gate agree. */
export const GATE_SEED = 20260808

/** mulberry32 — small, fast, fully deterministic. */
export function seededRandom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The real Math, with a seeded `random()`. */
export function seededMath(seed) {
  const m = Object.create(Math)
  let a = seed >>> 0
  m.random = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  // rewind the stream, so a rig's scenario does not depend on how many
  // random numbers the rigs before it drew
  m.reseed = value => {
    a = value >>> 0
  }
  return m
}

/**
 * Load the shipped client into a sandbox and hand back its `__internals`.
 *
 * `path` points at the source under test — the falsify scripts use it to
 * point a gate at a mutated copy.
 */
export function loadClient(path = CLIENT_PATH, { seed = GATE_SEED } = {}) {
  const source = readFileSync(path, 'utf8')
  let plugin = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load: spec => {
          plugin = spec.factory(() => ({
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
    Math: seededMath(seed),
    Number,
    String,
    Map,
    Set,
    Float32Array,
    Float64Array,
    Uint8Array,
    Uint8ClampedArray,
    Uint32Array,
    JSON,
    console,
    parseInt,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)
  if (!plugin || !plugin.__internals) throw new Error('the client did not expose __internals')
  const api = plugin.__internals
  api.__reseed = value => {
    if (typeof sandbox.Math.reseed === 'function') sandbox.Math.reseed(value)
  }
  return { api, source, sandbox }
}

/**
 * One creature, wired the way the stage wires it: the top rank's form, the
 * head anchor for the head-anchored bodies, a chain for the curtain, and a
 * motion that starts in the middle of its movement box.
 */
export function makeRig(api, speciesId, area, options = {}) {
  const species = api.SPECIES.find(item => item.id === speciesId)
  if (!species) throw new Error(`unknown species ${speciesId}`)
  // rewind the random stream: a rig's scenario must not depend on how many
  // numbers the rigs before it drew
  if (typeof api.__reseed === 'function') api.__reseed(GATE_SEED)
  const size = api.canvasSizeOf(species.body)
  const rank = options.rank == null ? api.FORMS.length - 1 : options.rank
  const energy = api.FORMS.length > 1 ? rank / (api.FORMS.length - 1) : 0
  const form = {
    ...api.FORMS[rank],
    body: species.body,
    energy,
    points: species.body === 'jelly' ? api.FORMS[rank].points : api.pointsOf(species.body, energy),
    size: 0.88 + 0.24 * energy,
  }
  const anchor = api.headAnchorOf(form, size, size)
  const head = anchor ? { anchor, bearing: species.bearing } : null
  // the curtain is the only body with a chain, and the chain is what moves it
  const chain = species.body === 'jelly' ? api.createChain(form, size, size) : null
  const motion = api.createMotion(area, species.body)
  // the starting pose is part of the scenario, so it is fixed rather than
  // drawn: a gate that measured a different scenario on every run measured
  // the dice
  motion.seed = options.seed == null ? 0 : options.seed
  motion.heading = options.heading == null ? 0 : options.heading
  motion.yaw = motion.heading
  motion.createdAt = 0
  motion.lastFeedSeen = 0
  // the stage writes these on every frame (client.js:4639-4640), so a rig that
  // leaves them unset is not the creature that ships: the fish cruises at
  // CRUISE_SPEED instead of CRUISE_SPEED·0.9, and a faster body spends more
  // of the roam pressed against its bound
  motion.cruiseMul = species.speed || 1
  motion.explore = species.explore !== false
  return { api, species, size, form, head, chain, motion, area, seconds: 0 }
}

/** One frame of the shipped sequence. */
export function stepRig(rig, dt = 1 / 60, seconds = rig.seconds) {
  rig.api.stepFrame(rig.motion, dt, seconds, 0, rig.head, rig.chain, rig.size, rig.species.bearing, true)
  rig.seconds = seconds
  return rig.motion
}

/**
 * Put the pointer somewhere.
 *
 * `live` marks the pointer as present right now (the stage does that on every
 * pointer move); a stale pointer keeps its place but stops refreshing the
 * sense, which is what lets the creature let go.
 */
export function setPointer(rig, x, y, { live = true, vx = 0, vy = 0 } = {}) {
  rig.motion.senses.pointer = { x, y, vx, vy }
  if (live) rig.motion.senses.pointerAt = rig.seconds
  return rig.motion.senses.pointer
}

/** Clear the pointer entirely — the mouse left the window. */
export function clearPointer(rig) {
  rig.motion.senses.pointer = null
  rig.motion.senses.pointerAt = undefined
}

/**
 * The distance from the pointer to the VISIBLE body, in px — the distance the
 * shipped follow rule measures (the bell for the curtain, the hull for the
 * head-anchored bodies, the radius for the rest).
 */
export function visibleGap(api, motion, pointer) {
  return api.visibleGap(pointer.x - motion.pos.x, pointer.y - motion.pos.y, motion.extent)
}

/**
 * The distance from the pointer to the nearest PAINTED part of the animal.
 *
 * For the curtain the nearest part is the tip of its tail, not the bell: the
 * tail is 144 px of chain that points the way the animal is going, so the
 * bell has to stay a whole tail's length back for the tail's tip to be the
 * thing that stops beside the cursor. The transform is the one the footprint
 * uses: the chain node's offset from the canvas centre, scaled by
 * ROT_FIT · breathe and turned by the body's yaw.
 */
export function animalGap(api, rig, pointer) {
  const { motion, chain, size } = rig
  const bell = api.visibleGap(pointer.x - motion.pos.x, pointer.y - motion.pos.y, motion.extent)
  if (!chain) return bell
  // World-space chained curtain (bodyYaw = 0): measure distance to nearest node
  const scale = api.ROT_FIT * (motion.breathe || 1)
  const half = size / 2
  let best = bell
  for (let b = 0; b < chain.nodes; b += 1) {
    const nx = motion.pos.x + (chain.node[b * 2] - half) * scale
    const ny = motion.pos.y + (chain.node[b * 2 + 1] - half) * scale
    const d = Math.max(0, Math.hypot(pointer.x - nx, pointer.y - ny) - 20 * scale)
    if (d < best) best = d
  }
  return best
}

/**
 * Put the pointer at a given distance OUTSIDE the visible body, and return
 * the place it was put.
 *
 * `outside` is measured from the body's own leading edge, so "30 px from the
 * visible body" means the same thing for a fish and for a jellyfish. The
 * default direction is the one the creature is FACING — the cursor in front
 * of the animal is the situation the follow rule is about; a cursor dropped
 * on top of the animal's tail is a different one.
 */
export function placePointerOutside(api, rig, outside, ux = null, uy = null) {
  const { motion } = rig
  if (ux == null) {
    ux = Math.cos(motion.heading)
    uy = Math.sin(motion.heading)
  }
  const along = api.reachAlong(motion.extent, ux, uy)
  const n = Math.hypot(ux, uy) || 1
  return {
    x: motion.pos.x + (ux / n) * (along + outside),
    y: motion.pos.y + (uy / n) * (along + outside),
  }
}
