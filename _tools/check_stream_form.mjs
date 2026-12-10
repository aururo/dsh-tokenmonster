// The creature wears its final form while the model streams (spec §需求4).
//
// The real-device request: "对话处于模型输出态则物种持续处于第三种形态，
// 对话模型输出态停止则返回第一种状态". The Host exposes the same fact the
// composer's Send↔Stop button reads — the session's `running` — through the
// slot props' `useSession`. The creature is a root-scoped overlay and cannot
// read a session projection itself, so the invisible session-scoped probe
// (TokenProbe) reports the streaming state into the shared store, with a
// hold: the form comes on the frame the stream starts and goes off only
// after the stream has been off for a moment, so a pause between chunks
// must not flash the form off and on.
//
// What this gate claims:
//   · `stepStreamHold` is exact against a fake clock: it enters at once,
//     stays on at least STREAM_MIN_STAY once entered, leaves only after the
//     stream has been off for STREAM_OFF_DELAY, and re-enters at once;
//   · the probe's clockwork (`streamHoldDriver`) — the wiring that carries the
//     hold into the store — brings the creature BACK: with no further signal
//     at all, a stream that has ended lets the hold go on its own timer, a
//     short one holds the minimum stay, a gap between chunks drops the stale
//     look, and a probe that goes away takes its state with it. 2.19.1 shipped
//     the opposite: the hold was looked at only when the session's `running`
//     flipped, the look that saw the stream end found the off-delay not run
//     out, and nobody looked again — the creature stayed in its final form
//     until the next stream. The pure hold was green all along; the wiring
//     was never driven. So it is driven twice: the clockwork with a fake
//     clock and fake timers, and then the shipped probe component itself —
//     the shipped effect under a React that honours deps and cleanups the way
//     the Host's does — where the store's streaming flag has to come back
//     down with no further render to bring it;
//   · the rank the creature wears (`shownRankOf`) is its own rank when idle
//     and the last form of its species while streaming — every rank of every
//     species;
//   · while the store says streaming, the shipped frame step holds the feed's
//     halo burning (it never lapses) and clears any feed preview: the halo
//     fades out over GLOW_FALL when the stream stops — and the usage's settle
//     bump, arriving just after, does not send the creature into a tier on
//     its way back to rest (STREAM_SETTLE_QUIET);
//   · the source keeps the wiring: the probe reads `useSession` (guarded, so
//     a Host without it degrades to idle), the store carries the streaming
//     state, and the frame step holds the halo;
//   · the same hold read twice reads the same numbers.
//
// Usage: node _tools/check_stream_form.mjs [path/to/client.js]
import vm from 'node:vm'
import { loadClient, makeRig, stepRig } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_stream_form — the final form rides the model stream\n')

// ── 1. the hold, against a fake clock ──────────────────────────────────────
{
  const step = api.stepStreamHold
  const s = []
  let hold = null
  // idle → stream at t=10
  hold = step(hold, false, 5)
  s.push(hold.running)
  hold = step(hold, true, 10)
  s.push(hold.running)
  // a 0.1 s gap between chunks at t=10.1: too short to drop the form
  hold = step(hold, false, 10.1)
  s.push(hold.running)
  hold = step(hold, true, 10.2)
  s.push(hold.running)
  // the stream stops at t=11: on for 1.0s — under STREAM_MIN_STAY, so hold
  hold = step(hold, false, 11)
  s.push(hold.running)
  hold = step(hold, false, 12.4)
  s.push(hold.running)
  // on for 2.4s and off for 1.4s: both past their bars — off
  hold = step(hold, false, 12.55)
  s.push(hold.running)
  hold = step(hold, false, 13)
  s.push(hold.running)
  // back on at t=20: at once
  hold = step(hold, true, 20)
  s.push(hold.running)
  const expected = [false, true, true, true, true, false, false, false, true]
  note(
    JSON.stringify(s) === JSON.stringify(expected),
    `the hold enters at once, rides out gaps, and leaves after ${api.STREAM_OFF_DELAY}s off (read ${JSON.stringify(s)})`,
  )
  const twice = [step(null, true, 1), step(step(null, true, 1), false, 1.05)]
  note(
    twice[0].running === true && twice[1].running === true,
    'the same hold read twice reads the same numbers',
  )
}

