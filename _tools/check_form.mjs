// Form diagnostics for the TokenMonster client: is a body drawn as a
// coherent organism, and does it actually deform?
//
//   A. density — the ink distribution on the 150×150 canvas. A body whose
//      points pile up in a few hundred pixels reads as a solid black blob,
//      not as an animal (the jellyfish did exactly this: 4142 points inside
//      a 14×14 window).
//
//   B. rigid residual — two frames are compared after the best rigid motion
//      (rotation + translation) is removed. What is left is the real
//      deformation of the body. The fish reaches ~21 px RMS in a second;
//      the jellyfish managed 1.9 px, which is why it read as "stiff".
//
//   C. travelling wave — the transverse velocity of each body axis slice is
//      cross-correlated with the head slice. The result is the phase delay
//      from one end of the body to the other and how strong the wave is.
//
//      The jellyfish is measured on the SOURCE formula's own angle (the bell
//      core → the arm tips) and on its own radial displacement — both come
//      from the shipped code, so the ruler cannot drift away from the code it
//      measures (`bell_frame.mjs` proves it by reproducing `projectBody`
//      from the rebuilt frame). The radius cannot carry the wave's phase:
//      the comb on this creature is a set of radial hairs, so the radius
//      swings ±19 raw units inside one grid row — a wave on the radius runs
//      through the hairs at random and shears them apart.
//
// Usage:
//   node _tools/check_form.mjs            # A + B (fast, ~30 s)
//   node _tools/check_form.mjs --wave     # + C (slow, ~7 min)
//   node _tools/check_form.mjs --strict   # exit 1 when a target band is missed
import { readFileSync, writeFileSync } from 'node:fs'
import vm from 'node:vm'
import { bellGeometry, bellDeviation, assertSliceReplay } from './bell_frame.mjs'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const WANT_WAVE = process.argv.includes('--wave')
const STRICT = process.argv.includes('--strict')

let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: () => null, useEffect() {}, useRef: () => ({ current: null }), useState: v => [v, () => {}] })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, String, console, parseInt,
  Map, Set, Float32Array, JSON, Array, Object, Error, isNaN, parseFloat, Date,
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

const CANVAS = 150
const DT = 1 / 60

/** The body axis per species — the coordinate the travelling wave runs along. */
const AXES = {
  jelly: { label: 'bell core→arm tips (source angle)', kind: 'radial' },
  squid: { label: 'bell→arm tip', kind: 'y' },
  manta: { label: 'wing root→tip', kind: 'y' },
  fish: { label: 'head→tail', kind: 'index' },
}

/**
 * Target bands from tokenmonster-v3-spec.md §7.2; the jellyfish ones are v4's.
 *
 * The jellyfish's wave axis is the SOURCE formula's own angle (the bell core →
 * the arm tips): the body is a band around its origin, and the source's angle
 * is the coordinate that runs along it without shearing the comb (§9.9). The
 * bands themselves are unchanged: they still say "not stiff" (12–22 px of
 * non-rigid motion per second), "the wave is there" (≥ 8 px/s) and "the wave
 * travels" (1.5–3 s across the body).
 *
 * The *measurement* changed, the band did not: the wave is now read off the
 * body's own radial displacement, with the bell's pulse separated out
 * exactly, instead of off the deformed radius, where the pulse (±16 % of the
 * radius) hides the wave behind it.
 */
const TARGETS = {
  'jelly.maxWindow14': [0, 600],
  'jelly.rigidRms1s': [12, 22],
  'jelly.waveAmp': [8, Infinity],
  'jelly.waveLagS': [1.5, 3],
}

function formFor(body, energy, formIndex = MID) {
  const base = api.FORMS[formIndex]
  const points = body === 'jelly' ? base.points : api.pointsOf(body, energy)
  return { ...base, body, energy, points, size: 0.88 + 0.24 * energy }
}

/**
 * The body as projected, *before* ink shading: the shading pass drops points
 * per pixel, so only this view keeps point i of one frame tied to point i of
 * the next — which the rigid-residual and wave metrics need.
 */
