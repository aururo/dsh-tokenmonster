// Forward-motion gate: does the creature read as swimming forward?
//
//   A. head lead — with the heading pinned to +x, the body's leading end must
//      sit ahead of the ink centroid. `headLeadDeg` is the angle between the
//      centroid→head vector and the direction of travel.
//   B. wave direction — a travelling body wave must run head → tail. The body
//      is binned along its own forward axis and neighbouring bins are
//      cross-correlated: a positive lag means the trailing bin reaches each
//      phase later, i.e. the crest arrives at the tail last. Neighbouring bins
//      rather than head-against-tail, because a head-to-tail travel time
//      longer than half a period aliases onto a negative lag.
//
//      The jellyfish is the one body with no canvas head-to-tail axis: it is a
//      band around its own origin, so its wave runs along the SOURCE formula's
//      own angle — the bell core out to the arm tips — and the bell core *is*
//      the head, so core → tips is head → tail. Its signal is the wave's own
//      radial displacement over time (the direction the wave displaces the
//      body in), with the bell's pulse separated out exactly.
//
//      The radius cannot carry the wave's phase: the comb on this creature is
//      a set of radial hairs, so the radius swings ±19 raw units inside one
//      grid row — a wave on the radius runs through the hairs at random. See
//      _tools/bell_frame.mjs.
//   C. transverse vs travel — how much of the motion is sideways wobble. A
//      ratio above 1 means the body wobbles more than it advances, which is
//      what makes a creature read as wriggling on the spot.
//
// The head is the leading 5% of the body along the axis the bearing points
// forward, taken on the *unrotated* projection — so a bearing error shows up
// as a large angle instead of being papered over by the paint rotation. But
// a 180° error CANNOT show up here: the gate would simply call the other end
// the head. That case is covered where the head is settled independently, from
// the upstream's own frame, in `test_client`'s test 14. Only points that land
// inside the canvas count: fish needs that last clause — its `0.3/k`
// singularity throws a handful of samples hundreds of pixels outside, and
// those outliers otherwise fill the "leading 5%" and report a head 127 px
// ahead of the centroid, which no viewer can see.
//
// Thresholds come from tokenmonster-v4-spec.md §4 / F2 / F4 / F5 / F6:
//   head lead   ≤ 15°      every swimmer
//   transverse  ≤ 0.8      manta, fish
//   wave        head→tail  jellyfish
//
// Usage: node _tools/check_forward.mjs [seconds=20]
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { bellGeometry, bellDeviation } from './bell_frame.mjs'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const CANVAS = 150
const HALF = CANVAS / 2
const ROT_FIT = 0.92
const DT = 1 / 60
const SECONDS = Number(process.argv[2] || 20)
const BINS = 32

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

function formOf(species, rank) {
  const base = api.FORMS[rank]
  const energy = rank / (api.FORMS.length - 1)
  const points = species.body === 'jelly' ? base.points : api.pointsOf(species.body, energy)
  return { ...base, body: species.body, energy, points, size: 0.88 + 0.24 * energy }
}

/** Canvas position of a body point after the paint rotation (heading 0). */
function painted(x, y, yaw) {
  const ox = (x - HALF) * ROT_FIT
  const oy = (y - HALF) * ROT_FIT
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  return [HALF + ox * cos - oy * sin, HALF + ox * sin + oy * cos]
}

/** Subtract a moving average, so the slow turn of the body does not swamp the wave. */
function highPass(signal, window) {
  const out = new Float64Array(signal.length)
  let sum = 0
  let count = 0
  for (let i = 0; i < signal.length; i += 1) {
    sum += signal[i]
    count += 1
    if (i >= window) {
      sum -= signal[i - window]
      count -= 1
    }
    out[i] = signal[i] - sum / count
  }
  return out
}

/**
 * Dominant period (frames): the first autocorrelation peak after lag 0.
 * A travelling wave is close to a pure sinusoid, so its autocorrelation
 * falls from lag 0, crosses zero a quarter period in, then peaks again one
 * period later.
 *
 * The zero crossing is what makes this safe: without it a single noisy uptick
 * right after lag 0 would arm the search and return a 2-frame "period",
 * which would clamp every adjacent-bin lag to ±1 frame and silently report
 * the wave as flat.
 */
