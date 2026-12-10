// Builds the 3D comparison demo: four panels, one geometry, four renderers.
//
//  ① the shipped renderer (paintInk, copied line by line)
//  ② a 2D-native "pseudo 3D": roll around the body's long axis + depth ink
//  ③ three.js, monochrome ink, real perspective + depth occlusion
//  ④ three.js in the demo's own style: palette + glow + dark card
//
// Panels ② and ③ share one depth model, so the difference between them is
// the renderer and not the geometry.
//
// Two outputs:
//   compare-3d.html            — importmap version, needs a local server
//   compare-3d-standalone.html — three inlined, opens straight from file://
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const outDir = new URL('tokenmonster-demo/', root)
mkdirSync(outDir, { recursive: true })

const client = readFileSync(new URL('tokenmonster/client.js', root), 'utf8')
const template = readFileSync(new URL('_tools/compare-3d.template.html', root), 'utf8')
const three = readFileSync(new URL('three.module.js', outDir), 'utf8')

const MARK = '/*CLIENT*/'

// The ladder's length is the plugin's business: the demo reads it out of
// the source it embeds instead of carrying a number of its own.
const formCount = (client.match(/\n        id: '/g) || []).length
const midRank = Math.floor((formCount - 1) / 2) + 1
if (!template.includes(MARK)) throw new Error('template lost its /*CLIENT*/ marker')
if (!client.includes('</script>') && client.includes('</script')) {
  // the shipped client never closes a script tag; the escape below is a no-op
}

const html = template
  .replace(MARK, client.replace(/<\/script>/g, '<\\/script>'))
  .replace(/__FORMS__/g, String(formCount))
  .replace(/__MID__/g, String(midRank))

const IMPORTMAP = '<script type="importmap">{ "imports": { "three": "./three.module.js" } }</script>'
const withMap = html.replace('</head>', IMPORTMAP + '\n</head>')
writeFileSync(new URL('compare-3d.html', outDir), withMap)

/* ── standalone: inline three, strip the import lines, keep everything else ── */
const OPEN = '<script type="module">'
const head = html.slice(0, html.indexOf(OPEN) + OPEN.length)
const demoStart = html.indexOf('\n', html.indexOf(OPEN)) + 1
const demoEnd = html.lastIndexOf('</script>')
const demo = html.slice(demoStart, demoEnd).replace(/^import .*$/gm, '')
const tail = html.slice(demoEnd)

/* the standalone build only gets the exports the demo actually uses — a
   missing one shows up as "no WebGL" long after the real cause, so keep this
   list in step with the template's THREE.* usage */
const namespace = `const THREE = { WebGLRenderer, Scene, PerspectiveCamera, CanvasTexture, SRGBColorSpace,
  BufferGeometry, BufferAttribute, PointsMaterial, ShaderMaterial, AdditiveBlending, NormalBlending,
  CustomBlending, MaxEquation, OneFactor, Points, ACESFilmicToneMapping, Clock, Color };
`
const demoWrapped = `;(function () {\n${demo}\n})()\n`
const standalone = head + '\n' + three + '\n' + namespace + demoWrapped + tail
writeFileSync(new URL('compare-3d-standalone.html', outDir), standalone)

console.log(
  'compare-3d written:',
  withMap.length,
  'bytes; standalone:',
  standalone.length,
  'bytes; client:',
  client.length,
  'bytes',
)