function frameOf(form, t, buffer) {
  const count = api.projectBody(form, t, CANVAS, CANVAS, buffer, 0)
  const xs = new Float64Array(count)
  const ys = new Float64Array(count)
  for (let i = 0; i < count; i += 1) { xs[i] = buffer[i * 3]; ys[i] = buffer[i * 3 + 1] }
  return { count, xs, ys }
}

/**
 * The bell frame — the jellyfish's own geometry underneath the render-layer
 * deformation.
 *
 * `deform` computes the wave's phase coordinate `s` from the radius the body
 * has *before* the bell's pulse scales it, and it displaces every point along
 * that radius's own tangent. The gate therefore measures on the same two
 * quantities. Binning the *deformed* cloud instead would measure the pulse:
 * the pulse moves the radius by ±16 %, i.e. ±0.34 in `s` — more than half a
 * bin — and the wave-lag reading collapses from 2.0 s to 1.07 s.
 *
 * The ruler is rebuilt by `bell_frame.mjs` and checked against the shipped
 * path: `deform` on the rebuilt cloud has to reproduce `projectBody` exactly,
 * so the rebuild cannot silently drift away from the code it measures.
 */
function bellFrame(form, t, baseBuffer, bell) {
  const count = bellGeometry(api, form, t, baseBuffer, bell, CANVAS)
  return { count }
}

/**
 * How far the rebuilt frame is from the shipped one. Zero means the rebuild
 * is the shipped projection; anything else means the gate is measuring a
 * frame the app never draws, and the wave numbers would be meaningless.
 */
function frameDeviation(form, t, baseBuffer, signalBuffer, count) {
  return bellDeviation(api, form, t, baseBuffer, signalBuffer, count, CANVAS)
}

/* ── A. density ─────────────────────────────────────────────────────── */

/**
 * One rank tier. The peak density (maxWindow14) is the blob detector: a thin
 * ribbon inks every pixel it touches with many points, so "dense pixels" is
 * not a defect — but a *peak* of thousands of points inside 14×14 px is a
 * solid black blot.
 */
function densityAt(body, energy, formIndex) {
  const form = formFor(body, energy, formIndex)
  const buf = new Float32Array(api.bufferLength(form))
  const count = api.project(form, 2.4, CANVAS, CANVAS, buf, 0)
  const hits = new Int32Array(CANVAS * CANVAS)
  let cut = 0
  for (let i = 0; i < count; i += 1) {
    const x = buf[i * 3], y = buf[i * 3 + 1]
    if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) { cut += 1; continue }
    hits[Math.floor(y) * CANVAS + Math.floor(x)] += 1
  }
  let inked = 0
  let dense = 0
  for (const h of hits) { if (h > 0) inked += 1; if (h >= 3) dense += 1 }
  const W = 14
  let maxWindow = 0
  for (let y = 0; y + W <= CANVAS; y += 1) {
    for (let x = 0; x + W <= CANVAS; x += 1) {
      let sum = 0
      for (let j = 0; j < W; j += 1) for (let i = 0; i < W; i += 1) sum += hits[(y + j) * CANVAS + (x + i)]
      if (sum > maxWindow) maxWindow = sum
    }
  }
  return {
    body, rank: formIndex, count, cut, cutPct: +(100 * cut / Math.max(1, count)).toFixed(3),
    inkedPx: inked, densePx: dense,
    densePct: +(100 * dense / Math.max(1, inked)).toFixed(2),
    fillPct: +(100 * inked / (CANVAS * CANVAS)).toFixed(2),
    maxWindow14: maxWindow,
  }
}

/** The worst tier — a fresh creature starts at rank 0, so rank 0 counts. */
function density(body) {
  const tiers = [0, MID, LAST].map(rank => densityAt(body, rank / LAST, rank))
  const worst = tiers.reduce((a, b) => (b.maxWindow14 > a.maxWindow14 ? b : a))
  return { ...worst, tiers }
}

