// A left click in the message area drops a morsel the creature sprints to
// and eats (spec §需求3).
//
// The click is validated before it becomes food — single (not the second
// click of a double), not a drag (selecting text is not feeding), released
// with no text selected, inside the message area, not on an interactive
// element — and a click that lands ON the creature stays a pet (the pet's
// own feeding is untouched). The morsel outranks the follow; it spoils after
// FOOD_TTL; the meal is eaten when the morsel touches the painted body or
// the head has rested on the closest reachable point; it pays the same
// feedback a store meal pays, raises `motion.ate` (the stage counts the
// bond — the store is the DOM's to write), and the creature rests where it
// ate for FOOD_PAUSE before swimming on.
//
// 2.19.1 — the real-device round: "投食后未观察到物种捕食". On 2.19.0 this
// gate was green while no drop a hand actually makes was ever eaten: every
// scenario cleared the pointer first. Measured on the shipped 2.19.0:
//   · the pointer live at the morsel (a hand resting or trembling on the
//     mouse) — 0 of 40 drops eaten. The morsel yielded to the follow, and
//     the creature tracked the cursor to its standoff, 33–94 px short of
//     the 12 px it needed;
//   · the approach ran at the roam's pace (≈20 px/s): a drop 400 px away
//     spoilt for nine species in ten;
//   · the outer 66–71 px of the transcript (the movement box's inset) could
//     never be eaten: 239 of 500 dropped spots.
//
// What this gate claims:
//   · `shouldFeedClick` holds every branch of the click validation;
//   · a dropped morsel claims a feed mood aimed at itself and is eaten;
//   · the real gestures — the mouse arrives, clicks, and then rests there,
//     trembles, or leaves at once: every species, 80 / 150 / 240 / 400 px,
//     eaten within the bars, and never through a follow;
//   · every spot of a real-sized transcript can be eaten, the 12 px frame
//     included;
//   · an uneaten morsel spoils after FOOD_TTL; the rest, the startle, the
//     pet, the store feed and the stage's bond count are as before;
//   · a new area, or a switched-off response, takes the morsel away;
//   · the same run read twice reads the same numbers.
//
// Usage: node _tools/check_click_feed.mjs [path/to/client.js]
import { loadClient, makeRig, stepRig, setPointer, clearPointer } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const DT = 1 / 60
const { api, source } = loadClient(CLIENT)
const round = seconds => Math.round(seconds / DT)

const failures = []
const note = (ok, label) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

console.log('check_click_feed — a left click drops a morsel the creature sprints to\n')

const SMALL = { x: 0, y: 0, w: 783, h: 300, measured: true }
/** The 1286×673 window's transcript, estimated. */
const REAL = { x: 0, y: 0, w: 1000, h: 470, measured: true }

/** A creature with two seconds of roam behind it and no pointer. */
function roamed(speciesId, area = SMALL) {
  const rig = makeRig(api, speciesId, area, { seed: 0 })
  for (let i = 0; i < round(2); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
  }
  clearPointer(rig)
  return rig
}

// ── 1. the click validation ────────────────────────────────────────────────
{
  const ok = info => api.shouldFeedClick(info)
  const good = { detail: 1, moved: 2, interactive: false, inside: true, selected: false }
  note(
    ok(good) === true &&
      ok({ ...good, inside: false }) === false &&
      ok({ ...good, interactive: true }) === false &&
      ok({ ...good, detail: 2 }) === false &&
      ok({ ...good, moved: 9 }) === false &&
      ok({ ...good, moved: 6 }) === true &&
      ok({ ...good, selected: true }) === false &&
      ok(null) === false,
    'the click validation: single, undragged, inside, not interactive, no text selected',
  )
}

