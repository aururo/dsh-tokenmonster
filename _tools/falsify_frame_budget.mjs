// Falsification: make the 3D frame genuinely slower and the budget gate has
// to go red.
//
// The budget is 6 ms per frame, and the gate keeps the least contaminated of
// three timings per case. That design must not turn the gate into a gate
// that cannot fail — so this script proves it still catches a real slowdown:
// it projects every point twice per frame (the same bytes, twice the work),
// runs check_frame_budget, and restores the source.
//
//   node _tools/falsify_frame_budget.mjs
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
// both timing gates have to catch the slowdown: the native one (6 ms) and the
// sandbox one inside check_3d_geometry (64 ms)
const GATES = [
  ['check_frame_budget.mjs', 'the native budget'],
  ['check_3d_geometry.mjs', 'the sandbox budget'],
]
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CASES = [
  {
    name: 'every point is projected twice per frame (same bytes, twice the work)',
    from: '      const count = project(\n        layer.form,',
    to: '      project(layer.form, time, CANVAS_SIZE, CANVAS_SIZE, buffer, layer.pulse != null ? layer.pulse : 0)\n      const count = project(\n        layer.form,',
  },
  {
    // a second, stronger break: it shows how much slowdown each of the two
    // budgets actually catches, instead of leaving the margin unknown
    name: 'every point is projected four times per frame',
    from: '      const count = project(\n        layer.form,',
    to: '      project(layer.form, time, CANVAS_SIZE, CANVAS_SIZE, buffer, layer.pulse != null ? layer.pulse : 0)\n      project(layer.form, time, CANVAS_SIZE, CANVAS_SIZE, buffer, layer.pulse != null ? layer.pulse : 0)\n      project(layer.form, time, CANVAS_SIZE, CANVAS_SIZE, buffer, layer.pulse != null ? layer.pulse : 0)\n      const count = project(\n        layer.form,',
  },
]

let allRed = true
for (const testCase of CASES) {
  if (!lf.includes(testCase.from)) {
    console.log(`SKIP  ${testCase.name} — the pattern is gone`)
    allRed = false
    continue
  }
  writeFileSync(TARGET, toCrlf(lf.replace(testCase.from, testCase.to)), 'utf8')
  for (const [gate, label] of GATES) {
    let red = false
    let detail = ''
    try {
      const out = execFileSync(process.execPath, [resolve(here, gate)], { encoding: 'utf8' })
      detail = out.split('\n').filter(line => line.includes('FAIL')).join(' | ') || '(no FAIL line)'
    } catch (error) {
      red = true
      const out = String(error.stdout || '')
      detail = out.split('\n').filter(line => line.includes('FAIL')).join(' | ') || `exit ${error.status}`
    }
    console.log(`${red ? 'RED  ' : 'GREEN'}  ${testCase.name} — ${label}`)
    console.log(`      ${detail}`)
    if (!red) allRed = false
  }
  writeFileSync(TARGET, original, 'utf8')
}

// the file must be byte-identical to the original again
const restored = readFileSync(TARGET, 'utf8')
console.log('')
console.log(restored === original ? 'the source is restored byte for byte' : 'THE SOURCE WAS NOT RESTORED')
if (restored !== original) process.exit(1)
if (!allRed) {
  console.log('a case stayed green — the gate does not catch that slowdown')
  process.exit(1)
}
console.log('every slowdown was caught')
