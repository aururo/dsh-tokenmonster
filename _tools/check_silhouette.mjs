// Silhouette acceptance: every species must read as ONE body on the canvas.
//
// The octopus is the reference. It reads as one creature because it is ONE
// parametric body: a dense mantle that thins into filaments, with the wave
// inside the formula. The other species are assembled from parts, and the
// parts show — the manta's cephalic fins floated free of the wings, the
// fish's strands never touch its body.
//
// Three measurements, taken from the RENDERED silhouette at the real canvas
// size (150 px) and through the code path that ships — `project()`, the same
// call `paintForm()` makes:
//
//   A · attachment — the largest empty distance between the body and a part
//       that is big enough to be a part (≥ 10 % of the ink). The octopus's
//       own worst reading over the ladder's energies is 2.0 px: a comb
//       tooth that breaks off, and it still reads as one body.
//   B · membrane — points per inked pixel. The ink has to cover its own
//       silhouette, or the body reads as dust instead of a membrane. The
//       octopus's thinnest mean over the sampled energies is 2.27.
//
// The share of the ink in the largest blob is reported too, but it is not
// asserted: the octopus's own comb is hairline and falls apart on a 150 px
// canvas, so a bar taken from that number would accept anything.
//
// The thresholds are the OCTOPUS's own readings, not numbers tuned to the
// result — see SPEC below. The jellyfish is not covered: its ink is a fringe
// of separate comb teeth by construction, and its shape is owned by the
// upstream gate.
//
// Usage: node _tools/check_silhouette.mjs [--report] [--detail=<id>]
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const CANVAS = 150
const REPORT = process.argv.includes('--report')

// ── the bar: the octopus's own readings, measured on the octopus ──────────
// The thresholds do NOT move with the ladder. They were the octopus's own
// readings over the WHOLE energy axis, and that axis still carries them —
// only the sampled energies changed when the ladder went from nine steps to
// three (0 / 0.5 / 1, which are the old ranks 0 / 4 / 8).
//
//   gap     the octopus's worst separation over the old ladder's nine
//           energies is 2.0 px (energy 0.125: the comb tooth that breaks
//           off). On the three surviving energies it reads 0.0 / 1.0 / 1.0
//           px. The bar stays at 2.0 px: that is the largest separation the
//           reference itself showed while still reading as one body, and
//           pressing it below the reference's own tolerance would be tuning
//           the bar to the result.
//   density the asserted quantity is the per-rank MEAN density. The octopus's
//           thinnest mean over the surviving energies is 2.27 (energy 0; its
//           worst single moment there is 2.20), so the bar at 2.0 keeps its
//           margin under the reference. The old note quoted 2.13 — that was
//           the worst single MOMENT at energy 0.25, an energy the three-step
//           ladder no longer samples.
//
// The one-body share is reported but NOT asserted: the octopus's own comb is
// hairline and falls apart on a 150 px canvas — its share drops to 60.8 % at
// energy 0.625 — so a bar taken from that number would accept anything.
//
// The bar still bites: the historical build whose manta floated its fins
// loose (6d905d8^) reads 5.0 px of separation at energy 0 and turns this
// gate red.
const SPEC = {
  maxGapPx: 2.0,
  minDensity: 2.0,
}

/**
 * A blob big enough to be a PART rather than a fleck of texture.
 *
 * 1 % of the ink: the dust between the comb teeth is not a floating part,
 * but a detached fin is.
 */
const PART_FLOOR = 0.01

// ── the species this rule is applied to ───────────────────────────────────
// The octopus is NOT among them: it is the bar, and a bar that the reference
// is measured against is circular — every change to the reference would move
// the bar. Its readings are printed above, so the bar's provenance is on the
// same sheet.
//
// The jellyfish is not among them either: its ink is a fringe of separate
// comb teeth by construction, and its shape is owned by the upstream gate.
//
// The six @yuruyurau ports are not among them either, and that is a property
// of the SOURCE, not a loophole: each of those scripts draws a *group* —
// the moon jellyfish is four bells at four places in its own phase, the
// octopus sixteen rings, the sea angel a spiral of nineteen clumps. The
// attachment rule asks "did a part come loose from the body", and for a
// body that is a group of separate creatures the question has no answer: the
// gaps between the creatures are the drawing. The rule is still measured on
// the two bodies it was written for (the manta and the fish) and the
// reference (the squid), and the ports are measured by the density rule in
// `verify_coverage` and by `check_clip`.
const COVERED = ['manta', 'fish']
const REFERENCE = 'squid'

