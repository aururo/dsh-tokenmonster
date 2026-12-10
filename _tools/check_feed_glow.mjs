// The feed's coloured halo.
//
//   A. the click feeds — the SHIPPED pointerdown handler, driven with a real
//      pointer event, puts a feed in the store and keeps the pet's bond;
//   A2. end to end — the click goes on to the frame loop, and the vertices
//      the shipped stage submits wear the creature's own palette while the
//      halo burns;
//   B. the halo's envelope — three seconds, with a rise and a fall;
//   C. the feed's thick-ink pulse — alive (it was dead: FEED_MS is in
//      milliseconds and it was divided into an age in seconds);
//   E. the halo's colours in the shipped preparation — brighter on a dark
//      surface, untouched on a light one;
//   F. the feed previews the next tier, and every tier draws one body;
//   G. the readability bar — the palette holds 4.5:1 on a light transcript.
//
// Everything runs the shipped code: the handler is the one the plugin
// registers, the frame loop is the one the plugin runs, and the vertex arrays
// are the ones the renderer hands to the GPU. What is not shipped — three
// itself — is stubbed below: the gate needs the numbers that go to a GPU, not
// a GPU.
//
// Usage: node _tools/check_feed_glow.mjs [path/to/client.js]

import vm from 'node:vm'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'

const CLIENT =
  process.argv[2] || new URL('../tokenmonster/client.js', import.meta.url).pathname.replace(/^\//, '')

const DPR = 2
const AREA_RECT = { left: 40, top: 60, width: 900, height: 500 }

// ── the light theme's palette ───────────────────────────────────────────
//
// The shipped factor is applied in LINEAR space — that is what the spec
// says and what the 3D path does. Multiplying the palette's bytes
// instead is a different operation: it crushes the colours far past the
// 3D path's. The gate used to do that (mirroring the old 2D code), so
// it measured the wrong thing and let the two paths drift apart.
const srgbToLinear = v => {
  const s = v / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const linearToSrgbByte = v => {
  const x = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.round(Math.max(0, Math.min(1, x)) * 255)
}
/** One byte of the palette, dimmed the way the plugin dims it. */
const lightByte = (byte, factor) => linearToSrgbByte(srgbToLinear(byte) * factor)
/** The palette's middle colour as the light theme wears it. */
const lightPalette = (api, form) => {
  const ramp = api.glowRampFor(form)
  return [96, 97, 98].map(i => lightByte(ramp[i], api.GL_LIGHT_INK))
}
/** `rgba(r,g,b,a)` as numbers — what the canvas is actually handed. */
const parseRgba = color => {
  const m = String(color).match(/rgba?\(([^)]+)\)/)
  if (!m) return null
  const parts = m[1].split(',').map(v => Number(v))
  return { rgb: parts.slice(0, 3), alpha: parts.length > 3 ? parts[3] : 1 }
}

// ── the fake page ──────────────────────────────────────────────────────────

function makeCtx(contexts) {
  const image = { width: 0, height: 0, data: new Uint8ClampedArray(0) }
  const ctx = {
    image,
    ops: [],
    gradients: [],
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    getTransform: () => ({ a: DPR }),
    setTransform() {},
    createImageData(width, height) {
      image.width = width
      image.height = height
      image.data = new Uint8ClampedArray(width * height * 4)
      return image
    },
    putImageData() {},
    clearRect() {},
    save() {},
    restore() {},
    fillRect() {},
    beginPath() {},
    arc() {},
    stroke() {},
    createRadialGradient(...args) {
      const gradient = {
        args,
        stops: [],
        addColorStop(offset, color) { gradient.stops.push([offset, color]) },
      }
      ctx.gradients.push(gradient)
      return gradient
    },
  }
  if (contexts) contexts.push(ctx)
  return ctx
}

/**
 * A stub for the vendored three, big enough for the shipped stage.
 *
 * The stage builds a renderer, two point clouds and a sprite texture, and
 * every frame writes two float arrays and calls render(). Nothing else about
 * three matters to what this gate asks, so the stub records the arrays of the
 * frame that reaches render(): count, positions, colours, and the material
 * state the halo changes.
 */
function threeStub(record) {
  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array
      this.itemSize = itemSize
      this.needsUpdate = false
    }
  }
  class BufferGeometry {
    constructor() {
      this.attributes = {}
      this.drawRange = { start: 0, count: 0 }
    }
    setAttribute(name, attribute) {
      this.attributes[name] = attribute
      return this
    }
    setDrawRange(start, count) {
      this.drawRange = { start, count }
    }
    dispose() {}
  }
  class PointsMaterial {
    constructor(options) {
      Object.assign(this, options)
    }
    dispose() {}
  }
  class Points {
    constructor(geometry, material) {
      this.geometry = geometry
      this.material = material
      this.frustumCulled = true
    }
  }
  class Scene {
    constructor() {
      this.children = []
    }
    add(child) {
      this.children.push(child)
    }
  }
  class PerspectiveCamera {
    constructor(...args) {
      this.args = args
      this.position = { set() {} }
    }
    lookAt() {}
  }
  class CanvasTexture {
    dispose() {}
  }
  class WebGLRenderer {
    constructor() {
      this.toneMapping = 0
      this.toneMappingExposure = 1
    }
    setPixelRatio() {}
    setSize() {}
    setClearColor() {}
    dispose() {}
    forceContextLoss() {}
    render(scene) {
      record.frames.push(
        scene.children
          .map(child => ({
            count: child.geometry.drawRange.count,
            positions: child.geometry.attributes.position.array,
            colors: child.geometry.attributes.color.array,
            opacity: child.material.opacity,
            size: child.material.size,
            blending: child.material.blending,
          }))
          .filter(entry => entry.count > 0),
      )
    }
  }
  return {
    WebGLRenderer,
    Scene,
    PerspectiveCamera,
    Points,
    PointsMaterial,
    BufferGeometry,
    BufferAttribute,
    CanvasTexture,
    ACESFilmicToneMapping: 1,
    AdditiveBlending: 2,
    NormalBlending: 1,
    SRGBColorSpace: 'srgb',
    LinearFilter: 1,
  }
}

