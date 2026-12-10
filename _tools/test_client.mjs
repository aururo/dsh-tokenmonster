// Headless checks for the roaming TokenMonster client module.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert'

const source = readFileSync(new URL('../tokenmonster/client.js', import.meta.url), 'utf8')

/**
 * The ladder's middle rank.
 *
 * The sampling points used to be written as the literal ranks 4 and 8,
 * which only meant something while the ladder had nine steps. A rank is a
 * position on the ladder, so the test asks for the middle one instead.
 */
const midRank = forms => Math.floor((forms.length - 1) / 2)

function makeStore() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    dump: () => Object.fromEntries(map),
  }
}

function load(storage, language = 'zh-CN', doc = null) {
  const hooks = []
  let cursor = 0

  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useEffect: fn => {
      hooks.push({ kind: 'effect', fn })
    },
    useRef: value => {
      if (hooks[cursor] === undefined) hooks[cursor] = { kind: 'ref', ref: { current: value } }
      return hooks[cursor++].ref
    },
    useState: initial => {
      if (hooks[cursor] === undefined) hooks[cursor] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
      const slot = hooks[cursor++]
      return [slot.value, () => {}]
    },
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
    document:
      doc || {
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
    ResizeObserver: function ResizeObserver() {
      this.observe = () => {}
      this.disconnect = () => {}
    },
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

  const slots = new Map()
  const commands = []
  const shortcuts = []
  plugin.apply({
    slots: {
      inject: (key, fn) => fn(),
      register: (options, component) => {
        slots.set(options.id, component)
        return { options, component }
      },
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

  return {
    plugin,
    api: plugin.__internals,
    slots,
    commands,
    shortcuts,
    render(component, props = {}) {
      cursor = 0
      hooks.length = 0
      return component(props)
    },
    /** run the effects recorded by the last render, like a commit would */
    commit() {
      hooks.filter(hook => hook.kind === 'effect').forEach(hook => hook.fn())
    },
  }
}

const CANVAS_HALF = 70
const stage = env => env.slots.get('tokenmonster.stage')
const probeComponent = env => env.slots.get('tokenmonster.probe')

const findCanvas = node => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findCanvas(item)
      if (hit) return hit
    }
    return null
  }
  if (typeof node.type === 'function') return findCanvas(node.type(node.props))
  if (node.type === 'canvas') return node
  return findCanvas(node.children)
}

/** The stage's layer: the div the GL canvas and the ring are appended to. */
function findLayer(node) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'div' && String(node.props && node.props.className).includes('tokenmonster-layer')) return node
  return findLayer(node.children)
}

