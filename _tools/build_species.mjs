// Builds a species × stage grid so every body can be judged at three ranks.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

let mod
const sandbox = {
  window: { __ModuleLoader__: { load: s => { mod = s.factory(() => ({ createElement: (...a) => a, useEffect() {}, useRef() { return { current: null } }, useState(v) { return [v, () => {}] } })) } } },
  document: { hidden: false }, navigator: { language: 'zh-CN' }, performance,
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, Math, Number, console, parseInt,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const { FORMS, SPECIES } = mod.__internals

const only = (process.env.SPECIES_ONLY || '').split(',').filter(Boolean)
const species = only.length ? SPECIES.filter(s => only.includes(s.id)) : SPECIES
// The forms carry no display name any more: the runtime never read one,
// and the panel shows the rank number rather than a name. The page still
// wants a caption, so the page owns the table.
const FORM_NAMES = {
  larva: '初生幼体',
  nebula: '星云巨兽',
  abyss: '虚空主宰',
}

// the ladder's own shape: the second step, its middle and its top
const lastRank = FORMS.length - 1
const midRank = Math.floor(lastRank / 2)
const stages = [...new Set([1, midRank, lastRank])]

const header = stages.map(i => `<th>${i + 1}. ${FORM_NAMES[FORMS[i].id] || FORMS[i].id}</th>`).join('')
const rows = species
  .map(
    sp => `<tr><th class="rowhead">${sp.label.zh}</th>${stages
      .map(i => `<td><div class="slot" data-species="${sp.id}" data-stage="${i}"></div></td>`)
      .join('')}</tr>`,
  )
  .join('')

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>TokenMonster species</title>
<style>
  body{margin:0;background:#17181b;color:#e9eaee;font-family:"Segoe UI","PingFang SC",sans-serif}
  table{border-collapse:collapse}
  th{font-size:11px;font-weight:600;opacity:.55;padding:8px 6px;text-align:left;white-space:nowrap}
  th.rowhead{opacity:.85;font-size:12px;padding-right:14px;width:52px}
  td{padding:4px 6px;vertical-align:top}
  .slot{width:300px}
  caption{caption-side:top;text-align:left;font-size:11px;opacity:.45;padding:10px 6px 2px;letter-spacing:.4px}
</style></head><body>
<table>
  <caption>六物种 × 三档成长（暗色主题，真实渲染路径）</caption>
  <thead><tr><th></th>${header}</tr></thead>
  <tbody>${rows}</tbody>
</table>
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
window.requestAnimationFrame = cb => { frames += 1; if (frames > 400) return 0; return setTimeout(() => cb(performance.now() + frames * 16), 0) }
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
const BANDS = ${JSON.stringify(FORMS.map(f => f.at))}
const speciesIndex = ${JSON.stringify(Object.fromEntries(SPECIES.map((s, i) => [s.id, i])))}
function mountOne(host, tokens, speciesId) {
  HOOKS.slots = []
  try {
    localStorage.clear()
    localStorage.setItem('tokenmonster.species', String(speciesIndex[speciesId]))
  } catch (e) {}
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
  const stage = Number(host.dataset.stage)
  const next = BANDS[stage + 1]
  mountOne(host, next ? BANDS[stage] + Math.round((next - BANDS[stage]) * 0.2) : BANDS[stage] + 1000, host.dataset.species)
})
</script>
</body></html>`

mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/species.html', import.meta.url), html)
console.log('species gallery written', html.length)
