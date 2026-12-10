// The palette's own quality.
//
// The palette is the only colour the plugin ships, and it is on screen for
// three seconds at a time: the body wears it while the halo lasts. Three
// things can go wrong with a ramp, and all three were wrong:
//
//   · it washes out — sRGB byte interpolation meets two bright stops in a
//     colour that belongs to neither, and the ramp shows a grey band where
//     the hue turns (the second tier lost 24% of its chroma on the way from
//     gold to pink, and 33% from pink to blue)
//   · it bulges — the middle stop's chroma sits above the ends, so the
//     middle of the creature reads hotter than its own edges
//   · it forgets its tier — the ramp wanders onto another tier's colours,
//     and while the feed previews the next tier the two wear the same hue;
//   · it loses the ladder — the deepest stage used to carry the lowest
//     chroma of the three, so the rarest creature read as the palest one
//
// The thresholds are PERCEPTUAL references, not readings fitted to a result:
//
//   · OKLab's chroma JND is about 0.01 → the valley bar is 2 JND (a dip you
//     can see but would not call "a grey band"), the bulge bar is 3 JND
//   · OKLab's ΔE of 1 is one JND → two tiers must sit 3 JND apart to read
//     as different creatures
//   · the light-theme floor is each tier's OWN shipped baseline: the palette
//     may get better, it may not get worse
//   · the contrast bar is the readability bar check_feed_glow already holds
//
// Everything is measured on the SHIPPED ramp: the gate calls the shipped
// paletteColor() and holds the shipped glowRampFor() and glPaletteFor() LUTs
// against it, so the gate cannot drift onto a re-implementation of the
// interpolation.
//
// The gate is falsifiable: point it at the pre-fix client and it goes red —
// the second tier's valley is 0.029 (bar 0.020), its bulge 0.033 (bar
// 0.030) and it sits 2.9 ΔE from the third tier (bar 3.0).
//
// Usage: node _tools/check_palette.mjs [path/to/client.js]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import path from 'node:path'

const CLIENT = process.argv[2] || fileURLToPath(new URL('../tokenmonster/client.js', import.meta.url))
const source = readFileSync(CLIENT, 'utf8')

// ── the thresholds ───────────────────────────────────────────────────────

/** OKLab's chroma JND. The valley and the bulge bars are multiples of it. */
const CHROMA_JND = 0.01
/** A dip deeper than this reads as a washed-out band, not as a colour turn. */
const VALLEY_BAR = 2 * CHROMA_JND
/** The middle stop may sit this far above the ends before the ramp bulges. */
const BULGE_BAR = 3 * CHROMA_JND
/** Two tiers must be this far apart to read as different creatures. */
const TIER_GAP_BAR = 3
/** The readability bar the shipped plugin already holds against a transcript. */
const CONTRAST_BAR = 4.5
/** The shipped factor the gate assumes, and holds the code to. */
const GL_LIGHT_INK = 0.23

/**
 * Each tier's light-theme chroma floor: the value the tier SHIPS with. The
 * palette may get better; it may not fall below its own floor.
 *
 * The floors move with the palette: the second tier's ramp was reworked in
 * 2.13.0 and the third tier's in 2.15.0, again in 2.19.2 (dusk and deep
 * sea), and again in 2.19.3 — the second tier became the TIDE, whose base
 * is intentionally ink-like (`TIDE_BASE`, the dark theme's own ink), so its
 * shipped floor is now the base's 0.016. The floor follows that shipped
 * value; the tide's colour quality is held by the band section (3c) instead
 * — peak chroma, band width, ring continuity. They are quoted to three
 * decimals (the comparison allows a thousandth of rounding).
 */
const RESIDUAL_FLOOR = { larva: 0.063, nebula: 0.016, abyss: 0.079 }

const failures = []
const note = (ok, message) => {
  if (!ok) failures.push(message)
}

// ── the shipped module ───────────────────────────────────────────────────