/* ── B. rigid residual ──────────────────────────────────────────────── */

function rigidResidual(a, b) {
  const n = Math.min(a.count, b.count)
  let ax = 0, ay = 0, bx = 0, by = 0
  for (let i = 0; i < n; i += 1) { ax += a.xs[i]; ay += a.ys[i]; bx += b.xs[i]; by += b.ys[i] }
  ax /= n; ay /= n; bx /= n; by /= n
  let sxx = 0, sxy = 0
  for (let i = 0; i < n; i += 1) {
    const dx = a.xs[i] - ax, dy = a.ys[i] - ay
    sxx += dx * (b.xs[i] - bx) + dy * (b.ys[i] - by)
    sxy += dx * (b.ys[i] - by) - dy * (b.xs[i] - bx)
  }
  const theta = Math.atan2(sxy, sxx)
  const c = Math.cos(theta), s = Math.sin(theta)
  let sum = 0, worst = 0
  for (let i = 0; i < n; i += 1) {
    const dx = a.xs[i] - ax, dy = a.ys[i] - ay
    // dx/dy are already centred on A's centroid, so B's centroid is added
    // back once — not (bx - ax)
    const rx = c * dx - s * dy + bx
    const ry = s * dx + c * dy + by
    const e = Math.hypot(b.xs[i] - rx, b.ys[i] - ry)
    sum += e * e
    if (e > worst) worst = e
  }
  return { rms: Math.sqrt(sum / n), max: worst, theta: (theta * 180) / Math.PI }
}

function deformation(body, energy = 0.5, formIndex = MID) {
  const form = formFor(body, energy, formIndex)
  const buf = new Float32Array(api.bufferLength(form))
  const base = frameOf(form, 10, buf)
  const out = { body }
  for (const dt of [0.25, 1, 4]) {
    const b = frameOf(form, 10 + dt, buf)
    const r = rigidResidual(base, b)
    out[`rigidRms${dt}s`] = +r.rms.toFixed(2)
    out[`rigidMax${dt}s`] = +r.max.toFixed(2)
  }
  return out
}

/* ── C. travelling wave ─────────────────────────────────────────────── */

/**
 * The travelling wave, measured on the axis each species actually grows
 * along. Only the two axes that carry a continuous curve are measured here:
 *   jelly — the source formula's own angle (bell core → arm tips),  fish —
 *   the curve parameter.
 * The remaining species grow along +y and their head end is an empty
 * region, so their wave metrics come from analyze_motion.mjs (which uses a
 * proper body axis); measuring them here would only produce zeros.
 *
 * The jellyfish is measured on the body's own axis and its own radial
 * velocity — see `bell_frame.mjs` for why both have to be the source
 * formula's angle and the radial direction. The fish axis keeps its older
 * reading on purpose: it carries ~13 wave cycles along the body, so a
 * slice-to-slice lag there is only defined modulo the period — the reliable
 * fish measurement is the two-point correlation pinned in test_client (15).
 */