// ── 2. the morsel claims a mood and the head closes in ─────────────────────
{
  const rig = roamed('jelly')
  const start = { x: rig.motion.pos.x, y: rig.motion.pos.y }
  const food = { x: Math.min(SMALL.w - 60, start.x + 220), y: start.y }
  api.feedClick(rig.motion, food.x, food.y)
  let claimed = false
  for (let i = 0; i < round(5); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
    const mood = rig.motion.mood
    if (mood && mood.kind === 'feed' && mood.tx === food.x && mood.ty === food.y) claimed = true
  }
  const closed = Math.hypot(food.x - rig.motion.pos.x, food.y - rig.motion.pos.y)
  note(claimed, 'the morsel claims a feed mood aimed at itself')
  note(
    Math.hypot(food.x - start.x, food.y - start.y) - closed >= 60,
    `the head closes ground at no less than the roam's own pace (220px → ${closed.toFixed(0)}px in 5s)`,
  )
  note(rig.motion.ate === 1, 'and eats it (220px, pointer away)')
}

// ── 3. arriving eats it ────────────────────────────────────────────────────
{
  const rig = roamed('jelly')
  const food = { x: rig.motion.pos.x + 8, y: rig.motion.pos.y + 3 }
  api.feedClick(rig.motion, food.x, food.y)
  rig.seconds += DT
  stepRig(rig, DT, rig.seconds)
  const m = rig.motion
  note(m.food == null, 'the morsel is eaten on arrival')
  note(m.ate === 1, 'the meal raises motion.ate for the stage to count')
  note(
    !!m.glow && m.glow.until > rig.seconds && !!m.ring && !!m.gain,
    'the meal pays the halo, the ring and the gain',
  )
  note(m.pauseUntil != null && m.pauseUntil - rig.seconds > api.FOOD_PAUSE - 0.1, 'the creature rests where it ate')
  // the rest: the head stays put for FOOD_PAUSE
  const at = { x: m.pos.x, y: m.pos.y }
  let drift = 0
  while (rig.seconds < m.pauseUntil) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
    drift = Math.max(drift, Math.hypot(rig.motion.pos.x - at.x, rig.motion.pos.y - at.y))
  }
  note(drift < 20, `the creature stays put during the rest (worst drift ${drift.toFixed(1)}px)`)
  // and swims on afterwards: the rest's mood expires and no pause is claimed
  rig.seconds += 1
  stepRig(rig, DT, rig.seconds)
  const mood = rig.motion.mood
  note(
    !(mood && rig.seconds < mood.until && mood.kind === 'pause'),
    'the rest ends and no pause is claimed any more',
  )
}

// ── 4. an uneaten morsel spoils ────────────────────────────────────────────
//    A creature cannot always come: here it is resting, and its rest outlasts
//    the morsel. (The 2.19.0 scenario put the morsel at the far corner of the
//    transcript and relied on the head being too slow to reach it — with the
//    sprint it is reached, so the spoil needs a creature that really cannot.)
{
  const rig = roamed('jelly')
  api.feedClick(rig.motion, rig.motion.pos.x + 100, rig.motion.pos.y)
  rig.motion.pauseUntil = rig.seconds + api.FOOD_TTL + 5
  const droppedAt = rig.seconds + DT
  let ate = 0
  let spoiltAt = null
  for (let i = 0; i < round(api.FOOD_TTL + 1); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
    ate = rig.motion.ate || 0
    if (rig.motion.food == null) {
      spoiltAt = rig.seconds
      break
    }
  }
  const life = spoiltAt == null ? Infinity : spoiltAt - droppedAt
  note(ate === 0 && life > api.FOOD_TTL && life <= api.FOOD_TTL + 3 * DT, `an uneaten morsel spoils after ${api.FOOD_TTL}s (gone at ${life.toFixed(2)}s)`)
}

// ── 5. a startle outranks the morsel ───────────────────────────────────────
{
  const rig = roamed('jelly')
  api.feedClick(rig.motion, rig.motion.pos.x + 100, rig.motion.pos.y)
  rig.motion.mood = { kind: 'startle', until: rig.seconds + 1, tx: rig.motion.pos.x, ty: rig.motion.pos.y, speed: 2.2, noWall: true }
  rig.seconds += DT
  stepRig(rig, DT, rig.seconds)
  note(rig.motion.mood && rig.motion.mood.kind === 'startle', 'a live startle is not displaced by the morsel')
  let took = false
  for (let i = 0; i < round(2); i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
    if (rig.motion.mood && rig.motion.mood.kind === 'feed' && rig.motion.food) took = true
  }
  note(took, 'the morsel takes over when the startle ends')
}