function dominantPeriod(signal) {
  const n = signal.length
  const corr = lag => {
    let sum = 0
    for (let i = 0; i + lag < n; i += 1) sum += signal[i] * signal[i + lag]
    return sum
  }
  let prev = corr(0)
  let armed = false
  for (let lag = 1; lag <= Math.floor(n / 2); lag += 1) {
    const value = corr(lag)
    if (value < 0) armed = true
    else if (armed && value < prev && lag - 1 >= 4) return { frames: lag - 1, fallback: false }
    prev = value
  }
  // no peak after the zero crossing: the signal is not periodic enough to
  // measure, so the aliasing guard below is unverified — say so instead of
  // passing a made-up period off as a measurement
  return { frames: Math.max(4, Math.floor(n / 4)), fallback: true }
}

/** Lag (frames, sub-frame) at which `leader` best matches `follower`, searched within ±limit. */
function bestLag(leader, follower, limit) {
  let e0 = 0
  let e1 = 0
  for (let i = 0; i < leader.length; i += 1) {
    e0 += leader[i] * leader[i]
    e1 += follower[i] * follower[i]
  }
  const norm = Math.sqrt(e0 * e1) || 1
  const corr = new Float64Array(2 * limit + 1)
  for (let lag = -limit; lag <= limit; lag += 1) {
    let sum = 0
    for (let i = 0; i < leader.length; i += 1) {
      const j = i + lag
      if (j < 0 || j >= follower.length) continue
      sum += leader[i] * follower[j]
    }
    corr[lag + limit] = sum / norm
  }
  let at = limit
  for (let i = 0; i < corr.length; i += 1) if (corr[i] > corr[at]) at = i
  // parabolic refinement: with 32 bins a jellyfish pair lags by ~2 frames, and
  // rounding that to an integer would put a third of the pairs at zero
  let lag = at - limit
  if (at > 0 && at < corr.length - 1) {
    const a = corr[at - 1]
    const b = corr[at]
    const c = corr[at + 1]
    const denom = a - 2 * b + c
    if (denom < 0) lag += (0.5 * (a - c)) / denom
  }
  return { lag, corr: corr[at], atCap: at === 0 || at === corr.length - 1 }
}

