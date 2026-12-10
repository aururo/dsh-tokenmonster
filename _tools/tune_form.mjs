// Tunes one form's parameters against an ASCII render.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
let mod
const sandbox = {
  window: { __ModuleLoader__: { load: spec => { mod = spec.factory(() => ({ createElement: (...a) => a, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [typeof v === 'function' ? v() : v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

const W = 56, H = 28

function render(form, t = 2.0) {
  const size = 400
  const buffer = new Float32Array(form.grid.nx * form.grid.ny * 2)
  const count = api.project(form, t, size, size, buffer, 0)
  const grid = Array.from({ length: H }, () => new Array(W).fill(0))
  let outside = 0
  for (let i = 0; i < count; i += 1) {
    const px = buffer[i * 2], py = buffer[i * 2 + 1]
    if (px < 0 || py < 0 || px >= size || py >= size) { outside += 1; continue }
    grid[Math.floor((py / size) * H)][Math.floor((px / size) * W)] += 1
  }
  const max = Math.max(...grid.flat(), 1)
  const art = grid.map(r => r.map(v => (v === 0 ? ' ' : v / max > 0.45 ? '#' : v / max > 0.15 ? '+' : '.')).join('')).join('\n')
  return { art, inside: count - outside, count, outside }
}

const reference = {
  id: 'ref', points: 19600, scale: 1.8,
  grid: { x0: -10000, x1: 10000, y0: -46, y1: 200, nx: 140, ny: 140 },
  palette: ['#fff'], spikes: 0, arms: 1, spiral: 1, rings: 0, aura: 0,
}

const candidate = process.argv[2] ? JSON.parse(process.argv[2]) : reference
const form = { ...reference, ...candidate, palette: candidate.palette || ['#fff'] }
const { art, inside, count } = render(form)
console.log(art)
console.log(`\ninside=${inside}/${count}`)
