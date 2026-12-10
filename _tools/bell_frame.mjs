// The bell frame — the jellyfish's own geometry underneath the render-layer
// deformation.
//
// The wave's phase runs on the SOURCE formula's own angle `c` — the body
// axis from the bell core out to the arm tips — and the wave displaces the
// body *radially*. A gate that measures on the radius instead measures the
// comb: the hairs of this creature are radial, so their radius swings ±19
// raw units inside one grid row while their angle swings 0.21 rad. A wave on
// the radius therefore runs through the hairs at random and shears them
// apart — which is what the v4 cut did.
//
// The pulse is a uniform scale about the body's own origin, so the two
// effects are exactly separable: the deformed radius is
//     r_deformed = pulse · r_base + swing
// and the wave's own radial displacement comes out of that with no
// approximation. A gate that reads the radius straight off the deformed
// cloud would measure the pulse as well (the pulse moves the radius by ±16 %
// of it, and the wave's own displacement is of the same order).
//
// The ruler is rebuilt from `rawShape` + the client's own framing arithmetic,
// and `bellDeviation` proves it: running the shipped `deform` on the rebuilt
// cloud has to reproduce the shipped `projectBody` output exactly, so the
// rebuild can never silently drift away from the code it measures.
//
// Usage (from a gate that already loaded the client into a sandbox):
//   import { bellGeometry, bellDeviation } from './bell_frame.mjs'
//   const bell = { r: new Float64Array(n), ux: new Float64Array(n), uy: new Float64Array(n), s: new Float64Array(n) }
//   bellGeometry(api, form, t, baseBuffer, bell, CANVAS)
//   bell.r[i]    — the point's radius in the body's own frame (canvas px)
//   bell.ux[i]   — the unit radius (the direction the wave displaces in)
//   bell.uy[i]
//   bell.s[i]    — the wave's phase coordinate: 0 at the bell core, 1 at the
//                  arm tips (the source formula's own angle, normalised)
//   const dev = bellDeviation(api, form, t, baseBuffer, signalBuffer, count, CANVAS)
//   if (dev > 1e-3) throw new Error(...)   // the ruler and the signal disagree

/**
 * Rebuild the body's own cloud for one frame and read the wave axis off it.
 *
 * `buffer` receives the *framed but undeformed* positions — the same
 * arithmetic the client's `frame` pass performs — and `bell` receives, per
 * point, the radius, the unit radius and the wave's phase coordinate.
 */
export function bellGeometry(api, form, t, buffer, bell, canvas) {
  const count = api.rawShape(form, t, buffer, 0)
  const framing = api.framingOf(form, canvas, canvas)
  const { fit, scale, cx, cy } = framing
  const ox = framing.ox
  const oy = framing.oy
  // the body axis, straight from the shipped code: the source formula's angle
  const phase = api.phaseOf(form, t, count)
  for (let i = 0; i < count; i += 1) {
    const x = cx + (buffer[i * 3] - fit.mx) * scale
    const y = cy + (buffer[i * 3 + 1] - fit.my) * scale
    buffer[i * 3] = x
    buffer[i * 3 + 1] = y
    const dx = x - ox
    const dy = y - oy
    const r = Math.hypot(dx, dy)
    bell.r[i] = r
    bell.s[i] = phase[i]
    if (r > 1e-6) { bell.ux[i] = dx / r; bell.uy[i] = dy / r }
    else { bell.ux[i] = 0; bell.uy[i] = 0 }
  }
  return count
}

/** The shipped deformation, applied to a rebuilt base cloud in place. */
export function bellDeform(api, form, t, buffer, count, canvas) {
  api.deform(buffer, count, form, t, canvas, canvas, api.phaseOf(form, t, count))
}

/**
 * How far the rebuilt cloud is from the shipped one, once the shipped
 * deformation has been applied to it.
 *
 * Zero means the rebuild is the shipped projection and the ruler is sound;
 * anything else means the gate is measuring a frame the app never draws.
 */
export function bellDeviation(api, form, t, baseBuffer, signalBuffer, count, canvas) {
  const copy = new Float32Array(baseBuffer.length)
  copy.set(baseBuffer)
  bellDeform(api, form, t, copy, count, canvas)
  let dev = 0
  for (let i = 0; i < count * 3; i += 1) {
    const d = Math.abs(copy[i] - signalBuffer[i])
    if (d > dev) dev = d
  }
  return dev
}

/**
 * The sliced forms' self-certification: `phaseOf` replays the grid for a
 * sliced form (the slice's cut turns with the body), and it has to keep
 * EXACTLY the cells `rawShape` keeps — and each phase has to land on the
 * cell it belongs to. If it does not, the wave's phase rides on the wrong
 * points and the whole body axis is scrambled.
 *
 * The trap: the slice's own test runs on the formula's angle, and the axis
 * carries that angle shifted by the histogram cut. The cut is a plain angle,
 * and the test's phase is (c / π) · segments, so a shift that is not a
 * multiple of π *moves the slice boundaries*. Adding the cut back restores
 * the formula's angle exactly; the remaining 2π offsets are harmless (they
 * move the phase by a whole number of segments).
 *
 * Throws on any mismatch — a gate that cannot measure the wave should stop,
 * not report a number.
 */
export function assertSliceReplay(api, form, t) {
  const axis = api.bodyAxisOf(form)
  if (!axis.sliced) return null
  const ct = (form.core || { ct: 18 }).ct
  const slice = form.mod.slice
  const gap = slice.gap || 0.5
  const buf = new Float64Array(api.bufferLength(form) * 3)
  const out = api.rawShape(form, t, buf, 0)
  const stride = form.mirror ? 2 : 1
  const written = api.phaseOf(form, t, out)
  let kept = 0
  for (let i = 0; i < axis.count; i += 1) {
    const c = axis.c0[i] + axis.cut - t / ct
    const ph = (c / Math.PI) * slice.segments
    if (ph - Math.floor(ph) < gap) continue
    const rel = axis.headIsLow ? (axis.c0[i] - axis.lo) / axis.span : 1 - (axis.c0[i] - axis.lo) / axis.span
    const got = written[kept * stride]
    if (!Number.isFinite(got) || Math.abs(got - rel) > 1e-5) {
      throw new Error(`slice replay: phase ${kept} of ${form.id} at t=${t} is ${got}, expected ${rel}`)
    }
    kept += 1
  }
  if (kept * stride !== out) {
    throw new Error(`slice replay: ${form.id} at t=${t} keeps ${kept * stride} points, rawShape wrote ${out}`)
  }
  return { kept, out }
}