let mod
const sandbox = {
  window: {
    __ModuleLoader__: {
      load: spec => {
        mod = spec.factory(() => ({
          createElement: (...a) => a,
          useEffect() {},
          useRef() { return { current: null } },
          useState(v) { return [typeof v === 'function' ? v() : v, () => {}] },
        }))
      },
    },
  },
  document: { hidden: false },
  navigator: { language: 'zh-CN' },
  performance,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = mod.__internals

// ── the measurement (independent of the shipped interpolation) ────────────

const srgbToLinear = c => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const linearToSrgb = c => {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(1, v))
}
const toOklab = rgb => {
  const [r, g, b] = rgb.map(srgbToLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
const oklchOf = rgb => {
  const [L, a, b] = toOklab(rgb)
  return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}
const deltaE = (a, b) => {
  const A = toOklab(a)
  const B = toOklab(b)
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) * 100
}
const luminance = rgb => {
  const [r, g, b] = rgb.map(srgbToLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrastOverWhite = rgb => 1.05 / (luminance(rgb) + 0.05)
/** The light theme's dim, in linear space — the way the 3D path does it. */
const dimLinear = rgb => rgb.map(c => Math.round(linearToSrgb(srgbToLinear(c) * GL_LIGHT_INK) * 255))
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')

/** The deepest dip in the chroma envelope, in OKLab chroma units. */
function valleyDrop(chromas) {
  const isMax = i =>
    i > 0 && i < chromas.length - 1 && chromas[i] >= chromas[i - 1] && chromas[i] >= chromas[i + 1]
  const isMin = i =>
    i > 0 && i < chromas.length - 1 && chromas[i] <= chromas[i - 1] && chromas[i] <= chromas[i + 1]
  let worst = 0
  let at = 0
  for (let i = 1; i < chromas.length - 1; i += 1) {
    if (!isMin(i)) continue
    let left = i - 1
    while (left > 0 && !isMax(left)) left -= 1
    let right = i + 1
    while (right < chromas.length - 1 && !isMax(right)) right += 1
    const shoulder = Math.min(chromas[left], chromas[right])
    const drop = shoulder - chromas[i]
    if (drop > worst) {
      worst = drop
      at = i / (chromas.length - 1)
    }
  }
  return { drop: worst, at }
}

/** The middle stop's chroma above the ends' average — the ramp's bulge. */
function bulge(chromas) {
  if (chromas.length < 3) return null
  const middle = chromas[Math.floor(chromas.length / 2)]
  const ends = (chromas[0] + chromas[chromas.length - 1]) / 2
  return middle - ends
}

/** The shipped ramp, through the shipped function. */
function rampOf(form, levels = 64) {
  const out = []
  for (let i = 0; i < levels; i += 1) {
    const css = String(api.paletteColor(form, i / (levels - 1)))
    const parts = css.startsWith('#')
      ? [1, 3, 5].map(k => parseInt(css.slice(1).slice(k - 1, k), 16))
      : css
          .replace(/^rgba?\(/, '')
          .replace(/\)$/, '')
          .split(',')
          .map(Number)
          .slice(0, 3)
    out.push(parts)
  }
  return out
}

console.log(`check_palette — the ramp must not wash out, bulge or forget its tier · ${path.basename(CLIENT)}\n`)

// ── 0. the gate's own constants are the shipped ones ─────────────────────
note(
  api.GL_LIGHT_INK === GL_LIGHT_INK,
  `the shipped GL_LIGHT_INK must be ${GL_LIGHT_INK} (the gate's light-theme maths assumes it), got ${api.GL_LIGHT_INK}`,
)

const measured = api.FORMS.map(form => {
  const ramp = rampOf(form)
  const chromas = ramp.map(c => oklchOf(c).C)
  const dimmed = ramp.map(dimLinear)
  return {
    id: form.id,
    form,
    ramp,
    chromas,
    cMean: chromas.reduce((sum, c) => sum + c, 0) / chromas.length,
    valley64: valleyDrop(chromas),
    valley21: valleyDrop(rampOf(form, 21).map(c => oklchOf(c).C)),
    bulge: bulge(chromas),
    residual: Math.min(...dimmed.map(c => oklchOf(c).C)),
    contrast: Math.min(...dimmed.map(contrastOverWhite)),
  }
})

// the gate measures what SHIPS: the 2D LUT and the 3D LUT are the ramp the
// shipped paletteColor() produced, not a re-implementation of it
for (const tier of measured) {
  const lut = api.glowRampFor({ ...tier.form, body: 'jelly' })
  for (let i = 0; i < 64; i += 1) {
    note(
      lut[i * 3] === tier.ramp[i][0] &&
        lut[i * 3 + 1] === tier.ramp[i][1] &&
        lut[i * 3 + 2] === tier.ramp[i][2],
      `${tier.id}: the shipped 2D LUT differs from paletteColor() at step ${i}`,
    )
  }
  const gl = api.glPaletteFor({ ...tier.form, body: 'jelly' })
  for (let i = 0; i < 64; i += 1) {
    const linear = [gl[i * 3], gl[i * 3 + 1], gl[i * 3 + 2]]
    for (let k = 0; k < 3; k += 1) {
      note(
        Math.abs(linear[k] - srgbToLinear(tier.ramp[i][k])) < 1e-6,
        `${tier.id}: the shipped 3D LUT is not the linear form of the ramp at step ${i}`,
      )
    }
  }
}
console.log('the shipped 2D and 3D LUTs are the ramp this gate measured\n')

// ── 1. no tier washes out ────────────────────────────────────────────────
for (const tier of measured) {
  // the tide is a band by design: its chroma profile rises from an ink base
  // to a flush and falls back, which the wash-out rule would read as a
  // valley. The band's own bars live in section 3c.
  if (tier.form.tide) continue
  note(
    tier.valley64.drop <= VALLEY_BAR,
    `${tier.id}: the ramp washes out by ΔC_ok ${tier.valley64.drop.toFixed(4)} at t=${tier.valley64.at.toFixed(2)} ` +
      `(bar ${VALLEY_BAR.toFixed(4)} = ${(VALLEY_BAR / CHROMA_JND).toFixed(0)} × JND)`,
  )
  note(
    tier.valley21.drop <= VALLEY_BAR,
    `${tier.id}: the ramp washes out by ΔC_ok ${tier.valley21.drop.toFixed(4)} at the readability gate's 21 samples ` +
      `(bar ${VALLEY_BAR.toFixed(4)})`,
  )
}
console.log(
  measured
    .map(t => `${t.id.padEnd(6)} valley ΔC_ok ${t.valley64.drop.toFixed(4)} (64) / ${t.valley21.drop.toFixed(4)} (21)`)
    .join('\n'),
)

// ── 2. no tier bulges ────────────────────────────────────────────────────
for (const tier of measured) {
  if (tier.bulge == null) continue
  // the tide bulges BY DESIGN (a flush over an ink base — see section 3c)
  if (tier.form.tide) continue
  note(
    tier.bulge <= BULGE_BAR,
    `${tier.id}: the ramp bulges by ΔC_ok ${tier.bulge.toFixed(4)} above its ends ` +
      `(bar ${BULGE_BAR.toFixed(4)} = ${(BULGE_BAR / CHROMA_JND).toFixed(0)} × JND)`,
  )
}
console.log(
  measured
    .filter(t => t.bulge != null)
    .map(t => `${t.id.padEnd(6)} bulge ΔC_ok ${t.bulge.toFixed(4)}`)
    .join('\n'),
)

// ── 3. no tier forgets its identity on a light surface ───────────────────
// The floors are quoted to three decimals, so the comparison allows a
// thousandth of rounding — otherwise a tier sitting exactly on its own
// floor would fail on a float's last bit.
const FLOOR_EPS = 1e-3
for (const tier of measured) {
  const floor = RESIDUAL_FLOOR[tier.id]
  note(floor != null, `${tier.id}: the gate has no light-theme floor for this tier`)
  if (floor == null) continue
  note(
    tier.residual >= floor - FLOOR_EPS,
    `${tier.id}: the light theme leaves only chroma ${tier.residual.toFixed(3)} of the palette ` +
      `(its own shipped floor is ${floor.toFixed(3)})`,
  )
}
console.log(
  measured
    .map(t => `${t.id.padEnd(6)} light-theme chroma ${t.residual.toFixed(3)} (floor ${RESIDUAL_FLOOR[t.id].toFixed(3)})`)
    .join('\n'),
)

// ── 4. no tier wears another tier's colour ───────────────────────────────
// EVERY pair of tiers, not just the second: the first tier's cyan used to
// sit on the third tier's cyan (ΔE_ok 0.16 on the shipped ramp) because the
// third tier's hue PATH crossed the first tier's corridor — and this gate
// only judged the second tier, so it could not see it. The three tiers are
// one creature's three stages: two of them wearing the same colour is not
// "close", it is the same creature twice.
for (let i = 0; i < measured.length; i += 1) {
  for (let j = i + 1; j < measured.length; j += 1) {
    const a = measured[i]
    const b = measured[j]
    let closest = Infinity
    let pair = null
    for (const x of a.ramp) {
      for (const y of b.ramp) {
        const d = deltaE(x, y)
        if (d < closest) {
          closest = d
          pair = [x, y]
        }
      }
    }
    note(
      closest >= TIER_GAP_BAR,
      `the ${a.id} tier wears the ${b.id} tier's colour: ${hex(pair[0])} against ${hex(pair[1])}, ` +
        `ΔE_ok ${closest.toFixed(2)} (bar ${TIER_GAP_BAR})`,
    )
    console.log(
      `${a.id.padEnd(6)} ↔ ${b.id.padEnd(6)} closest ΔE_ok ${closest.toFixed(2)} (${hex(pair[0])} / ${hex(pair[1])})`,
    )
  }
}

// ── 4b. the deepest tier must not be the faintest ─────────────────────────
// The tiers are a ladder: the deeper the stage, the more of the creature
// there is. The third tier used to carry the LOWEST chroma of the three
// (mean 0.108 against the first tier's 0.135) — the rarest stage read as
// the palest one, on the dark surface and on the light one alike.
//
// The rule is relational, so it has no free parameter to be fitted: the
// deepest tier's mean chroma must not be below the faintest of the others.
const deepest = measured[measured.length - 1]
const shallower = measured.slice(0, -1)
if (shallower.length) {
  const faintest = shallower.reduce((a, b) => (a.cMean <= b.cMean ? a : b))
  note(
    deepest.cMean >= faintest.cMean,
    `the deepest tier (${deepest.id}) is the faintest one: mean chroma ${deepest.cMean.toFixed(3)} ` +
      `against the ${faintest.id} tier's ${faintest.cMean.toFixed(3)}`,
  )
  const faintestLight = shallower.reduce((a, b) => (a.residual <= b.residual ? a : b))
  note(
    deepest.residual >= faintestLight.residual,
    `the deepest tier (${deepest.id}) is the faintest one on a light surface: chroma ${deepest.residual.toFixed(3)} ` +
      `against the ${faintestLight.id} tier's ${faintestLight.residual.toFixed(3)}`,
  )
  console.log(
    `deepest ${deepest.id}: mean chroma ${deepest.cMean.toFixed(3)} ` +
      `(light surface ${deepest.residual.toFixed(3)}) — the others: ` +
      shallower.map(t => `${t.id} ${t.cMean.toFixed(3)}/${t.residual.toFixed(3)}`).join(', '),
  )
}

// ── 5. the palette still reads against a white transcript ────────────────
for (const tier of measured) {
  note(
    tier.contrast >= CONTRAST_BAR,
    `${tier.id}: the palette's worst contrast against a white transcript is ${tier.contrast.toFixed(2)}:1 ` +
      `(bar ${CONTRAST_BAR}:1)`,
  )
}
console.log(
  measured.map(t => `${t.id.padEnd(6)} worst contrast ${t.contrast.toFixed(2)}:1 (bar ${CONTRAST_BAR}:1)`).join('\n'),
)

// ── 6. the tide's band (the second tier, all ten species) ───────────────
//
// The second tier is not a gradient, it is a travelling flush over an ink
// base (spec: tokenmonster-tide-spec.md, from the reference 640.gif): most
// of the body wears `TIDE_BASE` and a scarlet band ≈25% of the colour axis
// sweeps along it. The gradient rules above (wash-out, bulge, chroma floor)
// describe a ramp that is one colour journey — a band breaks them by design,
// so this section holds the band against its own bars instead:
//
//   · the flush must be HOT: peak chroma well above a whisper (a muted
//     flush would be a grey band with a hint of red, not a tide);
//   · the band must BE a band: one peak on the axis, near the middle of the
//     palette walk, half-width within a quarter of the axis (a band that
//     spans everything is a red creature, a band that spans nothing is ink);
//   · the ring must be SEAMLESS: the palette starts and ends on the base, so
//     the travelling phase wraps without a jump (the LUT index walks ratio 1
//     back to 0 every TIDE_CYCLE);
//   · both the base and the flush must stay readable on a light transcript.
const tideForm = api.FORMS.find(entry => entry.tide === true)
if (!tideForm) {
  note(false, 'the tide: no tier carries it (FORMS[1].tide is gone)')
} else {
  const tideRamp = rampOf({ ...tideForm, body: 'moonjelly' })
  const tideChromas = tideRamp.map(c => oklchOf(c).C)
  const peak = Math.max(...tideChromas)
  const peakAt = tideChromas.indexOf(peak) / (tideChromas.length - 1)
  const inBand = tideChromas.filter(c => c >= peak / 2)
  const firstBand = tideChromas.indexOf(inBand[0])
  const halfWidth = inBand.length / 2 / (tideChromas.length - 1)
  note(
    peak >= 0.2,
    `the tide's flush is hot: peak chroma ΔC_ok ${peak.toFixed(3)} (bar 0.200; #f70909 measures 0.26)`,
  )
  note(
    peakAt >= 0.4 && peakAt <= 0.6,
    `the band's peak sits mid-walk (at ${peakAt.toFixed(2)}, bars 0.4–0.6)`,
  )
  // the shipped 7-stop band covers 0.19 of the axis at half peak chroma
  // (the visible reddish stretch is wider, ≈0.33); the bars keep it a band:
  // a single-stop dot is ≈0.04, a full-body flood is ≈0.5
  note(
    halfWidth >= 0.06 && halfWidth <= 0.25,
    `the band is a band: it spans ${(halfWidth * 2).toFixed(2)} of the axis at half peak chroma (bars 0.12–0.50)`,
  )
  note(
    String(api.paletteColor({ ...tideForm, body: 'moonjelly' }, 0)) ===
      String(api.paletteColor({ ...tideForm, body: 'moonjelly' }, 1)),
    'the ring is seamless: the palette starts and ends on the base (the phase wraps without a jump)',
  )
  const tideDimmed = tideRamp.map(dimLinear)
  const tideContrast = Math.min(...tideDimmed.map(contrastOverWhite))
  note(
    tideContrast >= CONTRAST_BAR,
    `the tide holds ${tideContrast.toFixed(2)}:1 on white at its worst (base and flush, bar ${CONTRAST_BAR})`,
  )
  console.log(
    `tide band: peak chroma ${peak.toFixed(3)} at ${peakAt.toFixed(2)}, half-width ${(halfWidth * 2).toFixed(2)}, ` +
      `ring ${String(api.paletteColor({ ...tideForm, body: 'moonjelly' }, 0)) === String(api.paletteColor({ ...tideForm, body: 'moonjelly' }, 1)) ? 'seamless' : 'BROKEN'}, ` +
      `contrast ${tideContrast.toFixed(2)}:1`,
  )
}


console.log('')
if (failures.length) {
  console.error(`check_palette FAILED (${failures.length})`)
  for (const line of failures) console.error(`  · ${line}`)
  process.exit(1)
}
console.log('check_palette: all green')
