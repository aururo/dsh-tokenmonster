// Falsification: break the feed's halo and the ports' viewport rule on
// purpose, and the gates have to go red.
//
// A gate that cannot fail is a gate that measures nothing. These five breaks
// are the ones the new gates were written for:
//
//   1. the click stops feeding — the halo never starts;
//   2. the feed's thick-ink pulse goes back to its dead form (FEED_MS in
//      milliseconds divided into an age in seconds);
//   3. the halo never reaches the pixels;
//   4. the source's viewport rule is switched off — the ports' singularities
//      come back and the creatures collapse into specks;
//   5. the envelope is allowed to fill more than the canvas;
//   6. the 2D path's dimming goes back to multiplying the palette's bytes;
//   7. the halo's disc stops wearing the theme's palette.
//
// Each break is checked against the gate that was written for it: the halo
// gate for 1–3, 6–7, the ports gate for 4, the clipping gate for 5.
// `check_clip` is deliberately NOT listed under break 4 — a body collapsed
// to a speck clips nothing, so the clipping gate has nothing to say about
// that failure; the ports gate (the size floor, and the finiteness of the
// samples) is the one that catches it. A gate is asked about its own
// subject.
//
//   node _tools/falsify_ports_glow.mjs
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
    name: 'the click stops feeding',
    from: `              store.set({
                bond: (store.snapshot().bond || 0) + 1,
                feedAt: performance.now(),
              })`,
    to: `              store.set({
                bond: (store.snapshot().bond || 0) + 1,
              })`,
    gates: [['check_feed_glow.mjs', 'the halo gate']],
  },
  {
    name: "the feed's thick-ink pulse goes back to its dead form",
    from: '      const feedAge = Math.max(0, 1 - age / (FEED_MS / 1000))',
    to: '      const feedAge = Math.max(0, 1 - age / FEED_MS)',
    gates: [['check_feed_glow.mjs', 'the halo gate']],
  },
  {
    name: 'the halo never reaches the pixels',
    from: `    function glowAmount(glow, seconds) {
      if (!glow || seconds >= glow.until) return 0`,
    to: `    function glowAmount(glow, seconds) {
      return 0
      if (!glow || seconds >= glow.until) return 0`,
    gates: [['check_feed_glow.mjs', 'the halo gate']],
  },
  {
    name: "the source's viewport rule is switched off",
    from: `    function inSourceView(x, y) {
      return (
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        x >= SOURCE_VIEW.x0 &&
        x <= SOURCE_VIEW.x1 &&
        y >= SOURCE_VIEW.y0 &&
        y <= SOURCE_VIEW.y1
      )
    }`,
    to: `    function inSourceView(x, y) {
      return true
    }`,
    gates: [['check_ports.mjs', 'the ports gate']],
  },
  {
    name: 'the envelope is allowed to fill more than the canvas',
    from: '    const ENVELOPE_FILL = 0.94',
    to: '    const ENVELOPE_FILL = 1.2',
    gates: [['check_clip.mjs', 'the clipping gate', ['240', '4']]],
  },
  {
    name: "the 2D path's dimming goes back to multiplying the palette's bytes",
    from: '        lut[i] = Math.round(paletteLinearToSrgb(paletteSrgbToLinear(ramp[i]) * GL_LIGHT_INK) * 255)',
    to: '        lut[i] = Math.round(ramp[i] * GL_LIGHT_INK)',
    gates: [['check_feed_glow.mjs', 'the halo gate']],
  },
  {
    name: "the halo's disc stops wearing the theme's palette",
    from: '      const ramp = dark ? glowRampFor(form) : glowRampLightFor(form)',
    to: '      const ramp = glowRampFor(form)',
    gates: [['check_feed_glow.mjs', 'the halo gate']],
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
    writeFileSync(TARGET, toCrlf(lf.replace(testCase.from, testCase.to)), 'utf8')
    for (const [gate, label, args = []] of testCase.gates) {
      let red = false
      let detail = ''
      try {
        const out = execFileSync(process.execPath, [resolve(here, gate), ...args], { encoding: 'utf8' })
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
