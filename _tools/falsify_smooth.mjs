// Falsification: break the pull-in on purpose, and the smoothness gate has
// to go red.
//
// A gate that cannot fail is a gate that measures nothing. The correction
// bound was re-dimensioned (the shipped rate is per COORDINATE, so the
// bound is per axis, with the vector as the corollary) — a bound that
// cannot be broken proves nothing about the code.
//
//   1. the pull-in's rate doubles — the head still glides, but twice as
//      fast as the design constant says;
//   2. the shipped rate drifts from the design constant — the code's
//      PULL_RATE is no longer the 1.2 px the gate (and the spec) hold.
//
// Each break is checked against the gate that was written for it: the
// smoothness gate for both.
//
// Two breaks are deliberately NOT here, because they do NOT violate the
// property the gate asserts:
//
//   · the pull-in going back to a hard clamp — with the yaw grip on, the
//     bound itself moves under 0.65 px per frame, so even a hard clamp
//     keeps the head inside the rate;
//   · the body's own rotation being replaced by the heading — the bound
//     then jumps, but the pull-in absorbs it: the head's movement is
//     still inside the rate.
//
// Both are the gate's blind spot by construction, and the spec says so:
// the correction bound guards the RATE at which the head may be yanked,
// and the pull-in's own rate cap is what makes it hold. The gate is
// asked about its own subject.
//
//   node _tools/falsify_smooth.mjs
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CASES = [
  {
    name: "the pull-in's rate doubles",
    from: 'value + PULL_RATE',
    to: 'value + PULL_RATE * 2',
    all: true,
    gates: [['check_smooth.mjs', 'the smoothness gate']],
  },
  {
    name: 'the shipped rate drifts from the design constant',
    from: 'const PULL_RATE = 1.2',
    to: 'const PULL_RATE = 2.4',
    gates: [['check_smooth.mjs', 'the smoothness gate']],
  },
]

let allRed = true
try {
  for (const testCase of CASES) {
    if (!lf.includes(testCase.from)) {
      console.log(`SKIP  ${testCase.name} — the pattern is gone`)
      allRed = false
      continue
    }
    const broken = testCase.all
      ? lf.split(testCase.from).join(testCase.to)
      : lf.replace(testCase.from, testCase.to)
    writeFileSync(TARGET, toCrlf(broken), 'utf8')
    for (const [gate, label] of testCase.gates) {
      let red = false
      let detail = ''
      try {
        const out = execFileSync(process.execPath, [resolve(here, gate)], { encoding: 'utf8' })
        detail = out.split('\n').filter(line => line.includes('AssertionError')).join(' | ') || '(no assertion)'
      } catch (error) {
        red = true
        const out = String(error.stdout || '')
        detail = out.split('\n').filter(line => line.includes('AssertionError')).join(' | ') || `exit ${error.status}`
      }
      console.log(`${red ? 'RED  ' : 'GREEN'}  ${testCase.name} — ${label}`)
      console.log(`      ${detail.slice(0, 300)}`)
      if (!red) allRed = false
    }
    writeFileSync(TARGET, original, 'utf8')
  }
} finally {
  writeFileSync(TARGET, original, 'utf8')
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