function build({ dark }) {
  const listeners = new Map()
  const storage = new Map()
  const effects = []
  const rafs = []
  const contexts = []
  // what the stage hands to the GPU, frame by frame
  const record = { frames: [], canvases: [] }
  let clock = 1000
  let plugin = null

  const transcript = {
    nodeType: 1,
    parentElement: null,
    getBoundingClientRect: () => ({ ...AREA_RECT }),
  }
  const body = { nodeType: 1, parentElement: null, getBoundingClientRect: () => ({ ...AREA_RECT }) }

  /** A canvas: the sprite texture takes a 2d one, the stage takes webgl2. */
  const makeCanvas = () => {
    const canvas = {
      style: {},
      width: 0,
      height: 0,
      className: '',
      setAttribute() {},
      addEventListener() {},
      removeEventListener() {},
      appendChild() {},
      removeChild() {},
    }
    canvas.getContext = kind =>
      kind === 'webgl2'
        ? {
            kind,
            __onDraw(stage) {
              record.frames.push(
                stage.layers
                  .filter(layer => layer.count > 0)
                  .map(layer => ({
                    count: layer.count,
                    positions: layer.positions,
                    colors: layer.colors,
                    opacity: layer.opacity,
                    size: layer.dotPx,
                    blending: layer.blending,
                  })),
              )
            },
          }
        : makeCtx(contexts)
    record.canvases.push(canvas)
    return canvas
  }

  const document = {
    hidden: false,
    body,
    documentElement: {},
    createElement: () => makeCanvas(),
    // the rank-up ring is an SVG node
    createElementNS: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
    querySelector: selector =>
      selector === '[data-conversation-scroll]' ? transcript : null,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(handler)
    },
    removeEventListener() {},
  }

  const window = {
    __ModuleLoader__: { load: spec => { plugin = spec.factory(name => (name === 'react' ? React : null)) } },
    __TOKENMONSTER_THREE__: threeStub(record),
    localStorage: {
      getItem: key => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
    devicePixelRatio: DPR,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ backgroundColor: dark ? 'rgb(24,25,30)' : 'rgb(255,255,255)' }),
    addEventListener() {},
    removeEventListener() {},
  }

  // Refs have to be STABLE across renders (the stage keeps its refs in the
  // effect's closure and updates them on render), and state has to be re-read
  // from the store when a render is requested — that is what the host's
  // subscription does. `stale` forces the state initialisers to run again.
  const hookSlots = []
  let hookIndex = 0
  let stale = true
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useEffect: fn => { effects.push(fn) },
    useRef: value => {
      const slot = hookIndex++
      if (!hookSlots[slot]) hookSlots[slot] = { kind: 'ref', current: value === null ? makeCanvas() : value }
      return hookSlots[slot]
    },
    useState: initial => {
      const slot = hookIndex++
      const entry = hookSlots[slot] || (hookSlots[slot] = { kind: 'state' })
      if (stale || entry.value === undefined) {
        entry.value = typeof initial === 'function' ? initial() : initial
      }
      return [entry.value, next => { entry.value = typeof next === 'function' ? next(entry.value) : next }]
    },
  }

  const sandbox = {
    window,
    document,
    navigator: { language: 'zh-CN' },
    performance: { now: () => clock },
    requestAnimationFrame: cb => { rafs.push(cb); return rafs.length },
    cancelAnimationFrame: () => {},
    ResizeObserver: function ResizeObserver() { this.observe = () => {}; this.disconnect = () => {} },
    Math, Number, String, Map, Set, Float32Array, Float64Array, Uint8ClampedArray, Uint8Array,
    JSON, console, parseInt, Array, Object, Error, isNaN, parseFloat, Date,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(readFileSync(CLIENT, 'utf8'), sandbox, { filename: 'client.js' })

  const slots = new Map()
  plugin.apply({
    slots: {
      inject: (key, fn) => fn(),
      register: (options, component) => { slots.set(options.id, component); return { options, component } },
    },
    effect: fn => fn(),
    inject: (deps, callback) => callback({
      commandUi: { register: () => () => {} },
      shortcuts: { register: () => () => {} },
      effect: fn => fn(),
    }),
  })

  const api = plugin.__internals
  const area = {
    x: AREA_RECT.left,
    y: AREA_RECT.top,
    w: AREA_RECT.width,
    h: AREA_RECT.height,
    measured: true,
    element: transcript,
  }

  return {
    api,
    area,
    storage,
    effects,
    listeners,
    rafs,
    setClock: value => { clock = value },
    /** the frame the stage last handed to the renderer */
    drawn: () => (record.frames.length ? record.frames[record.frames.length - 1] : []),
    /** the frame that is still on record from an earlier one */
    allFrames: () => record.frames,
    /** every canvas the stage asked for, in order */
    canvases: () => record.canvases,
    /** the species the store is currently set to */
    setSpecies: value => api.setSpecies(value),
    /** render the stage and run its effects — the commit a real host does */
    mount() {
      stale = true
      hookIndex = 0
      const stage = slots.get('tokenmonster.stage')
      stage({})
      stale = false
      effects.splice(0).forEach(fn => fn())
    },
    /** one animation frame, at the given wall clock */
    frame(at) {
      clock = at
      const cb = rafs.pop()
      assert.ok(cb, 'the stage scheduled a frame')
      cb(at)
    },
    /** a pointer event at viewport coordinates */
    pointer(type, clientX, clientY) {
      const handlers = listeners.get(type) || []
      assert.ok(handlers.length, `the stage registered a ${type} handler`)
      for (const handler of handlers) handler({ type, clientX, clientY, target: null })
    },
    /**
     * Re-render the component with a fresh store snapshot, the way the host's
     * subscription does — the refs update, the effect does not re-run.
     */
    render() {
      stale = true
      hookIndex = 0
      slots.get('tokenmonster.stage')({})
      stale = false
    },
  }
}

