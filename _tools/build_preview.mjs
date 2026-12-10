// Builds a static preview page that mounts the real client module in a fake
// composer area, so layout and theme behaviour can be screenshotted headlessly.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')
// Carry the precomputed baked tables so the preview page starts with O(1)
// geometry lookups just like the shipped dist/client.js.
const vendor = readFileSync(new URL('../tokenmonster/vendor/baked.js', import.meta.url), 'utf8')
/**
 * The preview page carries three probes, and every one of them has to land.
 * A pattern that quietly stops matching leaves the page reporting zeros, and
 * "the creature drew nothing" reads exactly like "the probe died" — so each
 * replacement is counted, and a miss is a hard error.
 *
 * The counters sit on the real draw: one on the frame (`renderer.render`) and
 * one on the vertices handed to it (`setDrawRange`), because a frame that
 * submits no points paints an empty canvas and a call count alone would not
 * say so.
 */
function instrument(text, pattern, replacement, label) {
  const matches = typeof pattern === 'string'
    ? text.split(pattern).length - 1
    : (text.match(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')) || []).length
  if (matches !== 1) {
    throw new Error(`build_preview: the ${label} probe matches ${matches} times, expected exactly 1`)
  }
  return text.replace(pattern, replacement)
}

const debugSource = instrument(
  instrument(
    instrument(
      source,
      '      stage.lastDraw = {',
      '      window.__paints = (window.__paints || 0) + 1; stage.lastDraw = {',
      'draw counter',
    ),
    /(      useEffect\(\(\) => \{)(\r?\n)(        if \(!active\) return undefined)/,
    (match, head, brk, tail) =>
      `${head}${brk}        window.__trace = (window.__trace || '') + '|enter:' + active + ':' + !!layerRef.current${brk}${tail}`,
    'enter trace',
  ),
  'if (window.matchMedia && window.matchMedia(\'(prefers-reduced-motion: reduce)\').matches) {',
  'window.__reduced = !!(window.matchMedia && window.matchMedia(\'(prefers-reduced-motion: reduce)\').matches); if (window.__reduced) {',
  'reduced-motion flag',
)
// counted separately: tracks total vertices submitted across both GPU & CPU paths
const tracedSource = instrument(
  debugSource,
  '      if (gl && typeof gl.__onDraw === \'function\') gl.__onDraw(stage)',
  '      window.__verts = (window.__verts || 0) + drawnVerts; if (gl && typeof gl.__onDraw === \'function\') gl.__onDraw(stage)',
  'vertex counter',
)

const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>TokenMonster preview</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:0}
  .frame{height:360px;display:flex;flex-direction:column;justify-content:flex-end;padding:0 28px 26px;box-sizing:border-box}
  .frame.dark{background:#17181b;color:#e9eaee}
  .frame.light{background:#ffffff;color:#1c1d21;border-left:1px solid #e6e6ea}
  .transcript{opacity:.5;font-size:13px;line-height:1.9;margin-bottom:auto;padding-top:22px}
  .composer{max-width:640px;width:100%;margin:0 auto}
  .card{display:flex;align-items:center;gap:10px;border-radius:16px;padding:12px 14px;font-size:13px;opacity:.85}
  .dark .card{background:#212226;border:1px solid #2e3036}
  .light .card{background:#fff;border:1px solid #dcdce2;box-shadow:0 2px 10px rgba(16,18,22,.06)}
  .card .placeholder{opacity:.45}
  .card .send{margin-left:auto;width:26px;height:26px;border-radius:50%}
  .dark .card .send{background:#3a3d45}
  .light .card .send{background:#e3e5ea}
  .dock{max-width:640px;width:100%;margin:6px auto 0}
  .caption{font-size:11px;opacity:.4;letter-spacing:.4px;padding:8px 0 0}
</style></head>
<body>
<div class="grid">
  <div class="frame dark" data-panel="dark">
    <div class="transcript">帮我把这个插件改成能在 dsh 里跑的样子。</div>
    <div class="composer">
      <div class="card"><span class="placeholder">给 dsh 发送消息…</span><span class="send"></span></div>
      <div class="dock" id="dock-dark"></div>
      <div class="caption">已暂停（/tokenmonster）· 320k tokens · 只留一行状态，不渲染生物</div>
    </div>
  </div>
  <div class="frame light" data-panel="light">
    <div class="transcript">帮我把这个插件改成能在 dsh 里跑的样子。</div>
    <div class="composer">
      <div class="card"><span class="placeholder">给 dsh 发送消息…</span><span class="send"></span></div>
      <div class="dock" id="dock-light"></div>
      <div class="caption">运行中 · 8k tokens · 生物 + 名称 + 进度，行内无开关</div>
    </div>
  </div>
</div>
<script>
/* ── minimal React → DOM shim, enough for this one component ── */
(function () {
  const HOOKS = { slots: [], cursor: 0, effects: [] }
  let rerenderFn = null

  const React = {
    createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) } },
    useRef(value) {
      const i = HOOKS.cursor++
      if (!HOOKS.slots[i]) HOOKS.slots[i] = { kind: 'ref', value: { current: value } }
      return HOOKS.slots[i].value
    },
    useState(initial) {
      const i = HOOKS.cursor++
      if (!HOOKS.slots[i]) HOOKS.slots[i] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
      const slot = HOOKS.slots[i]
      const set = next => {
        slot.value = typeof next === 'function' ? next(slot.value) : next
        if (rerenderFn) queueMicrotask(() => rerenderFn())
      }
      return [slot.value, set]
    },
    useEffect(fn, deps) {
      const i = HOOKS.cursor++
      const prev = HOOKS.slots[i]
      const changed = !prev || !deps || !prev.deps || deps.some((d, k) => d !== prev.deps[k])
      HOOKS.slots[i] = { kind: 'effect', deps, cleanup: prev ? prev.cleanup : undefined, run: changed ? fn : null }
      if (changed) HOOKS.effects.push(i)
    },
  }

  function expand(node) {
    if (node === null || node === undefined || node === false || node === true) return []
    if (Array.isArray(node)) return node.flatMap(expand)
    if (typeof node === 'string' || typeof node === 'number') return [String(node)]
    if (typeof node.type === 'function') return expand(node.type({ ...node.props, children: node.children }))
    return [{ ...node, children: expand(node.children) }]
  }

  function applyProps(el, props) {
    const previous = el.__props || {}
    for (const key of Object.keys(previous)) {
      if (key === 'children' || key in props) continue
      if (key === 'className') el.removeAttribute('class')
      else if (key === 'style') el.removeAttribute('style')
      else el.removeAttribute(key)
    }
    for (const [key, value] of Object.entries(props)) {
      if (key === 'children') continue
      if (key === 'className') el.setAttribute('class', value)
      else if (key === 'style') Object.assign(el.style, value)
      else if (key === 'ref') { if (value && typeof value === 'object') value.current = el }
      else if (key === 'dangerouslySetInnerHTML') el.innerHTML = value.__html
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value)
      else if (typeof value === 'boolean' && key.startsWith('aria-')) el.setAttribute(key, String(value))
      else if (value === true) el.setAttribute(key, '')
      else if (value !== false && value !== undefined && value !== null) el.setAttribute(key, String(value))
    }
    el.__props = { ...props }
  }

  /* position-keyed patcher: keeps canvas pixels and refs across re-renders */
  function patch(parent, nodes) {
    nodes.forEach((node, index) => {
      const existing = parent.childNodes[index]
      if (typeof node === 'string') {
        if (existing && existing.nodeType === 3) existing.textContent = node
        else parent.insertBefore(document.createTextNode(node), existing || null)
        return
      }
      let el = existing
      if (!el || el.nodeType !== 1 || el.tagName.toLowerCase() !== node.type) {
        const fresh = document.createElement(node.type)
        if (el) parent.replaceChild(fresh, el)
        else parent.appendChild(fresh)
        el = fresh
      }
      applyProps(el, node.props)
      if (node.props && node.props.dangerouslySetInnerHTML) return
      patch(el, node.children)
    })
    while (parent.childNodes.length > nodes.length) parent.removeChild(parent.lastChild)
  }

  function mount(node, parent) {
    patch(parent, expand(node))
  }

  let Component = null
  window.__ModuleLoader__ = {
    load(spec) {
      const mod = spec.factory(name => (name === 'react' ? React : null))
      Component = null
      window.__tm = mod.__internals
      mod.apply({
        slots: {
          inject: (key, fn) => fn(),
          register: (options, component) => { Component = component },
        },
        effect: fn => fn(),
        inject: (deps, callback) => callback({
          commandUi: { register: () => () => {} },
          shortcuts: { register: () => () => {} },
          effect: fn => fn(),
        }),
      })
    },
  }

  let frames = 0
  window.requestAnimationFrame = cb => {
    frames += 1
    if (frames > 120) return 0
    return setTimeout(() => cb(performance.now() + frames * 16), 0)
  }
  window.cancelAnimationFrame = () => {}

  window.mountMonster = function (host, props) {
    HOOKS.slots = []
    const render = () => {
      HOOKS.cursor = 0
      HOOKS.effects = []
      mount(Component(props), host)
      HOOKS.effects.forEach(i => { const slot = HOOKS.slots[i]; if (slot.run) { slot.cleanup = slot.run(); slot.run = null } })
    }
    rerenderFn = render
    render()
  }
})()

</script>
<script>
${vendor.replace(/<\/script>/g, '<\\/script>')}
</script>
<script>
${tracedSource.replace(/<\/script>/g, '<\\/script>')}
</script>
<script>
/* props stand-in for the Host's slot props */
const projections = {
  dark: { uncachedInputTokens: 60000, cacheReadTokens: 240000, cacheWriteTokens: 12000, outputTokens: 8000 },
  light: { uncachedInputTokens: 3000, cacheReadTokens: 4200, cacheWriteTokens: 300, outputTokens: 500 },
}
const panels = [
  ['light', 8000, true],
  ['dark', 320000, false],
]
/* the model-output state, per panel: flip with __tmStream(true|false) in the
   console to watch the creature wear its final form */
const streams = { light: false, dark: false }
window.__tmStream = on => {
  streams.light = !!on
  streams.dark = !!on
}
panels.forEach(([key, best, on]) => {
  localStorage.clear()
  localStorage.setItem('tokenmonster.best', String(best - 4000))
  window.__tm.setEnabled(on)
  window.mountMonster(document.getElementById('dock-' + key), {
    useProjection: name => (name === 'tokenUsage' ? projections[key] : undefined),
    useSession: selector => selector({ running: streams[key] }),
  })
})
</script>
<script>
setTimeout(() => {
  const rows = []
  document.querySelectorAll('canvas').forEach(c => {
    rows.push(c.className + ' ' + c.width + 'x' + c.height + ' transform=' + c.style.transform)
  })
  document.title = (rows.join(' | ') || 'no canvas')
    + ' paints=' + (window.__paints||0)
    + ' verts=' + (window.__verts||0)
    + ' reduced=' + window.__reduced
    + ' trace=' + window.__trace
}, 1200)
</script>
</body></html>`

mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/preview.html', import.meta.url), html)
console.log('preview written', html.length, 'bytes')