function wave(body, energy = 0.5, formIndex = MID, seconds = 16) {
  const axis = AXES[body]
  if (!axis || (axis.kind !== 'radial' && axis.kind !== 'axial' && axis.kind !== 'index')) {
    return { body, axis: axis ? axis.label : '—', waveSkipped: 'use analyze_motion.mjs' }
  }
  const form = formFor(body, energy, formIndex)
  const buf = new Float32Array(api.bufferLength(form))
  const baseBuf = new Float32Array(api.bufferLength(form))
  const framing = api.framingOf(form, CANVAS, CANVAS)
  const ox = framing.ox
  const oy = framing.oy
  // the jellyfish is measured on the body's own geometry — the source
  // formula's angle and the radius the wave displaces along — not on the
  // deformed cloud
  const bell = axis.kind === 'radial'
    ? {
      r: new Float64Array(api.bufferLength(form) / 3),
      ux: new Float64Array(api.bufferLength(form) / 3),
      uy: new Float64Array(api.bufferLength(form) / 3),
      s: new Float64Array(api.bufferLength(form) / 3),
    }
    : null
  // the swing buffers: the wave's own radial displacement, frame by frame
  const swing = bell ? [new Float64Array(buf.length), new Float64Array(buf.length)] : null
  let swingSlot = 0
  // the axial axis is the canvas direction the heading is mapped onto, the
  // same one deform() travels along — measured against the envelope so the
  // slice boundaries do not move with the body's rotation
  const species = api.SPECIES.find(item => item.body === body)
  const bearing = species ? species.bearing : null
  const fx = bearing === null ? 0 : Math.cos(bearing)
  const fy = bearing === null ? 0 : -Math.sin(bearing)
  const reach = framing.fit.omax * framing.scale
  const NS = 8
  const FRAMES = seconds * 60
  const STRIDE = 3
  const KEEP = 2500
  // one value per sampled frame per slice: the mean transverse velocity of
  // that slice at that instant. Pushing every point instead would make the
  // correlation lag count points rather than time.
  const series = Array.from({ length: NS }, () => [])
  let prev = null
  for (let f = 0; f < FRAMES; f += 1) {
    const t = 10 + f * DT
    const cur = frameOf(form, t, buf)
    if (bell) {
      const count = bellFrame(form, t, baseBuf, bell).count
      if (f === 0 || f % 60 === 0) {
        const dev = frameDeviation(form, t, baseBuf, buf, count)
        if (dev > 1e-3) throw new Error(`bell frame differs from projectBody by ${dev} px`)
      }
      // The wave's own radial displacement. The deformation is a uniform
      // pulse plus a radial swing, and the two separate exactly:
      // r_deformed = pulse · r_base + swing. Reading the radius straight off
      // the deformed cloud would measure the pulse with it (the pulse moves
      // the radius by ±16 % of it, the same order as the wave itself).
      const pulse = api.deformPulse(form, t)
      const slot = swingSlot
      for (let i = 0; i < cur.count; i += 1) {
        swing[slot][i] = Math.hypot(cur.xs[i] - ox, cur.ys[i] - oy) - pulse * bell.r[i]
      }
    }
    if (prev && f % STRIDE === 0) {
      const sums = new Float64Array(NS)
      const counts = new Int32Array(NS)
      const prevSwing = bell ? swing[1 - swingSlot] : null
      for (let i = 0; i < cur.count; i += 1) {
        const x = cur.xs[i]
        const y = cur.ys[i]
        const px = prev.xs[i]
        const py = prev.ys[i]
        let s, across
        if (axis.kind === 'radial') {
          // the axis is the body's own source angle, and the wave's signal is
          // its own radial displacement over time
          s = bell.s[i]
          across = (swing[swingSlot][i] - prevSwing[i]) / DT
        } else if (axis.kind === 'axial') {
          const dx = x - ox
          const dy = y - oy
          const along = dx * fx + dy * fy
          s = Math.min(0.9999, Math.max(0, (reach - along) / (2 * reach)))
          // transverse velocity: the component across the travel axis
          across = ((x - px) * -fy + (y - py) * fx) / DT
        } else {
          s = 1 - i / Math.max(1, cur.count - 1)
          across = Math.hypot(x - px, y - py) / DT
        }
        const b = Math.min(NS - 1, Math.max(0, Math.floor(s * NS)))
        sums[b] += across
        counts[b] += 1
      }
      for (let b = 0; b < NS; b += 1) series[b].push(counts[b] ? sums[b] / counts[b] : NaN)
    }
    prev = cur
    if (bell) swingSlot = 1 - swingSlot
  }
  const means = series.map(arr => {
    let sum = 0
    let n = 0
    for (const v of arr) {
      if (!Number.isFinite(v)) continue
      sum += v
      n += 1
    }
    return n ? sum / n : 0
  })

  if (axis.kind === 'radial' || axis.kind === 'axial') {
    // AC amplitude: the steady rotation of the body is a DC offset here, the
    // wave is what is left after it is removed
    const ac = series.map((arr, b) => {
      let sum = 0
      let n = 0
      for (const v of arr) {
        if (!Number.isFinite(v)) continue
        sum += Math.abs(v - means[b])
        n += 1
      }
      return n ? sum / n : 0
    })
    // head → tail lag, accumulated over neighbouring slices: the argmax of
    // each pair's cross-correlation, refined parabolically (the correlation is
    // broad and whole samples are 0.05 s). This is unambiguous as long as
    // neighbouring slices differ by less than half a wave cycle — the
    // jellyfish carries 2.0 cycles over 8 slices = 0.25 per gap.
    const MAX_PAIR_LAG = 40
    let lagTotal = 0
    let pairs = 0
    let scoreSum = 0
    let clipped = false
    const scores = new Float64Array(MAX_PAIR_LAG + 1)
    for (let b = 0; b + 1 < NS; b += 1) {
      const a = series[b]
      const c = series[b + 1]
      const len = Math.min(a.length, c.length)
      if (len < 120) continue
      let best = -Infinity
      let bestLag = 0
      for (let lag = 0; lag <= MAX_PAIR_LAG; lag += 1) {
        let sum = 0
        let n = 0
        for (let i = 0; i + lag < len; i += 1) {
          const av = a[i]
          const cv = c[i + lag]
          if (!Number.isFinite(av) || !Number.isFinite(cv)) continue
          sum += (av - means[b]) * (cv - means[b + 1])
          n += 1
        }
        scores[lag] = n < 60 ? -Infinity : sum / Math.sqrt(n)
        if (scores[lag] > best) {
          best = scores[lag]
          bestLag = lag
        }
      }
      if (bestLag >= MAX_PAIR_LAG - 2) clipped = true
      let refined = bestLag
      if (bestLag > 0 && bestLag < MAX_PAIR_LAG) {
        const y0 = scores[bestLag - 1]
        const y1 = scores[bestLag]
        const y2 = scores[bestLag + 1]
        const denom = y0 - 2 * y1 + y2
        if (Number.isFinite(denom) && denom !== 0) refined = bestLag + (0.5 * (y0 - y2)) / denom
      }
      lagTotal += refined
      scoreSum += best
      pairs += 1
    }
    return {
      body, axis: axis.label,
      waveAmpHead: +ac[0].toFixed(3),
      waveAmpTail: +ac[NS - 1].toFixed(3),
      waveAmp: +Math.max(ac[0], ac[NS - 1]).toFixed(3),
      waveLagS: +(pairs ? (lagTotal / pairs) * (NS - 1) * DT * STRIDE : 0).toFixed(2),
      waveCorrelation: pairs ? +(scoreSum / pairs).toFixed(2) : null,
      waveLagClipped: clipped || undefined,
    }
  }

  const base = series[0].slice(0, KEEP)
  const baseMean = means[0]
  const centred = base.map(v => v - baseMean)
  let best = { lag: 0, score: -Infinity, slice: -1 }
  for (let b = 1; b < NS; b += 1) {
    const other = series[b].slice(0, KEEP)
    const otherMean = means[b]
    const len = Math.min(centred.length, other.length)
    for (let lag = 0; lag < 200; lag += 1) {
      let sum = 0, n = 0
      for (let i = 0; i + lag < len; i += 1) {
        const av = centred[i]
        const cv = other[i + lag]
        if (!Number.isFinite(av) || !Number.isFinite(cv)) continue
        sum += av * (cv - otherMean)
        n += 1
      }
      if (n < 40) continue
      const score = sum / Math.sqrt(n)
      if (score > best.score) best = { lag, score, slice: b }
    }
  }
  return {
    body, axis: axis.label,
    waveAmpHead: +means[0].toFixed(3),
    waveAmpTail: +means[NS - 1].toFixed(3),
    waveAmp: +Math.max(Math.abs(means[0]), Math.abs(means[NS - 1])).toFixed(3),
    waveLagS: +(best.lag * DT * STRIDE).toFixed(2),
    waveCorrelation: Number.isFinite(best.score) ? +best.score.toFixed(2) : null,
  }
}