// ── the checks ─────────────────────────────────────────────────────────────

/** The sprite's diameter in device pixels (native WebGL2 records dotPx directly). */
const spritePx = (api, size) => size

const failures = []
const note = (ok, message) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} · ${message}`)
  if (!ok) failures.push(message)
}

console.log(`feed + coloured halo · ${CLIENT}\n`)

// ── A. the click feeds ─────────────────────────────────────────────────────
{
  const page = build({ dark: false })
  page.mount()
  const motion = page.api.createMotion(page.area)
  const before = page.api.store.snapshot()

  // the feed has to be newer than the creature's own birth to be seen as one
  page.setClock(1100)
  page.pointer('pointerdown', page.area.x + motion.pos.x, page.area.y + motion.pos.y)
  const after = page.api.store.snapshot()

  note(after.bond === (before.bond || 0) + 1, `the click still pets: bond ${before.bond || 0} → ${after.bond}`)
  note(after.feedAt > 0, `the click feeds: feedAt ${after.feedAt} (was ${before.feedAt})`)

  // a click that misses the creature must not feed
  const miss = build({ dark: false })
  miss.mount()
  miss.pointer('pointerdown', page.area.x + motion.pos.x + 400, page.area.y + motion.pos.y)
  const missed = miss.api.store.snapshot()
  note(missed.feedAt === 0 && (missed.bond || 0) === 0, 'a click that misses the creature does not feed')
}

// ── A2. end to end: the halo reaches the vertices ─────────────────────────
{
  const page = build({ dark: false })
  page.mount()
  const motion = page.api.createMotion(page.area)
  page.setClock(1100)
  page.pointer('pointerdown', page.area.x + motion.pos.x, page.area.y + motion.pos.y)

  // two frames: the first sees the feed, the second draws the halo
  page.frame(1200)
  page.frame(1600)

  const frame = page.drawn()
  const drawn = frame.filter(layer => layer.count > 0)
  note(drawn.length > 0, `the stage submitted ${drawn.reduce((sum, layer) => sum + layer.count, 0)} vertices`)

  // the halo wears the form's own palette instead of plain ink. On a light
  // surface the palette arrives dimmed, so the gate builds the same ramp and
  // asks whether every vertex sits on it.
  const lit = []
  for (const layer of drawn) {
    for (let k = 0; k < layer.count; k += 1) {
      lit.push([layer.colors[k * 4], layer.colors[k * 4 + 1], layer.colors[k * 4 + 2]])
    }
  }
  // a feed previews the NEXT tier, so the vertices on screen wear form 1's
  // curtain ramp — not rank 0's monochrome ink
  const ramp = page.api.glPaletteFor({ ...page.api.FORMS[1], body: 'jelly' })
  const dimmed = []
  for (let i = 0; i < 64; i += 1) {
    dimmed.push([
      ramp[i * 3] * page.api.GL_LIGHT_INK,
      ramp[i * 3 + 1] * page.api.GL_LIGHT_INK,
      ramp[i * 3 + 2] * page.api.GL_LIGHT_INK,
    ])
  }
  const onRamp = rgb => dimmed.some(entry => Math.hypot(entry[0] - rgb[0], entry[1] - rgb[1], entry[2] - rgb[2]) < 0.02)
  const coloured = lit.filter(onRamp)
  note(
    lit.length > 0 && coloured.length === lit.length,
    `every vertex wears the form's own palette (${coloured.length}/${lit.length})`,
  )
  // and the halo widened the sprite: that is what a light surface gets
  // instead of a brighter creature. The material carries the size in world
  // units, so it is converted back to device pixels with the shipped camera.
  const sprites = drawn.map(layer => spritePx(page.api, layer.size))
  note(
    sprites.every(px => px > page.api.GL_DOT_PX * 1.9),
    `the halo widens the sprite (${sprites.map(px => px.toFixed(2)).join(', ')} px against a plain ${page.api.GL_DOT_PX} px)`,
  )
}

