// Falsification: break the click-feed on purpose and the gate has to go red.
//
// 2.19.0 shipped a feed that no real drop could get eaten, and its gate was
// green: every scenario cleared the pointer first. The breaks below are the
// ones that made it so, each one on its own, plus the two the 2.19.1 fix can
// suffer.
//
//   node _tools/falsify_feed.mjs
import { runFalsify } from './falsify_runner.mjs'

runFalsify('falsify_feed', [
  {
    name: 'the morsel yields to the follow again (the creature tracks the cursor over the food)',
    from: "        const busy = motion.mood && seconds < motion.mood.until && motion.mood.kind === 'startle'",
    to: "        const busy = motion.mood && seconds < motion.mood.until && (motion.mood.kind === 'startle' || motion.mood.kind === 'follow')",
    gate: 'check_click_feed.mjs',
  },
  {
    name: "the feed crawls again (the roam's pace, not the sprint)",
    from: 'speed: feedSpeed, noWall: true, morsel: true',
    to: 'speed: 1, noWall: true, morsel: true',
    gate: 'check_click_feed.mjs',
  },
  {
    name: 'the meal is measured to the pivot again (a body that touches the morsel does not eat it)',
    from: 'if (paintedGap(motion.extent, fdx, fdy) <= FOOD_EAT_DIST || motion.foodStill >= FEED_SETTLE_TIME) {',
    to: 'if (Math.hypot(fdx, fdy) <= FOOD_EAT_DIST) {',
    gate: 'check_click_feed.mjs',
  },
  {
    name: 'the reachable-point fallback is gone (a morsel in the frame outside the movement box never counts)',
    from: 'if (paintedGap(motion.extent, fdx, fdy) <= FOOD_EAT_DIST || motion.foodStill >= FEED_SETTLE_TIME) {',
    to: 'if (paintedGap(motion.extent, fdx, fdy) <= FOOD_EAT_DIST) {',
    gate: 'check_click_feed.mjs',
  },
  {
    name: "the sprint at a morsel is read from the follow's latch again (the curtain feeds at the roam's lag)",
    from: '        const chasing = motion.chasing',
    to: '        const chasing = !!motion.following',
    gate: 'check_click_feed.mjs',
  },
  {
    name: "the feed takes the roam's full wall slowdown again (the curtain crawls the last stretch along a wall)",
    from: '          (1 - (morsel ? CURTAIN_FEED_WALL_SLOW : CURTAIN_WALL_SLOW) * wallNear)',
    to: '          (1 - CURTAIN_WALL_SLOW * wallNear)',
    gate: 'check_click_feed.mjs',
  },
])