// ── 1b. the look says when to look again ──────────────────────────────────
{
  const tick = api.tickStreamHold
  const idle = tick(null, false, 5)
  note(idle.streaming === false && idle.wait === null, 'an idle creature has nothing to wait for')
  const on = tick(null, true, 10)
  note(on.streaming === true && on.wait === null, 'a streaming creature waits on the signal alone')
  // the stream stops at 20 s after ten seconds on: the off-delay decides
  const off = tick(on.hold, false, 20)
  note(
    off.streaming === true && Math.abs(off.wait - api.STREAM_OFF_DELAY) < 1e-9,
    `a long stream lets go ${api.STREAM_OFF_DELAY}s after it stops (told to wait ${off.wait.toFixed(2)}s)`,
  )
  // a one-second stream: the minimum stay decides
  const short = tick(tick(null, true, 10).hold, false, 11)
  note(
    short.streaming === true && Math.abs(short.wait - (api.STREAM_MIN_STAY - 1)) < 1e-9,
    `a short stream holds the minimum stay (told to wait ${short.wait.toFixed(2)}s, on for 1.00s)`,
  )
  // and once the wait is over: idle, with nothing more to wait for
  const done = tick(off.hold, false, 20 + off.wait + 0.016)
  note(done.streaming === false && done.wait === null, 'the look after the wait finds the hold let go')
}