// ── 6. the real gestures ───────────────────────────────────────────────────
//    The mouse arrives at the spot (twelve move events while the hand
//    settles), clicks, and then:
//      rest     is not touched again — the pointer goes stale by itself
//      tremble  stays on the mouse: the pointer jitters ±2 px, live
//      leave    leaves the window at once
const GESTURES = ['rest', 'tremble', 'leave']
const DROPS = [80, 150, 240, 400]
const BARS = { 80: 3, 150: 3.5, 240: 4.5, 400: 5.5 }

function gesture(speciesId, dist, hold) {
  const rig = roamed(speciesId)
  const fx = Math.min(SMALL.w - 40, rig.motion.pos.x + dist)
  const fy = rig.motion.pos.y
  for (let i = 0; i < 12; i += 1) {
    rig.seconds += DT
    setPointer(rig, fx, fy, { live: true })
    stepRig(rig, DT, rig.seconds)
  }
  const clickedAt = rig.seconds
  api.feedClick(rig.motion, fx, fy)
  let followFrames = 0
  for (let i = 0; i < round(api.FOOD_TTL + 1); i += 1) {
    rig.seconds += DT
    if (hold === 'tremble') setPointer(rig, fx + 2 * Math.sin(i * 0.9), fy + 2 * Math.cos(i * 1.3), { live: true })
    if (hold === 'leave') clearPointer(rig)
    stepRig(rig, DT, rig.seconds)
    const mood = rig.motion.mood
    if (mood && rig.seconds < mood.until && mood.kind === 'follow') followFrames += 1
    if (rig.motion.food == null) break
  }
  return { eaten: rig.motion.ate === 1, t: rig.seconds - clickedAt, followFrames }
}

{
  const fmt = seconds => `${seconds.toFixed(1)}s`
  for (const species of api.SPECIES) {
    const cells = []
    let good = true
    let bad = []
    for (const hold of GESTURES) {
      cells.push(
        DROPS.map(dist => {
          const run = gesture(species.id, dist, hold)
          // while the pointer sits on the morsel the creature runs the feed:
          // a single follow frame is the 2.19.0 defect back (the 80 px drop
          // lies inside the follow band)
          const followFree = hold === 'leave' || run.followFrames === 0
          if (!(run.eaten && run.t <= BARS[dist] && followFree)) {
            good = false
            bad.push(`${hold} ${dist}px ${run.eaten ? fmt(run.t) : 'not eaten'}${run.followFrames ? ` (${run.followFrames} follow frames)` : ''}`)
          }
          return run.eaten ? fmt(run.t) : '—'
        }).join('/'),
      )
    }
    note(good, `${species.id}: rest ${cells[0]} · tremble ${cells[1]} · leave ${cells[2]} (80/150/240/400px, bars ${DROPS.map(d => BARS[d]).join('/')})${bad.length ? ` — ${bad.join(', ')}` : ''}`)
  }
}

