// The six @yuruyurau ports.
//
//   A. finiteness — every sample of every port is a finite number, at every
//      moment of the port's slowest cycle. The ports are dense clouds with
//      real singularities in them (a pole of tan, a divide by k, a power of
//      e), and a sample that goes non-finite would poison the whole frame
//      buffer rather than one pixel;
//   B. the viewport contract — every sample lands inside the source's own
//      axes (`axis([0 400 0 400])` in all six scripts). This is the rule the
//      ports use instead of hand-written thresholds: the axes clip the
//      singularities away, so the port does the same;
//   C. the size floor — no species may be crushed into a speck. The floor
//      comes from the species that were always there, not from the ports:
//      the original four fill 47.3 – 88.0 % of the canvas, and the floor
//      sits at 45 %.
//
// Usage: node _tools/check_ports.mjs [path/to/client.js]
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const CLIENT =
  process.argv[2] || new URL('../tokenmonster/client.js', import.meta.url).pathname.replace(/^\//, '')

const CANVAS = 150
const PORTS = ['moonjelly', 'octopus', 'bag', 'angel', 'skirt', 'kelp']
const ORIGINALS = ['jelly', 'squid', 'manta', 'fish']
/**
 * The source's axes, in the plugin's canvas axes (the source's y grows up, so
 * the plugin's y is the negative of it).
 */
const VIEW = { x0: 0, x1: 400, y0: -400, y1: 0 }
/**
 * How long the ports are watched. The slowest of their own periods is the
 * plastic bag's `c = d/9 − t/48 + m` term: its t runs at 19 rad/s, so the
 * phase takes 2π·48/19 ≈ 15.9 s to come round. A window shorter than that
 * would only ever see part of the motion — and part of the motion is where
 * the singularities bite.
 */
const SPAN = 16
const MOMENTS = 33

const source = readFileSync(CLIENT, 'utf8')
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
  useEffect: () => {},
  useRef: value => ({ current: value }),
  useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
}
let plugin = null
const sandbox = {
  window: {
    __ModuleLoader__: { load: spec => { plugin = spec.factory(name => (name === 'react' ? React : null)) } },
    localStorage: { getItem: () => null, setItem: () => {} },
    devicePixelRatio: 2, innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {},
  },
  document: { hidden: false, addEventListener() {}, removeEventListener() {}, documentElement: {}, querySelector: () => null },
  navigator: { language: 'zh-CN' },
  requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
  ResizeObserver: function () { this.observe = () => {}; this.disconnect = () => {} },
  Math, Number, String, Map, Set, Float32Array, Float64Array, Uint32Array, JSON, Object, Array, Error, isNaN, parseFloat, parseInt, Date,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'client.js' })
const api = plugin.__internals

// The ladder is a product decision, not a constant of this gate: the gate
// samples the ladder's ends and its middle BY RANK, so it keeps measuring
// the same geometry whatever shape the ladder has.
const LAST = api.FORMS.length - 1
const MID = Math.floor(LAST / 2)

const failures = []
const note = (ok, message) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} · ${message}`)
  if (!ok) failures.push(message)
}

console.log(`the six ports · ${CLIENT}\n`)

const formOf = (body, rank) => {
  const base = api.FORMS[rank]
  const energy = rank / (api.FORMS.length - 1)
  const points = body === 'jelly' ? base.points : api.pointsOf(body, energy)
  return { ...base, body, energy, points, size: 0.88 + 0.24 * energy }
}

// ── A + B. finiteness and the viewport contract ────────────────────────────
console.log(`A + B · every sample finite, inside the source's axes (${SPAN}s window, ${MOMENTS} moments)`)
console.log(['port', 'rank', 'requested', 'drawn', 'kept %', 'non-finite', 'outside the axes'].join('  '))
for (const body of PORTS) {
  for (const rank of [0, LAST]) {
    const form = formOf(body, rank)
    const buffer = new Float32Array(api.bufferLength(form) * 3)
    let requested = 0
    let drawn = 0
    let nonFinite = 0
    let outside = 0
    for (let m = 0; m < MOMENTS; m += 1) {
      const t = (SPAN * m) / (MOMENTS - 1)
      const count = api.rawShape(form, t, buffer, 0)
      drawn += count
      for (let i = 0; i < count; i += 1) {
        const x = buffer[i * 3]
        const y = buffer[i * 3 + 1]
        const s = buffer[i * 3 + 2]
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(s)) {
          nonFinite += 1
          continue
        }
        if (x < VIEW.x0 || x > VIEW.x1 || y < VIEW.y0 || y > VIEW.y1) outside += 1
      }
    }
    requested = form.points * MOMENTS
    console.log(
      `${body.padEnd(10)} ${String(rank).padStart(2)}  ${String(form.points).padStart(9)}  ` +
      `${String(Math.round(drawn / MOMENTS)).padStart(5)}  ${((drawn / requested) * 100).toFixed(1).padStart(5)}%  ` +
      `${String(nonFinite).padStart(9)}  ${String(outside).padStart(15)}`,
    )
    note(nonFinite === 0, `${body} rank ${rank}: no non-finite sample (${nonFinite})`)
    note(outside === 0, `${body} rank ${rank}: every sample inside the source's axes (${outside} outside)`)
  }
}

// ── C. the size floor ──────────────────────────────────────────────────────
console.log(`\nC · the size floor — the body must fill the canvas (the original four fill 47.3 – 88.0 %)`)
console.log(['species', 'rank', 'fill %'].join('  '))
/**
 * The floor. The original four's own worst is 47.3 % (the squid at rank 0),
 * so 45 % is set from the species that were always there — and it catches
 * exactly the failure it was written for: before the source's viewport rule
 * the sea angel filled 12 % of the canvas and the kelp 3 %, which is a speck
 * with no obvious cause.
 */
const FILL_FLOOR = 45
for (const species of api.SPECIES) {
  for (const rank of [0, MID, LAST]) {
    const form = formOf(species.body, rank)
    const framing = api.framingOf(form, CANVAS, CANVAS)
    const fill = ((framing.fit.half * 2 * framing.scale) / CANVAS) * 100
    console.log(`${species.id.padEnd(10)} ${String(rank).padStart(2)}  ${fill.toFixed(1).padStart(5)}%`)
    note(
      fill >= FILL_FLOOR,
      `${species.id} rank ${rank}: the body fills ${fill.toFixed(1)} % of the canvas (floor ${FILL_FLOOR} %)`,
    )
  }
}

console.log('')
if (failures.length) {
  console.error(`check_ports FAILED (${failures.length})`)
  for (const line of failures) console.error(`  · ${line}`)
  process.exit(1)
}
console.log('check_ports: all green')
