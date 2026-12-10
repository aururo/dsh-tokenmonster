// Builds a single-file Three.js demo that reuses the plugin's own shape code.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

// The ladder's length is the plugin's business: the demo reads it out of the
// source it embeds instead of carrying a number of its own.
const formCount = (source.match(/\n        id: '/g) || []).length
const midRank = Math.floor((formCount - 1) / 2) + 1

const html = `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>TokenMonster · Three.js 演示</title>
<script type="importmap">{ "imports": { "three": "./three.module.js" } }</script>
<style>
  :root { color-scheme: dark }
  * { box-sizing: border-box }
  html, body { height: 100% }
  body {
    margin: 0; background: #05060a; color: #e8ebf2; overflow: hidden;
    font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background-image: radial-gradient(circle at 50% 40%, #0d1420 0%, #05060a 62%);
  }
  #stage { position: fixed; inset: 0; display: block; width: 100%; height: 100% }
  .hud {
    position: fixed; left: 28px; top: 24px; z-index: 2; width: 268px;
    padding: 18px 18px 14px; border-radius: 16px;
    background: rgba(12, 16, 24, .62); border: 1px solid rgba(120, 180, 255, .14);
    backdrop-filter: blur(14px); box-shadow: 0 18px 50px rgba(0, 0, 0, .45);
  }
  h1 { margin: 0; font-size: 15px; letter-spacing: .3px; font-weight: 600 }
  h1 span { font-weight: 400; opacity: .45; font-size: 11.5px; margin-left: 6px }
  .sub { margin: 6px 0 14px; font-size: 11px; line-height: 1.5; opacity: .45 }
  .species { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 14px }
  .species button {
    font: inherit; font-size: 11.5px; padding: 7px 0; cursor: pointer; color: inherit;
    background: rgba(255, 255, 255, .045); border: 1px solid transparent; border-radius: 9px;
    transition: background .16s ease, border-color .16s ease, color .16s ease;
  }
  .species button:hover { background: rgba(255, 255, 255, .09) }
  .species button[data-on="true"] {
    background: color-mix(in srgb, #38d6ff 16%, transparent);
    border-color: color-mix(in srgb, #38d6ff 45%, transparent); color: #b6ecff;
  }
  .row { display: flex; align-items: center; gap: 10px; font-size: 11.5px; opacity: .72; margin: 9px 0 }
  .row b { font-variant-numeric: tabular-nums; opacity: .95; font-weight: 600; margin-left: auto }
  input[type="range"] { flex: 1; accent-color: #38d6ff; height: 3px }
  input[type="checkbox"] { accent-color: #38d6ff }
  .meta { display: flex; justify-content: space-between; font-size: 11px; opacity: .5; margin-top: 12px;
    padding-top: 10px; border-top: 1px solid rgba(255, 255, 255, .07) }
  .hint { position: fixed; left: 0; right: 0; bottom: 16px; text-align: center; font-size: 11px; opacity: .3 }
  @media (max-width: 560px) { .hud { left: 12px; right: 12px; top: 12px; width: auto } }
</style>
</head>
<body>
<canvas id="stage"></canvas>

<div class="hud">
  <h1>TokenMonster<span>Three.js demo</span></h1>
  <p class="sub">十物种 × ${formCount} 档成长，几何直接取自插件里的 <code>project()</code>。</p>
  <div class="species" id="species"></div>
  <label class="row">档位<input id="rank" type="range" min="1" max="${formCount}" step="1" value="${midRank}"><b id="rankLabel">${midRank}/${formCount}</b></label>
  <label class="row"><input id="auto" type="checkbox" checked>自动演进</label>
  <div class="meta"><span id="stageName">—</span><span id="tokens">已吞噬 —</span></div>
</div>
<div class="hint">拖拽旋转 · 滚轮缩放</div>

<script>
/* Minimal __ModuleLoader__ shim: the demo runs the plugin's own client module. */
window.__ModuleLoader__ = {
  load(spec) {
    const React = {
      createElement: () => null,
      useEffect() {},
      useRef() { return { current: null } },
      useState(value) { return [typeof value === 'function' ? undefined : value, () => {}] },
    }
    const plugin = spec.factory(name => (name === 'react' ? React : null))
    window.TOKENMONSTER = plugin.__internals
  },
}
</script>
<script>${source.replace(/<\/script>/g, '<\\/script>')}</script>
<script>
  if (!window.TOKENMONSTER) document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f88;padding:24px">TokenMonster 模块未加载</pre>')
</script>

<script type="module">
import * as THREE from 'three'
import { OrbitControls } from './OrbitControls.js'

const api = window.TOKENMONSTER
const { FORMS, SPECIES } = api

const MAX_POINTS = 12000
const canvas = document.getElementById('stage')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
renderer.setClearColor(0x000000, 0)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.3

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
camera.position.set(0, 0.12, 3.1)

const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true
controls.dampingFactor = 0.06
controls.enablePan = false
controls.minDistance = 1.5
controls.maxDistance = 6
controls.rotateSpeed = 0.7

/** Soft round sprite, so additive points bloom instead of looking like squares. */
function glowTexture() {
  const size = 64
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(255,255,255,.95)')
  gradient.addColorStop(0.3, 'rgba(255,255,255,.4)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gradient
  g.fillRect(0, 0, size, size)
  const texture = new THREE.CanvasTexture(c)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const positions = new Float32Array(MAX_POINTS * 3)
const colors = new Float32Array(MAX_POINTS * 3)
const geometry = new THREE.BufferGeometry()
geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
geometry.setDrawRange(0, 0)

const material = new THREE.PointsMaterial({
  size: 0.021,
  map: glowTexture(),
  vertexColors: true,
  transparent: true,
  opacity: 0.85,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  sizeAttenuation: true,
})
const points = new THREE.Points(geometry, material)
scene.add(points)

const scratch = new Float32Array(MAX_POINTS * 2)

let speciesIndex = 0
let rank = Math.floor((FORMS.length - 1) / 2)
let pulseAt = -1e9
let lut = new Float32Array(64 * 3)

function resolveForm() {
  const stage = FORMS[rank]
  return { ...stage, body: SPECIES[speciesIndex].body, energy: rank / (FORMS.length - 1) }
}

/** Colour ramp for the current form; sRGB strings become linear working colours. */
function buildLut(form) {
  lut = new Float32Array(64 * 3)
  const color = new THREE.Color()
  for (let i = 0; i < 64; i += 1) {
    color.setStyle(api.paletteColor(form, i / 63))
    lut[i * 3] = color.r
    lut[i * 3 + 1] = color.g
    lut[i * 3 + 2] = color.b
  }
}

// The forms carry no display name any more: the runtime never read one,
// and the panel shows the rank number rather than a name. The page still
// wants a caption, so the page owns the table.
const FORM_NAMES = {
  larva: '初生幼体',
  nebula: '星云巨兽',
  abyss: '虚空主宰',
}

const rankInput = document.getElementById('rank')
const rankLabel = document.getElementById('rankLabel')
const stageName = document.getElementById('stageName')
const tokens = document.getElementById('tokens')
const autoInput = document.getElementById('auto')
const speciesHost = document.getElementById('species')

function compact(value) {
  if (value < 1000) return String(value)
  if (value < 1000000) return (value / 1000).toFixed(value < 10000 ? 1 : 0) + 'k'
  return (value / 1000000).toFixed(1) + 'M'
}

function syncUi() {
  const stage = FORMS[rank]
  rankLabel.textContent = (rank + 1) + '/' + FORMS.length
  stageName.textContent = FORM_NAMES[stage.id] || stage.id
  tokens.textContent = '已吞噬 ' + compact(stage.at || 1000)
  rankInput.value = String(rank + 1)
  ;[...speciesHost.children].forEach((button, index) => {
    button.dataset.on = index === speciesIndex ? 'true' : 'false'
  })
}

function touched() {
  pulseAt = performance.now()
  buildLut(resolveForm())
  syncUi()
}

SPECIES.forEach((species, index) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = species.label.zh
  button.addEventListener('click', () => {
    speciesIndex = index
    touched()
  })
  speciesHost.appendChild(button)
})

rankInput.addEventListener('input', () => {
  rank = Number(rankInput.value) - 1
  touched()
})

let autoTimer = 0
autoInput.addEventListener('change', () => {
  window.clearInterval(autoTimer)
  if (autoInput.checked) autoTimer = window.setInterval(advance, 5200)
})
function advance() {
  if (!autoInput.checked) return
  rank = (rank + 1) % FORMS.length
  touched()
}
autoTimer = window.setInterval(advance, 5200)

window.addEventListener('keydown', event => {
  const index = Number(event.key) - 1
  if (index >= 0 && index < SPECIES.length) {
    speciesIndex = index
    touched()
  }
})

const params = new URLSearchParams(location.search)
if (params.has('species')) {
  const index = SPECIES.findIndex(item => item.id === params.get('species'))
  if (index >= 0) speciesIndex = index
}
if (params.has('rank')) {
  const value = Number(params.get('rank'))
  if (value >= 1 && value <= FORMS.length) rank = value - 1
}
if (params.get('auto') === '0') autoInput.checked = false
if (params.get('debug') === '1') window.__demo = { geometry, material, renderer, readLut: () => Array.from(lut.slice(0, 6)), form: () => resolveForm() }

function resize() {
  const width = window.innerWidth
  const height = window.innerHeight
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)
resize()

buildLut(resolveForm())
syncUi()

const clock = new THREE.Clock()

function frame() {
  const t = clock.getElapsedTime()
  const now = performance.now()
  const fed = Math.max(0, 1 - (now - pulseAt) / 900)
  const pulse = Math.sin(fed * Math.PI) * 0.9
  const form = resolveForm()

  const count = Math.min(MAX_POINTS, api.project(form, t, 2, 2, scratch, pulse))
  const position = geometry.attributes.position
  const color = geometry.attributes.color
  const scale = 0.7

  for (let i = 0; i < count; i += 1) {
    const x = (scratch[i * 2] - 1) * scale
    const y = (1 - scratch[i * 2 + 1]) * scale
    const radius = Math.min(1, Math.hypot(x, y))
    const depth = Math.sin(i * 1.7 + t * 1.1) * 0.28 * (0.25 + 0.75 * radius)
    positions[i * 3] = x
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = depth

    const slot = Math.max(0, Math.min(63, Math.round(((y / scale + 1) / 2) * 63)))
    colors[i * 3] = lut[slot * 3]
    colors[i * 3 + 1] = lut[slot * 3 + 1]
    colors[i * 3 + 2] = lut[slot * 3 + 2]
  }

  position.needsUpdate = true
  color.needsUpdate = true
  geometry.setDrawRange(0, count)

  points.rotation.y = Math.sin(t * 0.22) * 0.28
  points.rotation.x = Math.sin(t * 0.17) * 0.08
  material.size = 0.02 + pulse * 0.007

  controls.update()
  renderer.render(scene, camera)
  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)
</script>
</body>
</html>`

const outDir = new URL('../tokenmonster-demo/', import.meta.url)
mkdirSync(outDir, { recursive: true })
writeFileSync(new URL('index.html', outDir), html)

/* Standalone build: inline three + OrbitControls so the page also opens from file://. */
const OPEN = '<script type="module">'
const head = html.slice(0, html.indexOf(OPEN) + OPEN.length)
const demoStart = html.indexOf('\n', html.indexOf(OPEN)) + 1
const demoEnd = html.lastIndexOf('</script>')
const demo = html.slice(demoStart, demoEnd).replace(/^import .*$/gm, '')
const tail = html.slice(demoEnd)

const three = readFileSync(new URL('three.module.js', outDir), 'utf8')
const orbit = readFileSync(new URL('OrbitControls.js', outDir), 'utf8')
  .replace(/^import \{[\s\S]*?\} from 'three';\n?/m, '')
  .replace(/^export \{[^}]*\};?\n?/gm, '')

const namespace = `const THREE = { WebGLRenderer, Scene, PerspectiveCamera, CanvasTexture, SRGBColorSpace,
  BufferGeometry, BufferAttribute, PointsMaterial, AdditiveBlending, Points, ACESFilmicToneMapping, Clock, Color };
`

const orbitWrapped = `;const { OrbitControls } = (function () {\n${orbit}\nreturn { OrbitControls }\n})()\n`
const demoWrapped = `;(function () {\n${demo}\n})()\n`
const standalone = head + '\n' + three + '\n' + orbitWrapped + namespace + demoWrapped + tail
writeFileSync(new URL('standalone.html', outDir), standalone)
console.log('demo written', html.length, 'bytes; standalone', standalone.length, 'bytes')
