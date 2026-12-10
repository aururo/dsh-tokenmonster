// Falsification: break the composer clip on purpose, and the unit test has
// to go red.
//
//   node _tools/falsify_area.mjs
//
// A check that cannot fail measures nothing. These are the three breaks the
// clip test was written for:
//
//   1. the clip never applies — the area runs to the bottom of the input
//      box again, and the creature swims behind the composer;
//   2. the 120 px floor is gone — a composer near the top of the column
//      collapses the area to a sliver;
//   3. the seat is not found by walking up to the scroll body's own child —
//      the input's own top edge is used instead of the seat's.
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
const GATE = resolve(here, 'test_client.mjs')
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CLIP = 'if (clipped > 120 && clipped < rect.height) height = clipped'

const CASES = [
  {
    name: 'the clip never applies',
    from: CLIP,
    to: 'if (clipped > rect.height) height = clipped',
    expect: 'the activity area is clipped to the composer top edge',
  },
  {
    name: 'the 120 px floor is gone',
    from: CLIP,
    to: 'if (clipped > 0 && clipped < rect.height) height = clipped',
    expect: 'a clip that would leave less than 120 px is refused',
  },
  {
    name: 'the seat is not found by walking up',
    from: `        let node = input
        while (node && node.parentElement && node.parentElement !== scrollBody) node = node.parentElement`,
    to: '        let node = input',
    expect: 'the activity area is clipped to the composer top edge',
  },
]

let failures = 0
try {
  for (const testCase of CASES) {
    const count = lf.split(testCase.from).length - 1
    if (count !== 1) {
      console.error(`FAIL: ${testCase.name} — pattern found ${count} times (expected 1)`)
      failures += 1
      continue
    }
    writeFileSync(TARGET, toCrlf(lf.replace(testCase.from, testCase.to)), 'utf8')
    let output = ''
    let code = 0
    try {
      output = execFileSync(process.execPath, [GATE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      code = error.status === undefined ? -1 : error.status
      output = `${error.stdout || ''}${error.stderr || ''}`
    }
    const red = code !== 0
    const named = output.includes(testCase.expect)
    const ok = red && named
    console.log(
      `  ${ok ? 'ok  ' : 'FAIL'} ${testCase.name} — test exit ${code}` +
        `${named ? `, reported "${testCase.expect}"` : `, but did not report "${testCase.expect}"`}`,
    )
    if (!ok) {
      failures += 1
      console.error(output.split('\n').slice(-14).join('\n'))
    }
  }
} finally {
  writeFileSync(TARGET, original, 'utf8')
  // the restore must be byte-exact
  const now = readFileSync(TARGET, 'utf8')
  if (now !== original) {
    console.error('FAIL: client.js was not restored byte-for-byte')
    failures += 1
  } else {
    console.log('  ok   client.js restored byte-for-byte')
  }
}

console.log('')
if (failures) {
  console.log(`falsify_area FAILED (${failures})`)
  process.exit(1)
}
console.log(`falsify_area: all ${CASES.length} breaks turn the test red`)
