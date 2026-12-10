// Falsification: break the chain on purpose, and `check_chain` has to go red.
//
// A gate that cannot fail is a gate that measures nothing. The three breaks
// below are the ones the chain gate was written for — one per property:
//
//   1. the chain forgets its block lengths — every node collapses onto the
//      head, so the body is a dot, not a rope;
//   2. the tangent low-pass is dropped — each node takes the direction to the
//      pointer in one frame, so the body snaps instead of swimming;
//   3. the pose stops being a rotation — the block is sheared instead of
//      turned, so samples that were 27 px apart change their distance.
//
//   node _tools/falsify_chain.mjs
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { guardStart, guardEnd } from './falsify_guard.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CASES = [
  {
    name: 'the chain forgets its block lengths',
    from: '        cx += chain.length[b - 1] * tangent[b * 2]',
    to: '        cx += 0 * tangent[b * 2]',
    gates: [['check_chain.mjs', 'the chain gate']],
  },
  {
    name: 'the tangent low-pass is dropped',
    from: '        let ux = tangent[b * 2] * (1 - gain) + px * gain',
    to: '        let ux = px',
    gates: [['check_chain.mjs', 'the chain gate']],
  },
  {
    name: 'the pose stops being a rotation',
    from: '        const s = chain.sin[b]',
    to: '        const s = 0',
    gates: [['check_chain.mjs', 'the chain gate']],
  },
]

let allRed = true
guardStart(original, 'falsify_chain')
try {
  for (const testCase of CASES) {
    if (!lf.includes(testCase.from)) {
      console.log(`SKIP  ${testCase.name} — the pattern is gone`)
      allRed = false
      continue
    }
    writeFileSync(TARGET, toCrlf(lf.replace(testCase.from, testCase.to)), 'utf8')
    for (const [gate, label] of testCase.gates) {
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
      console.log(`      ${detail.slice(0, 300)}`)
      if (!red) allRed = false
    }
    writeFileSync(TARGET, original, 'utf8')
  }
} finally {
  writeFileSync(TARGET, original, 'utf8')
  guardEnd()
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