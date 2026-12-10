// Motion analysis for the TokenMonster client: is the swim biomimetic, and is
// it smooth? Two independent measurements per species.
//
//   A. locomotion — the real stepMotion() is driven for minutes and the
//      trajectory is measured: speed, acceleration spikes, turn rate, wall
//      clamps (the body stopping dead), excursions outside the movement box.
//
//   B. deformation — the body is projected into the canvas (pixels, so the
//      species are comparable) and sampled frame by frame. Point identities
//      are kept across frames, otherwise the per-point velocity compares
//      different points and the numbers are noise:
//        · per-point step and acceleration → a "pop" shows up as a spike;
//        · the travelling wave along the body axis: wave number, wavelength,
//          coherence (R²);
//        · the head→tail phase lag in seconds, from the cross-correlation of
//          the transverse velocity, and the transverse amplitude profile
//          (does the wave grow tailward?).
//
// Usage: node _tools/analyze_motion.mjs [seconds]
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const SECONDS = Number(process.argv[2] || 180)
const LOCO_ONLY = process.argv[3] === 'loco'
const DT = 1 / 60
const CANVAS = 150
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }
const TAU = Math.PI * 2

/** angle difference in (-π, π] — JS % keeps the sign of the dividend */
function wrap(value) {
  return ((value + Math.PI * 3) % TAU) - Math.PI
}

// deterministic randomness: the explore target uses Math.random
let seed = 20261203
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

// The ladder is a product decision, not a constant of this gate: the gate
// samples the ladder's ends and its middle BY RANK, so it keeps measuring
// the same geometry whatever shape the ladder has.
const LAST = api.FORMS.length - 1
const MID = Math.floor(LAST / 2)

// ─────────────────────────── A. locomotion ───────────────────────────

function locomotion(species) {
  const motion = api.createMotion(AREA)
  motion.cruiseMul = species.speed || 1
  // F7 placed four bodies on a head anchor and the clamp inside `stepMotion`
  // is what keeps them inside the message area, so this section has to pass
  // `head` or it measures a path that no longer ships (same reason
  // `verify_coverage` passes it).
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
  let px = motion.pos.x
  let py = motion.pos.y
  let vx = 0
  let vy = 0
  let maxAccel = 0
  let maxAccelAt = 0
  const accels = []
  const turns = []
  const radii = []
  let clamped = 0
  let maxOutside = 0
  let speedSum = 0
  let frames = 0
  let lastHeading = null

  for (let i = 0; i < SECONDS * 60; i += 1) {
    const seconds = i * DT
    api.stepMotion(motion, DT, seconds, 0, head)
    const nx = motion.pos.x
    const ny = motion.pos.y
    const mvx = (nx - px) / DT
    const mvy = (ny - py) / DT
    const speed = Math.hypot(mvx, mvy)
    const accel = Math.hypot(mvx - vx, mvy - vy)
    accels.push(accel)
    if (accel > maxAccel) {
      maxAccel = accel
      maxAccelAt = seconds
    }
    if (speed < 0.02 && i > 0) clamped += 1
    const outside = Math.max(
      motion.box.x0 - nx, nx - motion.box.x1,
      motion.box.y0 - ny, ny - motion.box.y1, 0,
    )
    if (outside > maxOutside) maxOutside = outside
    if (lastHeading !== null) {
      const rate = Math.abs(wrap(motion.heading - lastHeading)) / DT
      turns.push(rate)
      // turning radius: a body cannot pivot on the spot
      radii.push(rate > 0.05 ? speed / rate : Infinity)
    }
    lastHeading = motion.heading
    speedSum += speed
    frames += 1
    px = nx
    py = ny
    vx = mvx
    vy = mvy
  }

  accels.sort((a, b) => a - b)
  turns.sort((a, b) => a - b)
  const finite = radii.filter(r => Number.isFinite(r))
  finite.sort((a, b) => a - b)
  const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
  // turning radius: how tight the path is. A body cannot pivot on a spot,
  // so a radius far below the body length reads as a needle turn.
  const radiusP5 = finite.length ? pct(finite, 0.05) : Infinity
  const radiusP50 = finite.length ? pct(finite, 0.5) : Infinity
  const needle = finite.filter(r => r < 25).length
  return {
    meanSpeed: +(speedSum / frames).toFixed(2),
    locoP99Accel: +pct(accels, 0.99).toFixed(2),
    locoMaxAccel: +maxAccel.toFixed(2),
    maxAccelAt: +maxAccelAt.toFixed(1),
    turn95: +((pct(turns, 0.95) * 180) / Math.PI).toFixed(0),
    turnMax: +((turns[turns.length - 1] * 180) / Math.PI).toFixed(0),
    radiusP5: Number.isFinite(radiusP5) ? +radiusP5.toFixed(1) : '∞',
    radiusP50: Number.isFinite(radiusP50) ? +radiusP50.toFixed(1) : '∞',
    needleTurnPct: +((100 * needle) / Math.max(1, finite.length)).toFixed(1),
    clampedFrames: clamped,
    maxOutside: +maxOutside.toFixed(2),
  }
}

