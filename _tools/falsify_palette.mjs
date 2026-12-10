// Falsification: break the palette on purpose and the gate has to go red.
//
// A gate that cannot fail is not a gate. Each case below breaks exactly one
// thing in the shipped source, runs check_palette, and restores the file
// afterwards. The source must be byte-identical again when this finishes.
//
//   node _tools/falsify_palette.mjs
//
// It rewrites tokenmonster/client.js in place — run it on a clean tree.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const TARGET = resolve(here, '..', 'tokenmonster', 'client.js')
const GATE = resolve(here, 'check_palette.mjs')
const original = readFileSync(TARGET, 'utf8')
// the file is 100% CRLF; the patterns below are written with LF
const lf = original.replace(/\r\n/g, '\n')
const toCrlf = text => text.replace(/\n/g, '\r\n')

const CASES = [
  {
    name: 'the ramp mixer goes back to sRGB byte interpolation (the wash-out comes back)',
    from: '    function mixPerceptual(a, b, amount) {',
    to: [
      '    function mixPerceptual(a, b, amount) {',
      '      const r = Math.round(a[0] + (b[0] - a[0]) * amount)',
      '      const g = Math.round(a[1] + (b[1] - a[1]) * amount)',
      '      const bl = Math.round(a[2] + (b[2] - a[2]) * amount)',
      '      return `rgb(${r},${g},${bl})`',
      '    }',
      '    function mixPerceptualUnused(a, b, amount) {',
    ].join('\n'),
  },
  {
    name: 'the third tier goes back to the 2.15 ramp (lime, emerald and teal)',
    from: "        palette: ['#0ad2cd', '#04b2e0', '#2584f5'],",
    to: "        palette: ['#b6e04e', '#3fd27e', '#1fc9c0'],",
  },
  {
    name: "the third tier's middle stop goes white (the ramp washes out and loses its contrast)",
    from: "        palette: ['#0ad2cd', '#04b2e0', '#2584f5'],",
    to: "        palette: ['#0ad2cd', '#ffffff', '#2584f5'],",
  },
  {
    name: "the third tier's palette is washed out (the deepest tier becomes the faintest)",
    from: "        palette: ['#0ad2cd', '#04b2e0', '#2584f5'],",
    to: "        palette: ['#b8ecec', '#b0d8ec', '#b4c8f4'],",
  },
  {
    name: "the third tier's edge wears the tide's flush red (the two tiers read as one creature)",
    from: "        palette: ['#0ad2cd', '#04b2e0', '#2584f5'],",
    to: "        palette: ['#0ad2cd', '#f70909', '#2584f5'],",
  },
  {
    name: 'the light theme factor is moved (the gate holds the code to the factor it assumes)',
    from: '    const GL_LIGHT_INK = 0.23',
    to: '    const GL_LIGHT_INK = 0.18',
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
    detail = out.split('\n').filter(line => line.includes('FAILED') || line.includes('·')).join(' | ') || '(no failure line)'
  } catch (error) {
    red = true
    const out = `${error.stdout || ''}${error.stderr || ''}`
    detail = out.split('\n').filter(line => line.includes('FAILED') || line.includes('·')).join(' | ') || `exit ${error.status}`
  }
  writeFileSync(TARGET, original, 'utf8')
  console.log(`${red ? 'RED  ' : 'GREEN'}  ${testCase.name}`)
  console.log(`      ${detail.slice(0, 400)}`)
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
