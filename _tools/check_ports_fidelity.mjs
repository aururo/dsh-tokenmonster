// The six ports against their own sources, point by point.
//
// The jellyfish has an upstream gate (`check_jelly_upstream`) because it is a
// port of a Python project that lives in this repo. The six @yuruyurau ports
// are ports of MATLAB scripts that live nowhere — so the formula they carry
// has no other witness, and `check_ports` only proves they are finite, inside
// the source's axes and big enough.
//
// This tool is that other witness. It re-implements each source's formula
// from the source text (not from client.js) and compares every sample of the
// full source sweep — the top rank samples all of i = 1…1e4 (or 1…2e4), so this is
// the whole body, not a spot check. The port keeps its own choices (the sea
// angel's `e > 0` half-plane) and its own rule (the source's axes), so the
// comparison runs through the same filter.
//
// The port's rate is the plugin's own (the source advances t by π/N per
// rendered frame, which is machine-dependent), so the rate is part of the
// contract and is written down here.
//
// Usage: node _tools/check_ports_fidelity.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const CLIENT = process.argv[2] || new URL('../tokenmonster/client.js', import.meta.url).pathname.replace(/^\//, '')
const TOLERANCE = 0.001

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

// ── the sources, transcribed from the @yuruyurau scripts ────────────────────
//
// Every function returns the source's own points, in the source's own order,
// already filtered by the source's axes — the same filter the port applies
// (`inSourceView`). `t` is the port's time, already multiplied by the rate.

/** @yuruyurau 海月水母 */
function moonjelly(t, total) {
  const stride = 10000 / total
  const T = t * 9.4
  const out = []
  for (let n = 0; n < total; n += 1) {
    const i = 1 + Math.floor(n * stride)
    const m = ((i % 4) * 5)
    const k = 2 * Math.cos(i * 342)
    const e = 2 * Math.sin(i * 271)
    const d = Math.sqrt(k * k + e * e) / 1.6
    if (!(d > 0)) continue
    const p = 5 + 2 * Math.sin(d * 8 - T * 3 + m)
    const c = (d * d) / 9 - T / 8 + m
    const x = k * p + (9 / d) * Math.sin(k * 2) + 89 * Math.sin(c) + 200
    const y = 200 - 79 * Math.sin(c * 2) + (9 / d) * Math.sin(e * 2) + e * p
    if (x >= 0 && x <= 400 && y >= 0 && y <= 400) out.push([x, y])
  }
  return out
}

/** @yuruyurau 八爪鱼 */
function octopus(t, total) {
  const stride = 10000 / total
  const T = t * 28
  const out = []
  for (let n = 0; n < total; n += 1) {
    const i = 1 + Math.floor(n * stride)
    const m = (i % 16) * 13
    const k = 9 * Math.cos(i * 5) * Math.sin(i)
    const e = Math.cos(i * 3) * Math.cos(i * 2) * 9
    const d = Math.pow(Math.sqrt(k * k + e * e), 3) / 1999 + 1.5 - Math.pow(Math.sin(T / 2 + m), 3) / 3
    const c = d / 16 - T / 48 + m
    const p = Math.pow(d, Math.sin(d * d - T + m))
    const x = 99 * Math.sin(c) + k * p + 200
    const y = 200 - 99 * Math.sin(c * 4) - e * p
    if (x >= 0 && x <= 400 && y >= 0 && y <= 400) out.push([x, y])
  }
  return out
}

/** @yuruyurau 塑料袋 */
function bag(t, total) {
  const stride = 10000 / total
  const T = t * 19
  const out = []
  for (let n = 0; n < total; n += 1) {
    const i = 1 + Math.floor(n * stride)
    const m = (i % 16) * 10
    const k = 9 * Math.cos(i * 5) * Math.sin(i)
    const e = Math.cos(i * 4) * Math.sin(i * 3) * 9
    const d = Math.pow(Math.sqrt(k * k + e * e), 3) / 999 + 1.2 - Math.pow(Math.sin(T / 2 + m), 3) / 4
    const c = d / 9 - T / 48 + m
    const p = Math.pow(d, Math.sin(d * d - T + m))
    const x = 99 * Math.sin(c) + k * p + 200
    const y = 200 - 99 * Math.sin(c * 4) - e * p
    if (x >= 0 && x <= 400 && y >= 0 && y <= 400) out.push([x, y])
  }
  return out
}

