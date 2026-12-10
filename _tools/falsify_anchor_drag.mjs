// Falsification: hold the breath at its upper bound again and the head-
// anchored regression gate has to go red.
//
// The 2.17.0 bug: `headExtentOf()` took the sprite's breath at its UPPER
// bound, so the bound the fish was held against was 6 % larger than the
// fish was, and the fish spent twice as many frames being dragged.
//
//   node _tools/falsify_anchor_drag.mjs
import { runFalsify } from './falsify_runner.mjs'

runFalsify('falsify_anchor_drag', [
  {
    name: 'headExtentOf() holds the breath at its upper bound again',
    from: 'const extent = headExtentOf(head.anchor, head.bearing === null ? 0 : motion.yaw + head.bearing, motion.breathe)',
    to: 'const extent = headExtentOf(head.anchor, head.bearing === null ? 0 : motion.yaw + head.bearing, BREATHE_UPPER_BOUND)',
    gate: 'check_anchor_drag.mjs',
  },
])