// ─────────────────────────── B. deformation ───────────────────────────

/**
 * The body axis per species, in body space.
 *   `fold`  — the manta is measured along the wing span; both wings flap in
 *              phase, so the span coordinate is folded to |x| (one wing).
 *   `head`  — which end leads the travelling wave.
 */
// The squid is deliberately absent: its "Colorful Squid" body runs along the
// formula's own parameter `u`, and canvas y is not monotonic in `u` (the comb
// band folds back over itself), so a y-axis reading reports a wave direction
// that means nothing. The direction is settled analytically instead — the
// phase `2d + u/2 − 4t` has a positive spatial gradient everywhere (≥ +0.214
// rad per unit u), so the wave runs head → tail.
const AXES = {
  manta: { ax: 1, ay: 0, fold: true, label: 'wing root→tip' },
}
function formFor(species, energy) {
  const form = api.FORMS[MID]
  const points = species.body === 'jelly' ? form.points : api.pointsOf(species.body, energy)
  return { ...form, body: species.body, energy, points, size: 0.88 + 0.24 * energy }
}

/**
 * The body at time t, projected into the canvas. Point identities are the
 * index in the buffer and stay stable across frames — so this reads the body
 * before ink shading, which drops points per pixel.
 */
function frameOf(species, energy, t, buffer) {
  const spec = formFor(species, energy)
  const count = api.projectBody(spec, t, CANVAS, CANVAS, buffer, 0)
  const xs = new Float32Array(count)
  const ys = new Float32Array(count)
  const seen = new Uint8Array(count)
  for (let i = 0; i < count; i += 1) {
    const x = buffer[i * 3]
    const y = buffer[i * 3 + 1]
    xs[i] = x
    ys[i] = y
    if (x >= 0 && y >= 0 && x < CANVAS && y < CANVAS) seen[i] = 1
  }
  return { count, xs, ys, seen }
}

