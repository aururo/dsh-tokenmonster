// Verifies that the shipped client carries the current source + baked tables
// and stays free of any vendored Three.js bloat.
//
// `dist/client.js` = `vendor/baked.js` + esbuild-minified `client.js`.
// `vendor/baked.js` embeds the 16-hex SHA-256 prefix of `client.js` as
// `sourceSha`, so any edit to `client.js` without rebuilding turns this gate
// red immediately without needing a build toolchain.
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

const root = new URL('../tokenmonster/', import.meta.url)
const read = name => readFileSync(new URL(name, root))
const has = name => existsSync(new URL(name, root))

const failures = []
const note = (label, ok, detail) => {
  if (!ok) failures.push(`${label}: ${detail}`)
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}

console.log('check_artifact — the shipped client is baked, minified, in-sync and Three-free\n')

const clientPath = 'client.js'
const bakedPath = 'vendor/baked.js'
const distPath = 'dist/client.js'

if (!has(bakedPath)) {
  console.log(`  FAIL  ${bakedPath} is missing — run \`npm run build\` in tokenmonster/`)
  process.exit(1)
}
if (!has(distPath)) {
  console.log(`  FAIL  ${distPath} is missing — run \`npm run build\` in tokenmonster/`)
  process.exit(1)
}

const client = read(clientPath)
const baked = read(bakedPath)
const dist = read(distPath)

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const clientSha = sha(client).slice(0, 16)
const bakedText = baked.toString('utf8')
const distText = dist.toString('utf8')

// 1. dist/client.js starts with vendor/baked.js byte-for-byte
const startsWithBaked = dist.length > baked.length && dist.subarray(0, baked.length).equals(baked)
note(
  'dist/client.js begins with vendor/baked.js byte-for-byte',
  startsWithBaked,
  `baked ${baked.length} B, dist ${dist.length} B`,
)

// 2. baked.js publishes __TOKENMONSTER_BAKED__ and matches current client.js hash
const publishes = bakedText.includes('window.__TOKENMONSTER_BAKED__=')
note('vendor/baked.js publishes window.__TOKENMONSTER_BAKED__', publishes)
const shaMatch = bakedText.includes(`"sourceSha":"${clientSha}"`)
note(
  'vendor/baked.js sourceSha matches current client.js',
  shaMatch,
  `client.js sha256 ${clientSha}`,
)

// 3. zero Three.js residue in source and shipped dist
const hasThree = /__TOKENMONSTER_THREE|from ['"]three['"]|WebGLRenderer/.test(client.toString('utf8') + distText)
note('client.js and dist/client.js are completely free of Three.js', !hasThree)

// 4. shipped artifact stays compact (<= 120 KB, down from 703 KB)
note(
  'dist/client.js stays compact (<= 120 KB)',
  dist.length <= 120 * 1024,
  `${(dist.length / 1024).toFixed(1)} KB`,
)

// 5. package.json entry & files checks
const pkgText = read('package.json').toString('utf8').replace(/^\ufeff/, '')
let pkg = null
try {
  pkg = JSON.parse(pkgText)
} catch (error) {
  note('package.json parses as JSON', false, error.message)
}
if (pkg) {
  note('package.json parses as JSON', true)
  const entry = (pkg.exports || {})['./client']
  note('package.json exports "./client" → the built file', entry === './dist/client.js', `got ${JSON.stringify(entry)}`)

  const files = pkg.files || []
  note('package ships dist/client.js', files.includes('dist/client.js'))
  note('package does not ship the bare source', !files.includes('client.js'))
  note('package ships no source folder', !files.some(name => name.startsWith('src')))
  note('package ships no vendor folder', !files.some(name => name.startsWith('vendor')))

  const version = pkg.version
  note('package version is a plain semver triple', /^\d+\.\d+\.\d+$/.test(version), version)
}

console.log('')
if (failures.length) {
  console.log(`check_artifact FAILED (${failures.length})`)
  for (const line of failures) console.log(`  · ${line}`)
  process.exit(1)
}
console.log('check_artifact PASSED')
