// The shared runner for the falsify scripts.
//
// A gate that cannot fail is not a gate. Each case breaks exactly one thing
// in the shipped source, runs the gate that is supposed to notice, and
// restores the file afterwards. The source must be byte-identical again when
// the run finishes.
//
// The scripts rewrite `tokenmonster/client.js` in place — run them on a
// clean tree. `falsify_guard.mjs` keeps a backup and a lock marker, so a
// run that is killed mid-way cannot leave a mutated source behind.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { guardStart, guardEnd } from './falsify_guard.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/**
 * Run the cases.
 *
 * Each case is `{ name, from, to, gate }`:
 *   · `from` — the text in the shipped source that the case breaks;
 *   · `to`   — what it is replaced with;
 *   · `gate` — the gate script (in `_tools`) that has to go red.
 *
 * The gate may be given as a path relative to `_tools`; it is run with the
 * node binary this process runs under.
 */
export function runFalsify(label, cases) {
  const target = resolve(here, '..', 'tokenmonster', 'client.js')
  const original = readFileSync(target, 'utf8')
  // the shipped source is CRLF; the patterns below are written with LF
  const lf = original.replace(/\r\n/g, '\n')
  const toCrlf = text => text.replace(/\n/g, '\r\n')
  const usesCrlf = original.includes('\r\n')

  let allRed = true
  guardStart(original, label)
  try {
    for (const testCase of cases) {
      if (!lf.includes(testCase.from)) {
        console.log(`SKIP  ${testCase.name} — the pattern is gone`)
        allRed = false
        continue
      }
      const mutated = lf.replace(testCase.from, testCase.to)
      writeFileSync(target, usesCrlf ? toCrlf(mutated) : mutated, 'utf8')
      let red = false
      let detail = ''
      try {
        const out = execFileSync(process.execPath, [resolve(here, testCase.gate)], { encoding: 'utf8' })
        detail = out.split('\n').filter(line => /FAIL|AssertionError|Error:/.test(line)).join(' | ') || '(the gate still said PASS)'
      } catch (error) {
        red = true
        const out = `${error.stdout || ''}${error.stderr || ''}`
        detail = out.split('\n').filter(line => /FAIL|AssertionError|Error:/.test(line)).join(' | ') || `exit ${error.status}`
      }
      writeFileSync(target, original, 'utf8')
      console.log(`${red ? 'RED  ' : 'GREEN'}  ${testCase.name}`)
      console.log(`      ${detail.slice(0, 400)}`)
      if (!red) allRed = false
    }
  } finally {
    writeFileSync(target, original, 'utf8')
    guardEnd()
  }

  const restored = readFileSync(target, 'utf8')
  console.log('')
  console.log(restored === original ? 'the source is restored byte for byte' : 'THE SOURCE WAS NOT RESTORED')
  if (restored !== original) process.exit(1)
  if (!allRed) {
    console.log('a case stayed green — the gate does not catch that break')
    process.exit(1)
  }
  console.log('every break was caught')
}
