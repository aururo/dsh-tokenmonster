// Renders every TokenMonster form as ASCII so shapes can be checked headlessly.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(name => {
    if (name !== 'react') throw new Error(`unexpected require: ${name}`)
    return { createElement: (...args) => args, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [typeof v === 'function' ? v() : v, () => {}] } }
  }) } } },
  document: { hidden: false },
  navigator: { language: 'zh-CN' },
  performance,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  Math,
  Number,
  console,
  parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)

const api = mod.__internals
const W = 46
const H = 23

function preview(form, t) {
  const buffer = new Float32Array(form.grid.nx * form.grid.ny * 2)
  const count = api.project(form, t, W * 2, H * 4, buffer, 0)
  const grid = Array.from({ length: H }, () => new Array(W).fill(0))
  for (let i = 0; i < count; i += 1) {
    const x = Math.round(buffer[i * 2] / 2)
    const y = Math.round(buffer[i * 2 + 1] / 4)
    if (x >= 0 && y >= 0 && x < W && y < H) grid[y][x] += 1
  }
  const max = Math.max(...grid.flat(), 1)
  return grid.map(row => row.map(v => (v === 0 ? ' ' : v / max > 0.5 ? '#' : v / max > 0.18 ? '+' : '.')).join('')).join('\n')
}

for (const form of api.FORMS) {
  console.log(`\n=== ${form.id} / ${form.name}  points=${form.points} grid=${form.grid.nx}x${form.grid.ny} ===`)
  console.log(preview(form, 3.2))
}

console.log('\nthresholds:', api.FORMS.map(f => `${f.id}@${f.at}`).join('  '))
console.log('formIndex(0, 50000, 300000, 900000):', [0, 50000, 300000, 900000].map(v => api.formIndexFor(v)))
console.log('growth(0,10000,19000):', [0, 10000, 19000].map(v => api.growthFor(v, 0).toFixed(2)))
console.log('usageTotal:', api.usageTotal({ uncachedInputTokens: 120, cacheReadTokens: 4000, cacheWriteTokens: 30, outputTokens: 800 }))
