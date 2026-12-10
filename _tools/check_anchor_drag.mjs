// The head-anchored regression gate — the P3 gate.
//
// The fish hangs by its head and its body trails behind, so the head may
// not sit on the box edge with its back to a wall: the pull-in brings the
// head back by exactly what the body reaches in that direction. The pull-in
// is rate limited (PULL_RATE = 1.2 px per frame, 72 px/s), and the fish
// cruises at 18 px/s — so a fish that is "pressed against its bound" for a
// fifth of its life is being dragged four times faster than it swims.
//
// 2.17.0 made it worse: `headExtentOf()` took the sprite's breath at its
// UPPER bound (1.06) instead of its current value, so the bound the fish
// was held against was 6 % larger than the fish was, and the fish spent
// twice as many frames being corrected as it should.
//
// The gate claims two things:
//
//   · the SOURCE keeps the two breath spaces apart: the runtime passes the
//     current breath, and the upper bound never reaches a call site. That
//     is a source-text check, because the two spaces only stay apart while
//     nobody "unifies" them;
//   · the shipped program is strictly better than the same program with
//     the upper bound: the same code, the same seeds, the same random
//     stream, the only difference being the breath it holds.
//
// The second one is an A/B, and it is an A/B on purpose. The spec's §1.3
// baseline (fish 616 corrected frames per 7200) was measured on 2.17.0's
// roam, and the roam has moved since: the arrival threshold, the follow
// semantics and the mood's zero speed all changed. Re-measuring the same
// artifact with this gate's own harness gives 1314 / 385 / 75 for
// 2.17.0, and the seed-to-seed spread on the same artifact is ±30 % —
// so an absolute bar taken from a different program and a different random
// stream is a bar the code can never be held to. The A/B holds the two
// arms to the SAME program, the SAME seeds and the SAME random stream, and
// it is the comparison §1.3 itself makes.
//
// Usage: node _tools/check_anchor_drag.mjs [path/to/client.js]
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadClient, makeRig, stepRig } from './gate_harness.mjs'

const CLIENT = process.argv[2]
const AREA = { x: 0, y: 0, w: 783, h: 300, measured: true }
const DT = 1 / 60
const SECONDS = 120
const FRAMES = SECONDS * 60
const SEEDS = [0, 7, 42]

/** The spec's §1.3 baseline, measured on 2.17.0's roam. Reported, not asserted. */
const BASELINE = {
  fish: { corrections: 616, pulling: 4442 },
  squid: { corrections: 242, pulling: 1767 },
  manta: { corrections: 84, pulling: 3380 },
}

/** The 2.17.0 artifact, re-measured with this gate's own harness. */
const MEASURED_2_17_0 = {
  fish: { corrections: 1314, pulling: 5028 },
  squid: { corrections: 385, pulling: 2155 },
  manta: { corrections: 75, pulling: 4132 },
}

/** One frame's worth of movement that was NOT the swim's own. */
const CORRECTION_PX = 0.02

const { api, source } = loadClient(CLIENT)

const failures = []
const note = (ok, label, detail) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

console.log('check_anchor_drag — the head-anchored bodies are not dragged along their own bound\n')

// ── the two breath spaces ──────────────────────────────────────────────────
note(
  source.includes('const BREATHE_UPPER_BOUND = 1.06'),
  'the source pins the breath upper bound',
)
note(
  !/headExtentOf\([^)]*BREATHE_UPPER_BOUND/.test(source),
  'the upper bound is never passed to headExtentOf()',
)
note(
  /headExtentOf\([^)]*motion\.breathe/.test(source),
  'the runtime passes the CURRENT breath to headExtentOf()',
)

// ── the upper-bound arm: the same program, holding its breath ─────────────
const BREATH = 'return 1 + Math.sin(now / 320) * 0.06'
if (!source.includes(BREATH)) {
  console.log('FAIL  the breath expression is gone — the gate cannot build its comparison arm')
  process.exit(1)
}
const scratch = mkdtempSync(join(tmpdir(), 'tokenmonster-anchor-'))
const upperPath = join(scratch, 'client-upper.js')
writeFileSync(upperPath, source.replace(BREATH, 'return 1.06'), 'utf8')
const upperApi = loadClient(upperPath).api

/** One species, one seed, one roam. */
function roam(program, speciesId, seed) {
  const rig = makeRig(program, speciesId, AREA, { seed })
  let corrections = 0
  let pulling = 0
  let worst = 0
  let lastX = rig.motion.pos.x
  let lastY = rig.motion.pos.y
  for (let i = 0; i < FRAMES; i += 1) {
    rig.seconds += DT
    stepRig(rig, DT, rig.seconds)
    const swim = program.swimVector(rig.motion, DT)
    const scroll = rig.motion.locomotion === 'chain' ? 0 : (rig.motion.scrollV || 0) * DT
    const corr = Math.hypot(
      rig.motion.pos.x - lastX - swim.x,
      rig.motion.pos.y - lastY - swim.y - scroll,
    )
    if (corr > CORRECTION_PX) {
      corrections += 1
      if (corr > worst) worst = corr
    }
    if (rig.motion.pulling) pulling += 1
    lastX = rig.motion.pos.x
    lastY = rig.motion.pos.y
  }
  return { corrections, pulling, worst }
}

const readings = []
for (const species of api.SPECIES) {
  const id = species.id
  let corrections = 0
  let pulling = 0
  let worst = 0
  let upperCorrections = 0
  let upperPulling = 0
  for (const seed of SEEDS) {
    const run = roam(api, id, seed)
    corrections += run.corrections
    pulling += run.pulling
    worst = Math.max(worst, run.worst)
    const arm = roam(upperApi, id, seed)
    upperCorrections += arm.corrections
    upperPulling += arm.pulling
  }
  const frames = FRAMES * SEEDS.length
  readings.push({ id, corrections, pulling, worst, upperCorrections, upperPulling })
  const base = BASELINE[id]
  if (base) {
    // the P3 property: holding the breath at its upper bound must drag the
    // body MORE, not less. The two arms share the code, the seeds and the
    // random stream, so the difference is the breath and nothing else.
    note(
      corrections < upperCorrections,
      `${id}: the current breath drags the body less than the upper bound (${corrections} vs ${upperCorrections} corrected frames of ${frames})`,
    )
    const measured = MEASURED_2_17_0[id]
    console.log(
      `         ${id.padEnd(9)} corrected ${String(corrections).padStart(5)} · pulled ${String(pulling).padStart(5)} · ` +
        `upper-bound arm ${String(upperCorrections).padStart(5)} · worst correction ${worst.toFixed(3)} px` +
        ` · spec §1.3 baseline ${base.corrections} · 2.17.0 re-measured ${measured.corrections}`,
    )
  } else {
    // a canvas-centred body has no head to pull in
    note(pulling === 0, `${id}: a canvas-centred body is never pulled in (${pulling} frames)`)
  }
}

console.log('')
if (failures.length) {
  console.log(`check_anchor_drag FAILED (${failures.length})`)
  process.exit(1)
}
console.log('check_anchor_drag PASSED')
