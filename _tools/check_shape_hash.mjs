// Geometry freeze: the optimisation work must not change a single sample.
//
// The frame-budget gate is timing, which this machine's load makes noisy.
// This gate is not: it hashes every point the shipped `rawShape` writes for
// every species, rank and four fixed moments. A cache that changes a float by
// one bit turns it red. That is exactly what "bit-exact optimisation" means.
//
// Usage: node _tools/check_shape_hash.mjs
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import vm from 'node:vm'

const EXPECTED = '03b32ff9d28a539832bfac6b0978efbc077cfdd6d38e4a92bc992b99c829885d'
const MOMENTS = [0.4, 1.7, 3.3, 7.1]
const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

let plugin = null
const sandbox = {
  window: {
    __ModuleLoader__: { load: spec => { plugin = spec.factory(() => ({ createElement: () => null })) } },
    localStorage: { getItem: () => null, setItem: () => {} },
    devicePixelRatio: 2,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
  },
  document: { hidden: false, addEventListener() {}, removeEventListener() {}, documentElement: {}, querySelector: () => null },
  navigator: { language: 'zh-CN' },
  console,
  Math,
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
  parseInt,
  performance,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = plugin.__internals

const hash = createHash('sha256')
for (const species of api.SPECIES) {
  for (let rank = 0; rank < api.FORMS.length; rank += 1) {
    const base = api.FORMS[rank]
    const energy = rank / (api.FORMS.length - 1)
    const points = species.body === 'jelly' ? base.points : api.pointsOf(species.body, energy)
    const form = { ...base, body: species.body, energy, points }
    const buffer = new Float32Array(api.bufferLength(form))
    for (const t of MOMENTS) {
      const n = api.rawShape(form, t, buffer, 0)
      hash.update(Buffer.from(buffer.buffer, 0, n * 12))
    }
  }
}
const got = hash.digest('hex')
console.log('check_shape_hash — every shipped sample, all species × ranks × 4 moments')
console.log(`  expected ${EXPECTED}`)
console.log(`  actual   ${got}`)
if (got !== EXPECTED) {
  console.error('FAIL: a shape value changed. Optimisation must preserve every byte of geometry.')
  process.exit(1)
}
console.log('PASS: the point clouds are byte-identical to the pre-optimisation baseline')
