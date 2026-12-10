// Falsification: break the tide on purpose and the gate has to go red.
//
// The tide is the second tier's travelling flush (tokenmonster-tide-spec.md).
// The breaks below are the ones the implementation can suffer: the phase
// frozen (a static band — the exact thing the reference animation is not),
// the phase running backwards, the ring seam broken, the band erased, and
// the band flooding the whole body.
//
//   node _tools/falsify_tide.mjs
import { runFalsify } from './falsify_runner.mjs'

runFalsify('falsify_tide', [
  {
    name: 'the CPU path freezes the phase (a static band: the reference is a travelling one)',
    from: `        const idx = layer.form.tide
          ? tideLutIndex(along, time)
          : Math.max(0, Math.min(63, Math.round(along * 63)))`,
    to: `        const idx = layer.form.tide
          ? Math.max(0, Math.min(63, Math.round(along * 63)))
          : Math.max(0, Math.min(63, Math.round(along * 63)))`,
    gate: 'check_tide.mjs',
  },
  {
    name: "the curtain's shader loses the phase (the tide stops travelling on the default species)",
    from: 'float p=fract(float(idx)/7600.0+uTide);',
    to: 'float p=fract(float(idx)/7600.0);',
    gate: 'check_tide.mjs',
  },
  {
    name: "the fish's shader loses the phase",
    from: 'float p=fract(rad/max(1.0,uRmax)+uTide);',
    to: 'float p=fract(rad/max(1.0,uRmax));',
    gate: 'check_tide.mjs',
  },
  {
    name: 'the stage stops setting the tide uniform (the GPU band never moves)',
    from: 'gl.uniform1f(gpu.uTide, form.tide ? tidePhaseOf(time) : 0)',
    to: 'gl.uniform1f(gpu.uTide, 0)',
    gate: 'check_tide.mjs',
  },
  {
    name: 'the ring seam breaks (the band palette no longer starts and ends on the base)',
    from: 'palette: [TIDE_BASE, TIDE_BASE, TIDE_BASE, TIDE_FLUSH, TIDE_BASE, TIDE_BASE, TIDE_BASE],',
    to: "palette: ['#112233', TIDE_BASE, TIDE_BASE, TIDE_FLUSH, TIDE_BASE, TIDE_BASE, TIDE_BASE],",
    gate: 'check_palette.mjs',
  },
  {
    name: 'the band is erased (the flush is the base: nothing travels)',
    from: "const TIDE_FLUSH = '#f70909'",
    to: "const TIDE_FLUSH = '#9aa6b5'",
    gate: 'check_palette.mjs',
  },
  {
    name: 'the band floods the whole body (the base is the flush)',
    from: "const TIDE_BASE = '#9aa6b5'",
    to: "const TIDE_BASE = '#f70909'",
    gate: 'check_palette.mjs',
  },
  {
    name: 'the curtain keeps its source hues at rank 1 (the tide misses the default species)',
    from: "const palette = (form.body || 'jelly') === 'jelly' && !form.tide ? CURTAIN_PALETTE : form.palette",
    to: "const palette = (form.body || 'jelly') === 'jelly' ? CURTAIN_PALETTE : form.palette",
    gate: 'check_tide.mjs',
  },
])
