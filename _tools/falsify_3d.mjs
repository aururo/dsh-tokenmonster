// Falsification: break the 3D model on purpose and the gate has to go red.
//
// A gate that cannot fail is not a gate. Each case below breaks exactly one
// thing in the shipped source, runs check_3d_geometry, and restores the file
// afterwards. The source must be byte-identical again when this finishes.
//
//   node _tools/falsify_3d.mjs
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
const GATE = resolve(here, 'check_3d_geometry.mjs')
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CASES = [
  {
    name: 'the anchor pinning is rolled back (the head is placed by the flat 2D position)',
    from: 'glRollPoint(frame, thickness, Math.cos(roll), Math.sin(roll), u, v, glPoint)',
    to: 'glRollPoint(frame, thickness, 1, 0, u, v, glPoint)',
  },
  {
    name: 'the belly lens is three times too thick',
    from: 'const belly = thickness * Math.sqrt(Math.max(0, 1 - vn * vn))',
    to: 'const belly = thickness * 3 * Math.sqrt(Math.max(0, 1 - vn * vn))',
  },
  {
    name: 'the painter order is dropped (the points are drawn in buffer order)',
    from: '      glSortByDepth(count, zmin, zmax)\n      const lut = glPaletteFor(layer.form)',
    to: '      for (let i = 0; i < count; i += 1) s.order[i] = i\n      const lut = glPaletteFor(layer.form)',
  },
  {
    name: 'the vertex colour is written with the wrong stride (the alpha lands on the next vertex)',
    from: '        colors[k * 4 + 3] = strength',
    to: '        colors[k * 3 + 3] = strength',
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
  let red = false
  let detail = ''
  try {
    const out = execFileSync(process.execPath, [GATE], { encoding: 'utf8' })
    detail = out.split('\n').filter(line => line.includes('FAIL')).join(' | ') || '(no FAIL line)'
  } catch (error) {
    red = true
    const out = String(error.stdout || '')
    detail = out.split('\n').filter(line => line.includes('FAIL')).join(' | ') || `exit ${error.status}`
  }
  writeFileSync(TARGET, original, 'utf8')
  console.log(`${red ? 'RED  ' : 'GREEN'}  ${testCase.name}`)
  console.log(`      ${detail}`)
  if (!red) allRed = false
}

// the file must be byte-identical to the original again
const restored = readFileSync(TARGET, 'utf8')
console.log('')
console.log(restored === original ? 'the source is restored byte for byte' : 'THE SOURCE WAS NOT RESTORED')
if (restored !== original) process.exit(1)
if (!allRed) {
  console.log('a case stayed green — the gate does not catch that break')
  process.exit(1)
}
console.log('every break was caught')