// ── 1c. the probe's clockwork brings the creature back ────────────────────
// The driver is the wiring that ships, run with a fake clock and fake timers:
// the signal arrives only when the session's `running` flips, exactly as few
// times as the Host delivers it.
{
  let now = 100
  let serial = 0
  const pending = new Map()
  const timers = {
    set: (fn, ms) => {
      serial += 1
      pending.set(serial, { fn, at: now + ms / 1000 })
      return serial
    },
    clear: id => pending.delete(id),
  }
  const reports = []
  const driver = api.streamHoldDriver(() => now, timers, streaming => reports.push([now, streaming]))
  const last = () => reports[reports.length - 1]
  /** Run the clock forward to `to`, firing every timer that falls due on the way. */
  const advance = to => {
    for (;;) {
      const due = [...pending.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (!due || due[1].at > to) break
      now = due[1].at
      pending.delete(due[0])
      due[1].fn()
    }
    now = to
  }

  driver.signal(false)
  note(last()[1] === false && pending.size === 0, 'a mounted idle probe reports idle and arms nothing')
  driver.signal(true)
  note(last()[1] === true && pending.size === 0, 'the stream starts: the final form at once, nothing to wait for')
  // ten seconds of stream, then the signal drops — and never comes back
  now = 110
  const before = reports.length
  driver.signal(false)
  note(reports.length === before + 1 && last()[1] === true, 'the signal drops: the form is still on')
  note(pending.size === 1, 'and exactly one look is armed')
  advance(110.19)
  note(last()[1] === true && pending.size === 1, 'still on 0.19s after the stream stopped')
  advance(110.25)
  note(
    last()[1] === false && Math.abs(last()[0] - (110 + api.STREAM_OFF_DELAY)) < 0.03,
    `and idle ${api.STREAM_OFF_DELAY}s after the stream stopped, with no further signal (reported at ${last()[0].toFixed(3)}s)`,
  )
  note(pending.size === 0, 'nothing is left armed once the hold has let go')
  advance(300)
  note(last()[1] === false, 'and it stays idle')

  // a one-second stream holds the minimum stay — the second stream too: the
  // hold's `since` used to survive its own release, which made every stream
  // after the first exempt from the stay
  reports.length = 0
  now = 400
  driver.signal(true)
  now = 401
  driver.signal(false)
  advance(401.4)
  note(last()[1] === true, 'a one-second stream is still on 0.4s after it stopped (the minimum stay)')
  advance(401.56)
  note(
    last()[1] === false && Math.abs(last()[0] - (400 + api.STREAM_MIN_STAY)) < 0.03,
    `and lets go ${api.STREAM_MIN_STAY}s after it began (${(last()[0] - 400).toFixed(3)}s)`,
  )

  // a gap between chunks: the form stays, and the look armed for the gap is
  // dropped, not left to fire into a stream that is on again
  reports.length = 0
  now = 500
  driver.signal(true)
  now = 500.1
  driver.signal(false)
  note(pending.size === 1 && last()[1] === true, 'a 0.1s gap arms a look and keeps the form on')
  now = 500.15
  driver.signal(true)
  note(pending.size === 0, 'the next chunk drops the stale look')
  advance(500.5)
  note(last()[1] === true && reports.length === 3, 'and the form never flickered (three reports: on, on, on)')

  // the probe goes away mid-stream: the state it reported goes with it
  driver.signal(false)
  now = 501
  driver.release()
  note(last()[1] === false && pending.size === 0, 'a probe that unmounts mid-hold reports idle and arms nothing')

  // the same clockwork read twice reads the same numbers
  const replay = () => {
    let clock = 100
    let id = 0
    const queue = new Map()
    const out = []
    const again = api.streamHoldDriver(
      () => clock,
      { set: (fn, ms) => { id += 1; queue.set(id, { fn, at: clock + ms / 1000 }); return id }, clear: key => queue.delete(key) },
      streaming => out.push([clock, streaming]),
    )
    again.signal(false)
    again.signal(true)
    clock = 110
    again.signal(false)
    for (;;) {
      const due = [...queue.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      clock = due[1].at
      queue.delete(due[0])
      due[1].fn()
    }
    again.release()
    return JSON.stringify(out)
  }
  note(replay() === replay(), 'the same clockwork read twice reads the same numbers')
}

// ── 1d. the real probe, the way the Host mounts it ────────────────────────
// The clockwork above is the probe's; this is the probe itself — the shipped
// component with its shipped effect, under a React that honours deps and
// cleanups the way the Host's does, with a fake clock and fake timers. 2.19.1's
// bug lived exactly here, between the pure hold and the store, and no gate
// looked: the effect was keyed on the signal alone.
{
  let plugin = null
  let now = 0
  let serial = 0
  const armed = new Map()
  const hooks = []
  let cursor = 0
  let queued = []
  const React = {
    createElement: () => null,
    useRef: value => {
      const i = cursor++
      if (!hooks[i]) hooks[i] = { current: value }
      return hooks[i]
    },
    useState: initial => {
      const i = cursor++
      if (!hooks[i]) hooks[i] = { value: typeof initial === 'function' ? initial() : initial }
      return [hooks[i].value, () => {}]
    },
    useEffect: (fn, deps) => {
      const i = cursor++
      const prev = hooks[i]
      if (prev && prev.deps && deps.every((d, k) => d === prev.deps[k])) return
      queued.push(() => {
        if (prev && prev.cleanup) prev.cleanup()
        hooks[i] = { deps, cleanup: fn() }
      })
    },
  }
  const slots = new Map()
  // the timers are the page's own: in a browser window.setTimeout IS the
  // global the probe's arrow function will name
  const timers = {
    setTimeout: (fn, ms) => {
      serial += 1
      armed.set(serial, { fn, at: now + ms })
      return serial
    },
    clearTimeout: id => armed.delete(id),
  }
  const sandbox = {
    ...timers,
    window: {
      __ModuleLoader__: { load: spec => { plugin = spec.factory(name => (name === 'react' ? React : null)) } },
      localStorage: { getItem: () => null, setItem: () => {} },
      addEventListener() {},
      removeEventListener() {},
    },
    ...timers,
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    navigator: { language: 'zh-CN' },
    performance: { now: () => now },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    console,
    Math, Number, String, Map, Set, JSON, parseInt, Object, Array, Error, isNaN, parseFloat, Date,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: 'client.js' })
  plugin.apply({
    slots: {
      inject: (key, fn) => fn(),
      register: (options, component) => slots.set(options.id, component),
    },
    effect: fn => fn(),
    inject: (deps, callback) => callback({
      commandUi: { register: () => () => {} },
      shortcuts: { register: () => () => {} },
      effect: fn => fn(),
    }),
  })
  const store = plugin.__internals.store
  const probe = slots.get('tokenmonster.probe')
  note(typeof probe === 'function', 'the plugin registers the probe in the composer dock')
  // one render of the probe, as the Host renders it: the hooks run in order,
  // then the effects whose deps changed
  const render = running => {
    cursor = 0
    queued = []
    probe({
      useProjection: name => (name === 'tokenUsage' ? { uncachedInputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 } : undefined),
      useSession: selector => selector({ running }),
    })
    queued.splice(0).forEach(run => run())
  }
  const advance = to => {
    for (;;) {
      const due = [...armed.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (!due || due[1].at > to) break
      now = due[1].at
      armed.delete(due[0])
      due[1].fn()
    }
    now = to
  }
  const streaming = () => !!store.snapshot().streaming

  render(false)
  note(streaming() === false && armed.size === 0, 'a mounted idle probe leaves the store idle')
  now = 10000
  render(true)
  note(streaming() === true, 'the session starts streaming: the store says so on that render')
  now = 20000
  render(false)
  note(streaming() === true && armed.size === 1, 'the session stops streaming: still on, one look armed')
  advance(20050)
  note(streaming() === true, 'and still on 50ms later')
  advance(20250)
  note(streaming() === false && armed.size === 0, `and idle again ${api.STREAM_OFF_DELAY}s after, with no further render (store.streaming ${streaming()})`)
  advance(60000)
  note(streaming() === false, 'it stays idle: the creature is back in its own rank')

  // a one-second stream, the second of the session
  now = 100000
  render(true)
  now = 101000
  render(false)
  advance(101400)
  note(streaming() === true, 'a one-second stream is still on 0.4s after it stopped')
  advance(101600)
  note(streaming() === false, 'and idle once its own minimum stay has run out')

  // the probe goes away mid-stream (the user leaves the session): the state
  // it reported must not be left behind
  now = 200000
  render(true)
  note(streaming() === true, 'a third stream is on')
  hooks.splice(0).forEach(hook => { if (hook && hook.cleanup) hook.cleanup() })
  note(
    streaming() === false && armed.size === 0,
    `unmounting the probe mid-stream leaves the store idle and nothing armed (store.streaming ${streaming()}, ${armed.size} armed)`,
  )
  armed.clear()
}

// ── 2. the rank the creature wears ─────────────────────────────────────────
{
  let ok = true
  let detail = ''
  for (let rank = 0; rank < api.FORMS.length; rank += 1) {
    const shown = api.shownRankOf(rank, true)
    if (shown !== api.FORMS.length - 1) {
      ok = false
      detail = `rank ${rank} streaming shows ${shown}`
      break
    }
    if (api.shownRankOf(rank, false) !== rank) {
      ok = false
      detail = `rank ${rank} idle shows ${api.shownRankOf(rank, false)}`
      break
    }
  }
  note(ok, `every rank wears the last form while streaming and its own when idle${detail ? ' — ' + detail : ''}`)
}

// ── 3. the shipped frame step holds the halo and clears the preview ────────
{
  const rig = makeRig(api, 'jelly', { x: 0, y: 0, w: 783, h: 300, measured: true }, { seed: 0 })
  const DT = 1 / 60
  for (let i = 0; i < Math.round(2 / DT); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  rig.motion.streaming = true
  let lapsed = 0
  let frames = 0
  for (let i = 0; i < Math.round(8 / DT); i += 1) {
    rig.seconds += DT
    // a stale preview from a feed that just ended: the streaming frame step
    // must not let it ride
    rig.motion.preview = { form: api.FORMS[api.FORMS.length - 1], until: rig.seconds + 10 }
    stepRig(rig, DT, rig.seconds)
    frames += 1
    const glow = rig.motion.glow
    if (!glow || glow.until < rig.seconds) lapsed += 1
  }
  note(frames > 0 && lapsed === 0, `the halo never lapses while streaming (${frames} frames, ${lapsed} lapses)`)
  note(rig.motion.preview === null, 'the feed preview is cleared while streaming')

  // the stream stops: the halo fades out over GLOW_FALL
  rig.motion.streaming = false
  rig.seconds += DT
  stepRig(rig, DT, rig.seconds)
  const until = rig.motion.glow.until
  note(
    until - rig.seconds <= api.GLOW_FALL + 0.3,
    `the halo fades when the stream stops (${(until - rig.seconds).toFixed(2)}s left, GLOW_FALL ${api.GLOW_FALL}s)`,
  )
}

// ── 3b. the settle bump does not send the creature into a tier ────────────
// The usage settles just after the output stops, and it arrives as a feed. On
// 2.19.1's wiring the question never came up — the hold never let go — but
// with a hold that releases, that feed put the SECOND tier's colours on the
// creature for three seconds on its way back to rest.
{
  const rig = makeRig(api, 'jelly', { x: 0, y: 0, w: 783, h: 300, measured: true }, { seed: 0 })
  const DT = 1 / 60
  const run = (from, span, feedAt = 0) => {
    for (let i = 0; i < Math.round(span / DT); i += 1) {
      const at = from + i * DT
      rig.api.stepFrame(rig.motion, DT, at, feedAt, rig.head, rig.chain, rig.size, rig.species.bearing, true)
    }
    rig.seconds = from + Math.round(span / DT) * DT - DT
  }
  run(0, 2)
  rig.motion.nextForm = { ...api.FORMS[1], body: 'jelly' }

  // a stream of one second, then the signal drops
  rig.motion.streaming = true
  run(2, 1)
  const quietUntil = rig.motion.streamQuiet
  note(
    quietUntil > rig.seconds && quietUntil - rig.seconds <= api.STREAM_SETTLE_QUIET + DT,
    `the stream opens a ${api.STREAM_SETTLE_QUIET}s window behind it (${(quietUntil - rig.seconds).toFixed(2)}s left on its last frame)`,
  )
  rig.motion.streaming = false
  run(3, 0.3)

  // the settle bump lands while the window is open
  const settleAt = (rig.seconds + DT) * 1000
  run(rig.seconds + DT, 0.5, settleAt)
  note(rig.motion.preview === null, 'the settle bump opens no preview of the next tier')
  note(
    !rig.motion.glow || rig.motion.glow.until < rig.seconds + api.GLOW_MS / 1000 - 0.4,
    'and lights no three-second halo',
  )
  note(
    Math.abs(rig.motion.lastFeedSeen * 1000 - settleAt) < 1,
    `but the meal is on the clock (last fed at ${rig.motion.lastFeedSeen.toFixed(3)}s)`,
  )
  note(!!rig.motion.mood && rig.motion.mood.kind === 'feed', 'and the swim to the waiting spot is on')

  // the same bump once the window has closed is an ordinary feed again
  const later = rig.seconds + api.STREAM_SETTLE_QUIET + DT
  run(rig.seconds + DT, later - rig.seconds - DT)
  const feedAt = (later + DT) * 1000
  run(later + DT, 0.1, feedAt)
  note(
    !!rig.motion.preview && rig.motion.preview.form.id === api.FORMS[1].id,
    'once the window has closed, a feed previews the next tier again',
  )
  note(
    !!rig.motion.glow && Math.abs(rig.motion.glow.until - (later + DT + api.GLOW_MS / 1000)) < DT,
    'with its three-second halo',
  )

  // a creature that never streamed is never quiet
  const fresh = makeRig(api, 'fish', { x: 0, y: 0, w: 783, h: 300, measured: true }, { seed: 0 })
  fresh.motion.lastFeedSeen = 0
  fresh.motion.nextForm = { ...api.FORMS[1], body: 'fish' }
  stepRig(fresh, DT, 5, 0)
  fresh.api.stepFrame(fresh.motion, DT, 5 + DT, 6000, fresh.head, fresh.chain, fresh.size, fresh.species.bearing, true)
  note(
    !!fresh.motion.preview && !!fresh.motion.glow,
    'a creature that never streamed previews the next tier on its first feed',
  )
}

// ── 4. the source keeps the wiring ─────────────────────────────────────────
{
  note(source.includes('streaming: false'), 'the store carries the streaming state')
  note(
    source.includes("typeof props.useSession === 'function'") && source.includes('streamHoldDriver('),
    'the probe reads useSession, guarded, through the hold',
  )
  note(
    source.includes('        driveRef.current.signal(running)\n      }, [running])') &&
      source.includes('useEffect(() => () => driveRef.current.release(), [])'),
    'the probe signals the driver on every flip of the signal, and releases on unmount',
  )
  note(
    source.includes('if (tick.wait != null) timer = timers.set(step, tick.wait * 1000 + 16)'),
    'the driver arms a look whenever the hold can still change its mind',
  )
  note(source.includes('motion.streaming = !!liveRef.current.streaming'), 'the frame step receives the streaming state')
  note(source.includes('shownRankOf('), 'the stage wears shownRankOf')
  note(source.includes('function stepStreamHold'), 'the hold is a pure function')
  note(source.includes('const settling = seconds < (motion.streamQuiet || 0)'), 'the feed reads the quiet window')
  note(source.includes('motion.streamQuiet = seconds + STREAM_SETTLE_QUIET'), 'the streaming frame step keeps the window a fall ahead of now')
}

console.log('')
if (failures.length) {
  console.log(`check_stream_form FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_stream_form PASSED')