// ── B. the halo's envelope ─────────────────────────────────────────────────
{
  const page = build({ dark: false })
  const motion = page.api.createMotion(page.area)
  page.api.stepMotion(motion, 1 / 60, 20, 20000, null)
  note(!!motion.glow, 'the feed starts the halo')
  const glow = motion.glow
  const at = t => page.api.glowAmount(glow, 20 + t)
  note(at(0.1) > 0 && at(0.1) < 1, `the halo rises (${at(0.1).toFixed(2)} at 0.1 s)`)
  note(at(0.5) === 1, `the halo holds (${at(0.5).toFixed(2)} at 0.5 s)`)
  note(at(2.5) > 0 && at(2.5) < 1, `the halo falls (${at(2.5).toFixed(2)} at 2.5 s)`)
  note(at(2.9) > 0, `the halo is still lit at 2.9 s (${at(2.9).toFixed(2)})`)
  note(at(3) === 0, `the halo is gone at 3 s (${at(3).toFixed(2)})`)
  note(at(30) === 0, 'the halo does not come back on its own')
  note(page.api.GLOW_MS === 3000, `the halo lasts three seconds (GLOW_MS ${page.api.GLOW_MS})`)
}

// ── C. the feed's thick-ink pulse ──────────────────────────────────────────
{
  const page = build({ dark: false })
  const motion = page.api.createMotion(page.area)
  page.api.stepMotion(motion, 1 / 60, 20, 20000, null)
  const at = t => page.api.feedPulseOf(motion, 20 + t)
  note(at(0.05) > 0 && at(0.05) < 0.9, `the pulse rises (${at(0.05).toFixed(3)} at 50 ms)`)
  note(at(0.45) > 0.85, `the pulse peaks at half of FEED_MS (${at(0.45).toFixed(3)} at 450 ms)`)
  note(at(0.95) === 0, `the pulse is gone by 900 ms (${at(0.95).toFixed(3)})`)
  note(at(60) === 0, 'the pulse does not linger')
}