const rows = []
for (const species of api.SPECIES) {
  const form = formOf(species, MID)
  const buffer = new Float32Array(api.bufferLength(form))
  const bearing = species.bearing === null ? 0 : species.bearing
  const yaw = bearing
  const travel = api.CRUISE_SPEED * (species.speed || 1)
  const FRAMES = Math.round(SECONDS * 60)
  // The body's own forward direction in the canvas space the projection
  // produces (the framing is a pure scale + translate, so it is the raw
  // direction too): a body-space vector u lands on R(yaw + bearing)·u, so the
  // forward one is R(−bearing)·(1, 0), and the across axis is its normal.
  const fx = Math.cos(bearing)
  const fy = -Math.sin(bearing)
  // The jellyfish is the one body with no head-to-tail axis: it is a band
  // around its own origin and its wave travels along the radius. It is
  // binned by radius (core → tips) and its signal is the tangential velocity
  // — the component of a point's velocity along its own tangent, which is the
  // direction the wave displaces the band in. The head *is* the body origin,
  // so core → tips reads as head → tail.
  const radialWave = species.body === 'jelly'
  const framing = radialWave ? api.framingOf(form, CANVAS, CANVAS) : null
  const ox = framing ? framing.ox : 0
  const oy = framing ? framing.oy : 0
  // the body's own geometry: the source formula's angle (the wave's phase
  // coordinate) and the radius the wave displaces along
  const baseBuffer = radialWave ? new Float32Array(buffer.length) : null
  const bell = radialWave
    ? {
      r: new Float64Array(buffer.length / 3),
      ux: new Float64Array(buffer.length / 3),
      uy: new Float64Array(buffer.length / 3),
      s: new Float64Array(buffer.length / 3),
    }
    : null
  // the wave's own radial displacement, frame by frame: the deformation is a
  // uniform pulse plus a radial swing, and the two separate exactly
  // (r_deformed = pulse · r_base + swing), so the pulse cannot hide the wave
  const swing = radialWave ? [new Float64Array(buffer.length), new Float64Array(buffer.length)] : null
  let swingSlot = 0
  /** The body-axis slice a point belongs to: 0 at the bell core, BINS-1 at the tips. */
  const radialBin = (i) => {
    const bin = Math.floor(bell.s[i] * BINS)
    return Math.min(BINS - 1, Math.max(0, bin))
  }
  /** The point's own radial displacement over time — the direction the wave moves the body. */
  const radialSignal = (i) => {
    return (swing[swingSlot][i] - swing[1 - swingSlot][i]) / DT
  }
  const binSum = new Float64Array(BINS)
  const binCount = new Float64Array(BINS)
  const binSeries = Array.from({ length: BINS }, () => [])

  let prev = null
  let drift = 0
  let headDrift = 0
  let trans = 0
  let frames = 0
  let leadSum = 0
  let aheadSum = 0
  let leadN = 0
  let visible = 0
  for (let f = 0; f < FRAMES; f += 1) {
    const t = 2.4 + f * DT
    const count = api.projectBody(form, t, CANVAS, CANVAS, buffer, 0)
    if (radialWave) {
      // the body's own geometry: the source formula's angle and the radius
      // the wave is defined on — the ruler the wave is measured with
      const bcount = bellGeometry(api, form, t, baseBuffer, bell, CANVAS)
      if (f === 0 || f % 60 === 0) {
        const dev = bellDeviation(api, form, t, baseBuffer, buffer, bcount, CANVAS)
        if (dev > 1e-3) throw new Error(`bell frame differs from projectBody by ${dev} px`)
      }
      // the wave's own radial displacement: the deformation is a uniform pulse
      // plus a radial swing, and the two separate exactly
      const pulse = api.deformPulse(form, t)
      for (let i = 0; i < count; i += 1) {
        swing[swingSlot][i] = Math.hypot(buffer[i * 3] - ox, buffer[i * 3 + 1] - oy) - pulse * bell.r[i]
      }
      // the first frame has no predecessor: the signal there is zero
      if (f === 0) swing[1 - swingSlot].set(swing[swingSlot])
    }
    let lead = -Infinity
    let tail = Infinity
    for (let i = 0; i < count; i += 1) {
      const x = buffer[i * 3]
      const y = buffer[i * 3 + 1]
      if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) continue
      const along = x * fx + y * fy
      if (along > lead) lead = along
      if (along < tail) tail = along
    }
    if (!(lead > tail)) continue
    const cut = tail + (lead - tail) * 0.95
    const span = lead - tail
    binSum.fill(0)
    binCount.fill(0)
    let hx = 0
    let hy = 0
    let hn = 0
    let cx = 0
    let cy = 0
    let wsum = 0
    for (let i = 0; i < count; i += 1) {
      const x = buffer[i * 3]
      const y = buffer[i * 3 + 1]
      if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) continue
      const along = x * fx + y * fy
      const across = -x * fy + y * fx
      const w = Math.max(0.05, buffer[i * 3 + 2])
      const [px, py] = painted(x, y, yaw)
      cx += px * w
      cy += py * w
      wsum += w
      visible += 1
      if (along >= cut) {
        hx += px
        hy += py
        hn += 1
      }
      const bin = radialWave ? radialBin(i) : Math.min(BINS - 1, Math.floor(((along - tail) / span) * BINS))
      const signal = radialWave ? radialSignal(i) : across
      binSum[bin] += signal * w
      binCount[bin] += w
    }
    if (radialWave) swingSlot = 1 - swingSlot
    for (let k = 0; k < BINS; k += 1) binSeries[k].push(binCount[k] > 0 ? binSum[k] / binCount[k] : 0)
    cx /= wsum
    cy /= wsum
    hx /= Math.max(1, hn)
    hy /= Math.max(1, hn)
    leadSum += Math.atan2(Math.abs(hy - cy), hx - cx)
    aheadSum += hx - cx
    leadN += 1
    if (prev) {
      drift += (cx - prev.cx) / DT
      trans += Math.abs((cy - prev.cy) / DT)
      headDrift += (hx - prev.hx) / DT
      frames += 1
    }
    prev = { cx, cy, hx, hy }
  }

  // wave direction: the lag between neighbouring bins, on the high-passed
  // across signal. `along` grows towards the leading end, so bin BINS-1 is the
  // head and bin 0 the tail; a positive lag means the trailing bin reaches
  // each phase later, i.e. the crest travels head → tail. The jellyfish's
  // bins are its body axis instead: bin 0 is the bell core (the head) and
  // bin BINS-1 the arm tips (the tail), so the pair order is inverted for it —
  // the core leads, the tips follow.
  //
  // Neighbouring bins, not head-against-tail: a body wave is close to a pure
  // sinusoid, so a head-to-tail travel time longer than half a period aliases
  // onto a negative lag and reports the direction backwards. The jellyfish's
  // core→tips time is 2.5 s against a 1.67 s period — exactly that case.
  //
  // 32 bins rather than 8, so that no single pair lags by more than half a
  // period. What the pair lag measures is the *dominant* across signal, which
  // is not always the body wave: the fish's across signal is dominated by the
  // source formula's overall sweep `c = d − tt` (4.83 s, running towards the
  // head), not by the rib wave v3 flipped to run head → tail (2.42 s). The
  // fish therefore reads tail→head here and head→tail in test_client — two
  // different waves, both real; the note under the table spells it out.
  //
  // A pair that lands on the search cap, a correlation too weak to trust, or a
  // period that fell back to n/4 all mark the reading unverified instead of
  // printing a direction as if it were measured.
  const window = Math.max(8, Math.round(FRAMES / 4))
  const series = binSeries.map(signal => highPass(signal, window))
  // the period is read off the leading slice: the head slice on the forward
  // axis, the bell core on the radius (the core is the dense one)
  const { frames: period, fallback: periodFallback } = dominantPeriod(radialWave ? series[0] : series[BINS - 1])
  const limit = Math.max(1, Math.floor(period / 2))
  let lagSum = 0
  let corrSum = 0
  let capped = 0
  for (let k = 0; k < BINS - 1; k += 1) {
    const { lag, corr, atCap } = radialWave
      ? bestLag(series[k], series[k + 1], limit)
      : bestLag(series[k + 1], series[k], limit)
    lagSum += lag
    corrSum += corr
    if (atCap) capped += 1
  }
  const pairs = BINS - 1
  const bestLagFrames = lagSum
  const bestCorr = corrSum / pairs
  const waveReliable = bestCorr >= 0.6 && capped === 0 && !periodFallback

  const inkDrift = drift / Math.max(1, frames)
  const hDrift = headDrift / Math.max(1, frames)
  const transverse = trans / Math.max(1, frames)
  const leadDeg = (leadSum / Math.max(1, leadN)) * (180 / Math.PI)
  rows.push({
    id: species.id,
    headLeadDeg: +leadDeg.toFixed(1),
    headAhead: +(aheadSum / Math.max(1, leadN)).toFixed(1),
    inkDrift: +inkDrift.toFixed(2),
    headDrift: +hDrift.toFixed(2),
    transverse: +transverse.toFixed(2),
    travel: +travel.toFixed(2),
    ratio: +(transverse / travel).toFixed(2),
    waveTravelS: +(bestLagFrames * DT).toFixed(2),
    waveLagPerBinS: +((bestLagFrames / pairs) * DT).toFixed(3),
    wavePeriodS: +(period * DT).toFixed(2),
    wavePeriodFallback: periodFallback,
    waveCorr: +bestCorr.toFixed(2),
    waveCapped: capped,
    waveReliable,
    waveDir: bestLagFrames > 0 ? 'head→tail' : bestLagFrames < 0 ? 'tail→head' : 'flat',
    visiblePts: Math.round(visible / Math.max(1, leadN)),
  })
}