function deformation(species, energy = 0.5) {
  const spec = formFor(species, energy)
  const buffer = new Float32Array(api.bufferLength(spec))
  const axis = AXES[species.id]
    // the fold runs through the body's own centre — `frame()` puts the body's
    // bounding-box centre on the canvas centre, so that is the point the two
    // wings of a manta meet at
    ? { ...AXES[species.id], centre: (CANVAS / 2) * (AXES[species.id].ax + AXES[species.id].ay) }
    : null

  // ── temporal smoothness of the visible cloud, in px ──
  const FRAMES = 240
  const steps = []
  const accels = []
  let prev = null
  let prevPrev = null
  for (let f = 0; f < FRAMES; f += 1) {
    const cur = frameOf(species, energy, 10 + f * DT, buffer)
    if (prev) {
      for (let i = 0; i < cur.count; i += 1) {
        if (!cur.seen[i]) continue
        const step = Math.hypot(cur.xs[i] - prev.xs[i], cur.ys[i] - prev.ys[i])
        steps.push(step)
        if (prevPrev) {
          const acc = Math.hypot(
            cur.xs[i] - 2 * prev.xs[i] + prevPrev.xs[i],
            cur.ys[i] - 2 * prev.ys[i] + prevPrev.ys[i],
          ) / (DT * DT)
          accels.push(acc)
        }
      }
    }
    prevPrev = prev
    prev = cur
  }
  steps.sort((a, b) => a - b)
  accels.sort((a, b) => a - b)
  const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
  const smooth = {
    stepP99: +pct(steps, 0.99).toFixed(3),
    stepMax: +pct(steps, 1).toFixed(2),
    ptAccP99: +pct(accels, 0.99).toFixed(1),
    ptAccMax: +pct(accels, 1).toFixed(0),
  }
  if (!axis) return { ...smooth, wave: 'n/a' }

  // ── travelling wave along the body axis ──
  const SPAN = 360
  const series = []
  let prevFrame = null
  for (let f = 0; f < SPAN; f += 1) {
    const cur = frameOf(species, energy, 10 + f * DT, buffer)
    if (prevFrame) {
      const row = []
      for (let i = 0; i < cur.count; i += 1) {
        if (!cur.seen[i]) continue
        const vx = (cur.xs[i] - prevFrame.xs[i]) / DT
        const vy = (cur.ys[i] - prevFrame.ys[i]) / DT
        const across = -vx * axis.ay + vy * axis.ax
        let s = cur.xs[i] * axis.ax + cur.ys[i] * axis.ay
        // The fold is about the BODY's centre, not the canvas origin. `frame()`
        // maps the body's bounding-box centre onto the canvas centre, so that
        // is where the two wings of a manta meet. Folding about the canvas
        // origin instead put the left wing in the low bins and the right wing
        // in the high ones: the phase sequence came out V-shaped (down the
        // left wing, up the right one) and a straight-line fit read that as
        // "no wave at all" — lambdaPx 152530 on a body whose flap term
        // `sin(0.5π·u − tt)` is a quarter-beat travelling wave.
        if (axis.fold) s = Math.abs(s - axis.centre)
        row.push({ s, across })
      }
      series.push(row)
    }
    prevFrame = cur
  }

  let lo = Infinity
  let hi = -Infinity
  for (const row of series) {
    for (const p of row) {
      if (p.s < lo) lo = p.s
      if (p.s > hi) hi = p.s
    }
  }
  const span = hi - lo
  if (!Number.isFinite(span) || span < 1) return { ...smooth, wave: 'n/a' }
  const headCut = lo + span * 0.2
  const tailCut = hi - span * 0.2

  const head = []
  const tail = []
  for (const row of series) {
    let h = 0
    let hn = 0
    let t = 0
    let tn = 0
    for (const p of row) {
      if (p.s <= headCut) {
        h += p.across
        hn += 1
      } else if (p.s >= tailCut) {
        t += p.across
        tn += 1
      }
    }
    head.push(hn ? h / hn : 0)
    tail.push(tn ? t / tn : 0)
  }
  const rms = arr => Math.sqrt(arr.reduce((s, v) => s + v * v, 0) / Math.max(1, arr.length))
  const headRms = rms(head)
  const tailRms = rms(tail)

  // ── the travelling wave, measured on slices ──
  // Each slice along the axis gets its own transverse-velocity time series.
  // The dominant frequency and its phase come from a DFT; the phase slope
  // along the axis is the wave number. Unlike a cross-correlation this is
  // immune to the amplitude growth along the body.
  const SLICES = 9
  const sliceSeries = Array.from({ length: SLICES }, () => [])
  const sliceCenter = new Array(SLICES).fill(0)
  const sliceCount = new Array(SLICES).fill(0)
  for (const row of series) {
    const bins = new Array(SLICES).fill(0)
    const cnts = new Array(SLICES).fill(0)
    for (const p of row) {
      const b = Math.min(SLICES - 1, Math.max(0, Math.floor(((p.s - lo) / span) * SLICES)))
      bins[b] += p.across
      cnts[b] += 1
    }
    for (let b = 0; b < SLICES; b += 1) {
      sliceSeries[b].push(cnts[b] ? bins[b] / cnts[b] : 0)
      sliceCount[b] += cnts[b]
    }
  }
  for (let b = 0; b < SLICES; b += 1) {
    sliceCenter[b] = lo + ((b + 0.5) / SLICES) * span
  }

  /** dominant frequency and phase of a time series */
  function dominant(ts) {
    const m = ts.reduce((s, v) => s + v, 0) / ts.length
    let bestW = 0
    let bestMag = 0
    let bestPhase = 0
    for (let w = 0.3; w <= 7; w += 0.02) {
      let re = 0
      let im = 0
      for (let t = 0; t < ts.length; t += 1) {
        const ph = w * t * DT
        re += (ts[t] - m) * Math.cos(ph)
        im += (ts[t] - m) * Math.sin(ph)
      }
      const mag = Math.hypot(re, im)
      if (mag > bestMag) {
        bestMag = mag
        bestW = w
        bestPhase = Math.atan2(im, re)
      }
    }
    return { w: bestW, phase: bestPhase, mag: bestMag }
  }

  const waves = sliceSeries.map(dominant)
  // unwrap the phase progressively along the axis, then fit a line
  const phasePairs = []
  for (let b = 0; b < SLICES; b += 1) {
    if (sliceCount[b] < 200) continue
    phasePairs.push({ s: sliceCenter[b], phase: waves[b].phase, w: waves[b].w })
  }
  let k = 0
  let lagS = null
  let periodS = null
  if (phasePairs.length >= 4) {
    let prev = phasePairs[0].phase
    phasePairs[0].unwrapped = prev
    for (let i = 1; i < phasePairs.length; i += 1) {
      let d = phasePairs[i].phase - prev
      while (d > Math.PI) d -= TAU
      while (d < -Math.PI) d += TAU
      prev = prev + d
      phasePairs[i].unwrapped = prev
    }
    const meanS = phasePairs.reduce((s, p) => s + p.s, 0) / phasePairs.length
    const meanP = phasePairs.reduce((s, p) => s + p.unwrapped, 0) / phasePairs.length
    let num = 0
    let den = 0
    for (const p of phasePairs) {
      num += (p.s - meanS) * (p.unwrapped - meanP)
      den += (p.s - meanS) ** 2
    }
    k = den ? num / den : 0
    const w = phasePairs.reduce((s, p) => s + p.w, 0) / phasePairs.length
    periodS = w ? TAU / w : null
    lagS = w ? Math.abs(k) / w : null
  }

  return {
    ...smooth,
    axis: axis.label,
    spanPx: +span.toFixed(1),
    lambdaPx: k ? +(TAU / Math.abs(k)).toFixed(1) : null,
    periodS: periodS ? +periodS.toFixed(2) : null,
    // phase delay per pixel along the axis, and the total delay from one end
    // of the body to the other (the readable number)
    lagPerPx: lagS != null ? +lagS.toFixed(4) : null,
    lagSpanS: lagS != null ? +(lagS * span).toFixed(3) : null,
    waveDir: k ? (k > 0 ? 'root→tip' : 'tip→root') : '—',
    headRms: +headRms.toFixed(2),
    tailRms: +tailRms.toFixed(2),
    ampGrow: headRms ? +(tailRms / headRms).toFixed(2) : null,
  }
}