// ── 7. every spot of a real-sized transcript can be eaten ──────────────────
//    A 5×3 grid over the water plus the 12 px frame the movement box keeps
//    the head out of: mid-edges and corners. The creature starts 110 px left
//    of the spot (a roamed position, 12 px inside its box), so REACH is what
//    is measured and not the distance; the pointer leaves at once.
{
  const spots = []
  for (let gy = 0; gy < 3; gy += 1) {
    for (let gx = 0; gx < 5; gx += 1) spots.push({ x: 60 + (gx * (REAL.w - 120)) / 4, y: 70 + (gy * (REAL.h - 140)) / 2 })
  }
  for (const [x, y] of [
    [REAL.w / 2, 12],
    [REAL.w / 2, REAL.h - 12],
    [12, REAL.h / 2],
    [REAL.w - 12, REAL.h / 2],
    [12, 12],
    [REAL.w - 12, 12],
    [12, REAL.h - 12],
    [REAL.w - 12, REAL.h - 12],
  ]) {
    spots.push({ x, y })
  }
  for (const species of api.SPECIES) {
    let worst = 0
    const missed = []
    for (const spot of spots) {
      const rig = roamed(species.id, REAL)
      const box = rig.motion.box
      rig.motion.pos.x = Math.min(box.x1 - 12, Math.max(box.x0 + 12, spot.x - 110))
      rig.motion.pos.y = Math.min(box.y1 - 12, Math.max(box.y0 + 12, spot.y))
      for (let i = 0; i < round(1); i += 1) {
        rig.seconds += DT
        stepRig(rig, DT, rig.seconds)
      }
      setPointer(rig, spot.x, spot.y, { live: true })
      stepRig(rig, DT, rig.seconds + DT)
      rig.seconds += DT
      api.feedClick(rig.motion, spot.x, spot.y)
      clearPointer(rig)
      const droppedAt = rig.seconds
      let eaten = false
      for (let i = 0; i < round(api.FOOD_TTL + 1); i += 1) {
        rig.seconds += DT
        stepRig(rig, DT, rig.seconds)
        if (rig.motion.ate) {
          eaten = true
          break
        }
        if (rig.motion.food == null) break
      }
      if (eaten) worst = Math.max(worst, rig.seconds - droppedAt)
      else missed.push(`(${spot.x.toFixed(0)},${spot.y.toFixed(0)})`)
    }
    note(missed.length === 0, `${species.id}: all ${spots.length} spots of a 1000×470 transcript are eaten, the 12px frame included (slowest ${worst.toFixed(1)}s)${missed.length ? ` — missed ${missed.join(' ')}` : ''}`)
  }

  // The curtain's feed runs right up to the movement box — its target is
  // the closest reachable point — so the box's own clamp is what is at
  // risk, and the box's slowdown is what made it crawl: at the roam's full
  // wall slowdown a morsel 110 px along the bottom wall took 9.4 s. From
  // real roam starts, along the whole 12 px frame: every morsel is eaten in
  // time, and the head is never clamped while it goes for one.
  {
    const frame = []
    for (let x = 12; x <= REAL.w - 12; x += 120) frame.push({ x, y: 12 }, { x, y: REAL.h - 12 })
    for (const seed of [0, 1]) {
      let clamped = 0
      let worst = 0
      let missed = 0
      for (const spot of frame) {
        const rig = makeRig(api, 'jelly', REAL, { seed })
        for (let i = 0; i < round(4); i += 1) {
          rig.seconds += DT
          clearPointer(rig)
          stepRig(rig, DT, rig.seconds)
        }
        setPointer(rig, spot.x, spot.y, { live: true })
        for (let i = 0; i < 12; i += 1) {
          rig.seconds += DT
          stepRig(rig, DT, rig.seconds)
        }
        const clickedAt = rig.seconds
        api.feedClick(rig.motion, spot.x, spot.y)
        clearPointer(rig)
        for (let i = 0; i < round(api.FOOD_TTL + 1); i += 1) {
          const bx = rig.motion.pos.x
          const by = rig.motion.pos.y
          rig.seconds += DT
          stepRig(rig, DT, rig.seconds)
          // the body moves by headVel·dt and nothing else
          if (Math.hypot(rig.motion.pos.x - bx - rig.motion.headVel.x * DT, rig.motion.pos.y - by - rig.motion.headVel.y * DT) > 1e-9) clamped += 1
          if (rig.motion.ate) {
            worst = Math.max(worst, rig.seconds - clickedAt)
            break
          }
          if (rig.motion.food == null) {
            missed += 1
            break
          }
        }
      }
      note(missed === 0 && worst <= 6 && clamped === 0, `jelly: roam seed ${seed} — ${frame.length} morsels along the 12px frame are all eaten (slowest ${worst.toFixed(1)}s, bar 6s) and the head is never clamped (${clamped} frames)`)
    }
  }
}