/** @yuruyurau 海天使 */
function angel(t, total) {
  const stride = 10000 / total
  const T = t * 19
  const out = []
  for (let n = 0; n < total; n += 1) {
    const i = 1 + Math.floor(n * stride)
    const k = 9 * Math.cos(i * 5) * Math.sin(i)
    const e = Math.cos(i * 7) * Math.cos(i) * 9
    if (!(e > 0)) continue
    const m = i % 19
    const d = Math.pow(Math.sqrt(k * k + e * e), 3) / 999 + 4.6 - Math.pow(Math.cos(T / 4 + m), 3) / 3
    const c = d / 8 - T / 32 + m
    const o = Math.sin(d * d - T + m)
    const x = 99 * Math.sin(c) + k / Math.pow(3, o) + 200
    const y = 400 - 99 * Math.sin(c / 3) - d * 39 - Math.pow(e, o)
    if (x >= 0 && x <= 400 && y >= 0 && y <= 400) out.push([x, y])
  }
  return out
}

/** @yuruyurau 转圈纱裙 */
function skirt(t, total) {
  const stride = 20000 / total
  const T = t * 3.1
  const out = []
  for (let n = 0; n < total; n += 1) {
    const i = 1 + Math.floor(n * stride)
    const y = i / 885
    const k = (5 + 4 * Math.sin(y + 4)) * Math.cos(i / 7)
    const e = y / 5 - 8
    const d = Math.sqrt(k * k + e * e) - Math.sin(T * 2 - (k * k) / 9)
    const q =
      3 * Math.sin(k * 2) +
      19 * Math.sin(T * 3 - d) +
      ((k * y) / 12) * (5 + Math.sin(e * 6 - d * 5)) +
      90
    const c = d / 2 - T
    const x = q * Math.sin(c) + 200
    const yy = 250 - q * Math.cos(c) - d * 9
    if (x >= 0 && x <= 400 && yy >= 0 && yy <= 400) out.push([x, yy])
  }
  return out
}

/** @yuruyurau 海带 */
function kelp(t, total) {
  const stride = 20000 / total
  const T = t * 19
  const out = []
  for (let n = 0; n < total; n += 1) {
    const i = 1 + Math.floor(n * stride)
    const x = i % 100
    const y = i / 233
    const k = x / 4 - 12.5
    const e = y / 9 + 6
    const o = Math.sqrt(k * k + e * e) / 9
    const q =
      (3 * (Math.tan(y / 2) / 2 + Math.cos(y))) / k +
      k * (5 / o + o * Math.sin(y) * Math.sin(e + o * 4 - T))
    const c = o / 2 + e / 2 - T / 4
    const xx = q + 40 * Math.cos(c) + 200
    const yy = 400 - q * Math.sin(c) + ((k * k * o) / 6) - e * o * 12
    if (xx >= 0 && xx <= 400 && yy >= 0 && yy <= 400) out.push([xx, yy])
  }
  return out
}

const PORTS = [
  ['moonjelly', moonjelly],
  ['octopus', octopus],
  ['bag', bag],
  ['angel', angel],
  ['skirt', skirt],
  ['kelp', kelp],
]
const MOMENTS = [0.4, 2.85, 7.3, 11.6, 15.9]

console.log(`the six ports against their own sources · ${CLIENT}\n`)
console.log(['port', 'moment', 'samples', 'maxDelta'].join('  '))

let failures = 0
for (const [id, source_] of PORTS) {
  const rank = api.FORMS.length - 1
  const energy = rank / (api.FORMS.length - 1)
  const total = api.pointsOf(id, energy)
  const base = api.FORMS[rank]
  const form = { ...base, body: id, energy, points: total, size: 0.88 + 0.24 * energy }
  const buffer = new Float32Array(api.bufferLength(form))
  for (const t of MOMENTS) {
    const expected = source_(t, total)
    const count = api.rawShape(form, t, buffer, 0)
    let maxDelta = 0
    if (count !== expected.length) {
      console.log(`${id.padEnd(9)} ${t.toFixed(2).padStart(6)}  FAIL  ${count} samples, the source draws ${expected.length}`)
      failures += 1
      continue
    }
    for (let i = 0; i < count; i += 1) {
      const dx = Math.abs(buffer[i * 3] - expected[i][0])
      // the plugin's canvas y is the negative of the source's
      const dy = Math.abs(-buffer[i * 3 + 1] - expected[i][1])
      const delta = Math.max(dx, dy)
      if (delta > maxDelta) maxDelta = delta
    }
    const ok = maxDelta <= TOLERANCE
    if (!ok) failures += 1
    console.log(
      `${id.padEnd(9)} ${t.toFixed(2).padStart(6)}  ${String(count).padStart(7)}  ${maxDelta.toExponential(2).padStart(10)}  ${ok ? 'ok' : 'FAIL'}`,
    )
  }
}

console.log('')
if (failures) {
  console.error(`check_ports_fidelity FAILED (${failures})`)
  process.exit(1)
}
console.log(`check_ports_fidelity: every sample matches its source (maxDelta ≤ ${TOLERANCE})`)
