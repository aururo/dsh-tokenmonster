// Falsification: break the follow rule on purpose and the gates have to go
// red.
//
// The follow was 2.17.0's worst-defended behaviour: the rule was INVERTED
// (the creature chased a FAR pointer and ignored a close one), the keep
// point was built from the body's own heading — a target that runs away as
// the body turns — and a mood's speed of zero was read as "no speed given",
// so the animal cruised full speed into the cursor it had just reached.
//
// Each case breaks exactly one of those, runs the gate that is supposed to
// notice, and restores the file afterwards.
//
// Two of the four breaks are the ones the 2.17.1 architecture can still
// suffer. The other two are not: the keep point is now GEOMETRIC (a target
// built from the heading is a no-op for the curtain, whose heading already
// points at the cursor), and the arrival guard cannot fire at all, because
// the speed law parks every animal a whole keep distance away from its
// target — 8 px is out of reach. Those two are replaced by the breaks the
// new architecture really has: the curtain losing its keep point, and the
// brake that stops an animal from ramming the cursor.
//
// 2.19.1 adds the break the live-only latch can suffer — the latch
// outliving the pointer that armed it (the mouse is answered from the
// release distance long after it rested) — and gives the keep-point break
// the open-water assertion that catches it (it had stayed green: the
// scenario's cursor sat in the clamped band).
//
//   node _tools/falsify_follow.mjs
import { runFalsify } from './falsify_runner.mjs'

runFalsify('falsify_follow', [
  {
    name: 'the follow is inverted again (a far pointer is followed, a near one is ignored)',
    from: '        else if (!motion.following && gap <= enter) motion.following = true\n        else if (motion.following && gap >= exit) motion.following = false',
    to: '        else if (!motion.following && gap >= enter) motion.following = true\n        else if (motion.following && gap <= exit) motion.following = false',
    gate: 'check_follow_distance.mjs',
  },
  {
    name: "the latch outlives its pointer again (a rested mouse is answered from the release distance)",
    from: '        if (!live) motion.following = false',
    to: '        if (!live && false) motion.following = false',
    gate: 'check_chase.mjs',
  },
  {
    name: 'the curtain loses its keep point (the bell swims onto the cursor)',
    from: '        const aim = curtain ? keepPoint : { x: pointer.x, y: pointer.y }',
    to: '        const aim = { x: pointer.x, y: pointer.y }',
    gate: 'check_follow_stability.mjs',
  },
  {
    name: 'a mood\'s speed of zero is read as "no speed given" again',
    from: '        speedMul = mood.speed == null ? 1 : mood.speed',
    to: '        speedMul = mood.speed || 1',
    gate: 'check_follow_distance.mjs',
  },
  {
    name: 'the follow\'s brake is gone (the animal cruises into the cursor)',
    from: '        const approach = Math.min(1, room / FOLLOW_APPROACH_DIST)',
    to: '        const approach = 1',
    gate: 'check_follow_stability.mjs',
  },
])