/* ── run ────────────────────────────────────────────────────────────── */

const rows = []
for (const species of api.SPECIES) {
  const d = density(species.body)
  const m = deformation(species.body)
  const w = WANT_WAVE ? wave(species.body) : {}
  rows.push({ id: species.id, ...d, ...m, ...w })
}

const cols = [
  ['id', 9], ['rank', 5], ['count', 7], ['cutPct', 7], ['inkedPx', 8], ['densePx', 8],
  ['maxWindow14', 12], ['rigidRms0.25s', 13], ['rigidRms1s', 11], ['rigidRms4s', 11],
]
if (WANT_WAVE) cols.push(['axis', 20], ['waveAmpHead', 12], ['waveAmpTail', 12], ['waveLagS', 10], ['waveCorrelation', 15])
const header = cols.map(([k, w]) => k.padEnd(w)).join('')
console.log(`form diagnostics · canvas ${CANVAS}px${WANT_WAVE ? ' · wave on' : ''}\n`)
console.log(header)
console.log('─'.repeat(header.length))
for (const r of rows) console.log(cols.map(([k, w]) => String(r[k] ?? '—').padEnd(w)).join(''))

console.log('\ntargets (tokenmonster-v3-spec §7.2):')
let failed = 0
for (const [key, [lo, hi]] of Object.entries(TARGETS)) {
  const [id, metric] = key.split('.')
  const row = rows.find(r => r.id === id)
  const value = row ? row[metric] : undefined
  const ok = value !== undefined && value >= lo && value <= hi
  if (!ok) failed += 1
  console.log(`  ${ok ? 'PASS' : 'MISS'}  ${key.padEnd(22)} value=${value}  target=[${lo}, ${hi}]`)
}
/* ── D. slice replay (the jellyfish's cut ranks) ─────────────────────── */

