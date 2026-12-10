// Falsification: break the streaming hold on purpose and the gate has to go red.
//
// 2.19.1 shipped a hold that never let go: the pure function was exact
// against a fake clock (check_stream_form was green), and the wiring around
// it was never driven. The creature stayed in its final form, halo and all,
// until the next stream. The breaks below are that one, the ones the fix can
// suffer, and the settle bump the fix made visible.
//
//   node _tools/falsify_stream_form.mjs
import { runFalsify } from './falsify_runner.mjs'

runFalsify('falsify_stream_form', [
  {
    name: 'the look is never armed again (2.19.1: the form stays on until the next stream)',
    from: 'if (tick.wait != null) timer = timers.set(step, tick.wait * 1000 + 16)',
    to: 'if (false) timer = timers.set(step, tick.wait * 1000 + 16)',
    gate: 'check_stream_form.mjs',
  },
  {
    name: 'the form drops the moment the signal does (a gap between chunks flashes it off and on)',
    from: 'report(tick.streaming)',
    to: 'report(!running || tick.streaming)',
    gate: 'check_stream_form.mjs',
  },
  {
    name: 'a new signal leaves the stale look armed (it fires into a stream that is on again)',
    from: '          drop()\n          step()',
    to: '          step()',
    gate: 'check_stream_form.mjs',
  },
  {
    name: "the probe's state outlives the probe (a creature left in its final form with nobody reporting)",
    from: '          report(false)',
    to: '          void 0',
    gate: 'check_stream_form.mjs',
  },
  {
    name: "the second stream is exempt from the minimum stay (the hold's `since` survives its release)",
    from: 'if (running) return { since: hold && hold.running ? hold.since : now, running: true }',
    to: 'if (running) return { since: hold ? hold.since : now, running: true }',
    gate: 'check_stream_form.mjs',
  },
  {
    name: 'the settle bump lights the three-second halo and the next tier again (third, first, second, first)',
    from: 'const settling = seconds < (motion.streamQuiet || 0)',
    to: 'const settling = false',
    gate: 'check_stream_form.mjs',
  },
  {
    name: 'the quiet window never opens behind a stream',
    from: 'motion.streamQuiet = seconds + STREAM_SETTLE_QUIET',
    to: 'motion.streamQuiet = 0',
    gate: 'check_stream_form.mjs',
  },
])
