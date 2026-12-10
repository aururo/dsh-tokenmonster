// Run the whole gate suite in order, one process per gate.
//
//   node _tools/run_all_gates.mjs
//
// Every gate is a separate node process on purpose: they each load the
// shipped source into their own sandbox, and a gate that shares a process
// with another gate cannot be trusted to have measured what it claims.
//
// Exit code is non-zero if any gate fails.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))

// A falsify run rewrites `client.js` in place. If one is killed mid-run the
// source stays mutated, and a suite measured against it is worse than no
// suite — so the runner refuses to start.
if (existsSync(resolve(here, '..', '.falsify.lock'))) {
  console.error('run_all_gates: .falsify.lock is present — a falsify run died and left tokenmonster/client.js mutated.')
  console.error('  restore it from .falsify.orig.js (or from git) and delete the lock, then run the suite again.')
  process.exit(1)
}

const tool = name => resolve(here, name)

// [label, script, extra args]
const GATES = [
  ['verify_fidelity', 'verify_fidelity.mjs', []],
  ['check_jelly_upstream', 'check_jelly_upstream.mjs', []],
  ['test_client', 'test_client.mjs', []],
  ['check_shortcut', 'check_shortcut.mjs', []],
  ['check_stream_form', 'check_stream_form.mjs', []],
  ['check_click_feed', 'check_click_feed.mjs', []],
  ['check_chase', 'check_chase.mjs', []],
  ['check_feed_glow', 'check_feed_glow.mjs', []],
  ['check_palette', 'check_palette.mjs', []],
  ['check_tide', 'check_tide.mjs', []],
  ['check_ports', 'check_ports.mjs', []],
  ['check_ports_fidelity', 'check_ports_fidelity.mjs', []],
  ['check_form --wave --strict', 'check_form.mjs', ['--wave', '--strict']],
  ['check_forward 20', 'check_forward.mjs', ['20']],
  ['check_chain', 'check_chain.mjs', []],
  ['check_shape_hash', 'check_shape_hash.mjs', []],
  ['check_follow_distance', 'check_follow_distance.mjs', []],
  ['check_follow_stability', 'check_follow_stability.mjs', []],
  ['check_curtain_head', 'check_curtain_head.mjs', []],
  ['check_jelly_vitality', 'check_jelly_vitality.mjs', []],
  ['check_anchor_drag', 'check_anchor_drag.mjs', []],
  ['check_footprint', 'check_footprint.mjs', []],
  ['check_smooth', 'check_smooth.mjs', []],
  ['check_display', 'check_display.mjs', []],
  ['check_clip 240 4', 'check_clip.mjs', ['240', '4']],
  ['check_silhouette', 'check_silhouette.mjs', []],
  ['verify_coverage', 'verify_coverage.mjs', []],
  ['check_artifact', 'check_artifact.mjs', []],
  ['check_demo_sync', 'check_demo_sync.mjs', []],
  ['check_3d_geometry', 'check_3d_geometry.mjs', []],
  ['check_frame_budget', 'check_frame_budget.mjs', []],
  ['check_jelly_trajectory', 'check_jelly_trajectory.mjs', []],
  ['check_jitter', 'check_jitter.mjs', []],
  ['check_perf_100x', 'check_perf_100x.mjs', []],
]

const results = []
for (const [label, script, args] of GATES) {
  const started = Date.now()
  const run = spawnSync(process.execPath, [tool(script), ...args], { encoding: 'utf8' })
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  const out = `${run.stdout || ''}${run.stderr || ''}`
  const tail = out.split('\n').filter(line => line.trim()).slice(-2).join(' | ').trim()
  results.push({ label, code: run.status, seconds, tail })
  console.log(`[${run.status}] ${label} (${seconds}s)`)
}

console.log('')
console.log('=== summary ===')
for (const r of results) {
  console.log(`${r.label.padEnd(32)} exit=${r.code}  ${r.seconds}s  ${r.tail}`)
}
const bad = results.filter(r => r.code !== 0)
console.log('')
if (bad.length) {
  console.log(`FAIL (${bad.length}/${results.length}): ${bad.map(r => r.label).join(', ')}`)
  process.exit(1)
}
console.log(`ALL GREEN: ${results.length}/${results.length}`)
