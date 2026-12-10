// Simulates the planned steering model and dumps a path for inspection.
//
// ⚠️ DESIGN-TIME MODEL — superseded. This script models the spring-waypoint
// steering that tokenmonster-area-plan.md proposed (damped spring toward a
// waypoint, 28/120/420 px/s by state). The shipped client never used it:
// the plugin runs the smooth heading field + first-order lag + exploration
// commits in client.js (stepMotion). The script is kept because the plan
// documents still quote its numbers; for the behaviour of the real thing use
// _tools/verify_coverage.mjs and _tools/analyze_motion.mjs.
const AREA = { x: 0, y: 0, w: 620, h: 420 }
const MARGIN = 16
const bounds = {
  x0: AREA.x + MARGIN, x1: AREA.x + AREA.w - MARGIN,
  y0: AREA.y + MARGIN, y1: AREA.y + AREA.h - MARGIN,
}

const DT = 1 / 60
const seconds = Number(process.argv[2] || 60)
let seed = 20261203
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

const state = {
  p: { x: bounds.x0 + 120, y: bounds.y0 + 150 },
  v: { x: 40, y: -20 },
  target: { x: bounds.x0 + 300, y: bounds.y0 + 200 },
  mode: 'drift',
  holdUntil: 0,
  nextWander: 6,
  nextFeed: 14,
  feedUntil: 0,
}

const samples = []
const trails = []
let outside = 0
let bounces = 0
let maxOutside = 0
const grid = new Map()
const CELL = 40

const WAYPOINTS = [
  [0.12, 0.15], [0.5, 0.12], [0.88, 0.18],
  [0.14, 0.5], [0.86, 0.48],
  [0.16, 0.86], [0.5, 0.88], [0.84, 0.84],
]
const visitAt = WAYPOINTS.map(() => -1)
const clampTargetForReal = () => {
  state.target.x = Math.min(bounds.x1, Math.max(bounds.x0, state.target.x))
  state.target.y = Math.min(bounds.y1, Math.max(bounds.y0, state.target.y))
}
const clampTarget = () => {
  state.target.x = Math.min(bounds.x1, Math.max(bounds.x0, state.target.x))
  state.target.y = Math.min(bounds.y1, Math.max(bounds.y0, state.target.y))
}

function step(t) {
  if (t >= state.nextFeed && state.mode !== 'feed') {
    state.mode = 'feed'
    state.target.x = bounds.x0 + (bounds.x1 - bounds.x0) / 2
    state.target.y = bounds.y1 - 2
    state.nextFeed = t + 9 + rand() * 7
  } else if (state.mode === 'feed') {
    const near = Math.hypot(state.target.x - state.p.x, state.target.y - state.p.y) < 14
    if (near) {
      state.mode = 'drift'
      state.feedUntil = t + 0.9
      state.nextWander = t + 2
    }
  } else if (t >= state.nextWander && state.mode !== 'feed') {
    state.mode = 'wander'
    // patrol waypoints: visit the least recently used anchor, plus jitter
    let pick = 0
    let oldest = Infinity
    for (let k = 0; k < WAYPOINTS.length; k += 1) {
      if (visitAt[k] < oldest) { oldest = visitAt[k]; pick = k }
    }
    visitAt[pick] = t
    const base = WAYPOINTS[pick]
    state.target.x = bounds.x0 + base[0] * (bounds.x1 - bounds.x0) + (rand() - 0.5) * 90
    state.target.y = bounds.y0 + base[1] * (bounds.y1 - bounds.y0) + (rand() - 0.5) * 90
    clampTargetForReal()
    state.nextWander = t + 6 + rand() * 7
  } else if (state.mode === 'wander') {
    const near = Math.hypot(state.target.x - state.p.x, state.target.y - state.p.y) < 12
    if (near) {
      state.mode = 'drift'
      state.holdUntil = t + 0.8 + rand() * 1.6
    }
  }

  const cruising = state.mode === 'feed' ? 420 : state.mode === 'wander' ? 120 : 28
  const omega2 = state.mode === 'feed' ? 9 : 3.2
  const damp = state.mode === 'feed' ? 2.4 : 2.0

  let ax = (state.target.x - state.p.x) * omega2 - state.v.x * damp
  let ay = (state.target.y - state.p.y) * omega2 - state.v.y * damp

  if (state.mode === 'drift') {
    ax += (rand() - 0.5) * 90
    ay += (rand() - 0.5) * 90
  }

  state.v.x += ax * DT
  state.v.y += ay * DT

  const speed = Math.hypot(state.v.x, state.v.y)
  if (speed > cruising) {
    state.v.x = (state.v.x / speed) * cruising
    state.v.y = (state.v.y / speed) * cruising
  }

  state.p.x += state.v.x * DT
  state.p.y += state.v.y * DT

  if (state.p.x < bounds.x0) { state.p.x = bounds.x0; state.v.x = Math.abs(state.v.x) * 0.6; bounces += 1 }
  if (state.p.x > bounds.x1) { state.p.x = bounds.x1; state.v.x = -Math.abs(state.v.x) * 0.6; bounces += 1 }
  if (state.p.y < bounds.y0) { state.p.y = bounds.y0; state.v.y = Math.abs(state.v.y) * 0.6; bounces += 1 }
  if (state.p.y > bounds.y1) { state.p.y = bounds.y1; state.v.y = -Math.abs(state.v.y) * 0.6; bounces += 1 }

  const dx = Math.max(bounds.x0 - state.p.x, state.p.x - bounds.x1, 0)
  const dy = Math.max(bounds.y0 - state.p.y, state.p.y - bounds.y1, 0)
  maxOutside = Math.max(maxOutside, Math.hypot(dx, dy))
  if (dx || dy) outside += 1

  const cell = `${Math.floor((state.p.x - AREA.x) / CELL)},${Math.floor((state.p.y - AREA.y) / CELL)}`
  grid.set(cell, (grid.get(cell) || 0) + 1)
}

const frames = Math.round(seconds / DT)
for (let i = 0; i < frames; i += 1) {
  const t = i * DT
  step(t)
  if (i % 6 === 0) samples.push({ x: state.p.x, y: state.p.y, mode: state.mode })
}

const cellsX = Math.ceil(AREA.w / CELL)
const cellsY = Math.ceil(AREA.h / CELL)
const covered = grid.size / (cellsX * cellsY)

// scaled path for an SVG viewBox
const SX = 460 / AREA.w
const SY = 300 / AREA.h
const OX = 60
const OY = 70
const toSvg = p => `${(OX + p.x * SX).toFixed(1)},${(OY + p.y * SY).toFixed(1)}`
const path = samples.map(toSvg).join(' ')

const feeds = samples.filter((s, i) => s.mode === 'feed' && (i === 0 || samples[i - 1].mode !== 'feed'))
console.log(JSON.stringify({
  points: samples.length,
  pathLength: path.length,
  covered: Number((covered * 100).toFixed(1)),
  bounces,
  outsideFrames: outside,
  maxOutside: Number(maxOutside.toFixed(2)),
  feedSegments: feeds.length,
  speeds: {
    avg: Number((samples.length / seconds).toFixed(1)),
  },
  svg: { ox: OX, oy: OY, w: AREA.w * SX, h: AREA.h * SY, path },
}, null, 0))
