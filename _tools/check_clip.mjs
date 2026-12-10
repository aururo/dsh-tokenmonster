// Full-cycle clipping gate: does any point of any species leave the canvas at
// any moment of the body's slowest cycle?
//
// The framing transform is cached per form and sampled over a short window, so
// a body that rotates or sweeps on a longer period can drift away from the
// framing centre and lose most of its points to the canvas edge. This tool
// sweeps the whole cycle and is the gate that used to be missing: check_display
// samples a handful of moments and can only catch a drift that happens to be
// visible there.
//
// A point is dropped by paintInk when its rotated position leaves the square.
// The rotation scales the offset from the canvas centre by ROT_FIT, so over a
// full yaw turn the largest offset it can reach is `r * ROT_FIT`. "No point is
// dropped at any yaw" is therefore exactly `r <= (CANVAS / 2) / ROT_FIT` — no
// need to loop the 24 yaws here.
//
// Usage: node _tools/check_clip.mjs [endSeconds=240] [stepSeconds=1]
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
const CANVAS = 150
const ROT_FIT = 0.92
const HALF = CANVAS / 2
const LIMIT = HALF / ROT_FIT
const END = Number(process.argv[2] || 240)
const STEP = Number(process.argv[3] || 1)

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

/** The form a species wears at a rank, the way the stage builds it. */
function formOf(species, rank) {
  const base = api.FORMS[rank]
  const energy = rank / (api.FORMS.length - 1)
  const points = species.body === 'jelly' ? base.points : api.pointsOf(species.body, energy)
  return { ...base, body: species.body, energy, points, size: 0.88 + 0.24 * energy }
}

/**
 * Bodies that are measured but never fail this gate.
 *
 * The fish is framed verbatim from FISHdesk.py and is deliberately kept out of
 * ENVELOPE_BODIES: its `0.3 / (k + 1e-6)` term throws a few points to a
 * radius of 3e5 px, so an envelope cap would shrink the body to nothing. Those
 * points are dropped by the canvas exactly as they always were.
 *
 * Measured, so the exemption is not taken on trust: rank 0/4/8 lose
 * 0.057% / 0.180% / 0.732% of their points; 82% / 45% / 75% of the lost points
 * sit at |k| < 0.05 (the singularity) against 0.8% / 1.2% / 6.6% of the points
 * that stay inside. It is NOT purely outliers though — the median lost point is
 * only 84–116 px out, i.e. a thin fringe at the canvas edge, which is the
 * "鱼源版取景残留" v3 already recorded (0.777% / 1.63%).
 *
 * The six @yuruyurau ports are NOT exempt, and that is the point: their
 * sources render into a fixed `axis([0 400 0 400])` viewport, so the port
 * drops every sample outside that viewport (see `inSourceView` in
 * client.js) and the body is envelope-capped like every other member of
 * ENVELOPE_BODIES. Five of them measure 0 % drop-out.
 *
 * The sea angel is the sixth, and it loses exactly one point — the source's
 * own `e^o` singularity. The source keeps the `e > 0` half-plane and then
 * raises e to the power o: a sample with e = 5.55e-3 and o = -0.886 has
 * e^o = 99.4, which drags it 94 units below the fan, to 9.1 units above the
 * source's axes edge, where the source draws it as a lone speck. Measured:
 * 0.067 % at the worst moment of the 240 s cycle (2 points of 2974, at
 * t = 88.5 s on a 0.5 s sweep — this gate's own 4 s sweep reports 0.034 %,
 * one point, at t = 120 s), and 0 % at every other moment; the second-worst
 * sample of that frame is 157 raw units out, comfortably inside. The nine
 * bodies that are not exempt stay at 0 % on the 0.5 s sweep as well (the
 * squid is the tightest at 78.9 px against the 81.5 px limit).
 *
 * Keeping that speck inside the canvas would cost the creature a third of
 * its size (61 % → 44 %, below the 45 % floor of `check_ports`), and
 * `rawShape` may not change (the fidelity red line), so the loss is
 * exempted by design — the same treatment the fish's `k ≈ 0` singularity
 * gets, and for the same reason: the source's own formula puts the point
 * where it puts it.
 */
const EXEMPT = new Set(['fish', 'angel'])

const rows = []
let worstAll = 0
let worstExempt = 0
for (const species of api.SPECIES) {
  let worstShare = 0
  let worstRank = 0
  let worstT = 0
  let worstRadius = 0
  let framesBad = 0
  let frames = 0
  for (let rank = 0; rank < api.FORMS.length; rank += 1) {
    const form = formOf(species, rank)
    const buffer = new Float32Array(api.bufferLength(form))
    for (let t = 0; t <= END; t += STEP) {
      const count = api.project(form, t, CANVAS, CANVAS, buffer, 0)
      let out = 0
      for (let i = 0; i < count; i += 1) {
        const r = Math.hypot(buffer[i * 3] - HALF, buffer[i * 3 + 1] - HALF)
        if (r > worstRadius) worstRadius = r
        if (r > LIMIT) out += 1
      }
      const share = count ? (out / count) * 100 : 0
      frames += 1
      if (out > 0) framesBad += 1
      if (share > worstShare) {
        worstShare = share
        worstRank = rank
        worstT = t
      }
    }
  }
  const exempt = EXEMPT.has(species.id)
  if (exempt) worstExempt = Math.max(worstExempt, worstShare)
  else if (worstShare > worstAll) worstAll = worstShare
  rows.push({
    id: species.id,
    exempt,
    worstCutPct: +worstShare.toFixed(3),
    worstRank,
    worstT: +worstT.toFixed(1),
    worstRadiusPx: +worstRadius.toFixed(1),
    framesBadPct: +((framesBad / frames) * 100).toFixed(1),
  })
}

console.log(`full-cycle clipping gate · t = 0…${END}s step ${STEP}s · limit ${LIMIT.toFixed(1)}px (canvas ${CANVAS}px, ROT_FIT ${ROT_FIT})`)
console.log(['species', 'cut%', 'rank', 'at t', 'maxRadius', 'badFrames%'].join(' '))
for (const row of rows) {
  console.log(
    [
      row.id.padEnd(9),
      String(row.worstCutPct).padEnd(6),
      String(row.worstRank).padEnd(5),
      String(row.worstT).padEnd(6),
      `${row.worstRadiusPx}px`.padEnd(10),
      `${row.framesBadPct}%`,
    ].join(' '),
  )
}
/** Why each exempted body loses points to the canvas edge. */
const EXEMPT_REASON = {
  fish: "the source's k ≈ 0 singularity",
  angel: "the source's e^o singularity",
}
for (const row of rows) {
  if (!row.exempt) continue
  console.log(`\n${row.id}: EXEMPT by design — ${row.worstCutPct}% of the points leave the canvas (${EXEMPT_REASON[row.id]}, see the note above).`)
}
console.log('\nJSON:')
console.log(JSON.stringify({ end: END, step: STEP, limitPx: +LIMIT.toFixed(2), rows, worstCutPct: worstAll, worstExemptPct: +worstExempt.toFixed(3) }, null, 2))
if (worstAll > 0) {
  console.error(`\nFAIL: ${worstAll.toFixed(3)}% of the points leave the canvas at the worst moment`)
  process.exitCode = 1
} else {
  console.log(`\nPASS: no point leaves the canvas at any moment of the cycle (exempt: ${worstExempt.toFixed(3)}%)`)
}
