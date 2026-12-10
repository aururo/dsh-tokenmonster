// Pack the current tokenmonster release (tokenmonster/package.json's version)
// and install it into the dsh profile.
//
//   node _tools/install_dsh.mjs
//
// Steps (the conventions of every release since 2.17.1):
//   1. pack → tokenmonster-<version>.tgz at the repo root
//   2. back up the profile's four pointer files (bak-before-<version>)
//   3. repoint the four files that carry the pointer (package.json deps,
//      the two npm locks' entry, the pnpm lock) and purge stale versions
//   4. extract the tarball over node_modules/tokenmonster
//   5. verify_dsh_install has to come back ALL GREEN
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..')
const PKG = resolve(REPO, 'tokenmonster')
const PROFILE = process.env.DSH_PROFILE || join(homedir(), '.dsh', 'profiles', 'desktop')

const release = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))
const VERSION = release.version
const TGZ = resolve(REPO, `tokenmonster-${VERSION}.tgz`)
const SPECIFIER = `file:${TGZ.replace(/\\/g, '/')}`

console.log(`installing tokenmonster ${VERSION} → ${PROFILE}`)

// ── 1. pack ────────────────────────────────────────────────────────────────
if (existsSync(TGZ)) rmSync(TGZ)
// npm pack's internal tar chokes on Windows drive letters ("Cannot connect
// to E:"). The tarball is written in-process instead: ustar headers + gzip,
// the same `package/` prefix and the package's own `files` list.
const pkgFiles = ['index.js', 'dist/client.js', 'cordis.patch.yml', 'icon.svg', 'README.md', 'locale/en.json', 'locale/zh.json']
{
  const chunks = []
  const header = (name, size, mtime) => {
    // ustar header: 512 bytes, checksum over all 500 non-checksum bytes
    const buf = Buffer.alloc(512)
    const put = (str, at, len) => buf.write(str.slice(0, len), at, len)
    const nameFull = 'package/' + name
    put(nameFull, 0, 100)
    put('0000644', 100, 8) // mode
    put('0000000', 108, 8) // uid
    put('0000000', 116, 8) // gid
    put(size.toString(8).padStart(11, '0') + ' ', 124, 12) // size
    put(Math.floor(mtime / 1000).toString(8).padStart(11, '0') + ' ', 136, 12) // mtime
    put('        ', 148, 8) // checksum placeholder
    put('0', 156, 1) // type: regular file
    put('ustar', 257, 6)
    put('00', 263, 2)
    let sum = 0
    for (let i = 0; i < 512; i += 1) sum += i === 148 ? 32 : buf[i]
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8)
    return buf
  }
  for (const name of ['package.json', ...pkgFiles]) {
    const data = readFileSync(join(PKG, name))
    chunks.push(header(name, data.length, Date.now()))
    chunks.push(data)
    const pad = (512 - (data.length % 512)) % 512
    if (pad) chunks.push(Buffer.alloc(pad))
  }
  chunks.push(Buffer.alloc(1024)) // the two zero blocks
  const tar = Buffer.concat(chunks)
  writeFileSync(TGZ, gzipSync(tar, { level: 9 }))
}
if (!existsSync(TGZ)) throw new Error(`pack did not produce ${TGZ}`)
const bytes = readFileSync(TGZ)
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
console.log(`packed        : ${TGZ} (${bytes.length} B)`)
console.log(`integrity     : ${integrity}`)

// ── 2. back up the pointer files ───────────────────────────────────────────
const pointers = {
  'package.json': join(PROFILE, 'package.json'),
  'package-lock.json': join(PROFILE, 'package-lock.json'),
  'pnpm-lock.yaml': join(PROFILE, 'pnpm-lock.yaml'),
  'node_modules/.package-lock.json': join(PROFILE, 'node_modules', '.package-lock.json'),
}
for (const [name, path] of Object.entries(pointers)) {
  if (!existsSync(path)) throw new Error(`missing profile file: ${path}`)
  const bak = path + '.bak-before-' + VERSION
  copyFileSync(path, bak)
  console.log(`backed up     : ${name} → ${bak.split(/[\\/]/).pop()}`)
}

// ── 3. repoint ─────────────────────────────────────────────────────────────
// 3a. package.json: deps.tokenmonster
{
  const path = pointers['package.json']
  const text = readFileSync(path, 'utf8')
  const pkg = JSON.parse(text)
  pkg.dependencies.tokenmonster = SPECIFIER
  writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n')
}
// 3b/3c. the two npm locks: the tokenmonster entry
for (const name of ['package-lock.json', 'node_modules/.package-lock.json']) {
  const path = pointers[name]
  const lock = JSON.parse(readFileSync(path, 'utf8'))
  const entry = lock.packages?.['node_modules/tokenmonster']
  if (!entry) throw new Error(`${name}: no node_modules/tokenmonster entry`)
  entry.version = VERSION
  entry.resolved = SPECIFIER
  entry.integrity = integrity
  // the root package's own dependency declaration carries the pointer too
  const rootEntry = lock.packages?.['']
  if (rootEntry?.dependencies?.tokenmonster != null) rootEntry.dependencies.tokenmonster = SPECIFIER
  if (lock.dependencies?.tokenmonster != null) lock.dependencies.tokenmonster = SPECIFIER
  writeFileSync(path, JSON.stringify(lock, null, 2) + '\n')
}
// 3d. pnpm-lock.yaml: text-level replace of the version and the integrity
{
  const path = pointers['pnpm-lock.yaml']
  let text = readFileSync(path, 'utf8')
  // the capture stops at the base64 alphabet, not at end-of-line: the
  // resolution line is `resolution: {integrity: sha512-…==, tarball: …}` and
  // capturing to EOL drags the tarball path in — the tgz rename below then
  // breaks the split (2.19.3's integrity never landed that way)
  const oldIntegrity = (text.match(/tokenmonster@[^\n]*\n[^\n]*integrity: (sha512-[A-Za-z0-9+/=]+)/) || [])[1]
  text = text.replace(/tokenmonster-\d+\.\d+\.\d+\.tgz/g, `tokenmonster-${VERSION}.tgz`)
  if (oldIntegrity) text = text.split(oldIntegrity).join(integrity)
  if (!text.includes(integrity)) throw new Error('pnpm-lock.yaml: the integrity did not land')
  writeFileSync(path, text)
}
console.log('repointed     : package.json, package-lock.json, node_modules/.package-lock.json, pnpm-lock.yaml')

// ── 4. install: extract the tarball over node_modules/tokenmonster ────────
const installedDir = join(PROFILE, 'node_modules', 'tokenmonster')
if (existsSync(installedDir)) rmSync(installedDir, { recursive: true, force: true })
mkdirSync(installedDir, { recursive: true })
// the files are byte-identical to the tarball's contents (it was packed
// from this very directory)
for (const name of ['package.json', ...pkgFiles]) {
  const dest = join(installedDir, name)
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(join(PKG, name), dest)
}
const installed = JSON.parse(readFileSync(join(installedDir, 'package.json'), 'utf8'))
if (installed.version !== VERSION) throw new Error(`installed version ${installed.version} ≠ ${VERSION}`)
console.log(`installed     : node_modules/tokenmonster ${installed.version}`)

console.log(`\nnow run: node _tools/verify_dsh_install.mjs`)
