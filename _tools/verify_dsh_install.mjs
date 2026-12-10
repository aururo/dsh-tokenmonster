// Diagnostic (NOT one of the shipped gates): check that the dsh profile still
// points at THIS repo's current tokenmonster release.
//
// Why this exists
// ---------------
// Every release so far was installed by overwriting
// `~/.dsh/profiles/desktop/node_modules/tokenmonster` by hand, while the
// profile's own dependency declaration kept pointing at an older tarball
// (`tokenmonster-2.1.1.tgz`). That declaration still RESOLVED — the tarball
// was still in the repo — so any dependency re-resolve in the profile would
// silently roll the plugin back. The pointer was repaired on 2026-12-03 (see
// spec §14.10); this script is what keeps it honest, because the same
// divergence reappears on every release unless it is checked.
//
// It is a diagnostic, not a gate:
//   * it lives outside the repo (the dsh profile), so it cannot run on a
//     machine that has no dsh install — it SKIPS instead of failing;
//   * it is not wired into `_tools/run_all_gates.mjs`, so the shipped gate
//     set is unchanged.
//
// Usage:  node _tools/verify_dsh_install.mjs
//         DSH_PROFILE=<other profile dir> node _tools/verify_dsh_install.mjs
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..')
const PROFILE = process.env.DSH_PROFILE || join(homedir(), '.dsh', 'profiles', 'desktop')

let fails = 0
const ok = m => console.log(`  ok  ${m}`)
const bad = m => {
  console.log(`  FAIL ${m}`)
  fails++
}
const check = (cond, m) => (cond ? ok(m) : bad(m))

// ---------------------------------------------------------------- the release
const release = JSON.parse(readFileSync(join(REPO, 'tokenmonster', 'package.json'), 'utf8'))
const VERSION = release.version
const TGZ = join(REPO, `tokenmonster-${VERSION}.tgz`)
const SPECIFIER = `file:${TGZ.replace(/\\/g, '/')}`

console.log(`repo release   : tokenmonster ${VERSION}`)
console.log(`expected spec  : ${SPECIFIER}`)
console.log(`profile        : ${PROFILE}\n`)

if (!existsSync(PROFILE)) {
  console.log(`SKIP: no dsh profile at ${PROFILE} — nothing to verify on this machine.`)
  process.exit(0)
}

// ------------------------------------------------------------------ tarball
console.log('[tarball]')
if (!existsSync(TGZ)) {
  bad(`missing: ${TGZ}`)
} else {
  const bytes = readFileSync(TGZ)
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
  ok(`${bytes.length} B, sha512 computed`)
  globalThis.__integrity = integrity
  console.log(`       integrity ${integrity}`)
}

// ------------------------------------------------------------------ the four
// files that carry the pointer have to agree with each other
const files = {
  'package.json': join(PROFILE, 'package.json'),
  'package-lock.json': join(PROFILE, 'package-lock.json'),
  'pnpm-lock.yaml': join(PROFILE, 'pnpm-lock.yaml'),
  'node_modules/.package-lock.json': join(PROFILE, 'node_modules', '.package-lock.json'),
}

console.log('\n[declaration]')
const pkg = JSON.parse(readFileSync(files['package.json'], 'utf8'))
check(pkg.dependencies?.tokenmonster === SPECIFIER, `package.json deps.tokenmonster = ${pkg.dependencies?.tokenmonster}`)

console.log('\n[npm locks]')
for (const name of ['package-lock.json', 'node_modules/.package-lock.json']) {
  const lock = JSON.parse(readFileSync(files[name], 'utf8'))
  const entry = lock.packages?.['node_modules/tokenmonster']
  check(entry?.version === VERSION, `${name}: entry.version = ${entry?.version}`)
  check(entry?.resolved === SPECIFIER, `${name}: entry.resolved = ${entry?.resolved}`)
  if (globalThis.__integrity) {
    check(entry?.integrity === globalThis.__integrity, `${name}: entry.integrity === sha512(tgz)`)
  }
}

console.log('\n[pnpm lock]')
const yamlText = readFileSync(files['pnpm-lock.yaml'], 'utf8')
check(
  yamlText.includes(`specifier: ${SPECIFIER}`),
  'importer specifier points at the current tarball',
)
check(yamlText.includes(`tokenmonster@${SPECIFIER}`), 'package/snapshot keys point at the current tarball')
if (globalThis.__integrity) {
  check(yamlText.includes(globalThis.__integrity), 'resolution integrity === sha512(tgz)')
}

console.log('\n[no stale pointer]')
for (const [name, path] of Object.entries(files)) {
  const text = readFileSync(path, 'utf8')
  const stale = text.match(/tokenmonster-(\d+\.\d+\.\d+)\.tgz/g) || []
  const versions = [...new Set(stale.map(v => v.match(/(\d+\.\d+\.\d+)\.tgz$/)[1]))].filter(
    v => v !== VERSION,
  )
  check(versions.length === 0, `${name}: no pointer to another version (${versions.join(', ') || 'none'})`)
}

console.log('\n[installed]')
const installed = join(PROFILE, 'node_modules', 'tokenmonster', 'package.json')
if (!existsSync(installed)) {
  bad('node_modules/tokenmonster is not installed')
} else {
  const p = JSON.parse(readFileSync(installed, 'utf8'))
  check(p.version === VERSION, `installed version = ${p.version}`)
}

console.log(`\n${fails === 0 ? 'ALL GREEN' : `${fails} FAILURE(S)`}`)
process.exit(fails === 0 ? 0 : 1)