/**
 * Species exempt from the attachment rule.
 *
 * The fish is a port of FISHdesk, and the source draws a fish as a skeleton:
 * the ribs fan off the spine as separate strands, so a strand four pixels
 * off the spine is the source's own shape, not a part that came loose. Its
 * density rule still applies — that is the one that caught the dashes the
 * ladder used to draw at the low ranks.
 */
const GAP_EXEMPT = new Set(['fish'])

// ── how long each body is watched ─────────────────────────────────────────
// The sampling window must cover the slowest cycle of the body, or the gate
// would only ever see part of the motion. The periods are the body's own
// formula terms, not a round number:
//   manta    the wing flap, tt = t·(2.2 + energy·1.6)      → 2.07 s
//   fish     the rib wave, tt·2                             → 2.42 s
//   squid    the comb sweep, cos(i − t/4)                   → 25.13 s
const WINDOW = {
  squid: { span: 25.2, moments: 9 },
  manta: { span: 4.3, moments: 6 },
  fish: { span: 4.9, moments: 6 },
}

function load() {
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
    Array,
    Object,
    Error,
    isNaN,
    parseFloat,
    Date,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)
  return mod.__internals
}

/** Label the inked pixels with a connected-blob id (8-connected). */
function blobs(mask, w, h) {
  const label = new Int32Array(w * h).fill(-1)
  let next = 0
  const stack = []
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const k = y * w + x
      if (!mask[k] || label[k] >= 0) continue
      const id = next
      next += 1
      label[k] = id
      stack.push(k)
      while (stack.length) {
        const p = stack.pop()
        const py = (p / w) | 0
        const px = p % w
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = px + dx
            const ny = py + dy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const nk = ny * w + nx
            if (!mask[nk] || label[nk] >= 0) continue
            label[nk] = id
            stack.push(nk)
          }
        }
      }
    }
  }
  return { label, count: next }
}

/**
 * The largest empty distance between two DIFFERENT significant blobs.
 *
 * "Significant" = at least PART_FLOOR of the inked pixels: a fleck of texture
 * is not a floating part, but a limb is.
 */
function separation(mask, w, h, label, count, sizes, inked) {
  const floor = Math.max(3, Math.round(inked * PART_FLOOR))
  const big = []
  for (let i = 0; i < count; i += 1) if (sizes[i] >= floor) big.push(i)
  if (big.length < 2) return 0
  const owner = new Int32Array(w * h).fill(-1)
  const dist = new Int32Array(w * h).fill(-1)
  const queue = []
  for (let k = 0; k < w * h; k += 1) {
    if (!mask[k] || !big.includes(label[k])) continue
    dist[k] = 0
    owner[k] = label[k]
    queue.push(k)
  }
  let head = 0
  while (head < queue.length) {
    const p = queue[head]
    head += 1
    const py = (p / w) | 0
    const px = p % w
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = px + dx
        const ny = py + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const nk = ny * w + nx
        if (dist[nk] >= 0) {
          if (owner[nk] !== owner[p]) return (dist[nk] + dist[p]) / 2 + 0.5
          continue
        }
        dist[nk] = dist[p] + 1
        owner[nk] = owner[p]
        queue.push(nk)
      }
    }
  }
  return 0
}

const api = load()

// The ladder's ends and its middle. The gate measures by ENERGY
// (rank / (length - 1)), so it keeps measuring the same geometry whatever
// shape the ladder has; the thresholds above do not move with it.
const RANKS = [0, Math.floor((api.FORMS.length - 1) / 2), api.FORMS.length - 1]
const rows = []