// ── F. the feed previews the next tier ────────────────────────────────────
{
  const page = build({ dark: false })
  const api = page.api
  const next = api.FORMS[1]
  const motion = api.createMotion(page.area)
  motion.nextForm = { ...next, body: 'jelly', energy: 1 / (api.FORMS.length - 1), points: next.points, size: 0.88 }

  // the feed opens the preview
  api.stepMotion(motion, 1 / 60, 20, 20000, null)
  note(!!motion.preview, 'the feed opens a preview of the next tier')
  note(
    !!motion.preview && motion.preview.form.id === next.id,
    `the preview wears the next tier's form (${motion.preview ? motion.preview.form.id : '—'})`,
  )

  // it ends with the halo, not before and not after
  const until = motion.glow.until
  api.stepMotion(motion, 1 / 60, until - 0.05, 0, null)
  note(!!motion.preview, 'the preview is still on one frame before the halo ends')
  api.stepMotion(motion, 1 / 60, until + 0.02, 0, null)
  note(!motion.preview, 'the preview ends with the halo')

  // the top tier has nothing to preview
  const top = api.createMotion(page.area)
  top.nextForm = null
  api.stepMotion(top, 1 / 60, 20, 20000, null)
  note(!top.preview, 'a creature with no next tier previews nothing')

  // end to end: the stage keeps drawing while the preview runs. The preview
  // swaps the form the stage draws, so a stage that stopped drawing would be
  // a halo over nothing.
  const staged = build({ dark: false })
  staged.mount()
  const held = staged.api.createMotion(staged.area)
  staged.setClock(1100)
  staged.pointer('pointerdown', staged.area.x + held.pos.x, staged.area.y + held.pos.y)

  // the preview starts on the frame after the feed
  staged.frame(1200)
  staged.frame(1600)
  const during = staged.drawn().filter(layer => layer.count > 0)
  const duringVertices = during.reduce((sum, layer) => sum + layer.count, 0)
  note(duringVertices > 0, `the stage keeps drawing while the preview runs (${duringVertices} vertices)`)
  note(
    during.every(layer => spritePx(staged.api, layer.size) > staged.api.GL_DOT_PX * 1.9),
    `and the halo widens its sprites (${during.map(layer => spritePx(staged.api, layer.size).toFixed(2)).join(', ')} px)`,
  )

  // Switching species mid-flight: the stage has to move to the other body's
  // sprite box (320 px for the curtain, 150 px for everything else) and keep
  // drawing. It used to stop dead here — `resetMotion` mutates in place and the
  // caller assigned its `undefined` return to the motion machine, so the first
  // frame after the switch threw and the rAF loop died with the creature on it.
  const switched = build({ dark: false })
  switched.mount()
  switched.setClock(1100)
  switched.frame(1200)
  switched.frame(1250)
  const jellyCanvas = switched.canvases().filter(canvas => canvas.className.includes('tokenmonster-gl')).pop()
  note(!!jellyCanvas && jellyCanvas.width === switched.api.CANVAS_SIZE * 2, `the curtain draws in a ${switched.api.CANVAS_SIZE} px box (${jellyCanvas && jellyCanvas.width / 2} css px)`)

  switched.setSpecies('octopus')
  switched.render()
  let switchError = null
  try {
    switched.frame(1300)
    switched.frame(1350)
  } catch (error) {
    switchError = error
  }
  note(!switchError, `the frame loop survives the switch${switchError ? ` — ${switchError.message}` : ''}`)
  const octoCanvas = switched.canvases().filter(canvas => canvas.className.includes('tokenmonster-gl')).pop()
  const octo = switched.drawn().filter(layer => layer.count > 0)
  note(
    !!octoCanvas && octoCanvas.width === 300,
    `switching species resizes the stage to 150 px (${octoCanvas ? octoCanvas.width / 2 : '—'} css px)`,
  )
  note(
    octo.reduce((sum, layer) => sum + layer.count, 0) > 0,
    `and it keeps drawing after the switch (${octo.reduce((sum, layer) => sum + layer.count, 0)} vertices)`,
  )

  switched.setSpecies('jelly')
  switched.render()
  let backError = null
  try {
    switched.frame(1400)
    switched.frame(1450)
  } catch (error) {
    backError = error
  }
  note(!backError, `and the switch back${backError ? ` — ${backError.message}` : ''}`)
  const backCanvas = switched.canvases().filter(canvas => canvas.className.includes('tokenmonster-gl')).pop()
  note(
    backCanvas === jellyCanvas && backCanvas.width === switched.api.CANVAS_SIZE * 2,
    `and switching back reuses the same canvas at ${switched.api.CANVAS_SIZE} px (${backCanvas === jellyCanvas ? 'same element' : 'new element'})`,
  )
  note(
    switched.drawn().filter(layer => layer.count > 0).length > 0,
    'the stage is still drawing after two switches',
  )

  // A head-anchored species takes the other placement path (`headAnchorOf` +
  // the projected anchor), so it is switched through as well.
  switched.setSpecies('fish')
  switched.render()
  let fishError = null
  try {
    switched.frame(1500)
    switched.frame(1550)
  } catch (error) {
    fishError = error
  }
  const fish = switched.drawn().filter(layer => layer.count > 0)
  note(!fishError, `a head-anchored species switches too${fishError ? ` — ${fishError.message}` : ''}`)
  note(
    fish.reduce((sum, layer) => sum + layer.count, 0) > 0,
    `and draws like the others (${fish.reduce((sum, layer) => sum + layer.count, 0)} vertices)`,
  )
  const fishCanvas = switched.canvases().filter(canvas => canvas.className.includes('tokenmonster-gl')).pop()
  note(!!fishCanvas && fishCanvas.width === 300, `in a 150 px box (${fishCanvas ? fishCanvas.width / 2 : '—'} css px)`)

  // the tiers are the SAME geometry now.
  //
  // They used to be three different bodies (a wide flat band, a three-armed
  // spiral, a sliced ripple), and this claim asserted they differed. The
  // jellyfish is `jellyfish2025`'s curtain since 2.16 and that source formula
  // has no rank organs at all — the creature is one body, sampled once, at
  // every rank (see tokenmonster-jelly2025-plan.md, decision ②, and the six
  // @yuruyurau ports, which already work this way). So the claim is inverted:
  // the three ranks must draw the SAME body, to within a device pixel. It can
  // still fail — reintroduce a per-rank grid, size or palette-driven extent
  // and this goes red.
  const tierHeight = form => {
    const buffer = new Float32Array(api.bufferLength(form))
    let min = Infinity
    let max = -Infinity
    for (const t of [0, 0.7, 1.4, 2.1, 2.8, 3.5, 4.2, 4.9, 5.6, 6.3]) {
      const count = api.project(form, t, api.CANVAS_SIZE, api.CANVAS_SIZE, buffer, 0)
      let y0 = Infinity
      let y1 = -Infinity
      for (let i = 0; i < count; i += 1) {
        const y = buffer[i * 3 + 1]
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
      const height = Math.round((y1 - y0) * DPR)
      if (height < min) min = height
      if (height > max) max = height
    }
    return { min, max }
  }
  const ladder = api.FORMS
  const tiers = ladder.map((entry, rank) => tierHeight({
    ...entry,
    body: 'jelly',
    energy: rank / (ladder.length - 1),
    points: entry.points,
    size: 0.88 + 0.24 * (rank / (ladder.length - 1)),
  }))
  const currentTier = tiers[0]
  const spread = tiers.reduce((worst, tier) => Math.max(worst, Math.abs(tier.min - currentTier.min), Math.abs(tier.max - currentTier.max)), 0)
  note(
    spread <= 3,
    `all ${tiers.length} ranks draw the same body (heights ${tiers.map(t => `${t.min}-${t.max}`).join(' / ')} device px, spread ${spread}; the source formula has no rank organs)`,
  )
}

// ── E. the WebGL path ──────────────────────────────────────────────────────
{
  const page = build({ dark: true })
  const api = page.api
  const midForm = api.FORMS[Math.floor((api.FORMS.length - 1) / 2)]
  const form = { ...midForm, body: 'jelly', energy: 0.5, points: midForm.points, size: 1 }
  const buffer = new Float32Array(api.bufferLength(form))
  const slot = () => ({
    positions: new Float32Array(api.GL_MAX_POINTS * 3),
    colors: new Float32Array(api.GL_MAX_POINTS * 4),
  })

  const read = (dark, glow) => {
    const s = slot()
    api.glPrepareLayer(s, { form, weight: 1, pulse: 0 }, buffer, 2.4, 0.3, 0.2, 1, 0.95, dark, 1, glow)
    const out = []
    for (let i = 0; i < s.colors.length; i += 4) {
      if (s.colors[i + 3] > 0) out.push([s.colors[i], s.colors[i + 1], s.colors[i + 2]])
    }
    return out
  }

  const darkPlain = read(true, 0)
  const darkLit = read(true, 1)
  note(darkPlain.length > 0 && darkLit.length === darkPlain.length, `the 3D path prepared ${darkPlain.length} vertices`)
  const brighter = darkLit.every((c, i) => c.every((v, k) => v >= darkPlain[i][k] - 1e-6))
  const anyBrighter = darkLit.some((c, i) => c.some((v, k) => v > darkPlain[i][k] + 1e-6))
  note(brighter && anyBrighter, 'the halo burns brighter on a dark surface')

  const lightPlain = read(false, 0)
  const lightLit = read(false, 1)
  // The halo must NOT lift the palette on a light surface: the palette's
  // contrast against a white transcript is 4.60:1 at the shipped factor,
  // against a 4.5 bar, so there is no room to lift it — a bright creature
  // on a white page would be an unreadable one.
  const unchanged = lightLit.every((c, i) => c.every((v, k) => Math.abs(v - lightPlain[i][k]) < 1e-6))
  note(unchanged, "the halo leaves the light theme's palette alone — its contrast must not drop")
}

// ── F. the readability bar ────────────────────────────────────────────────
{
  const page = build({ dark: false })
  const api = page.api
  const luminance = rgb => {
    const lin = rgb.map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
  }
  const contrastOverWhite = rgb => 1.05 / (luminance(rgb) + 0.05)
  let worst = Infinity
  let worstAt = ''
  for (const form of api.FORMS) {
    for (const species of api.SPECIES) {
      const probe = { ...form, body: species.body }
      for (let i = 0; i <= 20; i += 1) {
        const css = api.paletteColor(probe, i / 20)
        const parts = String(css).startsWith('#')
          ? [1, 3, 5].map(k => parseInt(css.slice(1).slice(k - 1, k), 16) / 255)
          : css.replace(/^rgba?\(/, '').replace(/\)$/, '').split(',').map(Number).slice(0, 3).map(v => v / 255)
        // the shipped factor is applied in linear space
        const lin = parts.map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
        const dimmed = lin.map(v => v * api.GL_LIGHT_INK)
        const back = dimmed.map(v => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))
        const contrast = contrastOverWhite(back)
        if (contrast < worst) {
          worst = contrast
          worstAt = `${species.id}/${form.id}`
        }
      }
    }
  }
  note(
    worst >= 4.5,
    `the palette's worst contrast against a white transcript is ${worst.toFixed(2)}:1 (bar 4.5:1, worst at ${worstAt})`,
  )
}