// ── 8. a new area, or a switched-off response, takes the morsel away ───────
{
  const rig = roamed('jelly')
  const step = (seconds, interact) => rig.api.stepFrame(rig.motion, DT, seconds, 0, rig.head, rig.chain, rig.size, rig.species.bearing, interact)
  api.feedClick(rig.motion, rig.motion.pos.x + 100, rig.motion.pos.y)
  rig.seconds += DT
  step(rig.seconds, true)
  note(rig.motion.food != null, 'the morsel is on the floor while the response is on')
  rig.seconds += DT
  step(rig.seconds, false)
  note(rig.motion.food == null, 'switching the response off takes it away')
  api.feedClick(rig.motion, rig.motion.pos.x + 100, rig.motion.pos.y)
  api.resetMotion(rig.motion, { ...REAL }, 'jelly')
  note(rig.motion.food == null, 'and so does a new area')
}

// ── 9. the store's own feed is not a chase ─────────────────────────────────
//    The sprint belongs to the morsel. A feed from the menu (or a token
//    bump) keeps the roam's lag and speed cap, as it always had.
{
  const rig = roamed('jelly')
  rig.seconds += DT
  rig.api.stepFrame(rig.motion, DT, rig.seconds, rig.seconds * 1000, rig.head, rig.chain, rig.size, rig.species.bearing, true)
  const mood = rig.motion.mood
  note(mood && mood.kind === 'feed' && mood.morsel !== true && rig.motion.chasing === false, "a store feed keeps the roam's dynamics (it is not a chase)")
}

// ── 10. the source keeps the wiring ────────────────────────────────────────
{
  note(
    source.includes('if (petted) return') && source.includes('onClickFeed'),
    'a click on the creature stays a pet — no food drop on it',
  )
  note(
    source.includes('motion.food ? { x: motion.food.x, y: motion.food.y } : waitingSpot(motion)'),
    'a store feed aims at the dropped morsel when there is one',
  )
  note(source.includes('motion.ate = (motion.ate || 0) + 1') && source.includes("store.set({ bond: (store.snapshot().bond || 0) + 1 })"), 'the stage counts the meal into the bond')
  note(source.includes("kind: 'pause'"), 'the rest after a meal is a mood of its own')
  note(source.includes('tokenmonster-food'), 'the morsel is drawn as a marker in the layer')
  note(
    source.includes("const busy = motion.mood && seconds < motion.mood.until && motion.mood.kind === 'startle'") &&
      source.includes("current !== 'feed' &&"),
    'only a startle owns the body ahead of the morsel — not the follow, not the typing wait',
  )
  note(
    source.includes('paintedGap(motion.extent, fdx, fdy) <= FOOD_EAT_DIST || motion.foodStill >= FEED_SETTLE_TIME') &&
      source.includes('const feedSpeed =') &&
      source.includes('noWall: true, morsel: true'),
    'the meal is eaten on touch or rested on the reachable point, at the sprint, outranking the walls',
  )
  note(
    source.includes('!window.getSelection().isCollapsed') && source.includes('if (info.selected) return false'),
    'a click that ends a selection is not food',
  )
}

// ── 11. determinism ────────────────────────────────────────────────────────
{
  const run = () => {
    const rig = roamed('jelly')
    api.feedClick(rig.motion, rig.motion.pos.x + 200, rig.motion.pos.y)
    for (let i = 0; i < round(3); i += 1) {
      rig.seconds += DT
      stepRig(rig, DT, rig.seconds)
    }
    return { x: rig.motion.pos.x.toFixed(3), y: rig.motion.pos.y.toFixed(3), ate: rig.motion.ate || 0 }
  }
  const a = run()
  const b = run()
  note(a.x === b.x && a.y === b.y && a.ate === b.ate, 'the same drop read twice reads the same numbers')
}

console.log('')
if (failures.length) {
  console.log(`check_click_feed FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_click_feed PASSED')