console.log(`forward-motion gate · ${SECONDS}s at 60fps · rank 4 · heading pinned to +x`)
console.log(
  ['species', 'headLead°', 'headAhead', 'inkDrift', 'headDrift', 'transverse', 'travel', 'trans/travel', 'waveTravel', 'lag/bin', 'waveT', 'waveCorr', 'waveDir', 'visible'].join(' '),
)
for (const row of rows) {
  console.log(
    [
      row.id.padEnd(9),
      `${row.headLeadDeg}°`.padEnd(10),
      `${row.headAhead}px`.padEnd(10),
      String(row.inkDrift).padEnd(9),
      String(row.headDrift).padEnd(10),
      String(row.transverse).padEnd(11),
      String(row.travel).padEnd(7),
      String(row.ratio).padEnd(12),
      `${row.waveTravelS}s`.padEnd(10),
      `${row.waveLagPerBinS}s`.padEnd(8),
      `${row.wavePeriodS}s${row.wavePeriodFallback ? '*' : ''}`.padEnd(9),
      String(row.waveCorr).padEnd(8),
      `${row.waveDir}${row.waveReliable ? '' : '?'}`.padEnd(11),
      String(row.visiblePts),
    ].join(' '),
  )
}
console.log('waveTravel = summed lag over all 31 neighbouring bin pairs (the head→tail travel time); lag/bin = its mean, which must stay under half the period')
console.log('* = no autocorrelation peak: the period fell back to n/4 and the aliasing guard is unverified; ? = reading unverified (corr < 0.6, a capped pair, or a fallback period)')

