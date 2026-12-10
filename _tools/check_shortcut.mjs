// check_shortcut — the display toggle answers to a key, through the host's
// own shortcut registry.
//
// Why this gate exists
// --------------------
// The creature's visibility is a product feature with exactly one switch.
// Until 2.11.0 that switch lived in the slash menu only, so hiding the
// creature meant opening the command panel. The key is now registered with
// the host's shortcut registry, which means it has to survive three things
// that are all outside this repo:
//
//   1. the host's arbitration rules — the binding must be one the web build
//      actually admits (isWebBindingAllowed);
//   2. the host's default catalogue — the registry THROWS when two commands
//      claim the same key, so a default that overlaps a host default would
//      break the plugin at load time, in the app, not in a test;
//   3. the creature's own state — the key must flip the same switch the
//      slash menu flips, and it must persist.
//
// The gate loads the shipped source in a sandbox, captures what the plugin
// registers with the shortcut service, and checks those three things.
// _tools/falsify_shortcut.mjs breaks the registration on purpose and shows
// this gate going red.
//
// Usage: node _tools/check_shortcut.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

/**
 * The host's registered default bindings.
 *
 * Transcribed from the desktop build (dsh-desktop-main, dsh 0.2.1-rc.5):
 *   sidebar.left.toggle    primary+KeyB            web: primary+alt+KeyB
 *   sidebar.right.toggle   primary+alt+KeyB        web: primary+shift+KeyB
 *   browser.new            primary+KeyT            web: primary+alt+KeyT
 *   workspace.files        primary+KeyP            web: primary+alt+KeyP
 *   workspace.openLocal    primary+alt+KeyO        web: primary+shift+KeyO
 *   terminal.new           control+Backquote       (all profiles)
 *   pane.split             primary+Backslash
 *   pane.fullscreen.toggle primary+alt+Enter
 *   page.close / page.next primary+KeyW / KeyR     web: primary+alt+…
 *
 * The fixed (read-only) actions reserve Enter, Escape, Slash, Comma, Period,
 * ArrowUp, ArrowDown and Digit2.
 *
 * The registry rejects an overlapping default when it registers, so this
 * table is what keeps a typo from shipping a key that cannot register.
 * Re-read it when the host upgrades.
 */
const HOST_DEFAULTS = [
  ['sidebar.left.toggle', 'desktop', 'KeyB', ['primary']],
  ['sidebar.left.toggle', 'web', 'KeyB', ['primary', 'alt']],
  ['sidebar.right.toggle', 'desktop', 'KeyB', ['primary', 'alt']],
  ['sidebar.right.toggle', 'web', 'KeyB', ['primary', 'shift']],
  ['browser.new', 'desktop', 'KeyT', ['primary']],
  ['browser.new', 'web', 'KeyT', ['primary', 'alt']],
  ['workspace.files', 'desktop', 'KeyP', ['primary']],
  ['workspace.files', 'web', 'KeyP', ['primary', 'alt']],
  ['workspace.openLocal', 'desktop', 'KeyO', ['primary', 'alt']],
  ['workspace.openLocal', 'web', 'KeyO', ['primary', 'shift']],
  ['terminal.new', 'desktop', 'Backquote', ['control']],
  ['terminal.new', 'web', 'Backquote', ['control']],
  ['pane.split', 'desktop', 'Backslash', ['primary']],
  ['pane.split', 'web', 'Backslash', ['primary']],
  ['pane.fullscreen.toggle', 'desktop', 'Enter', ['primary', 'alt']],
  ['pane.fullscreen.toggle', 'web', 'Enter', ['primary', 'alt']],
  ['page.close', 'desktop', 'KeyW', ['primary']],
  ['page.close', 'web', 'KeyW', ['primary', 'alt']],
  ['page.next', 'desktop', 'KeyR', ['primary']],
  ['page.next', 'web', 'KeyR', ['primary', 'alt']],
]

/**
 * The web build's admission rule, transcribed from the host's
 * isWebBindingAllowed (dsh-client-shortcuts): on windows/macos three or
 * more modifiers are admitted, and two modifiers are admitted when they
 * include the platform's primary plus alt or shift; every other profile
 * admits three fixed combinations only.
 */
function webBindingAllowed(binding, platform) {
  if (binding.secondCode !== undefined) return false
  if (platform === 'windows' || platform === 'macos') {
    if (binding.modifiers.length >= 3) return true
    const primary = platform === 'macos' ? 'meta' : 'control'
    if (binding.modifiers.length === 2 && binding.modifiers.includes(primary)) {
      return binding.modifiers.includes('alt') || binding.modifiers.includes('shift')
    }
  }
  return false
}

const failures = []
const note = (label, ok, detail) => {
  if (!ok) failures.push(`${label}: ${detail}`)
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}

// ------------------------------------------------------------ the sandbox
function makeStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    dump: () => Object.fromEntries(map),
  }
}

function load(storage, language = 'zh-CN') {
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useEffect: () => {},
    useRef: value => ({ current: value }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
  }
  let plugin = null
  const sandbox = {
    window: {
      __ModuleLoader__: { load: spec => { plugin = spec.factory(name => (name === 'react' ? React : null)) } },
      localStorage: storage,
      devicePixelRatio: 2,
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      removeEventListener() {},
    },
    document: {
      hidden: false,
      addEventListener() {},
      removeEventListener() {},
      documentElement: {},
      querySelector: () => null,
    },
    navigator: { language },
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    ResizeObserver: function ResizeObserver() { this.observe = () => {}; this.disconnect = () => {} },
    Math,
    Number,
    String,
    Map,
    Set,
    Float32Array,
    JSON,
    console,
    parseInt,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)

  const shortcuts = []
  const commands = []
  plugin.apply({
    slots: {
      inject: (key, fn) => fn(),
      register: (options, component) => ({ options, component }),
    },
    effect: fn => fn(),
    inject: (deps, callback) =>
      callback({
        commandUi: {
          register: contribution => {
            commands.push(contribution)
            return () => {}
          },
        },
        shortcuts: {
          register: command => {
            shortcuts.push(command)
            return () => {}
          },
        },
        effect: fn => fn(),
      }),
  })
  return { plugin, api: plugin.__internals, shortcuts, commands }
}