/**
 * The jellyfish's top ranks cut the body into slices, and the slice's cut
 * turns with the body — so `phaseOf` replays the grid every frame for them.
 * That replay has to keep EXACTLY the cells `rawShape` keeps, and each phase
 * has to land on the cell it belongs to; if it does not, the wave's phase
 * rides on the wrong points and the body axis is scrambled. Nothing in the
 * rendered output shows it, so it gets its own gate.
 *
 * This is not a threshold: it either holds or it does not.
 */
const SLICE_TIMES = [0, 0.37, 1.1, 2.43, 5.9, 12.4, 30.1]
let sliceFailures = 0
console.log('\nslice replay (jellyfish ranks with a cut body):')
for (let rank = 0; rank < api.FORMS.length; rank += 1) {
  const form = formFor('jelly', rank / LAST, rank)
  if (!form.mod || !form.mod.slice) continue
  try {
    for (const t of SLICE_TIMES) assertSliceReplay(api, form, t)
    console.log(`  PASS  ${api.FORMS[rank].id.padEnd(10)} keeps exactly the cells rawShape keeps, every phase on its own cell (${SLICE_TIMES.length} moments)`)
  } catch (err) {
    sliceFailures += 1
    console.log(`  FAIL  ${api.FORMS[rank].id.padEnd(10)} ${err.message}`)
  }
}
if (sliceFailures) {
  console.log(`\n${sliceFailures} slice replay(s) broken`)
  process.exitCode = 1
}

if (WANT_WAVE) {
  console.log('\nJSON:')
  console.log(JSON.stringify(rows, null, 2))
}
console.log(failed ? `\n${failed} target(s) not met yet` : '\nall targets met')
if (STRICT && failed) process.exitCode = 1
const outFile = new URL('../_preview/form-report.json', import.meta.url)
writeFileSync(outFile, JSON.stringify({ canvas: CANVAS, wave: WANT_WAVE, rows }, null, 2))
console.log('wrote', decodeURIComponent(outFile.pathname))
