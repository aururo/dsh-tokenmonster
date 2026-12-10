// Falsification: break the shortcut registration on purpose, and the gate
// has to go red.
//
// A gate that cannot fail measures nothing. These are the four breaks the
// shortcut gate was written for:
//
//   1. the command id changes — the host would file it under a different
//      name and the cheatsheet row would not match the plugin;
//   2. the default key overlaps a host default (KeyB) — the registry
//      THROWS on an overlapping default, so the plugin would break at load
//      time, in the app;
//   3. the web default drops to a single modifier — the web build does not
//      admit it, so the key would silently never fire in the browser;
//   4. the resolver stops flipping the creature — the key would do nothing
//      while still looking registered.
//
//   node _tools/falsify_shortcut.mjs
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
const GATE = resolve(here, 'check_shortcut.mjs')
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CASES = [
  {
    name: 'the command id changes',
    from: "              id: 'tokenmonster.toggle',",
    to: "              id: 'tokenmonster.toggle.v2',",
    expect: 'the command has a stable id',
  },
  {
    name: 'the default key overlaps a host default',
    from: `                'desktop:macos': { code: 'KeyM', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'KeyM', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'KeyM', modifiers: ['primary', 'alt'] },`,
    to: `                'desktop:macos': { code: 'KeyB', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'KeyB', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'KeyB', modifiers: ['primary', 'alt'] },`,
    expect: 'does not collide with a host default',
  },
  {
    name: 'the web default drops to a single modifier',
    from: `                'web:macos': { code: 'KeyM', modifiers: ['primary', 'alt', 'shift'] },
                'web:windows': { code: 'KeyM', modifiers: ['primary', 'alt', 'shift'] },`,
    to: `                'web:macos': { code: 'KeyM', modifiers: ['primary'] },
                'web:windows': { code: 'KeyM', modifiers: ['primary'] },`,
    expect: 'default is admitted by the web build',
  },
  {
    name: 'the resolver stops flipping the creature',
    from: '                run: () => setEnabled(!store.snapshot().enabled),',
    to: '                run: () => {},',
    expect: 'the key flips the creature',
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
      `  ${ok ? 'ok  ' : 'FAIL'} ${testCase.name} — gate exit ${code}` +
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
  console.log(`falsify_shortcut FAILED (${failures})`)
  process.exit(1)
}
console.log(`falsify_shortcut: all ${CASES.length} breaks turn the gate red`)
