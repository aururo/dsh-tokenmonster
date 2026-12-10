/**
 * Builds the shipped TokenMonster client (`dist/client.js`):
 *   1. Executes `client.js` directly in Node (single source of truth) to
 *      precompute deterministic static geometry tables (`fit`, `radius`,
 *      `anchor`, `chain`, `frame`) into `vendor/baked.js`.
 *   2. Minifies `client.js` with esbuild (no external 3D library — rendering
 *      runs on the built-in native WebGL2 point-cloud engine).
 *   3. Concatenates `vendor/baked.js` + minified `client.js` into
 *      `dist/client.js`.
 *
 * `client.js` remains the readable source of truth that all Node gates execute.
 */
import { transform } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

const root = new URL('./', import.meta.url)
mkdirSync(new URL('vendor/', root), { recursive: true })
mkdirSync(new URL('dist/', root), { recursive: true })

const clientSource = readFileSync(new URL('client.js', root), 'utf8')

// 1. Evaluate client.js natively (without any baked table) to compute exact tables
function computeBakedTables(source) {
  const React = {
    createElement: () => null,
    useEffect() {},
    useRef: v => ({ current: v }),
    useState: v => [typeof v === 'function' ? v() : v, () => {}],
  }
  let plugin = null
  const win = {
    __ModuleLoader__: { load: spec => { plugin = spec.factory(() => React) } },
    localStorage: { getItem: () => null, setItem() {} },
    devicePixelRatio: 2,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
  }
  const doc = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    documentElement: {},
    querySelector: () => null,
  }
  const nav = { language: 'zh-CN' }
  const fn = new Function(
    'window', 'document', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver',
    source,
  )
  fn(win, doc, nav, () => 0, () => {}, function ResizeObserver() { this.observe = () => {}; this.disconnect = () => {} })
  const api = plugin.__internals

  const round = (v, d = 6) => Number(v.toFixed(d))
  const fit = {}
  const radius = {}
  const anchor = {}
  const frame = {}

  for (const sp of api.SPECIES) {
    radius[sp.body] = round(api.bodyRadiusOf(sp.body), 6)
    const sz = api.canvasSizeOf(sp.body)
    for (let rank = 0; rank < api.FORMS.length; rank += 1) {
      const base = api.FORMS[rank]
      const energy = rank / (api.FORMS.length - 1)
      const points = sp.body === 'jelly' ? base.points : api.pointsOf(sp.body, energy)
      const form = { ...base, body: sp.body, energy, points, size: 0.88 + 0.24 * energy }
      const fKey = `${form.id}:${sp.body}`
      const fr = api.framingOf(form, sz, sz).fit
      fit[fKey] = {
        mx: round(fr.mx, 6),
        my: round(fr.my, 6),
        half: round(fr.half, 6),
        rmax: round(fr.rmax, 6),
        omin: round(fr.omin, 6),
        omax: round(fr.omax, 6),
      }
      const anc = api.headAnchorOf(form, sz, sz)
      if (anc) {
        anchor[`${form.id}:${sp.body}:${sz}x${sz}`] = {
          body: anc.body,
          pad: anc.pad,
          hx: round(anc.hx, 5),
          hy: round(anc.hy, 5),
          reach: round(anc.reach, 5),
          front: round(anc.front, 5),
          hull: anc.hull.map(([dx, dy]) => [round(dx, 4), round(dy, 4)]),
        }
      }
      // Bake steady canonical 3D roll frame for GPU fish vertex shader
      if (sp.body === 'fish') {
        const buf = new Float32Array(api.bufferLength(form))
        let cx = 0, cy = 0, umax = 0, vmax = 0, rmax = 0
        const samples = 24
        for (let k = 0; k < samples; k += 1) {
          const t = (k / samples) * 4.83
          const cnt = api.project(form, t, sz, sz, buf, 0)
          const bf = api.glBodyFrame(buf, cnt, sz, 'fish', null)
          cx += bf.cx
          cy += bf.cy
          umax += bf.umax
          vmax += bf.vmax
          rmax += bf.rmax
        }
        frame[fKey] = {
          cx: round(cx / samples, 4),
          cy: round(cy / samples, 4),
          eu: 0,
          ev: 1,
          umax: round(umax / samples, 4),
          vmax: round(vmax / samples, 4),
          rmax: round(rmax / samples, 4),
          size: sz,
          body: 'fish',
        }
      }
    }
  }

  // Jellyfish 22-node static chain rest pose
  const jellyForm = { ...api.FORMS[0], body: 'jelly', energy: 0, points: api.CURTAIN.count, size: 0.88 }
  const ch = api.createChain(jellyForm, api.CANVAS_SIZE, api.CANVAS_SIZE)
  const chain = {
    anchor: Array.from(ch.anchor, v => round(v, 5)),
    length: Array.from(ch.length, v => round(v, 6)),
    tangent0: Array.from(ch.tangent0, v => round(v, 6)),
  }

  const sourceSha = createHash('sha256').update(source).digest('hex').slice(0, 16)
  return { sourceSha, fit, radius, anchor, chain, frame }
}

const baked = computeBakedTables(clientSource)
const bakedScript = `window.__TOKENMONSTER_BAKED__=${JSON.stringify(baked)};\n`
writeFileSync(new URL('vendor/baked.js', root), bakedScript)

const minified = await transform(clientSource, {
  loader: 'js',
  minify: true,
  target: ['chrome120'],
  legalComments: 'none',
})

const dist = bakedScript + minified.code
writeFileSync(new URL('dist/client.js', root), dist)

const bytes = text => Buffer.byteLength(text, 'utf8')
console.log(
  'vendor/baked.js:',
  bytes(bakedScript),
  'bytes · dist/client.js:',
  bytes(dist),
  'bytes (sourceSha:',
  baked.sourceSha + ')',
)
