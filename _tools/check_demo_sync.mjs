// Gate: the demo and preview pages must be what the current source builds.
//
//   node _tools/check_demo_sync.mjs
//
// Three claims, each checked against the real build path:
//
//   A  every artifact the build scripts produce is byte-identical to a fresh
//      build from the current source. The build runs in a scratch copy of the
//      tree, so the repo is never touched and the committed bytes are what
//      gets judged.
//   B  every file in the repo that embeds a copy of the client embeds the
//      shipped one — the FORMS block, byte for byte. There is no allowlist:
//      a frozen snapshot is a stale copy with a good excuse, and the three
//      hand-written 2.9-era probes are gone rather than excepted.
//   C  the probes the preview build installs are really in the built page.
//
// What this gate does NOT say: that the pages look right. It says the pages
// are in sync with the source. Whether the scaffolding resembles the host is
// a separate question.
//
// A gate that cannot fail is not a gate, so falsify_demo_sync.mjs breaks each
// claim on purpose and watches this one go red.
import { readFileSync, mkdirSync, copyFileSync, rmSync, readdirSync, statSync, mkdtempSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join, relative } from 'node:path'
import { tmpdir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..')

// [build script, [artifacts it writes]]
const BUILDS = [
  ['build_preview.mjs', ['_preview/preview.html']],
  ['build_gallery.mjs', ['_preview/gallery.html']],
  ['build_species.mjs', ['_preview/species.html']],
  ['build_stage_preview.mjs', ['_preview/stage.html']],
  ['build_three_demo.mjs', ['tokenmonster-demo/index.html', 'tokenmonster-demo/standalone.html']],
  ['build_3d_compare.mjs', ['tokenmonster-demo/compare-3d.html', 'tokenmonster-demo/compare-3d-standalone.html']],
]

// what the scratch tree needs to run those builds
const INPUTS = [
  'tokenmonster/client.js',
  'tokenmonster/vendor/baked.js',
  '_tools/compare-3d.template.html',
  'tokenmonster-demo/three.module.js',
  'tokenmonster-demo/OrbitControls.js',
]

// The probes build_preview.mjs installs. They have to be in the built page,
// or the page is reporting on nothing.
const PROBES = ['window.__paints = ', 'window.__verts = ', 'window.__trace = ', 'window.__reduced = ']

const SKIP_DIRS = new Set(['.git', 'node_modules', 'out'])

const failures = []
const fail = message => failures.push(message)

// ───────────────────────────── claim A: rebuild and compare ─────────────────

const scratch = mkdtempSync(join(tmpdir(), 'tokenmonster-demo-sync-'))
try {
  for (const rel of INPUTS) {
    const to = join(scratch, rel)
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(join(ROOT, rel), to)
  }
  mkdirSync(join(scratch, '_tools'), { recursive: true })
  for (const [script] of BUILDS) copyFileSync(join(here, script), join(scratch, '_tools', script))

  const rebuilt = []
  for (const [script, outputs] of BUILDS) {
    const run = spawnSync(process.execPath, [join(scratch, '_tools', script)], {
      cwd: scratch,
      encoding: 'utf8',
    })
    if (run.status !== 0) {
      const detail = `${run.stderr || run.stdout || ''}`.trim().split('\n').slice(-4).join(' | ')
      fail(`build ${script} failed (exit ${run.status}): ${detail}`)
      continue
    }
    for (const out of outputs) rebuilt.push(out)
  }

  console.log('=== A · rebuilt artifacts vs the committed bytes ===')
  for (const rel of rebuilt) {
    const built = join(scratch, rel)
    let builtBytes
    try {
      builtBytes = readFileSync(built)
    } catch {
      fail(`${rel} was not produced by the build`)
      console.log(`  MISSING  ${rel}`)
      continue
    }
    const committedPath = join(ROOT, rel)
    let committedBytes
    try {
      committedBytes = readFileSync(committedPath)
    } catch {
      fail(`${rel} is missing from the repo`)
      console.log(`  ABSENT   ${rel}`)
      continue
    }
    if (builtBytes.equals(committedBytes)) {
      console.log(`  same     ${rel} (${builtBytes.length} bytes)`)
      continue
    }
    let at = 0
    const limit = Math.min(builtBytes.length, committedBytes.length)
    while (at < limit && builtBytes[at] === committedBytes[at]) at += 1
    fail(`${rel} differs from a fresh build (first difference at byte ${at}; built ${builtBytes.length} bytes, committed ${committedBytes.length} bytes)`)
    console.log(`  DIFFER   ${rel}  first difference at byte ${at}  built=${builtBytes.length} committed=${committedBytes.length}`)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

// ───────────────────────────── claim B: embedded copies ─────────────────────

// The marker has to be the real assignment: a file that merely mentions the
// name (this gate does) is not embedding a copy of the client.
const FORMS_MARKER = 'const FORMS = ['

function formsBlock(text) {
  const start = text.indexOf(FORMS_MARKER)
  if (start < 0) return null
  let depth = 0
  for (let i = start + FORMS_MARKER.length - 1; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '[') depth += 1
    else if (ch === ']') {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1).replace(/\r\n/g, '\n')
    }
  }
  return null
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (/\.(html|js|mjs)$/.test(name)) out.push(full)
  }
  return out
}

const SELF = relative(ROOT, fileURLToPath(import.meta.url)).split('\\').join('/')

const shipped = formsBlock(readFileSync(join(ROOT, 'tokenmonster/client.js'), 'utf8'))
if (!shipped) {
  fail('the shipped client has no FORMS block')
} else {
  console.log('')
  console.log('=== B · embedded copies of the client ===')
  for (const file of walk(ROOT)) {
    const rel = relative(ROOT, file).split('\\').join('/')
    if (rel === SELF) continue
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    if (!text.includes(FORMS_MARKER)) continue
    const block = formsBlock(text)
    if (block === null) {
      fail(`${rel} carries the FORMS marker but its block cannot be read`)
      console.log(`  BROKEN   ${rel}`)
      continue
    }
    if (block === shipped) {
      console.log(`  current  ${rel}`)
    } else {
      fail(`${rel} embeds a client copy whose FORMS block is not the shipped one`)
      console.log(`  STALE    ${rel}`)
    }
  }
}

// ───────────────────────────── claim C: the probes are in ───────────────────

console.log('')
console.log('=== C · the preview build installs its probes ===')
for (const rel of ['_preview/preview.html']) {
  const text = readFileSync(join(ROOT, rel), 'utf8')
  for (const probe of PROBES) {
    if (text.includes(probe)) console.log(`  present  ${rel} · ${probe.trim()}`)
    else {
      fail(`${rel} does not carry the probe ${probe.trim()}`)
      console.log(`  MISSING  ${rel} · ${probe.trim()}`)
    }
  }
}

console.log('')
if (failures.length) {
  console.log(`FAIL (${failures.length}):`)
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
console.log('the demo and preview pages are in sync with the source')
