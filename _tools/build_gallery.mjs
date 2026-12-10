// Builds a gallery of every form in both themes, for visual QA.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

// Read FORMS from the real module (build time only, for captions).
let mod
const sandbox = {
  window: { __ModuleLoader__: { load: s => { mod = s.factory(() => ({ createElement: (...a) => a, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const only = (process.env.FORMS_ONLY || '').split(',').filter(Boolean)
const forms = only.length ? mod.__internals.FORMS.filter(f => only.includes(f.id)) : mod.__internals.FORMS

// The forms carry no display name any more: the runtime never read one,
// and the panel shows the rank number rather than a name. The page still
// wants a caption, so the page owns the table.
const FORM_NAMES = {
  larva: '初生幼体',
  nebula: '星云巨兽',
  abyss: '虚空主宰',
}

const cells = forms
  .map(
    (form, index) => `
    <figure class="cell">
      <div class="slot" data-index="${index}"></div>
      <figcaption><b>${index + 1}. ${FORM_NAMES[form.id] || form.id}</b><span>${form.at.toLocaleString('en-US')} tok</span></figcaption>
    </figure>`,
  )
  .join('')

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>TokenMonster forms</title>
<style>
  body{margin:0;font-family:"Segoe UI","PingFang SC",sans-serif;background:#fff}
  .band{padding:16px 20px 10px}
  .band.dark{background:#17181b;color:#e9eaee}
  .row{display:flex;gap:14px;flex-wrap:wrap}
  .cell{margin:0;width:300px}
  .slot{width:300px}
  figcaption{display:flex;flex-direction:column;gap:1px;font-size:11px;opacity:.55;padding-top:2px}
  figcaption b{font-weight:600;opacity:1;font-size:11.5px}
  figcaption span{font-variant-numeric:tabular-nums}
  h3{font-size:11px;font-weight:600;opacity:.45;margin:0 0 8px;letter-spacing:.5px}
</style></head><body>
<div class="band dark"><h3>DARK · composer dock</h3><div class="row">${cells}</div></div>
<div class="band light"><h3 style="color:#333">LIGHT · composer dock</h3><div class="row">${cells}</div></div>
<script>
const HOOKS = { slots: [], cursor: 0, effects: [] }
let rerender = null
const React = {
  createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) } },
  useRef(value) {
    const i = HOOKS.cursor++
    if (!HOOKS.slots[i]) HOOKS.slots[i] = { value: { current: value } }
    return HOOKS.slots[i].value
  },
  useState(initial) {
    const i = HOOKS.cursor++
    if (!HOOKS.slots[i]) HOOKS.slots[i] = { value: typeof initial === 'function' ? initial() : initial }
    const slot = HOOKS.slots[i]
    return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; if (rerender) queueMicrotask(() => rerender()) }]
  },
  useEffect(fn, deps) {
    const i = HOOKS.cursor++
    const prev = HOOKS.slots[i]
    const changed = !prev || !prev.deps || deps.some((d, k) => d !== prev.deps[k])
    if (!changed) return
    HOOKS.slots[i] = { deps, fn }
    HOOKS.effects.push(i)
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
  for (const [key, value] of Object.entries(props)) {
    if (key === 'children') continue
    if (key === 'className') el.setAttribute('class', value)
    else if (key === 'style') Object.assign(el.style, value)
    else if (key === 'ref') { if (value && typeof value === 'object') value.current = el }
    else if (key === 'dangerouslySetInnerHTML') el.innerHTML = value.__html
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value)
    else if (typeof value === 'boolean' && key.startsWith('aria-')) el.setAttribute(key, String(value))
    else if (value !== false && value !== null && value !== undefined) el.setAttribute(key, String(value))
  }
}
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
let frames = 0
window.requestAnimationFrame = cb => { frames += 1; if (frames > 240) return 0; return setTimeout(() => cb(performance.now() + frames * 16), 0) }
window.cancelAnimationFrame = () => {}
let Component = null
window.__ModuleLoader__ = {
  load(spec) {
    const plugin = spec.factory(name => (name === 'react' ? React : null))
    plugin.apply({ slots: { inject: (key, fn) => fn(), register: (options, component) => { Component = component } } })
  },
}
</script>
<script>${source.replace(/<\/script>/g, '<\\/script>')}</script>
<script>
const BANDS = ${JSON.stringify(forms.map(f => f.at))}
function mountOne(host, tokens) {
  HOOKS.slots = []
  try { localStorage.clear() } catch (e) {}
  const props = { useProjection: name => (name === 'tokenUsage' ? { uncachedInputTokens: tokens, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 } : undefined) }
  rerender = () => {
    HOOKS.cursor = 0
    HOOKS.effects = []
    patch(host, expand(Component(props)))
    HOOKS.effects.forEach(i => HOOKS.slots[i].fn())
  }
  rerender()
}
document.querySelectorAll('.slot').forEach(host => {
  const index = Number(host.dataset.index)
  const next = BANDS[index + 1]
  mountOne(host, next ? BANDS[index] + Math.round((next - BANDS[index]) * 0.15) : BANDS[index] + 1000)
})
</script>
</body></html>`

mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/gallery.html', import.meta.url), html)
console.log('gallery written', html.length)
