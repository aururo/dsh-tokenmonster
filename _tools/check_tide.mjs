// The second tier's tide: an ink body with a scarlet band that travels along
// the colour axis (spec: tokenmonster-tide-spec.md, from the reference
// 640.gif).
//
// What this gate claims:
//   · `tidePhaseOf` is exact against a fake clock: linear in seconds, one lap
//     per TIDE_CYCLE, wrapping;
//   · `tideLutIndex` moves the peak +phase, never −: at phase 0.25 the flush
//     sits at along 0.25, at phase 0.75 at along 0.75; the wrap (along+phase
//     past 1) lands back on the base, and every index colours exactly what
//     paletteColor says it should;
//   · the shipped CPU path (glPrepareLayer) colours every vertex on the
//     palette LUT, the flush-sample fraction is invariant across phases (the
//     band's size does not breathe), and the same time twice reads the same
//     numbers;
//   · the tide is marked on the ONE tier that carries it: rank 0 and the
//     third tier are phase-insensitive (their colour multisets do not move),
//     and the curtain wears the tide at rank 1 while rank 2 keeps the source
//     hues (拍板 2026-12-10: 红潮只改第二档，所有物种都改);
//   · the GPU path carries the same phase: both shaders take `uTide` and
//     shift their index with fract(… + uTide), and the stage sets it every
//     frame from the same pure function. The vm has no WebGL — the shader's
//     pixel result is pinned by source and the CPU numbers carry the
//     behaviour (the README's 门禁口径, stated here too).
//
// Usage: node _tools/check_tide.mjs [path/to/client.js]
import { loadClient } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_tide — the second tier wears ink and a travelling flush\n')

// ── 1. the phase, against a fake clock ─────────────────────────────────────
{
  const p = api.tidePhaseOf
  const reads = [0, 0.5, 1.5, 3, 4.5, 6, 7.5, 60, 600].map(t => [t, p(t)])
  const expected = [0, 0.5 / 6, 1.5 / 6, 0.5, 0.75, 0, 0.25, 0, 0]
  const ok = reads.every(([t, v], i) => Math.abs(v - expected[i]) < 1e-12)
  note(ok, `the phase is seconds / ${api.TIDE_CYCLE}, wrapping (${reads.map(([t, v]) => `${t}→${v.toFixed(3)}`).join(', ')})`)
  note(p(4.5) > p(2.5) && p(2.5) > p(0.5), 'and it only ever moves forward')
}

// ── 2. the LUT index: direction, wrap, colour ──────────────────────────────
{
  const idx = api.tideLutIndex
  const form = api.FORMS[1]
  const lut = api.glowRampFor(form)
  const colourAt = i => [lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2]]
  const isFlush = c => c[0] > 200 && c[1] < 90 && c[2] < 110
  const isBase = c => c[0] === 154 && c[1] === 166 && c[2] === 181

  // a quarter of a lap in: the peak sits at along 0.25 (band centre 0.5 − phase 0.25)
  note(isFlush(colourAt(idx(0.25, 1.5))), 'phase 0.25·cycle: the flush is at along 0.25')
  note(isBase(colourAt(idx(0.75, 1.5))), '…and along 0.75 is base')
  // three quarters in: the peak has travelled to along 0.75
  note(isBase(colourAt(idx(0.25, 4.5))), 'phase 0.75·cycle: along 0.25 is base again')
  note(isFlush(colourAt(idx(0.75, 4.5))), '…and the flush is at along 0.75 — the peak moves +phase, never −')
  // the wrap: along + phase past 1 lands back on the base
  note(isBase(colourAt(idx(0.8, 3))), 'the wrap (along 0.8 + phase 0.5 → 0.3) lands on the base')
  note(
    idx(0.8, 3) === Math.round(0.3 * 63) && idx(0, 0) === 0 && idx(0.5, 0) === 32,
    'the index itself is round(63·(along+phase) mod 1) (0 / 32 / 19 read)',
  )
  // every index colours what paletteColor says
  let mismatch = 0
  for (let i = 0; i < 64; i += 1) {
    const slotIndex = idx(i / 63, 1.234)
    const c = colourAt(slotIndex)
    const want = String(api.paletteColor(form, slotIndex / 63))
    const parts = want.match(/(\d+)[, ]+(\d+)[, ]+(\d+)/).slice(1).map(Number)
    if (c[0] !== parts[0] || c[1] !== parts[1] || c[2] !== parts[2]) mismatch += 1
  }
  note(mismatch === 0, `all 64 indices colour exactly what paletteColor says (${mismatch} mismatches)`)
}

