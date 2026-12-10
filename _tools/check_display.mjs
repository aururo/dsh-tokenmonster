// Display check: is the creature shown whole, and does it stay inside the
// frame budget?
//
//   A. completeness — every species, every rank, with the body turned through
//      a full yaw rotation (the real paint path rotates the cloud inside the
//      square canvas). Measured: how much ink falls outside the canvas.
//   B. area clipping — the layer is clipped to the message area, so a
//      creature hugging a wall loses whatever sticks past that boundary.
//      Measured per wall.
//   C. budget — the per-frame cost of building, framing and painting the
//      body, against the 16.7ms of a 60fps frame.
//
// Usage: node _tools/check_display.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const CANVAS = 150
const ROT_FIT = 0.92
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }

let mod = null
const sandbox = {
  window: {
    __ModuleLoader__: {
      load: spec => {
        mod = spec.factory(() => ({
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
  Uint8ClampedArray,
  JSON,
  console,
  parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

// The ladder is a product decision, not a constant of this gate: the gate
// samples the ladder's ends and its middle BY RANK, so it keeps measuring
// the same geometry whatever shape the ladder has.
const LAST = api.FORMS.length - 1
const MID = Math.floor(LAST / 2)

/** The form a species wears at a rank, the way the stage builds it. */
function formOf(species, rank) {
  const base = api.FORMS[rank]
  const energy = rank / (api.FORMS.length - 1)
  const points = species.body === 'jelly' ? base.points : api.pointsOf(species.body, energy)
  return { ...base, body: species.body, energy, points, size: 0.88 + 0.24 * energy }
}

/** The painted position of a point: ROT_FIT and the yaw rotation. */
function painted(x, y, yaw, box = CANVAS) {
  const half = box / 2
  const ox = (x - half) * ROT_FIT
  const oy = (y - half) * ROT_FIT
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  return [half + ox * cos - oy * sin, half + ox * sin + oy * cos]
}

// ─────────────────── A. completeness (with the yaw rotation) ───────────────────

// The moments are spread across the body's slowest cycle, not clustered next
// to the framing window. The jellyfish turns once every 2π·18 ≈ 113 s, so the
// old `3 + f * 0.41` window (1.23 s wide) could never see the framing centre
// drift away from the body — it reported "cut 0%" while the larva was losing
// 30% of its points. The exhaustive gate lives in check_clip.mjs; this section
// stays cheap and only has to stop being blind.
const MOMENTS = [3, 63, 123, 183]

const YAWS = 24
const complete = []
for (const species of api.SPECIES) {
  // each body is drawn in its own box: 320 px for the curtain, 150 for the rest
  const BOX = api.canvasSizeOf(species.body)
  let worstCut = 0
  let worstRank = 0
  let worstYaw = 0
  for (let rank = 0; rank < api.FORMS.length; rank += 1) {
    const form = formOf(species, rank)
    const buffer = new Float32Array(api.bufferLength(form))
    for (const t of MOMENTS) {
      const count = api.project(form, t, BOX, BOX, buffer, 0)
      for (let y = 0; y < YAWS; y += 1) {
        const yaw = (y / YAWS) * Math.PI * 2
        let ink = 0
        let cut = 0
        for (let i = 0; i < count; i += 1) {
          const strength = buffer[i * 3 + 2]
          ink += strength
          const [px, py] = painted(buffer[i * 3], buffer[i * 3 + 1], yaw, BOX)
          if (px < 0 || py < 0 || px >= BOX || py >= BOX) cut += strength
        }
        const share = ink ? (cut / ink) * 100 : 0
        if (share > worstCut) {
          worstCut = share
          worstRank = rank
          worstYaw = yaw
        }
      }
    }
  }
  complete.push({
    id: species.id,
    worstCutPct: +worstCut.toFixed(3),
    worstRank,
    worstYawDeg: Math.round((worstYaw * 180) / Math.PI),
  })
}

// ─────────────────── B. clipping by the message area ───────────────────
//
// Two different questions, because F7 left two different placements:
//
//   B1 · canvas-centred bodies (jellyfish, octopus) — the canvas sits
//        on `motion.pos`, so a creature hugging the box edge loses the strip
//        the canvas overhangs past it.
//   B2 · head-anchored bodies (fish, manta) — the canvas is
//        placed with the head on `motion.pos` and the body trails behind, so
//        the overhang says nothing about them. What has to hold instead is
//        that the convex hull `stepMotion` clamps against is never smaller
//        than the body it has to keep inside the area. The hull is sampled
//        over 24 frames of a 5 s window at pulse 0 and 0.9, so it is checked
//        here against moments outside that window and at a pulse in between —
//        both are cases that would let a body clip.

const areaClip = []
for (const species of api.SPECIES) {
  const form = formOf(species, MID)
  // Each body has its own stage box (320px for the curtain, 150px for the
  // rest). Using one constant for all species used to report "3.6px overhang"
  // for the jellyfish when the real value is 88.6px — a false green.
  const bodyBox = api.canvasSizeOf(species.body)
  if (api.headAnchorOf(form, bodyBox, bodyBox)) continue
  const speciesBox = api.boundsOf(AREA, species.body)
  const inset = Math.min(speciesBox.x0, speciesBox.y0)
  const overhang = bodyBox / 2 - inset
  const buffer = new Float32Array(api.bufferLength(form))
  let worst = 0
  for (const t of MOMENTS) {
    const count = api.project(form, t, bodyBox, bodyBox, buffer, 0)
    for (let y = 0; y < YAWS; y += 1) {
      const yaw = (y / YAWS) * Math.PI * 2
      let ink = 0
      let cut = 0
      for (let i = 0; i < count; i += 1) {
        const strength = buffer[i * 3 + 2]
        ink += strength
        // the creature sits at the box edge: the canvas strip from 0 to
        // overhang lies outside the message area
        const [px, py] = painted(buffer[i * 3], buffer[i * 3 + 1], yaw, bodyBox)
        if (px < overhang || py < overhang) cut += strength
      }
      const share = ink ? (cut / ink) * 100 : 0
      if (share > worst) worst = share
    }
  }
  areaClip.push({ id: species.id, worstCutPct: +worst.toFixed(2) })
}

// The silhouette may lean this far past the boundary before it reads as cut
// off — the same "brushing the glass" allowance `EDGE_TIGHT` makes.
const HULL_TOLERANCE = 3
const HULL_MOMENTS = Array.from({ length: 24 }, (_, i) => i * 1.37)
// The shipped path paints non-jelly bodies at `bodyPulse` (0 … 0.9 on feed /
// pet), so the hull is checked at both ends and in between. Checking pulse 0
// alone hid a 4 px deficit on the manta.
const HULL_PULSES = [0, 0.45, 0.9]

const hullCheck = []
for (const species of api.SPECIES) {
  const form = formOf(species, api.FORMS.length - 1)
  const anchor = api.headAnchorOf(form, CANVAS, CANVAS)
  if (!anchor) continue
  const buffer = new Float32Array(api.bufferLength(form))
  let worstUnder = 0
  let worstOver = 0
  let worstAt = null
  for (const t of HULL_MOMENTS) {
    for (const pulse of HULL_PULSES) {
      const count = api.project(form, t, CANVAS, CANVAS, buffer, pulse)
      for (let y = 0; y < YAWS; y += 1) {
        const yaw = (y / YAWS) * Math.PI * 2
        // The gate holds the WORST case: the sprite breathes by ±6 %, and
        // the hull has to cover the body at its largest. The runtime uses
        // the CURRENT breath instead (`breathOf(now)`), which is why the
        // two are not the same number — see the source-text check below.
        const extent = api.headExtentOf(anchor, yaw, api.BREATHE_UPPER_BOUND)
        const [hx, hy] = painted(anchor.hx, anchor.hy, yaw)
        let x0 = Infinity
        let x1 = -Infinity
        let y0 = Infinity
        let y1 = -Infinity
        for (let i = 0; i < count; i += 1) {
          const [px, py] = painted(buffer[i * 3], buffer[i * 3 + 1], yaw)
          if (px < 0 || py < 0 || px >= CANVAS || py >= CANVAS) continue
          const dx = px - hx
          const dy = py - hy
          if (dx < x0) x0 = dx
          if (dx > x1) x1 = dx
          if (dy < y0) y0 = dy
          if (dy > y1) y1 = dy
        }
        if (!(x1 >= x0)) continue
        // under = the body reaches past the hull (the clamp would let it clip):
        // the hull covers the body on the left only while `extent.dx0 <= x0`.
        // over = the hull is roomier than the body (wasted margin, informational)
        const gaps = [extent.dx0 - x0, x1 - extent.dx1, extent.dy0 - y0, y1 - extent.dy1]
        for (let side = 0; side < 4; side += 1) {
          if (gaps[side] > worstUnder) {
            worstUnder = gaps[side]
            worstAt = { t: +t.toFixed(2), pulse, yawDeg: Math.round((yaw * 180) / Math.PI), side: ['x0', 'x1', 'y0', 'y1'][side] }
          }
        }
        worstOver = Math.max(worstOver, x0 - extent.dx0, extent.dx1 - x1, y0 - extent.dy0, extent.dy1 - y1)
      }
    }
  }
  hullCheck.push({
    id: species.id,
    hullVerts: anchor.hull.length,
    reachPx: +(anchor.reach * ROT_FIT).toFixed(1),
    worstUnderPx: +worstUnder.toFixed(2),
    worstOverPx: +worstOver.toFixed(2),
    worstAt,
  })
}
const hullFailures = hullCheck.filter(row => row.worstUnderPx > HULL_TOLERANCE)

// ─────────────────── B3 · the two breath spaces ───────────────────
// The sprite's breath is used in TWO places, and they are deliberately
// different:
//
//   · the RUNTIME uses the breath of this frame (`breathOf(now)`), because
//     a constant upper bound makes the body 6 % bigger than it is and the
//     fish spends a fifth of its life being dragged back onto a bound that
//     is not there;
//   · the GATES hold the worst case (`BREATHE_UPPER_BOUND`), because a gate
//     has to survive the biggest breath.
//
// Two spaces only stay two spaces if nobody "unifies" them, so this is a
// SOURCE-TEXT check, not a reading: the upper bound may appear in its
// declaration and in comments, and nowhere else — and in particular it may
// never reach a call site.
const codeLines = source.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line))
const boundLines = codeLines.filter(line => line.includes('BREATHE_UPPER_BOUND'))
const boundCalls = boundLines.filter(line => /[A-Za-z0-9_]\s*\([^)]*BREATHE_UPPER_BOUND/.test(line))
const breathCalls = codeLines.filter(line => /headExtentOf\([^)]*motion\.breathe/.test(line))
const breatheFailures = []
if (!source.includes('const BREATHE_UPPER_BOUND = 1.06')) breatheFailures.push('the upper bound is not declared')
if (boundCalls.length) breatheFailures.push(`the upper bound reaches a call site: ${boundCalls.map(l => l.trim()).join(' | ')}`)
if (!breathCalls.length) breatheFailures.push('headExtentOf() is never called with the current breath')
if (api.breathOf(0) !== 1) breatheFailures.push('breathOf() does not read 1 at rest')
let peak = 0
for (let i = 0; i < 2000; i += 1) peak = Math.max(peak, api.breathOf(i * 1.05))
if (peak > api.BREATHE_UPPER_BOUND + 1e-9) breatheFailures.push('breathOf() must never exceed the upper bound')
if (Math.abs(peak - api.BREATHE_UPPER_BOUND) > 1e-3) breatheFailures.push('the upper bound must be the breath\'s peak')

// the edge fade: the body must dim before it reaches the boundary
const motion = api.createMotion(AREA)
let minOpacity = 1
for (let i = 0; i < 60 * 60; i += 1) {
  api.stepMotion(motion, 1 / 60, i / 60, 0)
  if (motion.opacity < minOpacity) minOpacity = motion.opacity
}

// ─────────────────── C. per-frame budget ───────────────────
// The measurement runs inside a vm context, which can be slower than native
// code; a calibration loop measures the penalty so the numbers can be read
// against a native run.
function calibrate() {
  const N = 2e6
  const body = `
    let sink = 0
    for (let i = 0; i < ${N}; i += 1) sink += Math.sin(i * 0.001) + Math.cos(i * 0.002)
    sink
  `
  const calSandbox = { Math, performance }
  vm.createContext(calSandbox)
  const t0 = performance.now()
  vm.runInContext(body, calSandbox)
  const inside = performance.now() - t0
  const t1 = performance.now()
  let sink = 0
  for (let i = 0; i < N; i += 1) sink += Math.sin(i * 0.001) + Math.cos(i * 0.002)
  const outside = performance.now() - t1
  return { inside, outside, sink }
}

const budget = []
for (const species of api.SPECIES) {
  const form = formOf(species, MID)
  const buffer = new Float32Array(api.bufferLength(form))
  const edge = CANVAS * 2
  const pixels = new Uint8ClampedArray(edge * edge * 4)

  for (let i = 0; i < 5; i += 1) api.project(form, i * 0.1, CANVAS, CANVAS, buffer, 0)

  const N = 40
  const buildStart = performance.now()
  for (let i = 0; i < N; i += 1) api.project(form, i * 0.016, CANVAS, CANVAS, buffer, 0)
  const buildMs = (performance.now() - buildStart) / N

  // the sampling loop, on an already projected body
  const count = api.project(form, 0, CANVAS, CANVAS, buffer, 0)
  const paintStart = performance.now()
  for (let i = 0; i < N; i += 1) {
    pixels.fill(0)
    for (let p = 0; p < count; p += 1) {
      const x = buffer[p * 3]
      const y = buffer[p * 3 + 1]
      if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) continue
      const dx = Math.round(x * 2)
      const dy = Math.round(y * 2)
      if (dx < 0 || dy < 0 || dx >= edge || dy >= edge) continue
      const k = (dy * edge + dx) * 4
      pixels[k + 3] = Math.min(255, Math.round(buffer[p * 3 + 2] * 255))
    }
  }
  const paintMs = (performance.now() - paintStart) / N

  budget.push({
    id: species.id,
    points: form.points,
    buildMs: +buildMs.toFixed(3),
    paintMs: +paintMs.toFixed(3),
    totalMs: +(buildMs + paintMs).toFixed(3),
    budgetPct: +(((buildMs + paintMs) / 16.7) * 100).toFixed(1),
  })
}

const cal = calibrate()

console.log('A · ink cut by the canvas, with the body turned through a full yaw')
console.log(['species', 'cut%', 'rank', 'yaw°'].join(' '))
for (const row of complete) {
  console.log([row.id.padEnd(9), String(row.worstCutPct).padEnd(6), String(row.worstRank).padEnd(5), String(row.worstYawDeg)].join(' '))
}
console.log('\nB1 · ink cut by the message area (canvas-centred bodies, creature hugging the wall)')
const jellyBox = api.canvasSizeOf('jelly')
const jellyInset = Math.min(api.boundsOf(AREA, 'jelly').x0, api.boundsOf(AREA, 'jelly').y0)
console.log(`canvas overhang past the movement box: jelly ${(jellyBox / 2 - jellyInset).toFixed(1)}px, others ${(150 / 2 - Math.min(api.boundsOf(AREA, 'squid').x0, api.boundsOf(AREA, 'squid').y0)).toFixed(1)}px`)
console.log(['species', 'cut%'].join(' '))
for (const row of areaClip) console.log([row.id.padEnd(9), String(row.worstCutPct)].join(' '))
console.log(`\nB2 · head-anchored bodies: the clamp hull against the real body (${HULL_MOMENTS.length} moments × ${HULL_PULSES.length} pulse × ${YAWS} yaw)`)
console.log(['species', 'hull', 'reach', 'under', 'over', 'worst at'].join(' '))
for (const row of hullCheck) {
  console.log(
    [
      row.id.padEnd(9),
      String(row.hullVerts).padEnd(5),
      `${row.reachPx}px`.padEnd(8),
      `${row.worstUnderPx}px`.padEnd(8),
      `${row.worstOverPx}px`.padEnd(8),
      row.worstAt ? `t=${row.worstAt.t} pulse=${row.worstAt.pulse} yaw=${row.worstAt.yawDeg}° side=${row.worstAt.side}` : '',
    ].join(' '),
  )
}
console.log(`hull may not under-reach the body by more than ${HULL_TOLERANCE}px — ${hullFailures.length ? `FAIL: ${hullFailures.map(row => `${row.id} ${row.worstUnderPx}px`).join(', ')}` : 'PASS'}`)
if (hullFailures.length) process.exitCode = 1
console.log(
  `\nB3 · the two breath spaces — the runtime uses the current breath, the gates hold the worst case: ` +
    `${breatheFailures.length ? `FAIL: ${breatheFailures.join('; ')}` : 'PASS'}` +
    ` (upper bound ${api.BREATHE_UPPER_BOUND}, breath at rest ${api.breathOf(0)}, peak ${peak.toFixed(4)})`,
)
if (breatheFailures.length) process.exitCode = 1
console.log(`\nedge fade: opacity bottoms out at ${minOpacity.toFixed(2)} (target 0.55 inside the 20px band)`)
console.log('\nC · per-frame budget (60fps = 16.7ms)')
console.log(['species', 'points', 'build', 'paint', 'total', 'budget%'].join(' '))
for (const row of budget) {
  console.log(
    [
      row.id.padEnd(9),
      String(row.points).padEnd(7),
      `${row.buildMs}ms`.padEnd(7),
      `${row.paintMs}ms`.padEnd(7),
      `${row.totalMs}ms`.padEnd(7),
      `${row.budgetPct}%`,
    ].join(' '),
  )
}
console.log(`\nvm calibration: ${cal.inside.toFixed(0)}ms in-context vs ${cal.outside.toFixed(0)}ms native → the context is ~${(cal.inside / Math.max(0.001, cal.outside)).toFixed(1)}× slower`)
console.log('\nJSON:')
console.log(JSON.stringify({ complete, areaClip, hullCheck, hullTolerance: HULL_TOLERANCE, jellyOverhang: +(jellyBox / 2 - jellyInset).toFixed(1), minOpacity: +minOpacity.toFixed(3), budget, vmPenalty: +(cal.inside / Math.max(0.001, cal.outside)).toFixed(1) }, null, 2))