// ─────────────────────────── run ───────────────────────────

const rows = []
for (const species of api.SPECIES) {
  const row = { id: species.id, speed: species.speed, ...locomotion(species) }
  // the deformation pass is the expensive one; `loco` skips it when only the
  // trajectory numbers matter
  if (!LOCO_ONLY) Object.assign(row, deformation(species))
  rows.push(row)
}
Math.random = realRandom

const cols = [
  ['id', 9], ['speed', 6], ['meanSpeed', 9], ['locoP99Accel', 11], ['locoMaxAccel', 11],
  ['clampedFrames', 13], ['maxOutside', 10], ['turn95', 8], ['turnMax', 8],
  ['radiusP5', 10], ['radiusP50', 10], ['needleTurnPct', 13],
]
if (!LOCO_ONLY) cols.push(
  ['stepP99', 8], ['ptAccP99', 9], ['axis', 15], ['lambdaPx', 8], ['periodS', 8],
  ['lagSpanS', 9], ['waveDir', 9], ['ampGrow', 8],
)
const header = cols.map(([k, w]) => k.padEnd(w)).join('')
console.log(`locomotion + deformation · ${SECONDS}s · area ${AREA.w}×${AREA.h} · canvas ${CANVAS}px\n`)
console.log(header)
console.log('─'.repeat(header.length))
for (const r of rows) {
  console.log(cols.map(([k, w]) => String(r[k] ?? '—').padEnd(w)).join(''))
}
console.log('\nJSON:')
console.log(JSON.stringify(rows, null, 2))
