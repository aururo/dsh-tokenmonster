// Falsification: break the demo/preview sync on purpose and the gate has to go red.
//
// A gate that cannot fail is not a gate. Each case below breaks exactly one
// thing, runs check_demo_sync, and restores the file afterwards. Every file
// must be byte-identical again when this finishes.
//
//   node _tools/falsify_demo_sync.mjs
//
// It rewrites files in the repo in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..')
const GATE = resolve(here, 'check_demo_sync.mjs')

const CLIENT = resolve(ROOT, 'tokenmonster', 'client.js')
const GALLERY = resolve(ROOT, '_preview', 'gallery.html')
const BUILDER = resolve(ROOT, '_tools', 'build_preview.mjs')

const SHIPPED_PALETTE = "palette: ['#0ad2cd', '#04b2e0', '#2584f5'],"
const OLD_PALETTE = "palette: ['#c6a2ff', '#7cf6ff', '#ffe08a'],"

const CASES = [
  {
    name: 'the shipped palette moves and the demo pages are not rebuilt',
    file: CLIENT,
    from: SHIPPED_PALETTE,
    to: OLD_PALETTE,
  },
  {
    name: 'a committed page keeps an old palette (it lies about the current build)',
    file: GALLERY,
    from: SHIPPED_PALETTE,
    to: OLD_PALETTE,
  },
  {
    name: "a preview probe stops matching the source (the page would report zeros)",
    file: BUILDER,
    from: "'ctx.putImageData(entry.image, 0, 0)',",
    to: "'ctx.putImageData(entry.image, 0, 1)',",
  },
]

const originals = new Map()
for (const testCase of CASES) {
  if (!originals.has(testCase.file)) originals.set(testCase.file, readFileSync(testCase.file, 'utf8'))
}

let allRed = true
for (const testCase of CASES) {
  const original = originals.get(testCase.file)
  if (!original.includes(testCase.from)) {
    console.log(`SKIP  ${testCase.name} — the pattern is gone`)
    allRed = false
    continue
  }
  writeFileSync(testCase.file, original.replace(testCase.from, testCase.to), 'utf8')
  let red = false
  let detail = ''
  try {
    const out = execFileSync(process.execPath, [GATE], { encoding: 'utf8' })
    detail = out.split('\n').filter(line => line.includes('DIFFER') || line.includes('STALE') || line.includes('MISSING')).join(' | ') || '(no failure line)'
  } catch (error) {
    red = true
    const out = `${error.stdout || ''}${error.stderr || ''}`
    detail = out.split('\n').filter(line => line.includes('DIFFER') || line.includes('STALE') || line.includes('failed') || line.includes('FAIL')).join(' | ') || `exit ${error.status}`
  }
  writeFileSync(testCase.file, original, 'utf8')
  console.log(`${red ? 'RED  ' : 'GREEN'}  ${testCase.name}`)
  console.log(`      ${detail.slice(0, 400)}`)
  if (!red) allRed = false
}

console.log('')
let restored = true
for (const [file, original] of originals) {
  const now = readFileSync(file, 'utf8')
  if (now !== original) {
    restored = false
    console.log(`THE FILE WAS NOT RESTORED: ${file}`)
  }
}
console.log(restored ? 'every file is restored byte for byte' : 'a file was left broken')
if (!restored) process.exit(1)
if (!allRed) {
  console.log('a case stayed green — the gate does not catch that break')
  process.exit(1)
}
console.log('every break was caught')