// ── H. the monochrome first tier takes the halo as a wider sprite only ──
{
  const page = build({ dark: true })
  const api = page.api
  const form = { ...api.FORMS[0], body: 'jelly', energy: 0, points: api.FORMS[0].points }
  const buffer = new Float32Array(api.bufferLength(form))
  const slot = {
    positions: new Float32Array(api.GL_MAX_POINTS * 3),
    colors: new Float32Array(api.GL_MAX_POINTS * 4),
  }
  const prepared = api.glPrepareLayer(slot, { form, weight: 1, pulse: 0 }, buffer, 1.3, 0, 0, 1, 0.92, true, 1, 1)
  const lut = api.glPaletteFor(form, true)
  const sameColour = [0, 1, 2].every(k => Math.abs(slot.colors[k] - lut[k]) < 1e-6)
  note(prepared.count > 0 && sameColour, 'rank 0 does not brighten its ink while the halo burns on a dark surface')
  note(
    Math.abs(prepared.opacity - 0.92) < 1e-6,
    `rank 0's opacity is not lifted by the halo (${prepared.opacity.toFixed(3)}, bar 0.920)`,
  )
  note(
    String(api.paletteColor(form, 0.5)) === api.RANK0_INK.light &&
      String(api.paletteColor(form, 0.5, true)) === api.RANK0_INK.dark,
    `first tier is ${api.RANK0_INK.light} ink on light and ${api.RANK0_INK.dark} on dark`,
  )
}

console.log('')
if (failures.length) {
  console.error(`check_feed_glow FAILED (${failures.length})`)
  for (const line of failures) console.error(`  · ${line}`)
  process.exit(1)
}
console.log('check_feed_glow: all green')