// ── 3. the shipped CPU path: on-LUT, invariant band, deterministic ─────────
{
  const form = { ...api.FORMS[1], body: 'jelly', energy: 0.5, points: api.FORMS[1].points, size: 1 }
  const size = api.canvasSizeOf('jelly')
  const buffer = new Float32Array(api.bufferLength(form))
  const count = api.project(form, 2.4, size, size, buffer, 0)
  const slot = () => ({
    positions: new Float32Array(api.GL_MAX_POINTS * 3),
    colors: new Float32Array(api.GL_MAX_POINTS * 4),
    prevFrame: null,
  })
  const prepare = t => {
    const s = slot()
    api.glPrepareLayer(s, { form, weight: 1, pulse: 0 }, buffer, t, 0, 0, 1, 0.95, true, 1, 1)
    return s.colors
  }
  const lut = api.glPaletteFor(form)
  // every vertex must sit on the (boosted) palette LUT — the same claim
  // check_feed_glow A2 makes, now with the phase shifted indices
  const onLut = colors => {
    let off = 0
    let flushed = 0
    for (let k = 0; k < count; k += 1) {
      const c = [colors[k * 4] / 1.55, colors[k * 4 + 1] / 1.55, colors[k * 4 + 2] / 1.55]
      let best = Infinity
      let nearest = -1
      for (let i = 0; i < 64; i += 1) {
        const d = Math.hypot(c[0] - lut[i * 3], c[1] - lut[i * 3 + 1], c[2] - lut[i * 3 + 2])
        if (d < best) { best = d; nearest = i }
      }
      if (best > 0.02) off += 1
      // the band's peak neighbourhood: LUT slots 28–36 (the flush sits at 31–32)
      if (nearest >= 28 && nearest <= 36) flushed += 1
    }
    return { off, flushed }
  }
  const at0 = prepare(0)
  const at3 = prepare(3)
  const a = onLut(at0)
  const b = onLut(at3)
  note(count > 0 && a.off === 0 && b.off === 0, `every vertex of ${count} wears the palette LUT at both phases (${a.off} + ${b.off} off)`)
  note(
    Math.abs(a.flushed - b.flushed) <= Math.max(2, count * 0.002),
    `the flush-sample fraction is invariant across phases (${a.flushed} vs ${b.flushed} of ${count})`,
  )
  let same = true
  const twice = prepare(3)
  for (let k = 0; k < count * 4; k += 1) if (at3[k] !== twice[k]) same = false
  note(same, 'the same time twice reads the same numbers')

  // the tide is marked on the one tier that carries it: rank 0 and the third
  // tier are phase-insensitive (their colour multisets do not move)
  for (const rank of [0, 2]) {
    const still = { ...api.FORMS[rank], body: 'jelly', energy: rank / (api.FORMS.length - 1), points: api.FORMS[rank].points, size: 1 }
    const buf = new Float32Array(api.bufferLength(still))
    const n = api.project(still, 2.4, size, size, buf, 0)
    const multiset = t => {
      const s = slot()
      api.glPrepareLayer(s, { form: still, weight: 1, pulse: 0 }, buf, t, 0, 0, 1, 0.95, true, 1, 1)
      return Array.from(s.colors.slice(0, n * 4)).sort((x, y) => x - y).join(',')
    }
    note(multiset(0) === multiset(3), `rank ${rank} (${api.FORMS[rank].id}) is phase-insensitive (${n} vertices, identical colour multiset)`)
  }
}

// ── 4. the curtain wears the tide at rank 1 and the source hues at rank 2 ──
{
  const rank1 = String(api.paletteColor({ ...api.FORMS[1], body: 'jelly' }, 0.5))
  const rank2 = String(api.paletteColor({ ...api.FORMS[2], body: 'jelly' }, 0.5))
  note(rank1 === `rgb(247,9,9)`, `the curtain's rank 1 wears the tide (mid = ${rank1})`)
  note(
    rank2 !== 'rgb(247,9,9)' && rank2.startsWith('rgb('),
    `the curtain's rank 2 keeps the source hues (mid = ${rank2})`,
  )
  note(
    api.FORMS.filter(f => f.tide).length === 1 && api.FORMS[1].tide === true,
    'exactly one tier carries the tide (the second)',
  )
}

// ── 5. the wiring: both paths carry the same phase ─────────────────────────
{
  note(
    source.includes('uniform float uTide;   // 色潮相位 0..1（非潮档为 0）') &&
      (source.match(/uniform float uTide;/g) || []).length === 2,
    'both GPU shaders take the tide uniform',
  )
  note(
    source.includes('float p=fract(float(idx)/7600.0+uTide);') &&
      source.includes('float p=fract(rad/max(1.0,uRmax)+uTide);'),
    'both shaders shift their palette index with fract(… + uTide) — curtain along the sample axis, fish along the radius',
  )
  note(
    source.includes('gl.uniform1f(gpu.uTide, form.tide ? tidePhaseOf(time) : 0)'),
    'the stage sets the tide uniform every frame from the same pure function',
  )
  note(
    source.includes('? tideLutIndex(along, time)') &&
      source.includes("=== 'jelly' && !form.tide ? CURTAIN_PALETTE : form.palette"),
    'the CPU path goes through tideLutIndex, and the curtain yields its source hues to the tide',
  )
}

console.log('')
if (failures.length) {
  console.log(`check_tide FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_tide PASSED')