const byId = id => rows.find(r => r.id === id)
// A body that swims along its own spine can put its head on the travel axis,
// so §4's ≤ 15° applies to those. Every shipped species swims along its spine
// now, and every one of them is gated on `headAhead > 0` as well (F6). Both
// numbers stay in the table either way.
//
// The six @yuruyurau ports are NOT in AXIAL: their sources give them no head
// (their bearing is 0 and they are not head-anchored), so "the leading end
// sits ahead of the centroid" has no head to sit ahead — the measure is
// vacuous for them, not failing. They still have to satisfy `headAhead > 0`
// below, which is a statement about the body leaning into its travel
// direction and holds for a body of any shape.
const AXIAL = ['jelly', 'squid', 'manta', 'fish']

/**
 * The per-species front audit (2.12.0).
 *
 * "The motion is pulled forward by the head" only means something for a
 * body that HAS a head:
 *
 *   · jelly     — a bell around its own origin. The head IS the origin,
 *                 already on the pivot: there is nothing to anchor, and
 *                 the wave runs core → tips, i.e. head → tail.
 *   · squid     — the "Colorful Squid" port. F3b settled that the dense
 *                 mantle leads and the comb teeth trail like arms, so the
 *                 mantle end is an unambiguous front — anchored since
 *                 2.12.0, before that the body turned about its middle and
 *                 nothing about it pulled the body anywhere.
 *   · manta     — the cephalic fins grow out of the leading edge.
 *   · fish      — the upstream's own frame points its head (the x = 13000
 *                 end) into the travel direction.
 *   · the six @yuruyurau ports — pseudo-random swirl clouds. Their mass is
 *                 a volume, not a body with a front, so they turn as one
 *                 piece; the "head lead" angle is a shape fact for them
 *                 (the extreme point of a cloud is off its centre of mass)
 *                 and the wave direction reads tail→head for the same
 *                 reason. Neither is a defect and neither is asserted.
 */
const AUDIT = [
  { id: 'jelly', front: 'the bell core', anchored: false, why: 'the head IS the body origin, already on the pivot' },
  { id: 'squid', front: 'the dense mantle', anchored: true, why: 'F3b: the mantle leads, the comb teeth trail like arms' },
  { id: 'manta', front: 'the head', anchored: true, why: 'the cephalic fins grow out of the leading edge' },
  { id: 'fish', front: 'the head', anchored: true, why: "the upstream's own frame points it into the travel direction" },
  { id: 'moonjelly', front: null, anchored: false, why: 'a swirl cloud — no front' },
  { id: 'octopus', front: null, anchored: false, why: 'the source calls it an octopus, but it is a swirl cloud, not an animal' },
  { id: 'bag', front: null, anchored: false, why: 'a crumpled sheet' },
  { id: 'angel', front: null, anchored: false, why: 'a one-sided fan' },
  { id: 'skirt', front: null, anchored: false, why: 'a spinning skirt — a vortex, not a body with a front' },
  { id: 'kelp', front: null, anchored: false, why: 'a frond' },
]
const worstLead = AXIAL.map(byId).reduce((a, b) => (b.headLeadDeg > a.headLeadDeg ? b : a))
const worstAhead = rows.reduce((a, b) => (b.headAhead < a.headAhead ? b : a))
// The transverse measure needs a body with a defined forward axis: the jelly's
// body is a band around its own origin and the squid's comb folds back over
// itself, so their centroid drift says nothing. The fish is in here because
// its own note below has claimed it was gated on transverse/travel all along —
// the list simply never named it.
//
// The six ports are out of this one for the same reason they are out of
// AXIAL: a forward axis they do not have.
const ratioGated = ['manta', 'fish'].map(byId)
const worstRatio = ratioGated.reduce((a, b) => (b.ratio > a.ratio ? b : a))
const jelly = byId('jelly')