console.log('check_shortcut — the display toggle answers to a key\n')

const storage = makeStorage()
const { api, shortcuts, commands } = load(storage)

// ------------------------------------------------- 1. the registration
note('exactly one shortcut command is registered', shortcuts.length === 1, `${shortcuts.length} registered`)
const command = shortcuts[0]
if (!command) {
  console.log('\ncheck_shortcut FAILED (1)\n  · no shortcut command was registered')
  process.exit(1)
}

note('the command has a stable id', command.id === 'tokenmonster.toggle', `id = ${command.id}`)
note('the command carries a label', typeof command.label === 'function' && command.label().length > 0, `label = ${JSON.stringify(command.label())}`)
note(
  'the label names the creature',
  command.label().includes('TokenMonster'),
  `label = ${JSON.stringify(command.label())}`,
)
note(
  'the command is searchable by name',
  Array.isArray(command.aliases) && command.aliases.includes('tokenmonster'),
  `aliases = ${JSON.stringify(command.aliases)}`,
)

// ------------------------------------------------- 2. the default keys
const defaults = command.defaults || {}
const profiles = Object.keys(defaults).sort()
note(
  'every desktop profile has a default',
  ['desktop:linux', 'desktop:macos', 'desktop:windows'].every(p => profiles.includes(p)),
  `profiles = ${JSON.stringify(profiles)}`,
)
note(
  'the web build has a default too',
  ['web:macos', 'web:windows'].every(p => profiles.includes(p)),
  `profiles = ${JSON.stringify(profiles)}`,
)
note(
  'the web:linux profile carries no default',
  !profiles.includes('web:linux'),
  'the host admits only three fixed combos there — a default would be rejected',
)

const desktopBinding = defaults['desktop:windows']
note(
  'the desktop default is Ctrl+Alt+M',
  desktopBinding &&
    desktopBinding.code === 'KeyM' &&
    desktopBinding.modifiers.length === 2 &&
    desktopBinding.modifiers.includes('primary') &&
    desktopBinding.modifiers.includes('alt'),
  `got ${JSON.stringify(desktopBinding)}`,
)

for (const profile of ['web:macos', 'web:windows']) {
  const binding = defaults[profile]
  note(
    `the ${profile} default is admitted by the web build`,
    binding ? webBindingAllowed(binding, profile.split(':')[1]) : false,
    `got ${JSON.stringify(binding)}`,
  )
}

// ------------------------------------------------- 3. no collision
const key = binding => `${binding.code}+${[...binding.modifiers].sort().join('+')}`
for (const [profile, binding] of Object.entries(defaults)) {
  const runtime = profile.split(':')[0]
  const clash = HOST_DEFAULTS.filter(
    ([, hostRuntime, code, modifiers]) =>
      hostRuntime === runtime &&
      code === binding.code &&
      [...modifiers].sort().join('+') === [...binding.modifiers].sort().join('+'),
  )
  note(
    `${profile} does not collide with a host default`,
    clash.length === 0,
    clash.length === 0 ? key(binding) : `clashes with ${clash.map(c => c[0]).join(', ')}`,
  )
}

// ------------------------------------------------- 4. it flips the creature
const before = api.isEnabled()
const resolution = command.resolve({ region: 'page', modal: null, target: null })
note('the command resolves to an action', resolution && resolution.status === 'handled', `status = ${resolution && resolution.status}`)
if (resolution && resolution.status === 'handled') {
  resolution.run()
  const after = api.isEnabled()
  note('the key flips the creature', after === !before, `enabled ${before} → ${after}`)
  note(
    'the new state is persisted',
    storage.dump()['tokenmonster.enabled'] === String(after),
    `tokenmonster.enabled = ${JSON.stringify(storage.dump()['tokenmonster.enabled'])}`,
  )
  resolution.run()
  note('flipping back works too', api.isEnabled() === before, `enabled ${after} → ${api.isEnabled()}`)
} else {
  note('the key flips the creature', false, 'the command never resolved to an action')
}

// ------------------------------------------------- 5. the panel survives
note(
  'the slash menu still carries the toggle',
  commands.length === 1 && commands[0].name === 'tokenmonster',
  `${commands.length} command contributions`,
)

// ------------------------------------------------- 6. the english label
// The label is what the host's cheatsheet shows, and the host reads it
// through the same function every time it repaints — so the English
// dictionary has to be wired too, not just present in the source.
const english = load(makeStorage(), 'en-US')
note(
  'the english label is wired too',
  english.shortcuts.length === 1 &&
    english.shortcuts[0].label() === 'Show / hide TokenMonster',
  `label = ${JSON.stringify(english.shortcuts[0] && english.shortcuts[0].label())}`,
)

console.log('')
if (failures.length) {
  console.log(`check_shortcut FAILED (${failures.length})`)
  for (const line of failures) console.log(`  · ${line}`)
  process.exit(1)
}
console.log('check_shortcut PASSED')