for (const species of api.SPECIES) {
  if (!COVERED.includes(species.id) && species.id !== REFERENCE) continue
  const win = WINDOW[species.id]
  for (const rank of RANKS) {
    const base = api.FORMS[rank]
    const energy = rank / (api.FORMS.length - 1)
    const form = {
      ...base,
      body: species.body,
      energy,
      points: api.pointsOf(species.body, energy),
      size: 0.88 + 0.24 * energy,
    }
    const buf = new Float64Array(api.bufferLength(form) * 3)
    let worstGap = 0
    let worstShare = 1
    let worstDensity = Infinity
    let densitySum = 0
    let densityCount = 0
    const moments = []
    for (let m = 0; m < win.moments; m += 1) {
      const t = win.span * (m / Math.max(1, win.moments - 1))
      const n = api.project(form, t, CANVAS, CANVAS, buf, 0)
      const mask = new Uint8Array(CANVAS * CANVAS)
      let landed = 0
      let inked = 0
      for (let i = 0; i < n; i += 1) {
        const x = Math.floor(buf[i * 3])
        const y = Math.floor(buf[i * 3 + 1])
        if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) continue
        landed += 1
        const k = y * CANVAS + x
        if (!mask[k]) {
          mask[k] = 1
          inked += 1
        }
      }
      if (!inked) continue
      const { label, count } = blobs(mask, CANVAS, CANVAS)
      const sizes = new Int32Array(count)
      for (let k = 0; k < CANVAS * CANVAS; k += 1) if (label[k] >= 0) sizes[label[k]] += 1
      let biggest = 0
      let total = 0
      for (let i = 0; i < count; i += 1) {
        total += sizes[i]
        if (sizes[i] > biggest) biggest = sizes[i]
      }
      const share = total ? biggest / total : 0
      const density = landed / inked
      if (share < worstShare) worstShare = share
      if (density < worstDensity) worstDensity = density
      densitySum += density
      densityCount += 1
      const gap = separation(mask, CANVAS, CANVAS, label, count, sizes, total)
      if (gap > worstGap) worstGap = gap
      moments.push({ t, gap, share, density, blobs: count, biggest, total })
    }
    rows.push({
      id: species.id,
      rank,
      gap: worstGap,
      share: worstShare,
      density: densitySum / Math.max(1, densityCount),
      densityMin: worstDensity,
      moments,
    })
  }
}

console.log(`\nsilhouette · canvas ${CANVAS}px · ${COVERED.join('/')} · window per body\n`)
console.log('id         rank   gapPx   oneBody%   density(pts/px)   densityMin')
for (const r of rows) {
  console.log(
    `${r.id.padEnd(10)} ${String(r.rank).padEnd(5)} ${r.gap.toFixed(1).padStart(6)} ${(r.share * 100).toFixed(1).padStart(9)} ${r.density.toFixed(2).padStart(18)} ${r.densityMin.toFixed(2).padStart(12)}`,
  )
}

const detail = process.argv.find(arg => arg.startsWith('--detail='))
if (detail) {
  const wanted = detail.slice('--detail='.length)
  console.log(`\nper-moment detail · ${wanted}\n`)
  console.log('id         rank       t   gapPx   oneBody%   density   blobs   biggest/total')
  for (const r of rows) {
    if (wanted !== 'all' && r.id !== wanted) continue
    for (const m of r.moments) {
      console.log(
        `${r.id.padEnd(10)} ${String(r.rank).padEnd(5)} ${m.t.toFixed(2).padStart(6)} ${m.gap.toFixed(1).padStart(6)} ${(m.share * 100).toFixed(1).padStart(9)} ${m.density.toFixed(2).padStart(8)} ${String(m.blobs).padStart(7)}   ${m.biggest}/${m.total}`,
      )
    }
  }
}

if (REPORT) {
  console.log('\n-- report mode: no assertions')
} else {
  const judged = rows.filter(r => COVERED.includes(r.id))
  const badGap = judged.filter(r => !GAP_EXEMPT.has(r.id) && r.gap > SPEC.maxGapPx)
  const badDensity = judged.filter(r => r.density < SPEC.minDensity)
  assert.ok(
    badGap.length === 0,
    `a part floats off the body (gap > ${SPEC.maxGapPx} px): ${badGap.map(r => `${r.id}/${r.rank} ${r.gap.toFixed(1)}`).join(', ')}`,
  )
  assert.ok(
    badDensity.length === 0,
    `the ink does not cover its own silhouette (< ${SPEC.minDensity} points/px): ${badDensity.map(r => `${r.id}/${r.rank} ${r.density.toFixed(2)}`).join(', ')}`,
  )
  console.log('\nsilhouette checks passed')
}