const failures = []
console.log(`\nhead lead ≤ 15° (swimmers that swim along their body) — worst ${worstLead.id} ${worstLead.headLeadDeg}°`)
if (worstLead.headLeadDeg > 15) failures.push(`head lead ${worstLead.id} ${worstLead.headLeadDeg}° > 15°`)
console.log(`head ahead of the ink centroid — worst ${worstAhead.id} ${worstAhead.headAhead}px`)
if (worstAhead.headAhead <= 0) failures.push(`head ahead ${worstAhead.id} ${worstAhead.headAhead}px ≤ 0`)
console.log(`transverse/travel ≤ 0.8 — worst ${worstRatio.id} ${worstRatio.ratio} (gated: manta, fish)`)
if (worstRatio.ratio > 0.8) failures.push(`transverse/travel ${worstRatio.id} ${worstRatio.ratio} > 0.8`)
console.log(
  `jellyfish wave head→tail — ${jelly.waveDir}${jelly.waveReliable ? '' : ' (unverified)'} (travel ${jelly.waveTravelS}s over ${BINS - 1} bin pairs = ${jelly.waveLagPerBinS}s per pair, period ${jelly.wavePeriodS}s, corr ${jelly.waveCorr})`,
)
console.log(
  `  measured on the body's own axis — the source formula's angle: the bell core is the head, the arm tips are the tail, so core → tips *is* head → tail. The signal is the wave's own radial displacement over time, with the bell's pulse separated out exactly.`,
)
// ── the front audit ───────────────────────────────────────────────────────
console.log('\nthe front audit — the body plan that pulls the motion forward:')
for (const entry of AUDIT) {
  const row = byId(entry.id)
  const measured = row ? `${row.headLeadDeg}°, head ${row.headAhead}px ahead` : '—'
  console.log(
    `  ${entry.id.padEnd(10)} front ${String(entry.front || 'none').padEnd(18)} ` +
      `${entry.anchored ? 'head-anchored' : 'turns as one piece'} · ${measured} · ${entry.why}`,
  )
}
const audited = new Set(AUDIT.map(entry => entry.id))
const shipped = new Set(api.SPECIES.map(species => species.id))
for (const id of shipped) {
  if (!audited.has(id)) failures.push(`${id} has no entry in the front audit`)
}
for (const id of audited) {
  if (!shipped.has(id)) failures.push(`the front audit names ${id}, which no longer ships`)
}
const anchored = [...api.HEAD_ANCHORED_BODIES].sort()
const shouldAnchor = AUDIT.filter(entry => entry.anchored).map(entry => entry.id).sort()
if (anchored.join(',') !== shouldAnchor.join(',')) {
  failures.push(`the head-anchored set is [${anchored.join(', ')}] but the audit says [${shouldAnchor.join(', ')}]`)
}
for (const entry of AUDIT.filter(e => e.anchored)) {
  const row = byId(entry.id)
  if (!row) continue
  if (row.headLeadDeg > 15) failures.push(`${entry.id} leads with its head by ${row.headLeadDeg}° > 15°`)
  if (row.headAhead <= 0) failures.push(`${entry.id}'s head is ${row.headAhead}px ahead of its centre — not in front`)
}
console.log(
  `  the head-anchored set is [${anchored.join(', ')}] — the bodies whose head IS the motion position`,
)
if (jelly.waveDir !== 'head→tail') failures.push(`jellyfish wave ${jelly.waveDir}`)
if (!jelly.waveReliable) {
  failures.push(`jellyfish wave reading unverified (corr ${jelly.waveCorr}, capped pairs ${jelly.waveCapped}, period fallback ${jelly.wavePeriodFallback})`)
}
const fish = byId('fish')
if (fish) {
  console.log(
    `\nfish reads ${fish.waveDir} here and head→tail in test_client — both are real waves. The across signal is dominated by the source formula's sweep c = d − tt (${fish.wavePeriodS}s), while the rib wave runs at 2.42 s with the SOURCE's own sign. Both run head → tail: the fish's head is the end the upstream's own rotation (orientation − π/2) points into the travel direction — the x = 13000 end — and the species' bearing reproduces that rotation, so the body leads and the wave follows. (v3 had the rib wave's sign flipped and the bearing at +π/2 on a wrong reading of which end is the head; the fish was drawn tail-first and rippled into its own face. See tokenmonster-v4-spec.md §11.) The fish is gated on head lead and transverse/travel; its wave direction is asserted in test_client.`,
  )
}

console.log('\nJSON:')
console.log(JSON.stringify({ seconds: SECONDS, rows, worstLead: worstLead.id, worstRatio: worstRatio.id, failures }, null, 2))
if (failures.length) {
  console.error(`\nFAIL: ${failures.join('; ')}`)
  process.exitCode = 1
} else {
  console.log('\nPASS: every gated swimmer leads with its head, advances more than it wobbles, and the jellyfish wave runs head → tail')
}