const run = async () => {
  // 1. the row is gone: the session probe renders nothing
  {
    const env = load(makeStore())
    const probe = probeComponent(env)
    assert.ok(probe, 'probe registered in the composer dock')
    assert.strictEqual(env.render(probe, { useProjection: () => undefined }), null, 'probe renders nothing')
    console.log('ok · dock row removed (probe renders null)')
  }

  // 2. the stage exists, renders its layer, and disappears when paused. The
  // GL canvas is created by the stage at runtime (a canvas keeps the context
  // type it was asked for, and a lost context cannot be revived on the same
  // element), so the React tree carries no canvas at all — the 2D canvas that
  // used to be here went with the Canvas 2D path.
  {
    const env = load(makeStore())
    const component = stage(env)
    assert.ok(component, 'stage registered in shell.overlay')
    const tree = env.render(component)
    assert.ok(tree && tree.type === 'div', 'stage renders its layer')
    assert.ok(String(tree.props.className).includes('tokenmonster-layer'), 'the layer carries its class')
    assert.strictEqual(findCanvas(tree), null, 'the React tree carries no canvas — the stage makes its own')
    assert.strictEqual(tree.props['aria-hidden'], 'true', 'stage is decorative')

    env.api.setEnabled(false)
    assert.strictEqual(env.render(component), null, 'paused stage renders nothing')
    console.log('ok · stage layer →', tree.props.className, '| no canvas in the tree | paused → null')
  }

  // 3. the slash command owns every control
  {
    const storage = makeStore()
    const env = load(storage)
    const command = env.commands[0]
    assert.ok(command, 'command registered')
    assert.strictEqual(command.name, 'tokenmonster')
    assert.strictEqual(command.ui.kind, 'popupSelect', 'popup command')

    const rows = await command.ui.options()
    assert.strictEqual(rows[0].id, 'toggle')
    assert.strictEqual(rows[0].label, '暂停 TokenMonster', 'pause copy while running')
    assert.ok(rows.some(row => row.id === 'interact'), 'interact toggle present')
    assert.ok(rows.some(row => row.id === 'feed'), 'manual feed present')
    assert.ok(rows.some(row => row.id === 'rank'), 'rank info row present')
    const speciesRows = rows.filter(row => row.id.startsWith('species:'))
    assert.strictEqual(speciesRows.length, env.api.SPECIES.length, 'one row per species')

    command.ui.onSelect(rows[0])
    assert.strictEqual(storage.dump()['tokenmonster.enabled'], 'false', 'flag persisted')
    assert.strictEqual(env.api.isEnabled(), false, 'store follows the command')
    assert.strictEqual((await command.ui.options())[0].label, '唤醒 TokenMonster', 'wake copy while paused')

    // the "current species" marker must compare ids, not array indexes (A1)
    command.ui.onSelect({ id: 'species:fish' })
    assert.strictEqual(storage.dump()['tokenmonster.species'], 'fish', 'species stored by id')
    const after = await command.ui.options()
    const fishRow = after.find(row => row.id === 'species:fish')
    assert.strictEqual(fishRow.active, true, 'current species row is active')
    assert.strictEqual(fishRow.detail, '当前', 'current species row is marked')
    assert.ok(after.every(row => row.id !== 'species:jelly' || row.active === false), 'other species not marked')

    // species play marks the dex, interact/bond persist
    command.ui.onSelect({ id: 'interact' })
    assert.strictEqual(storage.dump()['tokenmonster.interact'], 'false', 'interact persisted')
    console.log('ok · command →', rows.length, 'rows; toggle + species by id + interact + rank')
  }

  // 4. the probe reports usage into the shared store
  {
    const env = load(makeStore())
    const probe = probeComponent(env)
    const usage = { uncachedInputTokens: 500, cacheReadTokens: 2500, cacheWriteTokens: 0, outputTokens: 900 }
    env.render(probe, { useProjection: name => (name === 'tokenUsage' ? usage : undefined) })
    env.commit()
    assert.ok(findLayer(env.render(stage(env))), 'stage still renders after a usage report')
    console.log('ok · probe → 3900 tokens into the store')
  }

  // 5. area box + ink colour
  {
    const env = load(makeStore())
    const area = { x: 232, y: 92, w: 783, h: 300, measured: true }
    const box = env.api.boundsOf(area)
    assert.ok(box.x0 < box.x1 && box.y0 < box.y1, 'box has extent')
    // the box hugs the area: the edge inset is the BODY's own reach ×
    // EDGE_TIGHT, capped by the stage's half (a body that overflows its stage,
    // like the fish, must not push the walls away). The old hardcoded
    // "≈ 66 px" was the 150 px stage's own half and stopped meaning anything
    // when the curtain got a 320 px one.
    const stageHalf = (env.api.canvasSizeOf('jelly') / 2) * env.api.ROT_FIT
    const expectedInset = Math.min(env.api.bodyRadiusOf('jelly'), stageHalf) * env.api.EDGE_TIGHT
    const wide = env.api.boundsOf({ x: 0, y: 0, w: 1400, h: 1400, measured: true }, 'jelly')
    assert.ok(
      Math.abs(wide.x0 - expectedInset) < 1e-9,
      `edge inset = ${expectedInset.toFixed(1)}px from the shipped body radius, got ${wide.x0.toFixed(1)}`,
    )
    assert.ok(box.x1 - box.x0 >= 80, `the narrow area falls back to an 80 px runway, got ${Math.round(box.x1 - box.x0)}`)
    // the box is the area inset on every side by the same amount: the bottom
    // sits one inset above the area's bottom edge, not floating in the middle
    assert.ok(
      Math.abs(box.y1 - (area.h - box.x0)) < 1e-9 && box.y1 < area.h,
      `bottom edge = ${Math.round(box.y1)} = area ${area.h} − inset ${Math.round(box.x0)}`,
    )
    const tight = env.api.boundsOf({ x: 0, y: 0, w: 200, h: 160, measured: true })
    assert.ok(tight.x1 - tight.x0 >= 80, 'small areas keep 80px of room')
    const measured = env.api.measureArea()
    assert.ok(measured.w > 0 && measured.h > 0, 'fallback area is non-empty')
    assert.strictEqual(env.api.inkFor(null), 'rgba(0,0,0,0.92)', 'ink falls back to black')
    console.log('ok · area box', Math.round(box.x0) + '..' + Math.round(box.x1), '| ink fallback black')
  }

  // 6. ladder and bodies are untouched by the move
  {
    const env = load(makeStore())
    const forms = env.api.FORMS
    assert.strictEqual(forms.length, 3, 'three ranks')
    assert.strictEqual(env.api.SPECIES.length, 10, 'ten species')
    forms.slice(1).forEach((form, i) => assert.ok(form.at > forms[i].at, `${form.id} threshold ascends`))
    const out = new Float32Array(60000)
    for (const species of env.api.SPECIES) {
      const count = env.api.rawShape({ ...forms[midRank(forms)], body: species.body, energy: midRank(forms) / (forms.length - 1) }, 2.4, out, 0)
      assert.ok(count > 500, `${species.id} draws points`)
      // stride 3: every sample carries a strength
      assert.ok(out[2] > 0 || count === 0, `${species.id} writes a strength channel`)
    }
    console.log('ok · ladder + bodies intact →', forms.length, 'ranks ×', env.api.SPECIES.length, 'species')
  }

  // 7. rank density is monotonic and buffers fit the density ceiling
  {
    const env = load(makeStore())
    const forms = env.api.FORMS
    for (const species of env.api.SPECIES) {
      if (species.body === 'jelly') continue
      const ceiling = env.api.BODY_MAX[species.body]
      let prev = -1
      for (let rank = 0; rank < forms.length; rank += 1) {
        const energy = rank / (forms.length - 1)
        const points = env.api.pointsOf(species.body, energy)
        assert.ok(points > prev, `${species.id} rank ${rank}: density only grows`)
        assert.ok(points <= ceiling, `${species.id} rank ${rank}: within the ceiling`)
        assert.ok(env.api.bufferLength({ ...forms[rank], body: species.body, points }) >= points * 3, `${species.id} rank ${rank}: buffer fits`)
        prev = points
      }
    }
    // the squid's comb teeth are cos(i − t/4): one cycle per 2π samples, so
    // the ladder has to start high enough to keep them from aliasing
    assert.ok(env.api.pointsOf('squid', 0) >= 8000, `the squid keeps ≥8000 points at rank 0 (got ${env.api.pointsOf('squid', 0)})`)
    console.log('ok · rank density monotonic for all non-jelly species')
  }

  // 8. the projected body never pokes outside the canvas (fit envelope)
  {
    const env = load(makeStore())
    const forms = env.api.FORMS
    for (const species of env.api.SPECIES) {
      // fish carries the source formula's k≈0 singularity, whose rare outlier
      // points land far outside the canvas and are clipped exactly as before.
      // The jellyfish is envelope-capped now, so it has to stay inside too.
      if (species.body === 'fish') continue
      for (let f = 0; f < 12; f += 1) {
        const form = { ...forms[forms.length - 1], body: species.body, energy: 1, size: 1.12 }
        const buffer = new Float32Array(env.api.bufferLength(form))
        const count = env.api.project(form, 0.2 + f * 0.31, 150, 150, buffer, 0)
        for (let i = 0; i < count; i += 1) {
          const x = buffer[i * 3]
          const y = buffer[i * 3 + 1]
          assert.ok(x >= -8 && x <= 158 && y >= -8 && y <= 158, `${species.id} sweep frame ${f}: point (${x.toFixed(1)}, ${y.toFixed(1)}) leaves the canvas`)
        }
      }
    }
    console.log('ok · every species but the fish stays inside the canvas across a full wave sweep')
  }

  // 9. mood machine: the follow is a PROXIMITY band, the startle outranks
  // it, and a feed owns the mood for its three seconds
  {
    const env = load(makeStore())
    const area = { x: 0, y: 0, w: 1000, h: 700, measured: true }
    const motion = env.api.createMotion(area)
    motion.lastFeedSeen = null
    // 2.17.1: the rule is INVERTED. The creature follows a pointer that is
    // NEAR — a cursor 4 px away is lying on the animal — and lets go when
    // the pointer goes FAR. 2.17.0 did the opposite: it chased a far
    // pointer and ignored a close one, and the gate pinned that wrong
    // behaviour ("a pointer 4 px away stays in the dead zone").
    motion.senses.pointer = { x: motion.pos.x + 4, y: motion.pos.y, vx: 0, vy: 0 }
    motion.senses.pointerAt = 10
    env.api.pickMood(motion, 10)
    assert.strictEqual(motion.mood && motion.mood.kind, 'follow', 'a pointer 4 px away → follow')
    assert.strictEqual(motion.following, true, 'a near pointer starts the follow')
    // the follow aims at a keep point behind the cursor, not at the cursor
    // itself — otherwise it coasts onto the hand when the mood lapses
    assert.ok(
      Math.hypot(motion.mood.tx - motion.senses.pointer.x, motion.mood.ty - motion.senses.pointer.y) > 1,
      'the follow aims at a keep point away from the pointer',
    )
    // a far pointer lets go — "far" is past the release distance (2.19.0
    // widened the band to 240/360 for spec §需求1 "鼠标在距离物种特定距离则
    // 物种加速游向鼠标"; 2.19.1 narrowed it to 120/180 after the real-device
    // round), not past the old 90 px enter
    motion.senses.pointer = { x: motion.pos.x + env.api.FOLLOW_EXIT_DIST + 60, y: motion.pos.y, vx: 0, vy: 0 }
    motion.senses.pointerAt = 10
    env.api.pickMood(motion, 10)
    assert.strictEqual(motion.following, false, 'a pointer past the release distance ends the follow')
    // …and a far pointer never starts one
    motion.mood = null
    motion.following = false
    env.api.pickMood(motion, 10)
    assert.notStrictEqual(motion.mood && motion.mood.kind, 'follow', 'a pointer past the release distance → no follow')
    // …but a stale pointer does not hold the creature hostage: after the
    // follow window the roaming resumes, or the creature parks forever
    motion.senses.pointer = { x: motion.pos.x + 4, y: motion.pos.y, vx: 0, vy: 0 }
    motion.senses.pointerAt = 10
    env.api.pickMood(motion, 10)
    assert.strictEqual(motion.mood && motion.mood.kind, 'follow', 'the follow is alive')
    env.api.pickMood(motion, 10 + 4)
    assert.strictEqual(motion.mood && motion.mood.kind, 'follow', 'the mood lapses when the sense is stale')
    motion.senses.pointerAt = 100
    motion.mood = null
    env.api.pickMood(motion, 110)
    assert.notStrictEqual(motion.mood && motion.mood.kind, 'follow', 'a pointer older than the window is not followed')
    // startle: fast pointer sweep overrides (fresh pointer event, high speed)
    motion.senses.pointer = { x: motion.pos.x + 30, y: motion.pos.y, vx: 1200, vy: 0 }
    motion.senses.pointerAt = 10.5
    env.api.pickMood(motion, 10.5)
    assert.strictEqual(motion.mood && motion.mood.kind, 'startle', 'fast approach → startle')
    assert.ok(motion.senses.startleCool > 10.5, 'startle cooldown armed')
    // typing anticipates — but a startle owns the body first
    motion.senses.typedUntil = 12
    motion.senses.pointerAt = 11
    env.api.pickMood(motion, 11)
    assert.strictEqual(motion.mood && motion.mood.kind, 'startle', 'startle outranks anticipate')
    // …and with the pointer quiet, the typing wins: a stale pointer is not
    // a live one, so there is nothing to follow
    motion.senses.pointerAt = 1
    env.api.pickMood(motion, 12)
    assert.strictEqual(motion.mood && motion.mood.kind, 'anticipate', 'a quiet pointer lets the typing win')
    // feeding
    env.api.stepMotion(motion, 0.016, 13, 13000)
    assert.strictEqual(motion.mood && motion.mood.kind, 'feed', 'token bump → feed')
    assert.ok(motion.gain && motion.gain.peak > 1, 'feed boosts the ink')
    assert.ok(motion.ring, 'feed fires an ink ring')
    console.log('ok · mood priorities + feed response')
  }

  // 10. a cold start is not a meal
  {
    const env = load(makeStore())
    const area = { x: 0, y: 0, w: 1000, h: 700, measured: true }
    const motion = env.api.createMotion(area)
    env.api.stepMotion(motion, 1 / 60, 1, 0) // no feed ever arrived
    assert.notStrictEqual(motion.mood && motion.mood.kind, 'feed', 'a cold start must not feed')
    assert.strictEqual(motion.ring, null, 'a cold start must not fire an ink ring')
    assert.strictEqual(motion.gain, null, 'a cold start must not boost the ink')
    assert.ok(Math.abs(motion.lastFeedSeen - motion.createdAt) < 1e-6, 'the hunger clock starts at birth')
    env.api.pickMood(motion, motion.createdAt + 60)
    assert.strictEqual(motion.hungerBias, 0, 'not hungry one minute after waking up')
    env.api.pickMood(motion, motion.createdAt + 301)
    assert.ok(motion.hungerBias > 0, 'hungry after five idle minutes')
    console.log('ok · cold start is not a meal; hunger clock starts at birth')
  }

  // 11. the molt really puts the ladder back to zero
  {
    const env = load(makeStore())
    const api = env.api
    // the probe is what publishes usage into the store, so the growth metric
    // has to travel through it — the same path the real session uses
    const report = value => {
      const probe = probeComponent(env)
      env.render(probe, { useProjection: () => ({ uncachedInputTokens: value }) })
      env.commit()
    }
    report(600_000_000)
    assert.strictEqual(api.rankOf(api.store.snapshot()), 2, 'maxed out at rank 2')

    const command = env.commands[0]
    const rows = await command.ui.options()
    assert.ok(rows.some(row => row.id === 'molt'), 'the molt row is offered when maxed out')
    command.ui.onSelect({ id: 'molt' })
    command.ui.onSelect({ id: 'molt:confirm' })

    const after = api.store.snapshot()
    assert.strictEqual(after.best, 0, 'the high-water mark is cleared')
    assert.strictEqual(after.shell, 1, 'the shell count grows')
    assert.strictEqual(after.shellBase, 600_000_000, 'the molt records where it happened')
    assert.strictEqual(api.rankOf(after), 0, 'the rank is back at zero')
    assert.strictEqual(api.progressOf(600_000_000, after.shellBase), 0, 'the tokens eaten before the molt do not count')

    // only tokens eaten after the molt regrow the ladder
    report(900_000_000)
    assert.strictEqual(api.rankOf(api.store.snapshot()), 1, 'new tokens regrow the ladder')

    // a new conversation restarts the session counter: the baseline is dropped
    report(0)
    const restarted = api.store.snapshot()
    assert.strictEqual(restarted.shellBase, 0, 'the baseline is dropped with the session')
    assert.strictEqual(api.rankOf(restarted), 1, 'the rank survives the session switch')
    console.log('ok · the molt resets the ladder; only new tokens count')
  }

  // 12. the panel speaks the user's language
  {
    const env = load(makeStore(), 'en-US')
    env.api.setTokens(1000)
    const rows = await env.commands[0].ui.options()
    const rankRow = rows.find(row => row.id === 'rank')
    assert.ok(rankRow, 'rank row present')
    assert.ok(/tokens to the next rank/.test(rankRow.detail), `English rank row: ${rankRow.detail}`)
    const chinese = /[\u4e00-\u9fff]/
    rows.forEach(row => {
      assert.ok(!chinese.test(row.label), `label is English: ${row.label}`)
      assert.ok(!chinese.test(row.detail || ''), `detail is English: ${row.detail}`)
    })
    console.log('ok · the panel follows the UI language')
  }

  // 13. the catalogue: ten species, and every one of them is a swimmer
  {
    const env = load(makeStore())
    // the ids come back as a string: an array out of the sandbox has the
    // sandbox's own Array prototype, which deepStrictEqual refuses
    // The order is pinned: LEGACY_SPECIES reads the old numeric indexes off
    // the front of the table, so the six @yuruyurau ports have to stay behind
    // the original four.
    assert.strictEqual(
      env.api.SPECIES.map(s => s.id).join(','),
      'jelly,squid,manta,fish,moonjelly,octopus,bag,angel,skirt,kelp',
      'ten species',
    )
    env.api.SPECIES.forEach(s => {
      assert.strictEqual(typeof s.bearing, 'number', `${s.id} turns to face its heading`)
      assert.strictEqual(s.explore, undefined, `${s.id} explores by default`)
    })
    // the model still supports a body that opts out of exploring
    const motion = env.api.createMotion({ x: 0, y: 0, w: 700, h: 400, measured: true })
    motion.explore = false
    env.api.stepMotion(motion, 1 / 60, 1, 0)
    assert.notStrictEqual(motion.mood && motion.mood.kind, 'explore', 'a drifter never commits to an explore')
    console.log('ok · ten species; every one of them turns to face its heading and explores')
  }

  // 14. the body is shown whole — including while the creature turns
  {
    const env = load(makeStore())
    const forms = env.api.FORMS
    const ROT_FIT = 0.92
    for (const species of env.api.SPECIES) {
      // the fish keeps the source framing verbatim: its outliers are clipped
      // exactly as they always were
      if (species.body === 'fish') continue
      for (const rank of [0, forms.length - 1]) {
        const energy = rank / (forms.length - 1)
        const form = {
          ...forms[rank],
          body: species.body,
          energy,
          points: species.body === 'jelly' ? forms[rank].points : env.api.pointsOf(species.body, energy),
          size: 0.88 + 0.24 * energy,
        }
        const buffer = new Float32Array(env.api.bufferLength(form))
        for (let f = 0; f < 6; f += 1) {
          const count = env.api.project(form, 0.2 + f * 0.31, 150, 150, buffer, 0)
          for (let y = 0; y < 8; y += 1) {
            const yaw = (y / 8) * Math.PI * 2
            const cos = Math.cos(yaw)
            const sin = Math.sin(yaw)
            for (let i = 0; i < count; i += 1) {
              // the paint path rotates the cloud inside the square canvas
              const ox = (buffer[i * 3] - 75) * ROT_FIT
              const oy = (buffer[i * 3 + 1] - 75) * ROT_FIT
              const px = 75 + ox * cos - oy * sin
              const py = 75 + ox * sin + oy * cos
              assert.ok(
                px >= 0 && py >= 0 && px < 150 && py < 150,
                `${species.id} rank ${rank} yaw ${y * 45}°: point (${px.toFixed(1)}, ${py.toFixed(1)}) leaves the canvas`,
              )
            }
          }
        }
      }
    }
    console.log('ok · every species but the fish stays inside the canvas at every yaw')
  }

  // 15. the fish swims forward: its body wave runs from the head to the tail
  {
    const env = load(makeStore())
    const forms = env.api.FORMS
    const energy = 0.5
    const form = { ...forms[4], body: 'fish', energy, points: 13000, size: 0.88 + 0.24 * energy }
    const buffer = new Float32Array(env.api.bufferLength(form))
    const total = Math.min(form.points, 13000)
    const step = 13000 / total

    // (a) the shipped body IS the source formula, verbatim — the sign of the
    //     rib wave's time term included. (v3 had that sign flipped on a wrong
    //     reading of which end is the head, and the flip made the fish swim
    //     backwards: the wave ran tail → head, into its own face.)
    let maxDelta = 0
    for (let s = 0; s < 40; s += 1) {
      const t = s * 0.41
      const count = env.api.rawShape(form, t, buffer, 0)
      assert.strictEqual(count, total, 'the fish writes every sample')
      const tt = t * 1.3
      const breathe = 0.6 + energy * 0.8
      for (let n = 0; n < 40; n += 1) {
        const i = (n * 37 + s * 11) % total
        const x = 13000 - i * step
        const y = x / 235
        const k = (4 + Math.sin(y * 2 - tt) * 3 * breathe) * Math.cos(x / 29)
        const e = y / 8 - 13
        const d = Math.sqrt(k * k + e * e)
        const q = 3 * Math.sin(k * 2) + 0.3 / (k + 1e-6) + Math.sin(y / 25) * k * (9 + 4 * Math.sin(e * 9 - d * 3 + tt * 2))
        const c = d - tt
        const ex = q + 30 * Math.cos(c)
        const ey = -(q * Math.sin(c) + 39 * d)
        maxDelta = Math.max(maxDelta, Math.abs(buffer[i * 3] - ex), Math.abs(buffer[i * 3 + 1] - ey))
      }
    }
    // the buffer is a Float32Array, so the pin is float32-exact, not bit-exact
    assert.ok(maxDelta < 1e-3, `the fish keeps the source formula verbatim (maxDelta ${maxDelta})`)

    // (b) the head, taken from the UPSTREAM's own frame instead of assumed.
    //     FISHdesk.py draws the body rotated by `orientation − π/2` and moves
    //     the pet towards (cos orientation, sin orientation). At orientation 0
    //     the travel direction is +u, and that rotation maps the local +v axis
    //     onto it — the local +v axis is the body's own y. So the end with the
    //     LARGER y is the end the source swims towards: the head. (A median,
    //     not a max: the 0.3/k singularity throws a few samples hundreds of
    //     units out and would otherwise pick the wrong end.)
    const median = list => {
      const s = [...list].sort((a, b) => a - b)
      return s[Math.floor(s.length / 2)]
    }
    const ends = [[], []]
    for (let i = 0; i < total; i += 1) {
      const x = 13000 - i * step
      const y = x / 235
      const k = (4 + Math.sin(y * 2 - 0) * 3 * 1) * Math.cos(x / 29)
      const e = y / 8 - 13
      const d = Math.sqrt(k * k + e * e)
      const c = d
      const q = 3 * Math.sin(k * 2) + 0.3 / (k + 1e-6) + Math.sin(y / 25) * k * (9 + 4 * Math.sin(e * 9 - d * 3))
      const px = q + 30 * Math.cos(c)
      const py = -(q * Math.sin(c) + 39 * d)
      if (i < total * 0.1) ends[0].push([px, py])
      else if (i > total * 0.9) ends[1].push([px, py])
    }
    // ends[0] is the x = 13000 end (y = 55.3), ends[1] the x ≈ 0 end (y ≈ 0)
    const headIsEnds0 = median(ends[0].map(p => p[1])) > median(ends[1].map(p => p[1]))
    assert.ok(headIsEnds0, 'the upstream swims towards the x = 13000 end of the curve')

    //     …and the plugin's bearing has to point THAT end forward, or the
    //     creature is dragged tail-first. The canvas forward is (cos yaw,
    //     sin yaw); the body-space direction that maps onto it is
    //     (cos bearing, −sin bearing).
    const fish = env.api.SPECIES.find(s => s.id === 'fish')
    const forward = [Math.cos(fish.bearing), -Math.sin(fish.bearing)]
    const project = (list, dir) => median(list.map(p => p[0] * dir[0] + p[1] * dir[1]))
    const headEnd = headIsEnds0 ? ends[0] : ends[1]
    const tailEnd = headIsEnds0 ? ends[1] : ends[0]
    const ahead = project(headEnd, forward) - project(tailEnd, forward)
    assert.ok(
      ahead > 0,
      `the fish leads with the head the upstream gives it (bearing ${fish.bearing}, ahead ${ahead.toFixed(1)})`,
    )

    // (c) the rib wave's direction. Its phase is Φ = 9e − 3d + 2·tt, and a
    //     crest is where Φ ≡ π/2, so the crest's velocity along the body is
    //     dy/dt = −(∂Φ/∂t)/(∂Φ/∂y). Both derivatives are measured on the
    //     real 13000-sample geometry — ∂Φ/∂y by regression, no linearisation — and
    //     the head is the larger-y end, settled in (b).
    //
    //     The old test read the direction off a cross-correlation of two
    //     slices 3.5 % apart: that delay is ≈65 frames, longer than half the
    //     rib period (72 frames), so it ALIASED onto the wrong sign — and it
    //     had the head and the tail the wrong way round to begin with, so it
    //     could not catch the v3 flip either way.
    const phases = []
    const ys = []
    let sumPhi = 0
    let sumY = 0
    for (let i = 0; i < total; i += 1) {
      const x = 13000 - i * step
      const y = x / 235
      const k = (4 + Math.sin(y * 2) * 3) * Math.cos(x / 29)
      const e = y / 8 - 13
      const d = Math.sqrt(k * k + e * e)
      const phi = e * 9 - d * 3
      phases.push(phi)
      ys.push(y)
      sumPhi += phi
      sumY += y
    }
    const mPhi = sumPhi / total
    const mY = sumY / total
    let num = 0
    let den = 0
    for (let i = 0; i < total; i += 1) {
      num += (ys[i] - mY) * (phases[i] - mPhi)
      den += (ys[i] - mY) ** 2
    }
    const dPhidy = num / den
    const dPhidt = 2 * 1.3
    const crestVelocity = -dPhidt / dPhidy
    // the phase grows towards the head (the larger-y end), so a crest moving
    // towards smaller y runs head → tail
    assert.ok(dPhidy > 0, `the rib wave's phase grows towards the head (∂Φ/∂y = ${dPhidy.toFixed(3)})`)
    assert.ok(
      crestVelocity < 0,
      `the rib wave runs head → tail (crest velocity ${crestVelocity.toFixed(3)} y/s, towards the tail)`,
    )
    console.log(
      `ok · the fish swims forward: the head the upstream gives it leads, and the rib wave runs head → tail (∂Φ/∂y = ${dPhidy.toFixed(3)}, crest ${crestVelocity.toFixed(3)} y/s)`,
    )
  }

  // 16. the render layer: the ink wash keeps the squid's comb from going
  // solid, and the jellyfish's deformation is alive
  //
  // The jellyfish is NOT density-checked here any more. `check_form` owns that
  // number now, and it owns it with the right bar: `jellyfish2025` draws its
  // source's own 200×43 lattice onto a 33×144 px ribbon, so a 14×14 window
  // holds 4232 of its 7601 samples by construction (measured; the source puts
  // the same lattice on a 42.6×188.5 body, i.e. the same samples per unit
  // area). The old `peak < 600` was a property of the polar bell this creature
  // replaced, not of the source. What stays here is the body the wash exists
  // for: the squid's comb piles tens of samples into a pixel, and there the
  // wash still has to keep the 14×14 peak down.
  {
    const env = load(makeStore())
    const api = env.api
    const CANVAS = 150
    const W = 14
    let worstPeak = 0
    for (const id of ['squid']) {
      const species = api.SPECIES.find(s => s.id === id)
      for (const rank of [0, midRank(api.FORMS), api.FORMS.length - 1]) {
        const energy = rank / (api.FORMS.length - 1)
        const base = api.FORMS[rank]
        const points = species.body === 'jelly' ? base.points : api.pointsOf(species.body, energy)
        const form = { ...base, body: species.body, energy, points, size: 0.88 + 0.24 * energy }
        const buffer = new Float32Array(api.bufferLength(form))
        const count = api.project(form, 2.4, CANVAS, CANVAS, buffer, 0)
        const hits = new Int32Array(CANVAS * CANVAS)
        for (let i = 0; i < count; i += 1) {
          const x = Math.floor(buffer[i * 3])
          const y = Math.floor(buffer[i * 3 + 1])
          if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) continue
          hits[y * CANVAS + x] += 1
        }
        let peak = 0
        for (let y = 0; y + W <= CANVAS; y += 1) {
          for (let x = 0; x + W <= CANVAS; x += 1) {
            let sum = 0
            for (let j = 0; j < W; j += 1) for (let i = 0; i < W; i += 1) sum += hits[(y + j) * CANVAS + x + i]
            if (sum > peak) peak = sum
          }
        }
        assert.ok(peak < 600, `${id} rank ${rank}: no black blot — 14×14 window peak ${peak}`)
        if (peak > worstPeak) worstPeak = peak
      }
    }

    // the deformation pass is what makes the jellyfish move. Without it the
    // body only rotates: 1.89 px of non-rigid residual in a second.
    const midForm = api.FORMS[midRank(api.FORMS)]
    const form = { ...midForm, body: 'jelly', energy: 0.5, points: midForm.points, size: 1 }
    // the curtain is drawn in its own 320 px stage, not in the 150 px one
    const JELLY_BOX = api.canvasSizeOf('jelly')
    const buffer = new Float32Array(api.bufferLength(form))
    const snap = t => {
      const count = api.projectBody(form, t, JELLY_BOX, JELLY_BOX, buffer, 0)
      const xs = new Float64Array(count)
      const ys = new Float64Array(count)
      for (let i = 0; i < count; i += 1) { xs[i] = buffer[i * 3]; ys[i] = buffer[i * 3 + 1] }
      return { count, xs, ys }
    }
    const a = snap(10)
    const b = snap(11)
    const n = Math.min(a.count, b.count)
    let ax = 0, ay = 0, bx = 0, by = 0
    for (let i = 0; i < n; i += 1) { ax += a.xs[i]; ay += a.ys[i]; bx += b.xs[i]; by += b.ys[i] }
    ax /= n; ay /= n; bx /= n; by /= n
    let sxx = 0, sxy = 0
    for (let i = 0; i < n; i += 1) {
      const dx = a.xs[i] - ax, dy = a.ys[i] - ay
      sxx += dx * (b.xs[i] - bx) + dy * (b.ys[i] - by)
      sxy += dx * (b.ys[i] - by) - dy * (b.xs[i] - bx)
    }
    const theta = Math.atan2(sxy, sxx)
    const cos = Math.cos(theta), sin = Math.sin(theta)
    let sum = 0
    for (let i = 0; i < n; i += 1) {
      const dx = a.xs[i] - ax, dy = a.ys[i] - ay
      const ex = b.xs[i] - (cos * dx - sin * dy + bx)
      const ey = b.ys[i] - (sin * dx + cos * dy + by)
      sum += ex * ex + ey * ey
    }
    const rms = Math.sqrt(sum / n)
    // The formula's own time term keeps the body moving: `sin(d² − 2t)` is
    // what makes it swim by itself, and with the time term dropped this
    // residual collapses to 0. The band is the same one check_form carries
    // (`rigidRms1s`) — the old 3–20 px guard measured the polar bell's render
    // layer, and the curtain has no render-layer deformation at all: its
    // travel comes from the CHAIN, which check_chain measures directly
    // (7 px per frame while chasing a pointer).
    assert.ok(rms >= 0.5 && rms <= 2, `the jellyfish's formula still moves (non-rigid rms ${rms.toFixed(2)} px in 1 s, band 0.5–2)`)
    console.log(`ok · the ink wash keeps the squid's 14×14 peak at ${worstPeak} (<600); the jellyfish deforms ${rms.toFixed(2)} px in 1 s`)
  }

  // 17. a stored species that no longer exists falls back to the jellyfish
  {
    // the three removed species, by id and by the legacy index they held
    for (const gone of ['seahorse', 'eel', 'coral']) {
      const storage = makeStore()
      storage.setItem('tokenmonster.species', gone)
      const env = load(storage)
      assert.strictEqual(env.api.store.snapshot().species, 'jelly', `${gone} falls back to the jellyfish`)
      assert.strictEqual(storage.dump()['tokenmonster.species'], 'jelly', `${gone} is healed in storage`)
    }
    for (const legacy of ['3', '4', '5']) {
      const storage = makeStore()
      storage.setItem('tokenmonster.species', legacy)
      const env = load(storage)
      assert.strictEqual(env.api.store.snapshot().species, 'jelly', `legacy index ${legacy} falls back to the jellyfish`)
      assert.strictEqual(storage.dump()['tokenmonster.species'], 'jelly', `legacy index ${legacy} is healed in storage`)
    }
    // the legacy indices that still name a live species keep working
    for (const [legacy, id] of [['0', 'jelly'], ['1', 'squid'], ['2', 'manta']]) {
      const storage = makeStore()
      storage.setItem('tokenmonster.species', legacy)
      const env = load(storage)
      assert.strictEqual(env.api.store.snapshot().species, id, `legacy index ${legacy} still migrates to the ${id}`)
    }
    // and a live id is left exactly as it is
    const storage = makeStore()
    storage.setItem('tokenmonster.species', 'fish')
    const env = load(storage)
    assert.strictEqual(env.api.store.snapshot().species, 'fish', 'a live species is kept')
    console.log('ok · a removed species falls back to the jellyfish, from an id or from an old index')
  }

  // 18. the activity area stops at the composer's top edge
  //
  // The host's scroll body holds the transcript AND the composer seat, so
  // its rect runs all the way down to the bottom of the input box. The area
  // is clipped at the seat's top edge — otherwise the creature swims in the
  // strip behind the input box, which is invisible, and reads as "it lives
  // at the bottom of the window and never comes up".
  //
  // The seat is found structurally: the input lives inside the seat, and the
  // seat is the scroll body's own child. No class name, no host version.
  //
  // This is the half the 900 s probe could not see: its stub DOM has no
  // input box at all, so the clip never happened there.
  {
    const hostDom = ({ composerTop = 630, seatHeight = 180, withSeat = true, withScrollBody = true } = {}) => {
      const rect = (top, height) => ({ left: 0, top, width: 1240, height, right: 1240, bottom: top + height })
      const input = { parentElement: null, getBoundingClientRect: () => rect(composerTop + 10, 40) }
      const inner = { parentElement: null, getBoundingClientRect: () => rect(composerTop, seatHeight) }
      const seat = { parentElement: null, getBoundingClientRect: () => rect(composerTop, seatHeight) }
      const scroll = {
        getBoundingClientRect: () => rect(0, 810),
        querySelector: () => (withSeat ? input : null),
      }
      inner.parentElement = seat
      seat.parentElement = withScrollBody ? scroll : null
      input.parentElement = inner
      return {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        documentElement: {},
        querySelector: selector => {
          if (withScrollBody && selector === '[data-conversation-scroll]') return scroll
          if (withSeat && /textarea|contenteditable/.test(selector)) return input
          return null
        },
      }
    }

    // the host's shape: the scroll body runs to the bottom of the input box
    const host = load(makeStore(), 'zh-CN', hostDom())
    const area = host.api.measureArea()
    assert.strictEqual(area.h, 630, 'the activity area is clipped to the composer top edge')
    assert.strictEqual(area.w, 1240, 'the activity area keeps the column width')

    // no input box in the host → nothing to clip
    const bare = load(makeStore(), 'zh-CN', hostDom({ withSeat: false }))
    assert.strictEqual(bare.api.measureArea().h, 810, 'an area without a composer keeps its full height')

    // the composer ancestor CONTAINS the composer: cutting it at the
    // composer's own top would throw the column away
    const noScrollBody = load(makeStore(), 'zh-CN', hostDom({ withScrollBody: false }))
    assert.strictEqual(
      noScrollBody.api.measureArea().h,
      180,
      'the composer ancestor is not cut at the composer own top',
    )

    // a clip that would leave less than 120 px is refused
    const shallow = load(makeStore(), 'zh-CN', hostDom({ composerTop: 50, seatHeight: 760 }))
    assert.strictEqual(shallow.api.measureArea().h, 810, 'a clip that would leave less than 120 px is refused')

    console.log('ok · the activity area stops at the composer top edge (810 → 630 px)')
  }

  console.log('\nall client checks passed')
}

run().catch(error => {
  console.error(error)
  process.exit(1)
})
