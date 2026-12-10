// Builds a mock dsh window so the roaming stage can be inspected headlessly.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>TokenMonster · 消息区游弋</title>
<style>
  html,body{margin:0;height:100%;font-family:"Segoe UI","PingFang SC",sans-serif;background:#17181b;color:#e9eaee}
  .app{display:flex;height:100%}
  .side{width:210px;border-right:1px solid #24262b;padding:14px;font-size:12px;color:#8a8f99}
  .side b{display:block;color:#e9eaee;font-weight:600;margin-bottom:10px;font-size:13px}
  .side span{display:block;padding:6px 8px;border-radius:7px;margin-bottom:2px}
  .side span.on{background:#22252b;color:#e9eaee}
  .main{flex:1;display:flex;flex-direction:column;min-width:0}
  .head{height:44px;display:flex;align-items:center;gap:8px;padding:0 18px;font-size:12.5px;color:#c9ccd4;border-bottom:1px solid #22242a}
  .head .tab{padding:4px 9px;border-radius:6px;background:#22252b}
  .thread{flex:1;overflow:auto;padding:26px 34px;position:relative}
  .msg{max-width:520px;margin:0 0 18px auto;background:#242832;border-radius:12px;padding:9px 13px;font-size:12.5px;width:fit-content}
  .msg.me{background:#2b3f52}
  .composer{margin:0 24px 18px;border:1px solid #2c2f36;border-radius:16px;padding:12px 14px;font-size:12.5px;color:#7d838d;display:flex;justify-content:space-between}
  .composer .send{width:26px;height:26px;border-radius:50%;background:#3a3f49}
  .note{position:fixed;left:0;right:0;bottom:6px;text-align:center;font-size:10.5px;color:#4d525b}
  body.light{background:#fff;color:#1c1d21}
  body.light .side{border-right-color:#e6e6ea;color:#8b8f98}
  body.light .side b{color:#1c1d21}
  body.light .side span.on{background:#f1f2f5;color:#1c1d21}
  body.light .head{border-bottom-color:#eceef2;color:#5b6069}
  body.light .head .tab{background:#f1f2f5}
  body.light .msg{background:#f4f5f8}
  body.light .msg.me{background:#e8edf6}
  body.light .composer{border-color:#e3e5ea;color:#8b8f98}
  body.light .composer .send{background:#dfe3ea}
  body.light .note{color:#b4b8c0}
</style></head>
<body>
<div class="app">
  <aside class="side"><b>deepseek HARNESS</b><span class="on">新会话</span><span>插件</span><span>插件市场</span><span>自动化任务</span><span>工作台</span><span>更多</span><hr style="border:0;border-top:1px solid #24262b;margin:10px 0"><span>你好（刚刚）</span><span>你好</span></aside>
  <div class="main">
    <div class="head"><span class="tab">对话</span><span class="tab">轨迹</span><span style="opacity:.5">⋯</span></div>
    <div class="thread" data-conversation-scroll id="thread">
      <div class="msg me">你好</div>
      <div class="msg">处理失败<br><span style="opacity:.5">本轮运行失败 · Connection error.</span></div>
      <div class="msg me">帮我把生物放到消息区里游</div>
      <div class="msg">正在按消息区矩形裁剪，并让它在正文区里巡游。</div>
    </div>
    <div class="composer"><span>发消息或创建任务，/ 调用命令，@ 文件或对话</span><span class="send"></span></div>
  </div>
</div>
<div class="note" id="note">模拟窗口 · 生物应被裁剪在消息区内</div>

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
      if (el) parent.replaceChild(fresh, el); else parent.appendChild(fresh)
      el = fresh
    }
    applyProps(el, node.props)
    if (node.props && node.props.dangerouslySetInnerHTML) return
    patch(el, node.children)
  })
  while (parent.childNodes.length > nodes.length) parent.removeChild(parent.lastChild)
}
let Component = null
window.__ModuleLoader__ = {
  load(spec) {
    const plugin = spec.factory(name => (name === 'react' ? React : null))
    window.__tm = plugin.__internals
    plugin.apply({
      slots: { inject: (k, fn) => fn(), register: (options, component) => { if (options.id === 'tokenmonster.stage') Component = component } },
      effect: fn => fn(),
      inject: (d, cb) => cb({
        commandUi: { register: () => () => {} },
        shortcuts: { register: () => () => {} },
        effect: fn => fn(),
      }),
    })
  },
}
</script>
<script>${source.replace(/<\/script>/g, '<\\/script>')}</script>
<script>
const params = new URLSearchParams(location.search)
if (params.get('theme') === 'light') document.body.classList.add('light')
const tokens = Number(params.get('tokens') || 0)
window.__tm.setTokens(tokens)
if (params.get('paused') === '1') window.__tm.setEnabled(false)
if (params.get('species')) window.__tm.setSpecies(params.get('species'))

const host = document.createElement('div')
document.body.appendChild(host)

const render = () => {
  HOOKS.cursor = 0
  HOOKS.effects = []
  patch(host, expand(Component({})))
  HOOKS.effects.forEach(i => HOOKS.slots[i].fn())
}
rerender = render
render()
if (params.get('feed') === '1') setTimeout(() => window.__tm.setFeed(), 1200)
</script>
</body></html>`

mkdirSync(new URL('../_preview/', import.meta.url), { recursive: true })
writeFileSync(new URL('../_preview/stage.html', import.meta.url), html)
console.log('stage preview written', html.length)
