/**
 * TokenMonster — client half.
 *
 * The jellyfish from Cyber-Jellyfish lives under the conversation composer and
 * eats the session's own token consumption: every billed token pushes it
 * through five forms. Nothing leaves the browser; the only input is the
 * `tokenUsage` session projection.
 */
window.__ModuleLoader__.load({
  id: 'tokenmonster',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    // ─────────────────────────────── storage ────────────────────────────────

    const KEY_ENABLED = 'tokenmonster.enabled'
    const KEY_BEST = 'tokenmonster.best'
    const KEY_SPECIES = 'tokenmonster.species'
    const KEY_INTERACT = 'tokenmonster.interact'
    const KEY_BOND = 'tokenmonster.bond'
    const KEY_PETS = 'tokenmonster.pets'
    const KEY_SHELL = 'tokenmonster.shell'
    const KEY_SHELLBASE = 'tokenmonster.shellbase'
    const KEY_LADDER = 'tokenmonster.ladder'

    /**
     * The growth ladder: three forms, 300 million tokens apart.
     *
     * It used to be nine forms on a logarithmic ladder topping out at 30
     * million tokens. The thresholds live here, above the store, because the
     * migration below reads them while the store's first state is built.
     */
    const LADDER_AT = [0, 300000000, 600000000]

    /**
     * One-time migration of the stored high-water mark.
     *
     * The ladder changed shape, so a creature grown on the old one must not
     * fall back to the first form. The old nine steps collapse into the new
     * three (0–2 → 0, 3–5 → 1, 6–8 → 2), and the new mark is the threshold
     * of the form it lands on — so an old 虚空主宰 stays 虚空主宰.
     *
     * The marker makes it happen exactly once. A fresh install has nothing
     * to migrate and only writes the marker.
     */
    const LADDER_VERSION = '3x300M'
    const OLD_LADDER_AT = [0, 20000, 80000, 250000, 800000, 2000000, 5000000, 12000000, 30000000]

    function migrateLadder() {
      let marker = null
      try {
        marker = window.localStorage.getItem(KEY_LADDER)
      } catch (error) {
        marker = null
      }
      if (marker === LADDER_VERSION) return
      const best = Number.parseInt(readKey(KEY_BEST, '0'), 10) || 0
      let oldRank = 0
      for (let i = 0; i < OLD_LADDER_AT.length; i += 1) {
        if (best >= OLD_LADDER_AT[i]) oldRank = i
      }
      const newRank = Math.min(LADDER_AT.length - 1, Math.floor(oldRank / 3))
      const next = LADDER_AT[newRank]
      writeKey(KEY_LADDER, LADDER_VERSION)
      if (best < next) writeKey(KEY_BEST, next)
    }

    function readKey(key, fallback) {
      try {
        const value = window.localStorage.getItem(key)
        return value === null ? fallback : value
      } catch (error) {
        return fallback
      }
    }

    function writeKey(key, value) {
      try {
        window.localStorage.setItem(key, String(value))
      } catch (error) {
        /* private mode or a locked-down page keeps the in-memory value only */
      }
    }

    /**
     * Shared state. The probe reports token usage, the stage renders it, and the
     * slash command changes it — three different trees, one source of truth.
     */
    /**
     * The six ids used before the fish arrived, in their old array order.
     *
     * This table is history, not the catalogue: it exists only to migrate
     * values written by older versions. Three of the species it names have
     * since been removed (the seahorse, the eel, the coral), so an entry that
     * no longer resolves to a live species falls back to the jellyfish.
     */
    const LEGACY_SPECIES = ['jelly', 'squid', 'manta', 'seahorse', 'eel', 'coral']

    /** The live species a legacy value names, or null if it names none. */
    function legacySpeciesId(value) {
      const id = LEGACY_SPECIES[Number(value)]
      if (!id) return null
      return SPECIES.some(item => item.id === id) ? id : null
    }

    function readSpecies() {
      const raw = readKey(KEY_SPECIES, 'jelly')
      if (raw === null || raw === '') return 'jelly'
      if (/^\d+$/.test(raw)) {
        const migrated = legacySpeciesId(raw) || 'jelly'
        writeKey(KEY_SPECIES, migrated)
        return migrated
      }
      // a stored id whose species has since been removed falls back too, and
      // the stored value is healed so it does not fall back again on every read
      if (!SPECIES.some(item => item.id === raw)) {
        writeKey(KEY_SPECIES, 'jelly')
        return 'jelly'
      }
      return raw
    }

    migrateLadder()

    const store = {
      state: {
        enabled: readKey(KEY_ENABLED, 'true') !== 'false',
        species: 'jelly',
        tokens: 0,
        known: false,
        best: Number.parseInt(readKey(KEY_BEST, '0'), 10) || 0,
        feedAt: 0,
        interact: readKey(KEY_INTERACT, 'true') !== 'false',
        bond: Number.parseInt(readKey(KEY_BOND, '0'), 10) || 0,
        pets: readKey(KEY_PETS, ''),
        shell: Number.parseInt(readKey(KEY_SHELL, '0'), 10) || 0,
        shellBase: Number.parseInt(readKey(KEY_SHELLBASE, '0'), 10) || 0,
        pendingMolt: false,
        // the session's model-output state (spec §需求4): the creature wears
        // its final form while the model streams. Session-scoped, never
        // persisted — a reload mid-stream starts idle and picks it up from
        // the probe's first read.
        streaming: false,
      },
      listeners: new Set(),
      snapshot() {
        return this.state
      },
      set(patch) {
        this.state = { ...this.state, ...patch }
        if ('enabled' in patch) writeKey(KEY_ENABLED, patch.enabled)
        if ('species' in patch) writeKey(KEY_SPECIES, patch.species)
        if ('best' in patch) writeKey(KEY_BEST, patch.best)
        if ('interact' in patch) writeKey(KEY_INTERACT, patch.interact)
        if ('bond' in patch) writeKey(KEY_BOND, patch.bond)
        if ('pets' in patch) writeKey(KEY_PETS, patch.pets)
        if ('shell' in patch) writeKey(KEY_SHELL, patch.shell)
        if ('shellBase' in patch) writeKey(KEY_SHELLBASE, patch.shellBase)
        this.listeners.forEach(listener => listener(this.state))
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => {
          this.listeners.delete(listener)
        }
      },
    }

    function normalizeSpecies(value) {
      if (typeof value === 'string') {
        const found = SPECIES.find(item => item.id === value)
        if (found) return found.id
        const legacy = legacySpeciesId(value)
        if (legacy) return legacy
      }
      return 'jelly'
    }

    function setEnabled(value) {
      store.set({ enabled: value })
    }

    // ──────────────────────────────── forms ────────────────────────────────

    /**
     * Every form reuses the source project's transform; a form is a parameter
     * set plus at most one modulation (spikes, ring quantisation, spiral arms).
     * `at` is the token count that unlocks it.
     */
    /**
     * The jellyfish of `jellyfish2025` — @slandarer's MATLAB port of the same
     * fold `draw.py` uses, laid out as a Cartesian curtain instead of a polar
     * radius.
     *
     * The six formulae are the source's own; what changed is the layout: instead
     * of `(r·sin c, r·cos c)` the source maps straight to
     *
     *     x = 200 − 3·sin(a·e) + k·(3 + (4/d)·sin(d² − 2t))
     *     y = 400 − (d/2 + e/99)·80
     *
     * so the creature is a tall ribbon (42.6 × 188.5 source units, aspect 0.23)
     * instead of a bell. y is flipped on the way out: the source's axis grows
     * up, the canvas' grows down.
     *
     * Sampling is the source's own lattice — one sample per integer `i` from
     * 2400 to 10000, `x = i mod 200` (200 columns), `y = i/43`, in sample order.
     * The order matters twice over: the fidelity gate compares output point i
     * against source point i, and the chain motion slices the cloud by sample
     * index.
     *
     * There is no rank modulation: the source formula has no organs, so all
     * three ranks draw the same body — the rule the six `@yuruyurau` ports
     * already follow. The feed pulse is a uniform scale about the body's own
     * centre, because the body carries no breathing term of its own.
     */
    const CURTAIN = {
      first: 12 * 200, // 2400 — the source's first sample
      last: 1e4, // the source's last sample
      columns: 200, // x = i mod 200
      rows: 43, // y = i / 43
    }
    CURTAIN.count = CURTAIN.last - CURTAIN.first + 1 // 7601

    /**
     * The curtain's colours — the source script's own four, in source order.
     *
     * The script builds its 64-stop map from
     * `C = [repmat([91,138,228; 110,87,165; 113,199,232], [3,1]); 132,158,119]/255`,
     * interpolates that to 64 stops and multiplies by 1.3 for its black
     * background, then colours every sample by its index (`CData = i`).
     *
     * The port keeps the four hues and walks them along the body (sample index
     * → stop), which is what `CData = i` means. It drops the ×1.3: that boost
     * exists to make the drawing read on black, and the plugin's light theme
     * has to hold 4.5:1 against a white transcript — the boost is not part of
     * the creature, it is part of the source's window. Brightness is decided
     * by the theme rules (`glowRampFor` / `glowRampLightFor`), the ramp's
     * hue path is the source's.
     *
     * The script's colour map is not evenly spaced (its first three rows
     * repeat, so the ramp dwells on each hue and steps at the end); an even
     * walk over the four stops is the same path in the same order, and it is
     * what the palette gate can hold to a chroma/contrast bar.
     */
    const CURTAIN_PALETTE = ['#5b8ae4', '#6e57a5', '#71c7e8', '#849e77']
    /**
     * Rank 0 wears black ink: on a light transcript that is literal black;
     * on a dark one "black ink" means the white end of the existing
     * `inkFor()` polarity — a pure black point would emit no light at all
     * under the dark theme's additive blending. Mid grey keeps a 12k-point
     * body from burning out under ACES; the exact byte is pinned by the
     * palette gate, not by eye.
     */
    const RANK0_INK = { light: '#000000', dark: '#9aa6b5' }

    /**
     * The second tier's tide (spec: tokenmonster-tide-spec.md, from the
     * reference 640.gif): the body wears ink and a scarlet flush travels
     * along it — a band ≈25% of the body axis, one lap every TIDE_CYCLE
     * seconds. The base is the dark theme's own ink (grey on a dark
     * transcript, dimmed to slate on a light one), so on a dark surface the
     * creature reads exactly like the reference: a pale body with a hot
     * colour sweeping through. The phase is wall-clock continuous — the
     * second tier usually shows itself only in the three-second feed
     * preview, and every sighting catches the tide somewhere else.
     *
     * The base and the flush are independent constants on purpose (the base
     * happens to equal `RANK0_INK.dark` today; if one moves, the palette gate
     * holds both against their own bars).
     */
    const TIDE_FLUSH = '#f70909'
    const TIDE_BASE = '#9aa6b5'
    const TIDE_CYCLE = 6

    /** The tide's phase, 0..1 — pure, so a gate can hold it to a fake clock. */
    function tidePhaseOf(seconds) {
      return (seconds / TIDE_CYCLE) % 1
    }

    /**
     * The palette-LUT index for one sample of a tide tier: the sample's own
     * position along the colour axis plus the tide's phase, wrapped. Pure —
     * a gate holds the direction (the peak moves +phase, never minus) and
     * the wrap against a fake clock. The double wrap guards a negative
     * position.
     */
    function tideLutIndex(along, seconds) {
      const shifted = (((along + tidePhaseOf(seconds)) % 1) + 1) % 1
      return Math.max(0, Math.min(63, Math.round(shifted * 63)))
    }

    /**
     * The ladder. A tier's palette is ONE colour family, walked from the
     * body's core (the first stop, the lightest) to its extremities (the
     * last, the deepest): the creature reads as a body lit from within.
     *
     * The second tier is the exception on purpose: it is a TIDE, not a
     * gradient — an ink body with a scarlet band that travels along the
     * same axis the palette walks (see TIDE_* above and `tidePhaseOf`). The
     * third tier is the deep sea — aqua, azure, sapphire. The 2.13–2.19.2
     * ramps were static three-stop gradients (gold, pink and periwinkle;
     * lime, emerald and teal; then dusk), and the static second tier never
     * read as alive — the reference animation did ("第二档颜色变化参考
     * gif 图", 2.19.2).
     *
     * The stops are also the palette gate's business: the static tiers sit
     * above the gradient bars by a margin, and the tide tier is held by the
     * gate's band section instead (peak chroma, band width, ring
     * continuity — a band breaks the no-bulge rule by design).
     *
     * The curtain (jellyfish) keeps its source script's four hues at the
     * third tier; the second tier is the tide on EVERY body, curtain
     * included (拍板 2026-12-10: 红潮只改第二档，所有物种都改). So the
     * curtain wears ink at rank 0, the tide at rank 1, the source hues at
     * rank 2.
     */
    const FORMS = [
      {
        id: 'larva',
        at: LADDER_AT[0],
        points: CURTAIN.count,
        palette: ['#7fe9ff', '#3aa0ff'],
      },
      {
        id: 'nebula',
        at: LADDER_AT[1],
        points: CURTAIN.count,
        tide: true,
        palette: [TIDE_BASE, TIDE_BASE, TIDE_BASE, TIDE_FLUSH, TIDE_BASE, TIDE_BASE, TIDE_BASE],
      },
      {
        id: 'abyss',
        at: LADDER_AT[2],
        points: CURTAIN.count,
        palette: ['#0ad2cd', '#04b2e0', '#2584f5'],
      },
    ]
    /**
     * Species = body plan + the bearing that turns it to face its heading.
     *
     * Two keys are model capabilities rather than species: `bearing: null`
     * says "this body has no head to point", and `explore: false` says "this
     * body never commits to a place". Every shipped species turns to face its
     * heading and explores.
     */
    const SPECIES = [
      { id: 'jelly', label: { zh: '水母', en: 'Jellyfish' }, body: 'jelly', bearing: Math.PI / 2, speed: 0.55 },
      // The octopus swims mantle-first: the dense swept band leads and the
      // comb teeth trail behind like arms. `bearing` −π/2 turns the body so
      // that end faces the heading — with +π/2 the thin comb teeth led and
      // the dense body trailed, which read as swimming backwards.
      { id: 'squid', label: { zh: '章鱼', en: 'Octopus' }, body: 'squid', bearing: -Math.PI / 2, speed: 0.8 },
      { id: 'manta', label: { zh: '蝠鲼', en: 'Manta' }, body: 'manta', bearing: Math.PI / 2, speed: 0.85 },
      // The fish is a FISHdesk port, and the source's own rotation decides
      // which way it faces. FISHdesk.py draws the body rotated by
      // `orientation − π/2` (`angle_correction`), and its head is the end the
      // pet moves towards — the x = 13000 end, y = 55.3, the one with the
      // SMALLEST |e| and so the smallest d. Measured on the upstream's own
      // frame (median u per decile, u = the travel direction at orientation 0):
      // the head decile sits at u = +173 and the tail decile at u = −64.
      //
      // So the upstream's head is the body-space +y end, and the plugin's
      // rotation is R(yaw + bearing) — `bearing` −π/2 reproduces the source's
      // `orientation − π/2` exactly. With +π/2 the fish was drawn tail-first:
      // the head landed at canvas x ≈ 28 while the tail sat at x ≈ 128, and
      // the creature swims towards +x — i.e. it swam backwards.
      { id: 'fish', label: { zh: '鱼', en: 'Fish' }, body: 'fish', bearing: -Math.PI / 2, speed: 0.9 },
      // The six @yuruyurau ports. They are appended AFTER the original four on
      // purpose: LEGACY_SPECIES reads the old numeric indexes off the front of
      // this table, so inserting here would re-point every saved creature.
      { id: 'moonjelly', label: { zh: '海月水母', en: 'Moon jellyfish' }, body: 'moonjelly', bearing: 0, speed: 0.6 },
      { id: 'octopus', label: { zh: '八爪鱼', en: 'Octopus' }, body: 'octopus', bearing: 0, speed: 0.8 },
      { id: 'bag', label: { zh: '塑料袋', en: 'Plastic bag' }, body: 'bag', bearing: 0, speed: 0.7 },
      { id: 'angel', label: { zh: '海天使', en: 'Sea angel' }, body: 'angel', bearing: 0, speed: 0.65 },
      { id: 'skirt', label: { zh: '转圈纱裙', en: 'Spinning skirt' }, body: 'skirt', bearing: 0, speed: 0.75 },
      { id: 'kelp', label: { zh: '海带', en: 'Kelp' }, body: 'kelp', bearing: 0, speed: 0.5 },
    ]

    /**
     * One form: the ladder's rank plus the species' body plan.
     *
     * jelly keeps the source grid verbatim; every other species scales its
     * density ceiling with the rank, monotonically (a rank-up never thins).
     */
    function formFor(rank, species) {
      const base = FORMS[rank]
      const energy = rank / (FORMS.length - 1)
      const points = species.body === 'jelly' ? base.points : pointsOf(species.body, energy)
      return {
        ...base,
        body: species.body,
        energy,
        points,
        size: 0.88 + 0.24 * energy,
      }
    }

    /**
     * The stored species is resolved here, not in the store literal above:
     * a value written by an older version may name a species that has since
     * been removed, and the check needs the live catalogue. Nothing reads the
     * store before this point, so the deferral is safe.
     */
    store.state.species = readSpecies()

    /** Index of the form a token count unlocks. */
    function formIndexFor(tokens) {
      let index = 0
      for (let i = 0; i < FORMS.length; i += 1) if (tokens >= FORMS[i].at) index = i
      return index
    }

    /** Share of the way from the current form to the next one, 0…1. */
    function growthFor(tokens, index) {
      const next = FORMS[index + 1]
      if (!next) return 1
      const from = FORMS[index].at
      const span = Math.max(1, next.at - from)
      return Math.min(1, Math.max(0, (tokens - from) / span))
    }

    /**
     * Growth progress in tokens since the last molt. `shellBase` is the
     * session token count at the moment the creature molted: the tokens
     * eaten before that shell do not count towards the new one, so a molt
     * really does put the ladder back to zero.
     */
    function progressOf(tokens, shellBase) {
      return Math.max(0, (tokens || 0) - (shellBase || 0))
    }

    /** Growth reached so far: the high-water mark or the tokens eaten since the last molt. */
    function reachedOf(snapshot) {
      return Math.max(snapshot.best || 0, progressOf(snapshot.tokens, snapshot.shellBase))
    }

    /** The rank the creature shows right now (index into FORMS). */
    function rankOf(snapshot) {
      return formIndexFor(reachedOf(snapshot))
    }

    // ─────────────────────────────── bodies ────────────────────────────────

    /** Deterministic 0…1 sequence, so a body looks the same on every frame. */
    // Deterministic but expensive: Math.sin per point per frame. Every use
    // is an integer sample index, so memoise the exact Float64 value once.
    const NOISE_TABLE = []
    function noise(i) {
      let v = NOISE_TABLE[i]
      if (v === undefined) {
        const raw = Math.sin(i * 127.1 + 311.7) * 43758.5453
        v = raw - Math.floor(raw)
        NOISE_TABLE[i] = v
      }
      return v
    }

    /** Samples are xy + strength triplets: the ink darkness of one point. */
    function put(out, at, x, y, s) {
      out[at * 3] = x
      out[at * 3 + 1] = y
      out[at * 3 + 2] = s === undefined ? 1 : s
    }

    /** Jellyfish: the `jellyfish2025` curtain, sampled exactly as its source. */
    function curtainBody(form, t, out, energy, pulse) {
      const { first, last, columns, rows } = CURTAIN
      const breathe = 1 + pulse * 0.14
      let written = 0
      for (let i = first; i <= last; i += 1) {
        const x = i % columns
        const y = i / rows
        const k = 5 * Math.cos(x / 14) * Math.cos(y / 30)
        const e = y / 8 - 13
        const d = (k * k + e * e) / 59 + 4
        const a = Math.atan2(k, e)
        const px = 200 - 3 * Math.sin(a * e) + k * (3 + (4 / d) * Math.sin(d * d - 2 * t))
        const py = 400 - (d / 2 + e / 99) * 80
        put(out, written, (px - 200) * breathe, (400 - py) * breathe)
        written += 1
      }
      return written
    }

    /**
     * Octopus: the "Colorful Squid" transform by @yuruyurau, in the MATLAB port
     * by @slandarer. `i` is the sample index (1…1e4) and `u = i/345` the body
     * axis (0…29): the first `combTop` units are the comb-tooth head, the rest
     * a tapering swept tail. The formula carries its own travelling wave (`q`,
     * crests running head → tail), a breathing term (`d`) and an overall sweep
     * (`c`), so this body needs no render-layer deformation.
     *
     * F3b: the body is drawn turned around (see `SPECIES.squid.bearing`), so
     * the *mantle* — the dense swept band — leads and the comb teeth trail
     * like arms. The wave's time sign is flipped with it, so the crests still
     * run from the leading end towards the trailing one.
     *
     * Sampling is a uniform stride over the source's 1e4 samples, never a
     * truncation: the comb teeth are `cos(i − t/4)`, one cycle per 2π samples,
     * so the count has to stay high (see BODY_FLOOR.squid).
     *
     * `floor(u) XOR 8` only yields 11 distinct values over floor(u) ∈ [0,10],
     * which is why the comb cannot grow past 11 bands.
     */
    function squidBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 10000 / total
      const combTop = Math.round(6 + 5 * energy)
      const waveAmp = 1.0 + 0.5 * energy
      const breath = 0.35 + 0.4 * energy + pulse * 0.25
      const tailK = 5.2 - 1.0 * energy
      let written = 0
      for (let n = 0; n < total; n += 1) {
        const i = 1 + n * stride
        const u = i / 345
        let x = u
        if (u < combTop) x = 6 + Math.sin(Math.floor(u) ^ 8) * 6
        else x = x / tailK + Math.cos(x / 2)
        const e = u / 7 - 13
        // The wave's time term is reversed together with the body: the mantle
        // leads now, so the crests have to run from the mantle towards the
        // trailing comb teeth. The phase keeps its sign along the body axis
        // (∂(2d + u/2)/∂u ≥ +0.214 rad/u), but with `+4t` the crests travel
        // towards *decreasing* u — and u decreases from the leading mantle to
        // the trailing teeth. Without this flip the 180° turn would run the
        // wave backwards, which is the very thing F3b is fixing.
        const k = x * Math.cos(i + t / 4)
        const d = Math.sqrt(k * k + e * e) + Math.sin(e / 4 + t) * breath
        const q = ((u * k) / d) * (3 + waveAmp * Math.sin(d * 2 + u / 2 + t * 4))
        const c = d / 2 + 1 - t / 2
        // head up: MATLAB's y grows upwards, the canvas grows downwards
        put(out, written, q + 60 * Math.cos(c), -(q * Math.sin(c) + d * 29), 0.5 + 0.5 * (u / 29))
        written += 1
      }
      return written
    }

    /**
     * Manta: ONE planform — a solid body core that thins into swept,
     * pointed wings, a tapering whip tail and cephalic fins that grow OUT of
     * the leading edge.
     *
     * The octopus is the reference (see `__internals`): one parametric body,
     * a dense core tapering into filaments, nothing floating free of the
     * body. The v4 manta was three pieces — two outlined wedges whose chord
     * *widened* towards the tip, a hairline tail and two arcs floating 4 px
     * off the wings — and half of its ink was not even in the same blob
     * (48 % of the ink against the octopus' 88–100 %).
     *
     * The planform is a chord per spanwise station: the leading edge sweeps
     * back, the trailing edge stays near the body, and the chord closes to a
     * point at the wingtip, so the wing narrows the way a ray's does. The
     * core is a solid disc where the two wings meet — the manta's mantle,
     * and the one thing that makes the silhouette read as a body.
     */
    const MANTA_STATION = {
      u: new Float64Array(0),
      chord: new Float64Array(0),
      mid: new Float64Array(0),
      edge5: new Float64Array(0),
      edge8: new Float64Array(0),
      grow(i) {
        if (i < this.u.length) return
        let n = Math.max(1024, this.u.length * 2)
        while (n <= i) n *= 2
        for (const key of ['u', 'chord', 'mid', 'edge5', 'edge8']) {
          const next = new Float64Array(n)
          next.set(this[key])
          this[key] = next
        }
      },
      fill(i) {
        this.grow(i)
        if (this.u[i] !== 0) return
        const u = noise(i)
        const v = noise(i + 37)
        const edge = Math.abs(v - 0.5) * 2
        this.u[i] = u || Number.MIN_VALUE
        this.chord[i] = (0.46 + 0.12 * u) * Math.pow(1 - Math.pow(u, 3.2), 0.55)
        this.mid[i] = 0.02 + 0.26 * Math.pow(u, 1.8)
        this.edge5[i] = Math.pow(edge, 0.5)
        this.edge8[i] = Math.pow(edge, 0.8)
      },
    }
    function mantaBody(form, t, out, energy, pulse) {
      const total = form.points
      const tt = t * (2.2 + energy * 1.6)
      const span = 0.85 + 0.4 * energy
      const tailLen = 0.7 + 0.9 * energy
      const headDots = energy >= 0.33 ? Math.round(total * 0.05) : 0
      const tailDots = Math.round(total * 0.1)
      const coreDots = Math.round(total * 0.3)
      const wingDots = total - tailDots - headDots - coreDots
      // the chord across the span, and where it sits: widest at the body,
      // closing to a point at the swept wingtip
      const chordAt = u => (0.46 + 0.12 * u) * Math.pow(1 - Math.pow(u, 3.2), 0.55)
      const midAt = u => 0.02 + 0.26 * Math.pow(u, 1.8)
      let written = 0
      let i = 0
      let made = 0
      while (made < wingDots && i < wingDots * 10) {
        // The stations are spread evenly along the span. They used to be
        // `sqrt(noise)` — which puts MOST of the points near the tip (the
        // density of u then grows like 2u) and leaves the root with 1 % of
        // them: the wing root was nine times sparser than the wing, it never
        // reached the body core, and the two wings read as two loose sheets
        // (61 % of the ink in the largest blob at ranks 0–5). The chord is
        // widest at the root, so an even spread of the stations is what gives
        // the membrane an even density.
        MANTA_STATION.fill(i)
        const u = MANTA_STATION.u[i] === Number.MIN_VALUE ? 0 : MANTA_STATION.u[i]
        const v = noise(i + 37)
        i += 1
        // The wing is a membrane: the ink spreads across the whole chord and
        // the edges take a little more of it. The manta is not shaded by
        // density (only the jellyfish and the octopus are), so the ink has to
        // be placed by hand — concentrate it on the edges and the middle of
        // the wing turns to dust.
        if (noise(i + 7717) > 0.7 + 0.3 * MANTA_STATION.edge5[i - 1]) continue
        const side = made % 2 === 0 ? 1 : -1
        const chord = MANTA_STATION.chord[i - 1]
        const lead = MANTA_STATION.mid[i - 1] - chord / 2
        // the flap travels root → tip: 0.5π of phase span is a quarter of a
        // beat, the lag that makes the wave read as running out along the fin.
        // A wider span (it was 1.5π) makes the tip trail so far behind that the
        // fin reads as a whip instead of a wing.
        const flap = (0.143 * (0.35 + u) + pulse * 0.08) * Math.sin(0.5 * Math.PI * u - tt)
        const y = lead + chord * v + flap
        const x = side * (0.02 + 0.93 * u * span)
        // The ink thins towards the tip, but it must not fade out: the wing
        // tip carried 0.14 at its palest and read as dust at 150 px. The
        // octopus' own comb teeth carry 0.5 at their faintest.
        const edge = MANTA_STATION.edge8[i - 1]
        put(out, written, x, y, (0.95 - 0.35 * u) * (0.6 + 0.4 * edge))
        written += 1
        made += 1
      }

      // the body core: the solid disc where the wings meet. Without it the two
      // wings are two separate wedges and the creature has no middle — and it
      // has to cover the wing root's whole chord, or the wing ribs run past
      // it above and below and the body falls out of the silhouette again.
      // It also has to carry enough ink of its own: at a tenth of the points
      // it was a hollow patch and the wings read as two loose sheets.
      const coreFlap = (0.143 * 0.35 + pulse * 0.08) * Math.sin(-tt)
      for (let j = 0; j < coreDots && written < total; j += 1) {
        const a = noise(j * 3 + 11) * Math.PI * 2
        const rr = Math.sqrt(noise(j * 3 + 29))
        const flap = coreFlap
        put(out, written, Math.cos(a) * 0.17 * rr, 0.02 + Math.sin(a) * 0.25 * rr + flap, 0.85 + 0.15 * (1 - rr))
        written += 1
      }

      // whip tail with its own travelling wave — a tapering ribbon off the
      // core's rear, not a hairline
      for (let j = 0; j < tailDots && written < total; j += 1) {
        const p = j / Math.max(1, tailDots - 1)
        const y = 0.24 + p * 0.7 * tailLen
        const swing = Math.sin(p * 5 - tt) * 0.06 * (0.3 + p)
        const w = 0.055 * Math.pow(1 - p, 0.7) + 0.008
        const cross = (j % 3) - 1
        put(out, written, swing + cross * w * 0.5, y, 0.55 + 0.25 * (1 - p))
        written += 1
      }

      // cephalic fins grow out of the leading edge once grown, so they are
      // part of the body rather than two arcs floating in front of it
      for (let j = 0; j < headDots && written < total; j += 1) {
        const p = j / Math.max(1, headDots - 1)
        const side = j % 2 === 0 ? 1 : -1
        const u = 0.05 + 0.13 * p
        const lead = midAt(u) - chordAt(u) / 2
        const curl = 0.09 * Math.sin(p * Math.PI)
        const x = side * (0.02 + 0.93 * u * span)
        const y = lead - p * 0.17 + curl * Math.sin(tt * 0.8)
        put(out, written, x, y, 0.72)
        written += 1
      }
      return written
    }

    /**
     * Fish: ported from FISHdesk.py. The source steps 13000 points with
     * x = 13000…1 and y = x/235; its `k` breathes with time, which is what
     * gives the body its slow widening and narrowing. The formula is verbatim;
     * rank only changes how many of the 13000 samples are inked, always over
     * the full body range.
     *
     * The rib wave's temporal term keeps the SOURCE's sign.
     *
     * The ribs are  sin(y/25)·k·(9 + 4·sin(9e − 3d + 2t)), and the source's
     * phase 9e − 3d grows along the body (measured on the real geometry:
     * ∂Φ/∂y = +1.48 rad per y unit) towards the head — which is the x = 13000
     * end, y = 55.3, the one the upstream's own rotation (`orientation − π/2`)
     * points into the travel direction. So `+ 2t` already makes the crests
     * run head → tail: crest velocity dy/dt = −(∂Φ/∂t)/(∂Φ/∂y) = −1.76 y/s,
     * towards the tail. That is how a fish swims.
     *
     * v3 had this term FLIPPED (`− 2t`) on the belief that the head was the
     * small-y end. That belief was wrong, and the flip made the rib wave run
     * tail → head — the body rippling into its own face, i.e. backwards. It
     * is back to the source's sign now, and the species' `bearing` points
     * the real head forward (see SPECIES).
     *
     * Nothing else is touched: the sampling, the framing, the k≈0
     * singularity and the overall sweep (c = d − tt) stay as they were.
     */
    function fishBody(form, t, out, energy, pulse) {
      const total = Math.min(form.points, 13000)
      const step = 13000 / Math.max(1, total)
      const tt = t * 1.3
      const breathe = 0.6 + energy * 0.8
      let written = 0
      for (let i = 0; i < total; i += 1) {
        const x = 13000 - i * step
        const y = x / 235
        const k = (4 + Math.sin(y * 2 - tt) * 3 * breathe) * Math.cos(x / 29)
        const e = y / 8 - 13
        const d = Math.sqrt(k * k + e * e)
        // the rib wave, with the source's own sign: its phase grows towards the
        // head, so `+ 2·tt` makes the crests run head → tail
        const q = 3 * Math.sin(k * 2) + 0.3 / (k + 1e-6) + Math.sin(y / 25) * k * (9 + 4 * Math.sin(e * 9 - d * 3 + tt * 2))
        const c = d - tt
        put(out, written, q + 30 * Math.cos(c), -(q * Math.sin(c) + 39 * d))
        written += 1
      }
      return written
    }

    /**
     * The @yuruyurau sources compute their per-point constants ONCE, outside
     * the animation loop; the loop only maps them through time. The plugin
     * recomputes them per frame, so they are cached per (body, point count).
     */
    const SOURCE_PARAMS = new Map()

    /** The source's per-point constants, cached per (body, point count). */
    function sourceParams(body, total, build) {
      const key = `${body}:${total}`
      let params = SOURCE_PARAMS.get(key)
      if (!params) {
        params = build()
        SOURCE_PARAMS.set(key, params)
      }
      return params
    }

    /**
     * The source's axes.
     *
     * Every @yuruyurau script renders into `axis([0 400 0 400])`, so a
     * sample landing outside that square is clipped by the axes and never
     * drawn. That clip is the source's own singularity handling — the poles
     * of `tan`, the `1/k` and `1/d` divides and the `e^o` power all
     * resolve to points thousands of units away, and the axes throw them out
     * of sight.
     *
     * The port drops the same samples instead of keeping them: a handful of
     * outliers would otherwise dominate the envelope radius and crush the
     * whole creature into a speck (the angel and the kelp both did exactly
     * that). What survives is the shape the source actually shows. For the
     * four ports whose samples all land inside the axes this is a no-op —
     * measured identical framing, point for point.
     */
    const SOURCE_VIEW = { x0: 0, x1: 400, y0: 0, y1: 400 }

    /** Is this source-space sample inside the source's axes? */
    function inSourceView(x, y) {
      return (
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        x >= SOURCE_VIEW.x0 &&
        x <= SOURCE_VIEW.x1 &&
        y >= SOURCE_VIEW.y0 &&
        y <= SOURCE_VIEW.y1
      )
    }

    /**
     * 海月水母 — a four-armed spiral.
     *
     * Ported from @yuruyurau's "海月水母": `i` runs over 1…1e4 and supplies the
     * static pair (k, e) plus the arm index m = mod(i,4)·5; the source's
     * `d = √(k²+e²)/1.6` is static too, so the whole shape is a static point
     * set swept through the time terms.
     *
     * The source divides by d (`9./d`), and d collapses to zero for a
     * handful of samples. Those are the source's own singularities: the
     * sample lands far outside the axes, and the axes clip it away (see
     * `inSourceView`), so the port drops it too.
     *
     * The source's `t` advances by π/60 per rendered frame, so its speed
     * depends on the machine's frame rate. Here the time terms run at a fixed
     * rate, so the spiral turns once every ~4 s whatever the machine does.
     */
    function moonJellyBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 10000 / total
      const params = sourceParams('moonjelly', total, () => {
        const k = new Float64Array(total)
        const e = new Float64Array(total)
        const m = new Float64Array(total)
        const d = new Float64Array(total)
        // the source's own constants, hoisted out of the frame loop
        const d8 = new Float64Array(total)
        const d2over9 = new Float64Array(total)
        const kTerm = new Float64Array(total)
        const eTerm = new Float64Array(total)
        let kept = 0
        for (let n = 0; n < total; n += 1) {
          const i = 1 + Math.floor(n * stride)
          const ki = 2 * Math.cos(i * 342)
          const ei = 2 * Math.sin(i * 271)
          const di = Math.sqrt(ki * ki + ei * ei) / 1.6
          if (!(di > 0)) continue
          k[kept] = ki
          e[kept] = ei
          m[kept] = (i % 4) * 5
          d[kept] = di
          d8[kept] = di * 8
          d2over9[kept] = (di * di) / 9
          kTerm[kept] = (9 / di) * Math.sin(ki * 2)
          eTerm[kept] = (9 / di) * Math.sin(ei * 2)
          kept += 1
        }
        return { k, e, m, d, d8, d2over9, kTerm, eTerm, kept }
      })
      const T = t * 9.4
      let written = 0
      for (let n = 0; n < params.kept; n += 1) {
        const k = params.k[n]
        const e = params.e[n]
        const m = params.m[n]
        const p = 5 + 2 * Math.sin(params.d8[n] - T * 3 + m)
        const c = params.d2over9[n] - T / 8 + m
        const x = k * p + params.kTerm[n] + 89 * Math.sin(c) + 200
        const y = 200 - 79 * Math.sin(c * 2) + params.eTerm[n] + e * p
        if (!inSourceView(x, y)) continue
        put(out, written, x, -y, 0.4)
        written += 1
      }
      return written
    }

    /**
     * 八爪鱼 — the source's "Colorful Squid" family, in its own variant.
     *
     * Same skeleton as the plugin's own octopus (the dense body leads, the
     * comb trails) but with this source's constants: m = mod(i,16)·13 puts
     * sixteen rings along the body, and d carries the travelling wave.
     *
     * d stays positive (1.5 − 1/3), so `d^sin(…)` is a real power.
     */
    function octopusBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 10000 / total
      const params = sourceParams('octopus', total, () => {
        const k = new Float64Array(total)
        const e = new Float64Array(total)
        const m = new Float64Array(total)
        const r3 = new Float64Array(total)
        for (let n = 0; n < total; n += 1) {
          const i = 1 + Math.floor(n * stride)
          k[n] = 9 * Math.cos(i * 5) * Math.sin(i)
          e[n] = Math.cos(i * 3) * Math.cos(i * 2) * 9
          m[n] = (i % 16) * 13
          const r = Math.sqrt(k[n] * k[n] + e[n] * e[n])
          r3[n] = (r * r * r) / 1999
        }
        return { k, e, m, r3 }
      })
      const T = t * 28
      const waveLut = new Float64Array(16)
      for (let q = 0; q < 16; q += 1) waveLut[q] = Math.pow(Math.sin(T / 2 + q * 13), 3) / 3
      let written = 0
      for (let n = 0; n < total; n += 1) {
        const k = params.k[n]
        const e = params.e[n]
        const m = params.m[n]
        const d = params.r3[n] + 1.5 - waveLut[m / 13]
        const c = d / 16 - T / 48 + m
        const p = Math.pow(d, Math.sin(d * d - T + m))
        const x = 99 * Math.sin(c) + k * p + 200
        const y = 200 - 99 * Math.sin(c * 4) - e * p
        if (!inSourceView(x, y)) continue
        put(out, written, x, -y, 0.4)
        written += 1
      }
      return written
    }

    /**
     * 塑料袋 — the source's "plastic bag": the same swirl as the octopus with
     * its own constants (m = mod(i,16)·10, a fourth-power k/e pair and a
     * thinner d). It reads as a crumpled sheet rather than an animal.
     */
    function bagBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 10000 / total
      const params = sourceParams('bag', total, () => {
        const k = new Float64Array(total)
        const e = new Float64Array(total)
        const m = new Float64Array(total)
        const r3 = new Float64Array(total)
        for (let n = 0; n < total; n += 1) {
          const i = 1 + Math.floor(n * stride)
          k[n] = 9 * Math.cos(i * 5) * Math.sin(i)
          e[n] = Math.cos(i * 4) * Math.sin(i * 3) * 9
          m[n] = (i % 16) * 10
          const r = Math.sqrt(k[n] * k[n] + e[n] * e[n])
          r3[n] = (r * r * r) / 999
        }
        return { k, e, m, r3 }
      })
      const T = t * 19
      const waveLut = new Float64Array(16)
      for (let q = 0; q < 16; q += 1) waveLut[q] = Math.pow(Math.sin(T / 2 + q * 10), 3) / 4
      let written = 0
      for (let n = 0; n < total; n += 1) {
        const k = params.k[n]
        const e = params.e[n]
        const m = params.m[n]
        const d = params.r3[n] + 1.2 - waveLut[m / 10]
        const c = d / 9 - T / 48 + m
        const p = Math.pow(d, Math.sin(d * d - T + m))
        const x = 99 * Math.sin(c) + k * p + 200
        const y = 200 - 99 * Math.sin(c * 4) - e * p
        if (!inSourceView(x, y)) continue
        put(out, written, x, -y, 0.4)
        written += 1
      }
      return written
    }

    /**
     * 海天使 — the source's "sea angel".
     *
     * The source keeps only the samples with e > 0 (the upper half of the
     * cloud), so the body is a one-sided fan; the plugin keeps that filter
     * instead of filling the half back in. `e^o` is a real power because the
     * filter leaves e strictly positive — but it runs away when e is tiny
     * and o is negative (e = 1e-4, o = −1 gives 1e4). Those samples land far
     * below the source's axes and are clipped away with everything else.
     */
    function angelBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 10000 / total
      const params = sourceParams('angel', total, () => {
        const k = []
        const e = []
        const m = []
        for (let n = 0; n < total; n += 1) {
          const i = 1 + Math.floor(n * stride)
          const ki = 9 * Math.cos(i * 5) * Math.sin(i)
          const ei = Math.cos(i * 7) * Math.cos(i) * 9
          if (!(ei > 0)) continue
          k.push(ki)
          e.push(ei)
          m.push(i % 19)
        }
        return { k, e, m }
      })
      const T = t * 19
      const waveLut = new Float64Array(19)
      for (let q = 0; q < 19; q += 1) waveLut[q] = Math.pow(Math.cos(T / 4 + q), 3) / 3
      let written = 0
      for (let n = 0; n < params.k.length; n += 1) {
        const k = params.k[n]
        const e = params.e[n]
        const m = params.m[n]
        const r = Math.sqrt(k * k + e * e)
        const d = (r * r * r) / 999 + 4.6 - waveLut[m]
        const c = d / 8 - T / 32 + m
        const o = Math.sin(d * d - T + m)
        const x = 99 * Math.sin(c) + k / Math.pow(3, o) + 200
        const y = 400 - 99 * Math.sin(c / 3) - d * 39 - Math.pow(e, o)
        if (!inSourceView(x, y)) continue
        put(out, written, x, -y, 0.4)
        written += 1
      }
      return written
    }

    /**
     * 转圈纱裙 — the source's "spinning skirt".
     *
     * Here the source's parameterisation is a *line* rather than a cloud:
     * y = i/885 runs up the body, and the shape is a spiral whose radius q
     * grows with it. The source's t advances by π/480 per frame, so the skirt
     * turns slowly; the plugin keeps that slow rate.
     */
    function skirtBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 20000 / total
      const params = sourceParams('skirt', total, () => {
        const k = new Float64Array(total)
        const e = new Float64Array(total)
        const y = new Float64Array(total)
        // the source's own constants, hoisted out of the frame loop
        const radius = new Float64Array(total)
        const kk9 = new Float64Array(total)
        const sin2k = new Float64Array(total)
        const ky12 = new Float64Array(total)
        for (let n = 0; n < total; n += 1) {
          const i = 1 + Math.floor(n * stride)
          const yi = i / 885
          k[n] = (5 + 4 * Math.sin(yi + 4)) * Math.cos(i / 7)
          e[n] = yi / 5 - 8
          y[n] = yi
          radius[n] = Math.sqrt(k[n] * k[n] + e[n] * e[n])
          kk9[n] = (k[n] * k[n]) / 9
          sin2k[n] = 3 * Math.sin(k[n] * 2)
          ky12[n] = (k[n] * yi) / 12
        }
        return { k, e, y, radius, kk9, sin2k, ky12 }
      })
      const T = t * 3.1
      let written = 0
      for (let n = 0; n < total; n += 1) {
        const k = params.k[n]
        const e = params.e[n]
        const d = params.radius[n] - Math.sin(T * 2 - params.kk9[n])
        const q =
          params.sin2k[n] +
          19 * Math.sin(T * 3 - d) +
          params.ky12[n] * (5 + Math.sin(e * 6 - d * 5)) +
          90
        const c = d / 2 - T
        const x = q * Math.sin(c) + 200
        const yy = 250 - q * Math.cos(c) - d * 9
        if (!inSourceView(x, yy)) continue
        put(out, written, x, -yy, 0.4)
        written += 1
      }
      return written
    }

    /**
     * 海带 — the source's "kelp": a ribbon that climbs the screen.
     *
     * The source has two singularities: k = x/4 − 12.5 is exactly zero for
     * every i ≡ 50 (mod 100) and the source divides by it, and tan(y/2) has
     * a pole wherever y/2 = π/2 + nπ, which the source renders as Inf.
     * Both resolve to points far outside the source's axes, and the axes
     * clip them away — so the port does the same (see `inSourceView`), and
     * the ribbon that survives is the ribbon the source draws.
     */
    function kelpBody(form, t, out, energy, pulse) {
      const total = form.points
      const stride = 20000 / total
      const params = sourceParams('kelp', total, () => {
        const k = []
        const e = []
        const y = []
        const o = []
        // the source's own constants, hoisted out of the frame loop
        const qa = []
        const qb = []
        const qc = []
        const c0 = []
        const kko6 = []
        const eo12 = []
        for (let n = 0; n < total; n += 1) {
          const i = 1 + Math.floor(n * stride)
          const xi = i % 100
          const yi = i / 233
          const ki = xi / 4 - 12.5
          const ei = yi / 9 + 6
          const oi = Math.sqrt(ki * ki + ei * ei) / 9
          k.push(ki)
          e.push(ei)
          y.push(yi)
          o.push(oi)
          qa.push((3 * (Math.tan(yi / 2) / 2 + Math.cos(yi))) / ki)
          qb.push(5 / oi)
          qc.push(oi * Math.sin(yi))
          c0.push(oi / 2 + ei / 2)
          kko6.push((ki * ki * oi) / 6)
          eo12.push(ei * oi * 12)
        }
        return { k, e, y, o, qa, qb, qc, c0, kko6, eo12 }
      })
      const T = t * 19
      let written = 0
      for (let n = 0; n < total; n += 1) {
        const k = params.k[n]
        const e = params.e[n]
        const o = params.o[n]
        const q = params.qa[n] + k * (params.qb[n] + params.qc[n] * Math.sin(e + o * 4 - T))
        const c = params.c0[n] - T / 4
        const x = q + 40 * Math.cos(c) + 200
        const yy = 400 - q * Math.sin(c) + params.kko6[n] - params.eo12[n]
        if (!inSourceView(x, yy)) continue
        put(out, written, x, -yy, 0.4)
        written += 1
      }
      return written
    }

    /*
     * The chain's blocks — `mi` in the source script: the first block is 3600
     * samples, the rest 200 each, and the final sample closes the last block.
     *
     * The source leaves its 22nd node unfilled (`baseM` starts as zeros) and
     * one sample ends up 445 units away from the head; that is deviation ① in
     * tokenmonster-jelly2025-plan.md §6 — the port closes the block instead.
     */
    const CURTAIN_BLOCKS = (() => {
      const edges = [0, 3600]
      let at = 3600
      while (CURTAIN.count - at > 200) {
        at += 200
        edges.push(at)
      }
      edges.push(CURTAIN.count)
      return edges
    })()

    const CURTAIN_BLOCK_OF = (() => {
      const map = new Uint8Array(CURTAIN.count)
      for (let b = 0; b < CURTAIN_BLOCKS.length - 1; b += 1) {
        map.fill(b, CURTAIN_BLOCKS[b], CURTAIN_BLOCKS[b + 1])
      }
      return map
    })()

    /**
     * The chain that moves the curtain — the source's own model.
     *
     * Every block of samples hangs off one node. The head node chases the
     * target (`baseM(1) += (Pos − baseM(1))/30` in the script), each node's
     * tangent is a low-pass of the one above it (`(T + [Dir; T(1:end−1)])/2`),
     * and the rest of the nodes are walked out along those tangents at the
     * block lengths measured once from the body itself.
     *
     * Two of the source's constants are frame-rate dependent and are converted
     * here: the head's `/30` per frame at 16 fps is a time constant of 1.875 s,
     * and the tangent's `/2` per frame at 16 fps is `1 − 0.5^(16·dt)`. Dropping
     * either conversion would make the chain 3.75× stiffer at 60 fps than it is
     * in the script.
     */
    const CURTAIN_TAU = 30 / 16
    const CURTAIN_FPS = 16

    const BAKED = (typeof window !== 'undefined' && window.__TOKENMONSTER_BAKED__) || null

    function createChain(form, width, height) {
      const nodes = CURTAIN_BLOCKS.length - 1
      let anchor
      let length
      let tangent
      if (BAKED && BAKED.chain && width === CANVAS_SIZE && height === CANVAS_SIZE) {
        anchor = Float64Array.from(BAKED.chain.anchor)
        length = Float64Array.from(BAKED.chain.length)
        tangent = Float64Array.from(BAKED.chain.tangent0)
      } else {
        const buffer = new Float32Array(CURTAIN.count * 3)
        const count = rawShape(form, 0, buffer, 0)
        frame(buffer, count, form, width, height)
        anchor = new Float64Array(nodes * 2)
        // a node is the block's top edge in the source's y-up frame — its
        // smallest canvas y — and the block's mean x, so a block whose ink is
        // not centred on the chain still hangs off its own middle
        for (let b = 0; b < nodes; b += 1) {
          let top = Infinity
          let sum = 0
          let n = 0
          for (let i = CURTAIN_BLOCKS[b]; i < CURTAIN_BLOCKS[b + 1]; i += 1) {
            const y = buffer[i * 3 + 1]
            if (y < top) top = y
            sum += buffer[i * 3]
            n += 1
          }
          anchor[b * 2 + 1] = top
          anchor[b * 2] = n ? sum / n : 0
        }
        length = new Float64Array(nodes)
        tangent = new Float64Array(nodes * 2)
        for (let b = 0; b < nodes - 1; b += 1) {
          const dx = anchor[(b + 1) * 2] - anchor[b * 2]
          const dy = anchor[(b + 1) * 2 + 1] - anchor[b * 2 + 1]
          length[b] = Math.hypot(dx, dy)
          const n = length[b] || 1
          tangent[b * 2] = dx / n
          tangent[b * 2 + 1] = dy / n
        }
        length[nodes - 1] = 0
        tangent[(nodes - 1) * 2] = tangent[(nodes - 2) * 2]
        tangent[(nodes - 1) * 2 + 1] = tangent[(nodes - 2) * 2 + 1]
      }
      // Centre the head node in the sprite box so the 144 px trailing chain
      // always fits inside the 320 px canvas at every heading and roll angle
      // (radius <= 145.3 * 0.92 * 1.11 = 148.4 px < 160 px).
      const home = { x: width / 2, y: height / 2 }
      const node = new Float64Array(nodes * 2)
      node[0] = home.x
      node[1] = home.y
      for (let b = 1; b < nodes; b += 1) {
        node[b * 2] = node[(b - 1) * 2] + length[b - 1] * tangent[b * 2]
        node[b * 2 + 1] = node[(b - 1) * 2 + 1] + length[b - 1] * tangent[b * 2 + 1]
      }
      const theta = new Float64Array(nodes)
      const cos = new Float64Array(nodes)
      const sin = new Float64Array(nodes)
      for (let b = 0; b < nodes; b += 1) {
        const a = Math.atan2(tangent[b * 2 + 1], tangent[b * 2]) - Math.PI / 2
        theta[b] = a
        cos[b] = Math.cos(a)
        sin[b] = Math.sin(a)
      }
      return {
        width,
        height,
        nodes,
        anchor,
        length,
        tangent,
        // the pose the chain was built in: the tangents relax back towards it
        // when the pointer goes quiet, so the tail lets go instead of staying
        // frozen at the last place the cursor was
        tangent0: Float64Array.from(tangent),
        home,
        // the previous frame's head target, for the rate limit
        target: { x: home.x, y: home.y },
        node,
        theta,
        cos,
        sin,
        next: new Float64Array(nodes * 2),
      }
    }

    /**
     * Pick a unit direction on the circle of radius `L` around `(px, py)` that
     * lands inside `[xMin, xMax] × [yMin, yMax]` and stays closest to `(tx, ty)`.
     * Exact O(1) circle-vs-box intersection — preserves rigid segment lengths.
     */
    function projectDirInsideBox(px, py, L, tx, ty, xMin, xMax, yMin, yMax) {
      let bestDot = -Infinity
      let bestX = tx
      let bestY = ty
      const tryDir = (ux, uy) => {
        const nx = px + ux * L
        const ny = py + uy * L
        if (nx < xMin - 1e-6 || nx > xMax + 1e-6 || ny < yMin - 1e-6 || ny > yMax + 1e-6) return
        const dot = ux * tx + uy * ty
        if (dot > bestDot) {
          bestDot = dot
          bestX = ux
          bestY = uy
        }
      }
      // Intersections with vertical walls x = xMin, x = xMax
      for (const xb of [xMin, xMax]) {
        const dx = xb - px
        if (Math.abs(dx) <= L) {
          const dy = Math.sqrt(Math.max(0, L * L - dx * dx))
          tryDir(dx / L, dy / L)
          tryDir(dx / L, -dy / L)
        }
      }
      // Intersections with horizontal walls y = yMin, y = yMax
      for (const yb of [yMin, yMax]) {
        const dy = yb - py
        if (Math.abs(dy) <= L) {
          const dx = Math.sqrt(Math.max(0, L * L - dy * dy))
          tryDir(dx / L, dy / L)
          tryDir(-dx / L, dy / L)
        }
      }
      if (bestDot > -Infinity) return [bestX, bestY]
      // Fallback: aim straight toward the centre of the safe box
      const cx = (xMin + xMax) * 0.5 - px
      const cy = (yMin + yMax) * 0.5 - py
      const cn = Math.hypot(cx, cy) || 1
      return [cx / cn, cy / cn]
    }

    /**
     * One frame of the chain. `target` is in canvas pixels.
     *
     * The bell (block 0) leads toward `target` (or along `options.dir`), and
     * the trailing blocks (1..21) stream BEHIND it along `-dir`. When
     * `options.area` is supplied, trailing nodes bend softly along the message
     * area walls like glass, keeping every block inside the area at exact
     * rigid segment lengths without ever moving `motion.pos`.
     */
    function stepChain(chain, dt, target, relax, options) {
      if (!(dt > 0)) return
      const ease = 1 - Math.exp(-dt / CURTAIN_TAU)
      chain.node[0] += (target.x - chain.node[0]) * ease
      chain.node[1] += (target.y - chain.node[1]) * ease
      let tx = chain.tangent[0]
      let ty = chain.tangent[1]
      if (options && options.dir) {
        const dl = Math.hypot(options.dir.x, options.dir.y)
        if (dl > 1e-9) {
          // trailing direction is strictly opposite to forward swimming dir
          tx = -options.dir.x / dl
          ty = -options.dir.y / dl
        }
      } else {
        const dx = target.x - chain.node[0]
        const dy = target.y - chain.node[1]
        const reach = Math.hypot(dx, dy)
        if (reach > 1e-9) {
          tx = -dx / reach
          ty = -dy / reach
        }
      }
      const gain = 1 - Math.pow(0.5, dt * CURTAIN_FPS)
      const { nodes, tangent } = chain
      const next = chain.next
      const blend = relax > 0 ? Math.min(1, relax) : 0
      for (let b = 0; b < nodes; b += 1) {
        const px = b === 0 ? tx : tangent[(b - 1) * 2]
        const py = b === 0 ? ty : tangent[(b - 1) * 2 + 1]
        let ux = tangent[b * 2] * (1 - gain) + px * gain
        let uy = tangent[b * 2 + 1] * (1 - gain) + py * gain
        if (blend > 0) {
          ux = ux * (1 - blend) + chain.tangent0[b * 2] * blend
          uy = uy * (1 - blend) + chain.tangent0[b * 2 + 1] * blend
        }
        const n = Math.hypot(ux, uy) || 1
        next[b * 2] = ux / n
        next[b * 2 + 1] = uy / n
      }
      tangent.set(next)

      const area = options && options.area
      const pos = options && options.pos
      const scale = (options && options.scale) || 1
      const half = (options && options.half) != null ? options.half : chain.width / 2
      const constrain = Boolean(area && pos && area.w >= 64 && area.h >= 64)
      const pad = constrain ? Math.min(22, area.w * 0.22, area.h * 0.22) : 0
      const xMin = pad
      const xMax = constrain ? area.w - pad : 0
      const yMin = pad
      const yMax = constrain ? area.h - pad : 0
      const GLASS_BAND = 26

      let cx = chain.node[0]
      let cy = chain.node[1]
      for (let b = 1; b < nodes; b += 1) {
        const segLen = chain.length[b - 1]
        let ux = tangent[b * 2]
        let uy = tangent[b * 2 + 1]
        if (constrain && segLen > 0) {
          const prevWx = pos.x + (cx - half) * scale
          const prevWy = pos.y + (cy - half) * scale
          const Lw = segLen * scale
          let wx = prevWx + Lw * ux
          let wy = prevWy + Lw * uy
          // Soft quadratic glass-wall deflection before touching the wall
          const cL = wx - xMin
          const cR = xMax - wx
          const cT = wy - yMin
          const cB = yMax - wy
          if (cL < GLASS_BAND && ux < 0) {
            const k = Math.max(0, cL / GLASS_BAND)
            ux *= k * k
            if (Math.abs(uy) < 0.05) uy = prevWy < area.h * 0.5 ? 1 : -1
          } else if (cR < GLASS_BAND && ux > 0) {
            const k = Math.max(0, cR / GLASS_BAND)
            ux *= k * k
            if (Math.abs(uy) < 0.05) uy = prevWy < area.h * 0.5 ? 1 : -1
          }
          if (cT < GLASS_BAND && uy < 0) {
            const k = Math.max(0, cT / GLASS_BAND)
            uy *= k * k
            if (Math.abs(ux) < 0.05) ux = prevWx < area.w * 0.5 ? 1 : -1
          } else if (cB < GLASS_BAND && uy > 0) {
            const k = Math.max(0, cB / GLASS_BAND)
            uy *= k * k
            if (Math.abs(ux) < 0.05) ux = prevWx < area.w * 0.5 ? 1 : -1
          }
          const n = Math.hypot(ux, uy) || 1
          ux /= n
          uy /= n
          wx = prevWx + Lw * ux
          wy = prevWy + Lw * uy
          // Exact circle-in-box guarantee when soft bend reaches a corner/wall
          if (wx < xMin || wx > xMax || wy < yMin || wy > yMax) {
            const clampedPx = Math.min(xMax, Math.max(xMin, prevWx))
            const clampedPy = Math.min(yMax, Math.max(yMin, prevWy))
            const proj = projectDirInsideBox(clampedPx, clampedPy, Lw, ux, uy, xMin, xMax, yMin, yMax)
            ux = proj[0]
            uy = proj[1]
          }
          tangent[b * 2] = ux
          tangent[b * 2 + 1] = uy
        }
        cx += segLen * ux
        cy += segLen * uy
        chain.node[b * 2] = cx
        chain.node[b * 2 + 1] = cy
      }
      for (let b = 0; b < nodes; b += 1) {
        const theta = Math.atan2(tangent[b * 2 + 1], tangent[b * 2]) - Math.PI / 2
        chain.theta[b] = theta
        chain.cos[b] = Math.cos(theta)
        chain.sin[b] = Math.sin(theta)
      }
    }

    /** Rotate every block about its own anchor onto its node. */
    function poseCurtain(out, count, chain) {
      for (let i = 0; i < count; i += 1) {
        const b = CURTAIN_BLOCK_OF[i]
        const c = chain.cos[b]
        const s = chain.sin[b]
        const dx = out[i * 3] - chain.anchor[b * 2]
        const dy = out[i * 3 + 1] - chain.anchor[b * 2 + 1]
        out[i * 3] = chain.node[b * 2] + dx * c - dy * s
        out[i * 3 + 1] = chain.node[b * 2 + 1] + dx * s + dy * c
      }
    }

    /** How far the whole chain can reach from its head — the clamp's bound. */
    function chainReach(chain) {
      let total = 0
      for (let b = 0; b < chain.nodes - 1; b += 1) total += chain.length[b]
      return total
    }

    /**
     * The curtain's painted footprint: the body's half-width plus the tail
     * node of the chain, rotated into message-area coordinates at one yaw.
     *
     * A fixed inset large enough for the tail (144 px) would leave a 12 px
     * strip of roaming room in a 300 px transcript, so the clamp follows the
     * tail's actual direction instead. The body radius is capped by the
     * canvas the same way the head-anchored clamp caps its hull.
     */
    function footprintExtentOf(chain, size, yaw, bodyRadius, breathe) {
      const nodes = chain.nodes
      const half = size / 2
      const scale = ROT_FIT * (breathe == null ? 1 : breathe)
      const cos = Math.cos(yaw)
      const sin = Math.sin(yaw)
      // Each block carries up to ~18 px of lateral width around its node; scan
      // ALL 22 nodes so the footprint covers the bell, mid-curve and tip.
      const pad = Math.min(22, Math.max(0, bodyRadius || 22)) * scale
      let dx0 = Infinity
      let dx1 = -Infinity
      let dy0 = Infinity
      let dy1 = -Infinity
      for (let b = 0; b < nodes; b += 1) {
        const rx = (chain.node[b * 2] - half) * scale
        const ry = (chain.node[b * 2 + 1] - half) * scale
        const sx = rx * cos - ry * sin
        const sy = rx * sin + ry * cos
        if (sx - pad < dx0) dx0 = sx - pad
        if (sx + pad > dx1) dx1 = sx + pad
        if (sy - pad < dy0) dy0 = sy - pad
        if (sy + pad > dy1) dy1 = sy + pad
      }
      return { dx0, dx1, dy0, dy1 }
    }

    /**
     * The sprite's breath at a given moment: `place()` scales the whole
     * canvas by it, so the painted footprint is that much wider than the
     * projected one.
     */
    function breathOf(now) {
      return 1 + Math.sin(now / 320) * 0.06
    }

    /**
     * The distance from a point to the PAINTED body, px — zero inside it.
     *
     * The pet has to answer "did the click land on the animal?", and the
     * animal is a SHAPE, not a radius: the fish is a 120 px bar with its head
     * at the pivot, and a click on its flank is a click on the fish. A radius
     * around the pivot misses the flank altogether — which is the bug that
     * made clicking the jellyfish's edge do nothing at all (its radius is
     * 73 px and the pet's radius was 45).
     */
    function paintedGap(extent, px, py) {
      if (!extent) return Math.hypot(px, py)
      if (extent.hull) return hullGap(extent, px, py)
      if (extent.chain) {
        const { chain, half, scale } = extent
        const nodes = chain.nodes
        let best = Math.hypot(px, py) - (extent.r || 0)
        for (let b = 0; b < nodes; b += 1) {
          const nx = (chain.node[b * 2] - half) * scale
          const ny = (chain.node[b * 2 + 1] - half) * scale
          const d = Math.hypot(px - nx, py - ny) - 20 * scale
          if (d < best) best = d
        }
        return Math.max(0, best)
      }
      return Math.max(0, Math.hypot(px, py) - (extent.r || 0))
    }

    /**
     * The distance from a point to a convex polygon, in the body's own axes.
     * Zero inside it.
     */
    function hullGap(extent, px, py) {
      const yaw = extent.yaw || 0
      const cos = Math.cos(yaw)
      const sin = Math.sin(yaw)
      // the world offset, in the body's own axes, unscaled
      const bx = (px * cos + py * sin) / extent.scale
      const by = (-px * sin + py * cos) / extent.scale
      const hull = extent.hull
      let inside = true
      let sign = 0
      let best = Infinity
      for (let i = 0; i < hull.length; i += 1) {
        const a = hull[i]
        const b = hull[(i + 1) % hull.length]
        const ex = b[0] - a[0]
        const ey = b[1] - a[1]
        const cross = ex * (by - a[1]) - ey * (bx - a[0])
        if (cross !== 0) {
          if (sign === 0) sign = cross > 0 ? 1 : -1
          else if (cross * sign < 0) inside = false
        }
        const len2 = ex * ex + ey * ey
        let t = len2 > 0 ? ((bx - a[0]) * ex + (by - a[1]) * ey) / len2 : 0
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const dx = bx - (a[0] + ex * t)
        const dy = by - (a[1] + ey * t)
        const d = Math.hypot(dx, dy)
        if (d < best) best = d
      }
      return Math.max(0, (inside ? 0 : best) * extent.scale - extent.pad)
    }

    /**
     * The distance from a point to the VISIBLE body, in px.
     *
     * The measure is the distance to the body's LEADING EDGE: the body
     * reaches `lead` px towards the point, so a point that is `lead` px away
     * from the pivot is ON the body and the gap is zero.
     *
     * It has to be the LEADING edge and not the whole body: the fish is a
     * 106 px bar with its head at the pivot, and the distance to the far end
     * of that bar is not a distance to the creature - it is a distance to
     * where the creature used to be. It also has to be the leading edge and
     * not the body's WIDEST reach: the widest reach of a bar depends on the
     * direction it is pointing, so a keep point built on it moves as the body
     * turns, and the creature chases a target that keeps moving. (That is
     * what it did: the fish orbited the cursor, and the gate read the
     * follow as 375-1230 frames out of 3600.)
     *
     * The measure and the keep point use the SAME number, so a creature
     * parked at its keep point reads a gap of exactly `keep`, whatever
     * direction it happens to be facing.
     */
    function visibleGap(px, py, extent) {
      if (!extent) return Math.hypot(px, py)
      return Math.max(0, Math.hypot(px, py) - (extent.lead || 0))
    }

    /**
     * How far the body reaches towards a direction, px — the leading edge.
     *
     * The direction does not enter into it: the leading edge is a property
     * of the BODY, not of the direction it is measured from. See the note on
     * `visibleGap`.
     */
    function reachAlong(extent, ux, uy) {
      if (!extent) return 0
      void ux
      void uy
      return extent.lead || 0
    }

    /**
     * The box the visible BODY occupies around the pivot, at one yaw.
     *
     * It is read from the PREVIOUS frame's pose (the chain's nodes and the
     * body's yaw), so a decision built on it cannot chase its own tail.
     *
     * For the curtain this is the BELL, not the whole animal: the tail is
     * 144 px of chain that trails behind the direction the animal is heading,
     * so a box that included it would always contain the pointer the animal
     * was heading towards - and the follow would never release. The tail's
     * own footprint is measured separately (`motion.footprint`), because
     * that is the part the message area can cut off.
     */
    function extentOf(motion, head, chain, size, breathe) {
      const b = breathe == null ? 1 : breathe
      const scale = ROT_FIT * b
      if (chain) {
        // The bell sits at motion.pos and is the leading edge: the jellyfish
        // swims bell-first and trails its tentacles behind it along -heading.
        // `chain` is attached so `paintedGap` still lets clicks anywhere along
        // the bell OR trailing tentacles pet the jellyfish.
        const bellR = 24 * scale
        return { kind: 'disc', r: bellR, lead: bellR, keepLead: bellR, chain, half: size / 2, scale }
      }
      if (head && head.anchor) {
        // the head-anchored body: its own hull, and its own leading edge -
        // the nose, measured along the body's own axis, so it does not move
        // when the body turns
        const anchor = head.anchor
        const pad = anchor.pad != null ? anchor.pad : HULL_PAD[anchor.body] || 0
        const lead = (anchor.front || 0) * scale + pad
        return {
          kind: 'hull',
          hull: anchor.hull,
          scale,
          pad,
          yaw: motion.yaw + (head.bearing == null ? 0 : head.bearing),
          lead,
          keepLead: lead,
        }
      }
      const r = bodyRadiusOf(motion.body || 'jelly') * scale
      return { kind: 'disc', r, lead: r, keepLead: r }
    }

    /**
     * The curtain's own locomotion: the head chases its target with the
     * source's first-order lag, and the body follows the head.
     *
     * This is the source script's model verbatim (`baseM(1,:) += (Pos -
     * baseM(1,:))/30`, a 1.875 s time constant) and it is what makes the
     * animal read as a jellyfish instead of a cloud that happens to have a
     * tail. The speed ramp keeps the velocity continuous when the target
     * jumps: an exploration commit changes the destination outright, and a
     * first-order lag would step the speed with it.
     *
     * The target is not clamped here, and does not need to be: every target
     * is inside the movement box by construction (curtainTarget clamps the
     * few mood targets that are built outside it; the roam waypoint is taken
     * inside it — see roamWaypoint). Clamping used to paper over a roam
     * target that pointed into a wall: it landed the target on top of the
     * body, and the head's own lag then gave it no velocity at all. The
     * position clamp below is the net under everything.
     *
     * `slew` caps how fast the velocity TARGET's direction may turn, in
     * rad/s. The other nine bodies carry turn inertia in their heading, so a
     * change of mind is an arc at full speed; the curtain's velocity target
     * used to jump, and a 180° jump is a U-turn through zero speed — the
     * velocity can only change at SPEED_ACCEL. Near a wall that happened
     * every 0.7 s: the wall push turned the roam direction back, the field
     * brought it in again, and each swap was a stop and a reverse.
     * Rate-limiting the direction makes every roam turn an arc instead.
     * A chase passes no limit: it has to answer the pointer at once.
     */
    function stepCurtainHead(motion, dt, target, maxSpeed, slew = Infinity, accel = SPEED_ACCEL) {
      const { pos } = motion
      const box = motion.box
      // the chase's lag is the chase's own (CHAIN_CHASE_TAU): a 1.875 s lag
      // answers a hand across the window in about 5 s, which is no answer.
      // The regime is the MOOD's (see chasingOf): a follow that is still
      // braking after its pointer went stale keeps the chase's lag, and a
      // roam whose pointer merely rests nearby does not borrow it.
      const tau = motion.chasing ? CHAIN_CHASE_TAU : CURTAIN_TAU
      let vx = (target.x - pos.x) / tau
      let vy = (target.y - pos.y) / tau
      const v = Math.hypot(vx, vy)
      if (v > maxSpeed) {
        vx *= maxSpeed / v
        vy *= maxSpeed / v
      }
      if (slew < Infinity && v > 1e-6) {
        const speedNow = Math.hypot(motion.headVel.x, motion.headVel.y)
        if (speedNow > 1e-6) {
          const now = Math.atan2(motion.headVel.y, motion.headVel.x)
          const turn = wrapAngle(Math.atan2(vy, vx) - now)
          // an arc at the capped rate, easing out of the turn as the new
          // direction is approached (see CURTAIN_ROAM_TURN_EASE)
          const step = Math.min(Math.abs(turn) * (1 - Math.exp(-dt / CURTAIN_ROAM_TURN_EASE)), slew * dt)
          if (Math.abs(turn) > step) {
            const speed = Math.hypot(vx, vy)
            const at = now + Math.sign(turn) * step
            vx = Math.cos(at) * speed
            vy = Math.sin(at) * speed
          }
        }
      }
      const limit = accel * dt
      const dvx = vx - motion.headVel.x
      const dvy = vy - motion.headVel.y
      const dv = Math.hypot(dvx, dvy)
      if (dv > limit) {
        motion.headVel.x += (dvx / dv) * limit
        motion.headVel.y += (dvy / dv) * limit
      } else {
        motion.headVel.x = vx
        motion.headVel.y = vy
      }
      pos.x += motion.headVel.x * dt
      pos.y += motion.headVel.y * dt
      // the movement box is a hard bound. The roam's own target may lie
      // past it (see curtainTarget) and the wall pushes turn the animal
      // before it arrives; this is the net under that.
      pos.x = Math.min(box.x1 + 2, Math.max(box.x0 - 2, pos.x))
      pos.y = Math.min(box.y1 + 2, Math.max(box.y0 - 2, pos.y))
      // the heading follows the head's velocity - but through the SAME turn
      // ramp every other body uses. The velocity's own direction can flip in
      // one frame (a first-order lag passing through zero), and a heading that
      // simply followed it would step its rate by hundreds of degrees per
      // frame. The ramp caps the rate's own step at TURN_ACCEL / 60 rad/s,
      // the same bound the smoothness gate holds the other nine species to.
      motion.speed = Math.hypot(motion.headVel.x, motion.headVel.y)
      // When hovering parked beside a followed cursor (speed < 3 px/s), face
      // the cursor itself rather than chasing tiny breathing micro-drift in
      // headVel — otherwise the bell turns sideways while parked.
      const ptr = motion.chasing && motion.senses ? motion.senses.pointer : null
      let desired = null
      if (ptr && motion.speed < 3) {
        const pdx = ptr.x - pos.x
        const pdy = ptr.y - pos.y
        if (pdx * pdx + pdy * pdy > 1) desired = Math.atan2(pdy, pdx)
      } else if (motion.speed > 1e-6) {
        desired = Math.atan2(motion.headVel.y, motion.headVel.x)
      }
      if (desired !== null) {
        const turn = wrapAngle(desired - motion.heading)
        // Responsive bell alignment (0.22s) while still strictly capped by
        // TURN_ACCEL and MAX_TURN_RATE so velocity and heading stay C1 smooth.
        // The chase points faster (0.12s) and spins its rate up faster: at
        // 200 px/s a 0.22 s lag is ~33° of bell-vs-velocity error on every
        // turn, and the trajectory gate reads the bell as the thing that
        // leads.
        const headTau = motion.chasing ? 0.08 : 0.12
        const maxRate = motion.chasing ? MAX_TURN_RATE * 3 : MAX_TURN_RATE
        const rateAccel = motion.chasing ? TURN_ACCEL * 3 : TURN_ACCEL
        const rateTarget = Math.max(-maxRate, Math.min(maxRate, turn / headTau))
        const rateStep = rateAccel * dt
        motion.turnRate += Math.max(-rateStep, Math.min(rateStep, rateTarget - motion.turnRate))
        motion.heading = wrapAngle(motion.heading + motion.turnRate * dt)
      }
      return motion
    }

    /**
     * The displacement the swim itself commanded this frame, px. The gates
     * compare it with the position that actually moved, so it has to be the
     * real source: the curtain is driven by the chain head, everything else by
     * the heading and the speed.
     */
    function swimVector(motion, dt) {
      if (motion.locomotion === 'chain') {
        return { x: motion.headVel.x * dt, y: motion.headVel.y * dt }
      }
      return {
        x: Math.cos(motion.heading) * motion.speed * dt,
        y: Math.sin(motion.heading) * motion.speed * dt,
      }
    }

    /**
     * Keep the curtain's trailing blocks inside the message area - by
     * steering the CHAIN, never by moving the body.
     *
     * The chain's length is rigid (the source's block lengths are
     * constants), so an overhanging tail cannot be shortened: it can only be
     * pointed somewhere else. The direction is bent towards the middle of
     * the area until the tip's landing point is back inside it.
     *
     * The tip is read from the chain's OWN pose, not from the target's
     * direction: the chain's direction is the direction from its head to
     * its target, and the head lags the target by 1.875 s, so the two are
     * not the same thing. Judging the tip by the target's direction says
     * "inside" while the tail is still pointing out of the area - which is
     * how the tail spent 49 px outside the transcript.
     *
     * The body position does NOT move here. It used to: the clamp dragged
     * the body at 4 px per frame - 240 px/s, twenty-two times the animal's
     * own cruise - which is what made the swim look like a shove instead of
     * a swim.
     */
    function safeChainTarget(motion, chain, size, target, reach, area) {
      if (!area) return target
      const half = size / 2
      const scale = ROT_FIT * (motion.breathe == null ? 1 : motion.breathe)
      const node = chain.nodes - 1
      // The chained curtain lives directly in world orientation (bodyYaw = 0),
      // so the tail tip in message-area coordinates needs no second rotation.
      const tipX = motion.pos.x + (chain.node[node * 2] - half) * scale
      const tipY = motion.pos.y + (chain.node[node * 2 + 1] - half) * scale
      if (tipX >= 0 && tipX <= area.w && tipY >= 0 && tipY <= area.h) return target
      // The tail trails OPPOSITE to (target - head), so to aim the tail inward
      // toward the centre of the area, place the target opposite to the inward
      // vector (i.e. head -> target = -inward => tail = +inward).
      let cx = area.w / 2 - motion.pos.x
      let cy = area.h / 2 - motion.pos.y
      const cn = Math.hypot(cx, cy) || 1
      cx /= cn
      cy /= cn
      const ndx = -cx
      const ndy = -cy
      const maxOffset = Math.max(0, half - chainReach(chain))
      const hx = chain.node[0] - half
      const hy = chain.node[1] - half
      const hn = hx * ndx + hy * ndy
      const disc = hn * hn - (hx * hx + hy * hy) + maxOffset * maxOffset
      let k = disc > 0 ? -hn + Math.sqrt(disc) : 0
      if (k < 2) k = 2
      return { x: chain.node[0] + ndx * k, y: chain.node[1] + ndy * k }
    }

    /**
     * Limit how far the chain's head target may travel in one frame, px.
     * The tail is 144 px long: an unbounded target makes it swing like a whip.
     */
    function limitChainTarget(target, fromX, fromY, maxStep) {
      const dx = target.x - fromX
      const dy = target.y - fromY
      const d = Math.hypot(dx, dy)
      if (d <= maxStep) return target
      const k = maxStep / d
      return { x: fromX + dx * k, y: fromY + dy * k }
    }


    const BODIES = {
      jelly: curtainBody,
      squid: squidBody,
      manta: mantaBody,
      fish: fishBody,
      moonjelly: moonJellyBody,
      octopus: octopusBody,
      bag: bagBody,
      angel: angelBody,
      skirt: skirtBody,
      kelp: kelpBody,
    }

    /** Stage index → 0…1 energy, used for texture strength on non-jelly bodies. */
    function energyOf(form) {
      return form.energy || 0
    }

    /** Raw body of one form at time `t`, in its own units. */
    function rawShape(form, t, out, pulse) {
      const body = BODIES[form.body] || curtainBody
      return body(form, t, out, energyOf(form), pulse)
    }

    /**
     * Project one form into canvas pixels: the raw body, then a framing
     * transform, then the render-layer deformation, so a species describes a
     * body and never a screen position.
     *
     * Everything after `rawShape` is presentation: the fidelity gate compares
     * the raw transform only, so neither pass can break it.
     *
     * Point order and count stay stable across frames here — the deformation
     * diagnostics rely on that; `project` adds the ink-shading pass on top,
     * which drops points and must therefore come last.
     */
    function projectBody(form, t, width, height, out, pulse) {
      const count = rawShape(form, t, out, pulse)
      frame(out, count, form, width, height)
      if (form.chain) poseCurtain(out, count, form.chain)
      return count
    }

    function project(form, t, width, height, out, pulse) {
      const body = form.body || 'jelly'
      const shaded = SHADE_BODIES.has(body)
      let count = rawShape(form, t, out, pulse)
      frame(out, count, form, width, height)
      // the chain poses the framed body: every block rotates about its own
      // anchor onto its node, exactly as the source rotates `bXY` about
      // `baseM0`. It rides on the form (`form.chain`) because the pose is a
      // per-frame fact of the *instance*, not of the species: every gate that
      // calls `project` with a plain form gets the unposed body, and the stage
      // is the thing that owns a chain. It runs before the ink passes so the
      // shading sees the pose that is actually painted.
      if (form.chain) poseCurtain(out, count, form.chain)
      // dropping the surplus points before the deformation pass keeps that
      // pass proportional to the ink that survives, not to the raw grid —
      // and it is what keeps the final ink solid: the thinning happens
      // first, so the ink pass sees at most three points per pixel (the
      // source project inks every point at full strength, so a pixel that
      // ends up with a handful of points must read as solid)
      if (shaded) count = shade(out, count, width, height, false)
      return shaded ? shade(out, count, width, height, true) : count
    }

    const FITS = new Map()

    /** Per-body density ceiling: the rank ladder scales the count below it. */
    // The six ports keep their sources' own sample counts: 1e4 for the
    // four 1e4 sources, 2e4 for the skirt and the kelp. The kelp's two
    // singularities drop 213 of its 20 000 samples; the sea angel's e>0
    // filter keeps about half of its own.
    const BODY_MAX = {
      squid: 13000,
      manta: 12000,
      fish: 13000,
      moonjelly: 10000,
      octopus: 10000,
      bag: 10000,
      angel: 10000,
      skirt: 20000,
      kelp: 20000,
    }
    /**
     * Share of the ceiling a fresh creature starts at. The squid needs a high
     * floor: its comb teeth are `cos(i − t/4)` — one cycle per 2π samples — so
     * below ~8000 points the teeth alias and flicker (3.1 samples per cycle at
     * 5000, 5.1 at 8060).
     *
     * The manta needs one for the same reason, one step down: its wings are a
     * membrane spread over the whole chord, so below ~6000 points the wing
     * breaks into dust instead of holding together (measured 0.9 points per
     * pixel at 4560, which is speckle; 1.9 at 8280, which is a membrane).
     * With the body core carrying a third of the points the wings need more
     * of their own, so the floor went up to the octopus' 0.62.
     *
     * The fish needs one for the same reason, in its own terms: its body is
     * the FISHdesk curve sampled with a stride of 13000/total, so at a low
     * rank every n-th sample is inked and the curve breaks into dashes
     * (measured 1.78 points per inked pixel at 4940 points — the curve in
     * pieces; 2.28 at 8060 — a curve again). The formula is untouched.
     */
    const BODY_FLOOR = {
      squid: 0.62,
      manta: 0.62,
      fish: 0.62,
      // The ports are dense pseudo-random clouds, so they can start lower than
      // the membrane bodies — but not too low: below ~5000 samples the swirl
      // stops reading as a body and starts reading as dust.
      moonjelly: 0.5,
      octopus: 0.5,
      bag: 0.5,
      // the sea angel's e>0 filter throws half the samples away, so it needs
      // a higher floor to keep the same number of points as the others
      angel: 0.7,
      skirt: 0.5,
      kelp: 0.5,
    }

    /** Points a body draws at a given energy (0…1); jelly keeps its own grid. */
    function pointsOf(body, energy) {
      if (body === 'jelly') return null
      const floor = BODY_FLOOR[body] || 0.38
      return Math.round((BODY_MAX[body] || 13000) * (floor + (1 - floor) * energy))
    }

    /**
     * Bodies whose envelope may be capped to the canvas. The jellyfish used to
     * keep the source framing verbatim, which let its outer arm — few points,
     * long reach — fall outside the 2–98 percentile box and get shaved off by
     * the canvas edge; it is capped now so the whole spiral is shown. fish
     * stays verbatim: it carries the source formula's k≈0 singularity, whose
     * rare outlier points land far outside and are canvas-clipped exactly as
     * they always were.
     */
    const ENVELOPE_BODIES = new Set([
      'jelly',
      'squid',
      'manta',
      'moonjelly',
      'octopus',
      'bag',
      'angel',
      'skirt',
      'kelp',
    ])

    /**
     * Framing transform: centre the body and fill most of the box, aspect kept.
     * The envelope is sampled over a full wave period, so travelling
     * deformations never poke outside the canvas at other times.
     */
    function fitOf(form) {
      const key = `${form.id}:${form.body || 'jelly'}`
      const cached = FITS.get(key)
      if (cached) return cached
      if (BAKED && BAKED.fit && BAKED.fit[key]) {
        const hit = BAKED.fit[key]
        FITS.set(key, hit)
        return hit
      }
      const cap = bufferLength(form)
      const maxPts = (cap / 3) * 8
      const scratch = new Float32Array(cap)
      const xs = new Float32Array(maxPts)
      const ys = new Float32Array(maxPts)
      let n = 0
      for (let f = 0; f < 8; f += 1) {
        const written = rawShape(form, 0.4 + f * 0.35, scratch, 0)
        for (let i = 0; i < written; i += 1) {
          xs[n] = scratch[i * 3]
          ys[n] = scratch[i * 3 + 1]
          n += 1
        }
      }
      // Native TypedArray sort is ~20x faster than JS boxed Array.sort with zero GC
      const sx = xs.slice(0, n)
      const sy = ys.slice(0, n)
      sx.sort()
      sy.sort()
      const low = Math.floor(n * 0.02)
      const high = Math.max(low, Math.min(n - 1, Math.floor(n * 0.98)))
      const x0 = sx[low]
      const x1 = sx[high]
      const y0 = sy[low]
      const y1 = sy[high]
      const half = Math.max(1e-6, Math.max(x1 - x0, y1 - y0) / 2)
      const mx = (x0 + x1) / 2
      const my = (y0 + y1) / 2
      let rmax = 0
      let omin = Infinity
      let omax = 0
      for (let i = 0; i < n; i += 1) {
        const x = xs[i]
        const y = ys[i]
        const dx = x - mx
        const dy = y - my
        const r = Math.sqrt(dx * dx + dy * dy)
        if (r > rmax) rmax = r
        const o = Math.sqrt(x * x + y * y)
        if (o < omin) omin = o
        if (o > omax) omax = o
      }
      const fit = { mx, my, half, rmax, omin, omax }
      FITS.set(key, fit)
      return fit
    }

    function bufferLength(form) {
      const body = form.body || 'jelly'
      if (body === 'jelly') return CURTAIN.count * 3
      // non-grid bodies ignore the rank grid entirely; their buffer is the
      // density ceiling so a rank-up can never truncate the silhouette
      return (BODY_MAX[body] || 13000) * 3
    }

    /** How much of the canvas half-width the whole envelope may fill. */
    // 0.94 is the share the bodies were tuned with, as a fraction of THEIR OWN
    // box: the box is per body now (150 px for everyone but the curtain, 320
    // for it), so no rescaling is involved — see `canvasSizeOf`.
    const ENVELOPE_FILL = 0.94
    /**
     * Per-body fill overrides, as a fraction of that body's box.
     *
     * The curtain gets 0.47: that puts its 188.5-unit body at ~150 px — the
     * size the round jellyfish had — and leaves the other ~170 px of its
     * 320 px box for the chain to trail through.
     */
    const ENVELOPE_FILL_BODY = { jelly: 0.47 }

    /**
     * Framing transform for one form: centre the body and fill most of the
     * box, aspect kept. `ox`/`oy` is where the body's own origin lands on the
     * canvas — the render-layer deformation is defined around it.
     */
    function framingOf(form, width, height) {
      const fit = fitOf(form)
      const body = form.body || 'jelly'
      const capped = ENVELOPE_BODIES.has(body)
      // the rewritten species grow with rank; the jellyfish keeps the source
      // framing scale — its rank ladder is the sample grid, not a size
      const sizeMul = capped && body !== 'jelly' ? (form.size || 1) : 1
      const side = Math.min(width, height)
      const fillScale = (side * 0.44 * sizeMul) / fit.half
      let scale = fillScale
      if (capped && fit.rmax > 0) {
        // the whole envelope, outliers and deformation room included, must
        // stay inside the canvas
        const fill = ENVELOPE_FILL_BODY[body] || ENVELOPE_FILL
        scale = Math.min(scale, ((side / 2) * fill) / fit.rmax)
      }
      const cx = width / 2
      const cy = height / 2
      return { fit, scale, cx, cy, ox: cx - fit.mx * scale, oy: cy - fit.my * scale }
    }

    function frame(out, count, form, width, height) {
      const { fit, scale, cx, cy } = framingOf(form, width, height)
      for (let i = 0; i < count; i += 1) {
        out[i * 3] = cx + (out[i * 3] - fit.mx) * scale
        out[i * 3 + 1] = cy + (out[i * 3 + 1] - fit.my) * scale
      }
    }

    /**
     * The jellyfish's own body axis: the SOURCE formula's angle `c`.
     *
     * The comb on this creature is a set of radial hairs — inside one grid
     * row the radius swings ±19 raw units while the angle swings 0.21 rad —
     * so the radius cannot carry the wave's phase: it *is* the comb, and a
     * wave running on it shears every hair apart. That is what the v4 cut
     * did, and what "the shape is deformed" looked like (§9.9). The angle is
     * the other way round: it is smooth along a hair, and it runs the length
     * of the body, from the bell core (c ≈ 2.0) out to the arm tips
     * (c ≈ 4.8) — the same 2.79 rad on every rank.
     *
     * `c` is read out of the source formula rather than copied out of it:
     * `rawShape` is called once per form with the spiral, the mirror and the
     * slice switched off, which makes the output index the grid index and the
     * drawn angle the formula's own `c`. Not one line of the formula is
     * duplicated, and the fidelity gate still guards it.
     */
    /** The bearing that turns a body to face its heading (null = never turns). */
    function bearingOf(body) {
      const species = SPECIES.find(item => item.body === body)
      return species ? species.bearing : null
    }

    /**
     * Bodies whose canvas is placed with the HEAD on `motion.pos` instead of
     * the canvas centre, so the creature leads with its head and the body
     * trails behind it like a trailer instead of swinging around its middle.
     *
     * Only bodies with an unambiguous head are anchored. The jellyfish is a
     * ring around its own origin — its head *is* the origin, already on the
     * pivot — and the octopus' head is the open question F3b. A body with no
     * head at all (a `bearing: null` species) has nothing to anchor.
     *
     * The squid joins them in 2.12.0: F3b settled that the dense mantle
     * leads and the comb teeth trail, so the mantle end IS an unambiguous
     * front — and until then the squid turned about its middle, so nothing
     * about it pulled the body anywhere. The six @yuruyurau ports are
     * swirl clouds with no front at all (their mass is a pseudo-random
     * volume), so they keep turning as one piece; the per-species audit is
     * in tokenmonster-v4-spec.md §17.
     */
    const HEAD_ANCHORED_BODIES = new Set(['fish', 'manta', 'squid'])
    const ANCHORS = new Map()
    /**
     * The clamp hull has to bound the body at *every* moment it can be painted
     * in, so the sampling has to cover both axes the shipped path can vary:
     *
     * - time: the slowest cycle of the slowest anchored body. The fish sweeps
     *   once every 2π / 1.3 = 4.83 s, so a 5 s window covers it; the manta
     *   cycles in 2.07 s. 24 frames, not 8: sparse sampling misses the extreme
     *   pose even inside the window — the old 8-frame hull under-reached by
     *   1.2 px on the manta and 6.7 px on the fish.
     * - pulse: non-jelly bodies are drawn at `bodyPulse`, 0 … 0.9 on feed /
     *   pet, while the hull used to be sampled at 0. Every anchored
     *   body is linear in `pulse` at a fixed t (flap / wave amplitude, body
     *   radius), so the two endpoints bound the whole range.
     *
     * Measured over 24 yaw × t = 0 … 32 s × pulse 0 / 0.45 / 0.9: the old
     * 8-frame 2.45 s pulse-0 hull under-reached by 1.2 px (manta) and 6.7 px
     * (fish) — the fish because the window was shorter than its own cycle,
     * both because of the pulse. This one
     * under-reaches by ≤ 0.5 px everywhere, at 48 projections per form, cached
     * per form so it is paid once per rank rather than per frame.
     */
    const ANCHOR_FRAMES = 24
    const ANCHOR_WINDOW = 5
    /**
     * The sampling of the clamp hull, per body.
     *
     * The window has to cover the body's own slowest cycle, or the hull
     * misses the extremes of the shape. The fish's cycle is 4.85 s and the
     * 5 s window covers it; the squid's body sweeps a full turn in
     * 4π ≈ 12.6 s (the sweep c = d/2 + 1 − t/2) and its breath (2π) and
     * its wave (π/2) divide that turn — so it needs the whole turn, over
     * enough frames to resolve the wave (0.42 s apart, ~3.7 samples per
     * wave cycle). A 5 s window left the hull 20.5 px short of the body.
     */
    const ANCHOR_SAMPLING = { squid: { frames: 32, window: 13 } }
    const ANCHOR_PULSES = [0, 0.9]
    /**
     * Safety margin (layer px) the clamp adds to the hull on every side — only
     * where sampling cannot bound the body.
     *
     * A hull of sampled poses is already tight for the manta (0.03 px),
     * measured over 24 yaw ×
     * t = 0 … 32 s × pulse 0 / 0.45 / 0.9, so it gets no margin: every pixel of
     * margin shrinks the movement box, and 15-minute coverage is a random
     * process (`stepMotion` draws from `Math.random`, so one run says nothing —
     * 63 runs today spanned 94–100% with every corner hit), so a margin that
     * buys no measurable safety is not worth paying for.
     *
     * The fish is different: its `0.3/k` singularity throws outlier points that
     * land *inside* the canvas at moments no sampling sees (the worst ones sit
     * at (149.9, 0.6) and (0.1, 0.6), i.e. on the canvas edge), so the
     * in-canvas body reaches 5.1 px past the hull. Denser sampling does not buy
     * it — 200 frames still under-reach by 2.2 px and 400 by 1.45 px, far too
     * much to pay per rank. 6 px covers the measured 5.1 px, and `check_display`
     * B2 measures the *padded* clamp — the thing that ships — against the real
     * body at 24 moments × 3 pulses × 24 yaw.
     */
    const HULL_PAD = { fish: 6 }

    /**
     * Convex hull (Andrew's monotone chain) of the body around its head
     * anchor, as offsets from the anchor.
     *
     * The clamp needs the body's extreme point in four axis directions at the
     * current yaw, and the extreme of a linear function over a set is always
     * attained at a hull vertex — so a few dozen vertices stand in for 13000
     * points, which is what keeps the clamp affordable per frame.
     */
    function convexHull(xs, ys, ax, ay) {
      const pts = []
      for (let i = 0; i < xs.length; i += 1) pts.push([xs[i] - ax, ys[i] - ay])
      return chainHull(pts)
    }

    /** Monotone chain over a point list; collinear points are dropped. */
    function chainHull(pts) {
      const sorted = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1])
      const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
      const lower = []
      for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
        lower.push(p)
      }
      const upper = []
      for (let i = sorted.length - 1; i >= 0; i -= 1) {
        const p = sorted[i]
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
        upper.push(p)
      }
      lower.pop()
      upper.pop()
      return lower.concat(upper)
    }

    /**
     * Hull of two bodies drawn at once, the second shifted by `(sx, sy)`.
     * A morph paints the old and the new form into the same canvas for 0.9 s,
     * so the clamp has to cover both — and the old form is placed relative to
     * the cross-faded anchor, which is not its own.
     */
    function mergeHulls(a, b, sx, sy) {
      const pts = a.slice()
      for (const [dx, dy] of b) pts.push([dx + sx, dy + sy])
      return chainHull(pts)
    }

    /**
     * Head anchor of one form: where the head sits on the *unrotated* canvas,
     * plus the convex hull of the body around it, sampled over
     * `ANCHOR_FRAMES` × `ANCHOR_WINDOW` × `ANCHOR_PULSES` so that no pose the
     * shipped path can paint reaches past the hull (see the constants).
     *
     * Only points the canvas actually paints count: fish throws a handful of
     * samples hundreds of pixels outside (its `0.3/k` singularity), and those
     * are clipped, not part of the head or of the reach.
     */
    /**
     * Exact convex hull of a single frame's in-canvas points using Akl-Toussaint
     * quadrilateral pruning: eliminates >95% of strictly interior points in O(n)
     * before monotone chain, producing the mathematically identical hull ~50x faster.
     */
    function frameHull(buf, count, width, height) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      let pMinX = 0, pMinXy = 0, pMaxX = 0, pMaxXy = 0, pMinYx = 0, pMinY = 0, pMaxYx = 0, pMaxY = 0
      let valid = 0
      for (let i = 0; i < count; i += 1) {
        const x = buf[i * 3]
        const y = buf[i * 3 + 1]
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        valid += 1
        if (x < minX) { minX = x; pMinX = x; pMinXy = y }
        if (x > maxX) { maxX = x; pMaxX = x; pMaxXy = y }
        if (y < minY) { minY = y; pMinYx = x; pMinY = y }
        if (y > maxY) { maxY = y; pMaxYx = x; pMaxY = y }
      }
      if (valid === 0) return []
      // Inner bounding rectangle of the 4 extreme vertices: any point strictly
      // inside all four half-planes of quad (minX -> minY -> maxX -> maxY) is
      // strictly interior to the convex hull and cannot be a hull vertex.
      const qx0 = pMinX, qy0 = pMinXy
      const qx1 = pMinYx, qy1 = pMinY
      const qx2 = pMaxX, qy2 = pMaxXy
      const qx3 = pMaxYx, qy3 = pMaxY
      const pts = [[qx0, qy0], [qx1, qy1], [qx2, qy2], [qx3, qy3]]
      for (let i = 0; i < count; i += 1) {
        const x = buf[i * 3]
        const y = buf[i * 3 + 1]
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        // Cross products against the 4 CCW/CW edges of the extreme quad
        const c0 = (qx1 - qx0) * (y - qy0) - (qy1 - qy0) * (x - qx0)
        const c1 = (qx2 - qx1) * (y - qy1) - (qy2 - qy1) * (x - qx1)
        const c2 = (qx3 - qx2) * (y - qy2) - (qy3 - qy2) * (x - qx2)
        const c3 = (qx0 - qx3) * (y - qy3) - (qy0 - qy3) * (x - qx3)
        if ((c0 > 0 && c1 > 0 && c2 > 0 && c3 > 0) || (c0 < 0 && c1 < 0 && c2 < 0 && c3 < 0)) continue
        pts.push([x, y])
      }
      return chainHull(pts)
    }

    function headAnchorOf(form, width, height) {
      const body = form.body || 'jelly'
      const bearing = bearingOf(body)
      if (bearing === null || !HEAD_ANCHORED_BODIES.has(body)) return null
      const key = `${form.id}:${body}:${width}x${height}`
      const cached = ANCHORS.get(key)
      if (cached) return cached
      if (BAKED && BAKED.anchor && BAKED.anchor[key]) {
        const hit = BAKED.anchor[key]
        ANCHORS.set(key, hit)
        return hit
      }
      const fx = Math.cos(bearing)
      const fy = -Math.sin(bearing)
      const scratch = new Float32Array(bufferLength(form))
      const hullPts = []
      let hx = 0
      let hy = 0
      let hn = 0
      const sampling = ANCHOR_SAMPLING[body] || { frames: ANCHOR_FRAMES, window: ANCHOR_WINDOW }
      for (const pulse of ANCHOR_PULSES) {
        for (let f = 0; f < sampling.frames; f += 1) {
          const count = rawShape(form, 0.4 + (f * sampling.window) / (sampling.frames - 1), scratch, pulse)
          frame(scratch, count, form, width, height)
          let lead = -Infinity
          let tail = Infinity
          for (let i = 0; i < count; i += 1) {
            const x = scratch[i * 3]
            const y = scratch[i * 3 + 1]
            if (x < 0 || y < 0 || x >= width || y >= height) continue
            const along = x * fx + y * fy
            if (along > lead) lead = along
            if (along < tail) tail = along
          }
          if (!(lead > tail)) continue
          const cut = tail + (lead - tail) * 0.95
          for (let i = 0; i < count; i += 1) {
            const x = scratch[i * 3]
            const y = scratch[i * 3 + 1]
            if (x < 0 || y < 0 || x >= width || y >= height) continue
            if (x * fx + y * fy < cut) continue
            hx += x
            hy += y
            hn += 1
          }
          // Conv(union S_f) === Conv(union Conv(S_f)): per-frame pruned hull
          const fh = frameHull(scratch, count, width, height)
          for (let k = 0; k < fh.length; k += 1) hullPts.push(fh[k])
        }
      }
      if (hn === 0) return null
      hx /= hn
      hy /= hn
      for (let k = 0; k < hullPts.length; k += 1) {
        hullPts[k] = [hullPts[k][0] - hx, hullPts[k][1] - hy]
      }
      const hull = chainHull(hullPts)
      let reach = 0
      for (const [dx, dy] of hull) reach = Math.max(reach, Math.hypot(dx, dy))
      let front = -Infinity
      for (const [dx, dy] of hull) front = Math.max(front, dx * fx + dy * fy)
      const anchor = { body, pad: HULL_PAD[body] || 0, hx, hy, hull, reach, front: front > -Infinity ? front : 0 }
      ANCHORS.set(key, anchor)
      return anchor
    }

    /**
     * The body's extent around its head anchor, in layer pixels, at one yaw:
     * the four extreme offsets the body reaches from the head, already scaled
     * by ROT_FIT — the same transform the renderer applies — plus the body's
     * `HULL_PAD`, so what the clamp keeps inside the area is the body that is
     * actually painted and not just the sampled poses.
     *
     * `breathe` is the sprite's current breath. The shipped code passes the
     * CURRENT value: a constant upper bound made the bound 6% larger than the
     * body is, and the fish spent a fifth of its time being dragged back onto
     * it (616 → 1514 corrected frames in three seeds × 120 s). The gates pass
     * `BREATHE_UPPER_BOUND` instead, because a gate has to hold the worst
     * case while the runtime holds the truth.
     */
    function headExtentOf(anchor, yaw, breathe) {
      const cos = Math.cos(yaw)
      const sin = Math.sin(yaw)
      const scale = ROT_FIT * (breathe == null ? 1 : breathe)
      const pad = anchor.pad != null ? anchor.pad : HULL_PAD[anchor.body] || 0
      let dx0 = Infinity
      let dx1 = -Infinity
      let dy0 = Infinity
      let dy1 = -Infinity
      for (let i = 0; i < anchor.hull.length; i += 1) {
        const dx = anchor.hull[i][0]
        const dy = anchor.hull[i][1]
        const rx = (dx * cos - dy * sin) * scale
        const ry = (dx * sin + dy * cos) * scale
        if (rx < dx0) dx0 = rx
        if (rx > dx1) dx1 = rx
        if (ry < dy0) dy0 = ry
        if (ry > dy1) dy1 = ry
      }
      return { dx0: dx0 - pad, dx1: dx1 + pad, dy0: dy0 - pad, dy1: dy1 + pad, pad }
    }

    /**
     * Bring a coordinate back inside a range, at no more than PULL_RATE px
     * per frame.
     *
     * The hard clamp teleported: the bound moves as the body turns, and the
     * head jumped to the new bound in a single frame.
     */
    function pullIn(value, lo, hi, dt = 1 / 60) {
      const gain = 1 - Math.exp(-Math.max(0.001, dt) / 0.08)
      if (value < lo) return Math.min(lo, value + Math.min(PULL_RATE, (lo - value) * gain))
      if (value > hi) return Math.max(hi, value - Math.min(PULL_RATE, (value - hi) * gain))
      return value
    }

    /**
     * Ink shading by local density. The source grid piles tens of points into
     * one pixel (the larva's worst 14×14 window carried 4142 points), and
     * since the painter keeps the *strongest* ink per pixel that reads as a
     * solid black blot. Two passes fix it: at most SHADE_KEEP points survive
     * per canvas pixel, and a pixel carrying more than SHADE_FREE points inks
     * proportionally lighter — dense regions become a translucent wash, sparse
     * edges stay crisp.
     *
     * The exponent is the tension between the source project and the wash.
     * Upstream draws `screen.set_at(...)` — **one point inks its pixel at full
     * strength**, so the demo's dense head is a *solid* white mass and the
     * whole difference between head and fringe is spatial, not tonal. The wash
     * inverted that: with γ = 0.8 the dense head ended up the *faintest* part
     * of the drawing (head/fringe ink ratio 0.30) and the creature read as a
     * ghost with crisp fringes. γ = 0.3 puts the head back at 0.66 and lifts
     * the solid-pixel share from 54.2% to 79.8% of the upstream's, while the
     * fringe stays at full ink and the body still never becomes an opaque
     * blot over the message text. See `tokenmonster-jelly-upstream-plan.md`
     * and the `_tools/check_jelly_upstream.mjs` gate.
     *
     * The survivors are the SHADE_KEEP *strongest* points of each pixel, not
     * the first three the grid happened to emit: keeping "the first three"
     * let a pixel drop its darkest ink and keep three faint ones, which the
     * probe measured as 610 such pixels on the rank-0 jellyfish and 56581
     * byte·px of ink lost. Insertion into a three-slot list is O(1) a point.
     *
     * `withInk: false` only thins (the pre-deformation pass); the shipped
     * path runs it with ink, after the deformation. The ink it writes is the
     * per-point strength the sprite's alpha reads.
     */
    // The squid keeps the density wash — its comb piles tens of samples into a
    // pixel. The jellyfish is out of it: the curtain is sparse (1.7 samples per
    // canvas pixel), so the wash had nothing to do there, and the 3D palette
    // runs along the SAMPLE INDEX — a pass that drops points would break that
    // mapping.
    const SHADE_BODIES = new Set(['squid'])
    const SHADE_KEEP = 3
    const SHADE_FREE = 3
    const SHADE_GAMMA = 0.3
    const SHADE_LUT = new Float32Array(256)
    for (let h = 0; h < 256; h += 1) {
      SHADE_LUT[h] = h <= SHADE_FREE ? 1 : Math.pow(SHADE_FREE / h, SHADE_GAMMA)
    }
    const SHADE_SCRATCH = new Map()

    /**
     * Thin the point cloud per canvas pixel, and (with `withInk`) light the
     * survivors by how many points shared their pixel.
     *
     * `side` rides along with the points when the caller has one (the
     * jellyfish's wave phase): the pass drops points, and the caller's array
     * has to drop exactly the same ones.
     */
    function shade(out, count, width, height, withInk, side) {
      const w = Math.max(1, Math.floor(width))
      const h = Math.max(1, Math.floor(height))
      const key = `${w}x${h}`
      let scratch = SHADE_SCRATCH.get(key)
      if (!scratch) {
        scratch = {
          hits: new Int32Array(w * h),
          kept: new Int32Array(w * h),
          topIdx: new Int32Array(w * h * SHADE_KEEP),
          topStr: new Float32Array(w * h * SHADE_KEEP),
          cells: new Int32Array(0),
          touched: new Int32Array(0),
          keep: new Uint8Array(0),
        }
        SHADE_SCRATCH.set(key, scratch)
      }
      const { hits, kept, topIdx, topStr } = scratch
      if (scratch.cells.length < count) {
        scratch.cells = new Int32Array(count)
        scratch.touched = new Int32Array(count)
        scratch.keep = new Uint8Array(count)
      }
      const cells = scratch.cells
      const touched = scratch.touched
      const keep = scratch.keep
      // pass 1: which canvas pixel each point lands in, and how many land there
      let touchedCount = 0
      for (let i = 0; i < count; i += 1) {
        const x = Math.floor(out[i * 3])
        const y = Math.floor(out[i * 3 + 1])
        if (x < 0 || y < 0 || x >= w || y >= h) {
          cells[i] = -1
          continue
        }
        const cell = y * w + x
        cells[i] = cell
        if (hits[cell] === 0) {
          touched[touchedCount] = cell
          touchedCount += 1
        }
        hits[cell] += 1
      }
      // pass 2: elect the SHADE_KEEP strongest points of every pixel
      for (let i = 0; i < count; i += 1) {
        const cell = cells[i]
        if (cell < 0) {
          keep[i] = 1
          continue
        }
        keep[i] = 0
        const base = cell * SHADE_KEEP
        const strength = out[i * 3 + 2]
        const n = kept[cell]
        if (n < SHADE_KEEP) {
          topIdx[base + n] = i
          topStr[base + n] = strength
          kept[cell] = n + 1
          keep[i] = 1
          continue
        }
        let weak = 0
        for (let j = 1; j < SHADE_KEEP; j += 1) if (topStr[base + j] < topStr[base + weak]) weak = j
        if (strength > topStr[base + weak]) {
          keep[topIdx[base + weak]] = 0
          topIdx[base + weak] = i
          topStr[base + weak] = strength
          keep[i] = 1
        }
      }
      // pass 3: compact the survivors, ink dense pixels lighter
      let written = 0
      for (let i = 0; i < count; i += 1) {
        const cell = cells[i]
        if (cell >= 0) {
          if (!keep[i]) continue
          keep[i] = 0
        }
        const factor = cell >= 0 && withInk ? SHADE_LUT[hits[cell] < 256 ? hits[cell] : 255] : 1
        out[written * 3] = out[i * 3]
        out[written * 3 + 1] = out[i * 3 + 1]
        out[written * 3 + 2] = out[i * 3 + 2] * factor
        if (side) side[written] = side[i]
        written += 1
      }
      // only the pixels this frame touched are reset, not the whole canvas
      for (let j = 0; j < touchedCount; j += 1) {
        hits[touched[j]] = 0
        kept[touched[j]] = 0
      }
      return written
    }

    function hexToRgb(hex) {
      const value = parseInt(hex.slice(1), 16)
      return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
    }

    /** The palette's own sRGB → linear transfer. */
    function paletteSrgbToLinear(byte) {
      const s = byte / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }

    function paletteLinearToSrgb(value) {
      const v = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
      return Math.max(0, Math.min(1, v))
    }

    /** sRGB bytes → OKLab. */
    function rgbToOklab(rgb) {
      const r = paletteSrgbToLinear(rgb[0])
      const g = paletteSrgbToLinear(rgb[1])
      const b = paletteSrgbToLinear(rgb[2])
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
      return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
      ]
    }

    /** OKLab → sRGB bytes. */
    function oklabToRgb(lab) {
      const l = (lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2]) ** 3
      const m = (lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2]) ** 3
      const s = (lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2]) ** 3
      return [
        Math.round(paletteLinearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * 255),
        Math.round(paletteLinearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * 255),
        Math.round(paletteLinearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * 255),
      ]
    }

    /**
     * Mix two palette stops perceptually.
     *
     * sRGB byte interpolation walks through a washed-out middle: two bright
     * stops meet in a colour that belongs to neither, and the ramp shows a
     * grey band where the hue turns. OKLab keeps lightness, chroma and hue
     * apart, so the same stops read as one continuous colour journey. The
     * hue takes the shorter way round the wheel.
     */
    function mixPerceptual(a, b, amount) {
      const labA = rgbToOklab(a)
      const labB = rgbToOklab(b)
      const chromaA = Math.hypot(labA[1], labA[2])
      const chromaB = Math.hypot(labB[1], labB[2])
      let hueA = (Math.atan2(labA[2], labA[1]) * 180) / Math.PI
      let hueB = (Math.atan2(labB[2], labB[1]) * 180) / Math.PI
      if (hueA < 0) hueA += 360
      if (hueB < 0) hueB += 360
      let delta = hueB - hueA
      if (delta > 180) delta -= 360
      if (delta < -180) delta += 360
      const hue = ((hueA + delta * amount) * Math.PI) / 180
      const chroma = chromaA + (chromaB - chromaA) * amount
      const [r, g, bl] = oklabToRgb([
        labA[0] + (labB[0] - labA[0]) * amount,
        chroma * Math.cos(hue),
        chroma * Math.sin(hue),
      ])
      return `rgb(${r},${g},${bl})`
    }

    function paletteColor(form, ratio, dark = false) {
      // Rank 0 is monochrome ink in both themes. Its palette entry in FORMS
      // is kept for the palette gate's tier bookkeeping; what ships is here.
      if (form && form.id === FORMS[0].id) return dark ? RANK0_INK.dark : RANK0_INK.light
      // the curtain's colour path is the source script's own: four colours,
      // walked along the body (sample index → palette stop), not along the
      // radius the other species use. See CURTAIN_PALETTE. The tide is the
      // exception for every body, curtain included: the second tier's band
      // replaces the source hues at rank 1 (拍板 2026-12-10).
      const palette = (form.body || 'jelly') === 'jelly' && !form.tide ? CURTAIN_PALETTE : form.palette
      if (palette.length === 1) return palette[0]
      const pos = Math.min(palette.length - 1.001, Math.max(0, ratio) * (palette.length - 1))
      const head = palette[Math.floor(pos)]
      const tail = palette[Math.floor(pos) + 1] || head
      return mixPerceptual(hexToRgb(head), hexToRgb(tail), pos - Math.floor(pos))
    }

    /**
     * The form's palette as sRGB bytes along a 64-step ramp, cached per form.
     *
     * The 3D path has its own ramp in linear light; this one is in the bytes
     * a gate can compare against a CSS colour, so the halo's colours can be
     * checked without a browser.
     */
    const GLOW_RAMPS = new Map()
    function glowRampFor(form, dark = false) {
      const key = `${form.id}:${form.body || 'jelly'}:${dark ? 'dark' : 'light'}`
      const hit = GLOW_RAMPS.get(key)
      if (hit) return hit
      if (BAKED && BAKED.glowRamp && BAKED.glowRamp[key]) {
        const lut = Uint8Array.from(BAKED.glowRamp[key])
        GLOW_RAMPS.set(key, lut)
        return lut
      }
      const lut = new Uint8Array(64 * 3)
      for (let i = 0; i < 64; i += 1) {
        const [r, g, b] = inkBytes(paletteColor(form, i / 63, dark), 1)
        lut[i * 3] = r
        lut[i * 3 + 1] = g
        lut[i * 3 + 2] = b
      }
      GLOW_RAMPS.set(key, lut)
      return lut
    }

    // ──────────────────────────────── canvas ───────────────────────────────

    /**
     * Edge of the square the curtain is drawn into, in CSS pixels.
     *
     * It used to be the box of *every* body, and it used to be 150. The
     * curtain needs 320: its chain trails up to ~144 px behind its head, and a
     * box that only just fits the body cannot show that. One shared box is
     * what then made every other species fill 22–43 % of the stage it was
     * drawn on (measured by `check_ports`), so the box is now per body — see
     * `canvasSizeOf`. This constant is the curtain's.
     */
    const CANVAS_SIZE = 320
    /**
     * The sprite box each body is drawn into, in CSS pixels.
     *
     * Every body but the curtain keeps the 150 px box its fills were tuned in;
     * the curtain gets 320 for its tail room. Sharing one box between them was
     * the bug: the fills are fractions OF THE BOX (`ENVELOPE_FILL`), so
     * doubling the box halved every body's share of it.
     */
    function canvasSizeOf(body) {
      return (body || 'jelly') === 'jelly' ? CANVAS_SIZE : 150
    }

    /** The box of one form — the canvas is sized per body, not per session. */
    function boxOf(form) {
      return canvasSizeOf((form && form.body) || 'jelly')
    }
    const DPR_LIMIT = 2
    /** How long the feed's thick-ink pulse lasts, in milliseconds. */
    const FEED_MS = 900
    /**
     * How long the feed's coloured halo lasts, in milliseconds: three
     * seconds, the same span as the feed itself.
     */
    const GLOW_MS = 3000
    /** The halo's rise and its fall, in seconds. */
    const GLOW_RISE = 0.25
    const GLOW_FALL = 0.7

    /**
     * How strongly the creature wears its colours, 0…1.
     *
     * The halo rises in a quarter of a second — the creature lights up as
     * the food lands — holds, and fades over the last seven tenths. A hard
     * cut back to ink would read as a glitch, not as an ending.
     */
    function glowAmount(glow, seconds) {
      if (!glow || seconds >= glow.until) return 0
      const rise = (seconds - glow.t0) / GLOW_RISE
      const fall = (glow.until - seconds) / GLOW_FALL
      return Math.max(0, Math.min(1, Math.min(rise, fall)))
    }

    /**
     * The feed's thick-ink pulse, 0…0.9.
     *
     * A half-sine over FEED_MS: it rises as the food lands, peaks half way,
     * and is gone by the end. FEED_MS is in milliseconds and the age it is
     * divided by is in seconds — mixing the two once stretched the pulse to
     * seven and a half minutes (it peaked 450 s after the feed), so the
     * pulse the README promises never showed up at all.
     */
    function feedPulseOf(motion, seconds) {
      const age = seconds - (motion.lastFeedSeen || seconds)
      const feedAge = Math.max(0, 1 - age / (FEED_MS / 1000))
      return Math.sin(feedAge * Math.PI) * 0.9
    }

    /**
     * Monochrome ink that survives both themes: black on light, white on dark.
     * Read from the transcript background, because the creature floats over it.
     */
    function inkFor(element) {
      const parse = value => {
        const parts = String(value).replace(/^rgba?\(|\)$/g, '').split(',').map(Number)
        if (parts.length < 3 || parts.some(Number.isNaN)) return null
        const alpha = parts.length > 3 ? parts[3] : 1
        if (!(alpha > 0.2)) return null
        return (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255
      }
      try {
        // the transcript itself is usually transparent: walk up to the real surface
        let node = element
        while (node && node.nodeType === 1) {
          const lum = parse(window.getComputedStyle(node).backgroundColor)
          if (lum !== null) return lum < 0.45 ? 'rgba(255,255,255,0.95)' : 'rgba(0,0,0,0.92)'
          node = node.parentElement
        }
        return 'rgba(0,0,0,0.92)'
      } catch (error) {
        return 'rgba(0,0,0,0.92)'
      }
    }


    /** Parse `rgba(...)` once: the GL path needs the ink's mean channel and its alpha. */
    function inkBytes(ink, fallbackAlpha) {
      const parts = String(ink).replace(/^rgba?\(|\)$/g, '').split(',').map(Number)
      if (parts.length < 3 || parts.some(Number.isNaN)) return [0, 0, 0, Math.round(255 * fallbackAlpha)]
      return [parts[0], parts[1], parts[2], Math.round(255 * (parts.length > 3 ? parts[3] : fallbackAlpha))]
    }

    // ──────────────────────────────── 3D ────────────────────────────────

    /**
     * Native WebGL2 point-cloud renderer (replaces the 465 KB three.js bundle).
     *
     * Matches the exact perspective camera, soft radial dot, ACES filmic tone
     * mapping, linear->sRGB output transfer and additive/normal blending of the
     * reference 3D model, while adding a zero-upload GPU vertex-shader fast
     * path for jelly and fish so steady-state CPU drops to <0.05 ms/frame.
     */
    const GL_BLENDING_NORMAL = 1
    const GL_BLENDING_ADDITIVE = 2
    const GL_TONE_NONE = 0
    const GL_TONE_ACES = 1

    /** One canvas pixel is one world unit at z = 0: the projection frames the
        canvas square exactly, so a point lands where it was projected. */
    const GL_FOV = 38
    const GL_CAM_Z = 3.0
    const GL_WORLD = GL_CAM_Z * Math.tan((GL_FOV * Math.PI / 180) / 2)
    /** The depth may never exceed this share of the canvas half-width: a
        body that overflows its canvas (the fish does) must not be able to
        push its near side towards the camera and blow the framing apart.
        The canvas is per body, so the limit is a function of the box; this
        constant is the curtain's own (the gate pins it). */
    const GL_DEPTH_LIMIT = 0.3 * (CANVAS_SIZE / 2)
    /** The same limit for any body's box. */
    function glDepthLimitOf(size) {
      return 0.3 * (size / 2)
    }
    /** The body rolls around its own long axis — that roll is where most of
        the 3D read comes from. */
    const GL_ROLL = 0.55
    /** How fast the body rolls, in rad/s: one full sway every ~28 s. */
    const GL_ROLL_RATE = 0.22
    /** The sprite's diameter in device pixels. One sample used to ink one
        full pixel; the sprite is soft, so it has to be wider than one pixel
        to lay down comparable ink — and a creature drawn only by soft
        sprites reads as a ghost if it is not. The factor is measured. */
    const GL_DOT_PX = 2.24
    /** Points the WebGL path can hold. The densest body is the fish at
        13 000 samples (measured), so 24 000 leaves room for the morph's
        second layer. */
    const GL_MAX_POINTS = 24000
    /** How much light the light theme takes off the palette. The
        criterion is the ink's contrast against a light transcript: at
        4.5:1 the darkest palette colour still reads as ink (measured in
        the browser probe). */
    const GL_LIGHT_INK = 0.23
    /** How often a lost context may come back before the 3D path is given
        up for good. */
    const GL_RESTORE_LIMIT = 3

    /* ── scratch buffers, allocated on first use ──────────────────────────── */
    let glScratch = null
    function glScratchBuffers() {
      if (!glScratch) {
        glScratch = {
          u: new Float32Array(GL_MAX_POINTS),
          v: new Float32Array(GL_MAX_POINTS),
          x: new Float32Array(GL_MAX_POINTS),
          y: new Float32Array(GL_MAX_POINTS),
          z: new Float32Array(GL_MAX_POINTS),
          radius: new Float32Array(GL_MAX_POINTS),
          order: new Uint32Array(GL_MAX_POINTS),
          buckets: new Uint32Array(256),
          hist: new Uint32Array(256),
          hist2: new Uint32Array(256),
          hist3: new Uint32Array(256),
        }
      }
      return glScratch
    }

    /** The scratch point the single-point helpers write into. */
    const glPoint = { x: 0, y: 0, z: 0 }

    /** The histogram bin a value falls into. */
    function glBin(value, min, max) {
      const b = (((value - min) / (max - min)) * 255) | 0
      return b < 0 ? 0 : (b > 255 ? 255 : b)
    }

    /**
     * The percentile of a histogram.
     *
     * The bin's own edge is the answer: a percentile of a histogram is
     * only as fine as the histogram is.
     */
    function percentileOf(hist, min, max, count, pick) {
      const want = count * pick
      let acc = 0
      for (let b = 0; b < 256; b += 1) {
        const before = acc
        acc += hist[b]
        if (before < want && acc >= want) return min + (b / 255) * (max - min)
      }
      return max
    }

    /**
     * The percentile ranges of the canvas coordinates, in two passes.
     *
     * The body's frame needs five ranges (x, y, |u|, |v|, r) and the
     * densest body has thirteen thousand samples: five ranges of two
     * passes each is ten passes over the cloud, which is a frame budget
     * worth arguing about. So the ranges that share a pass share it.
     */
    function percentileRangeXY(buffer, count, lo, hi, size) {
      const s = glScratchBuffers()
      // Ignore off-canvas singularity outliers (e.g. fish's 0.3/k pole at ±30,000 px):
      // including them collapses the 256-bin histogram to >100 px/bin and causes
      // multi-pixel frame-to-frame centroid jitter.
      const bound = size > 0 ? size : 0
      let xmin = Infinity
      let xmax = -Infinity
      let ymin = Infinity
      let ymax = -Infinity
      let valid = 0
      for (let i = 0; i < count; i += 1) {
        const x = buffer[i * 3]
        const y = buffer[i * 3 + 1]
        if (bound > 0 && (x < 0 || x > bound || y < 0 || y > bound)) continue
        if (x < xmin) xmin = x
        if (x > xmax) xmax = x
        if (y < ymin) ymin = y
        if (y > ymax) ymax = y
        valid += 1
      }
      const filtered = bound > 0 && valid >= 16
      if (!filtered) {
        xmin = Infinity; xmax = -Infinity; ymin = Infinity; ymax = -Infinity; valid = count
        for (let i = 0; i < count; i += 1) {
          const x = buffer[i * 3]
          const y = buffer[i * 3 + 1]
          if (x < xmin) xmin = x
          if (x > xmax) xmax = x
          if (y < ymin) ymin = y
          if (y > ymax) ymax = y
        }
      }
      if (!(xmax > xmin) || !(ymax > ymin)) return [xmin, xmax, ymin, ymax]
      s.hist.fill(0)
      s.hist2.fill(0)
      for (let i = 0; i < count; i += 1) {
        const x = buffer[i * 3]
        const y = buffer[i * 3 + 1]
        if (filtered && (x < 0 || x > bound || y < 0 || y > bound)) continue
        s.hist[glBin(x, xmin, xmax)] += 1
        s.hist2[glBin(y, ymin, ymax)] += 1
      }
      return [
        percentileOf(s.hist, xmin, xmax, valid, lo),
        percentileOf(s.hist, xmin, xmax, valid, hi),
        percentileOf(s.hist2, ymin, ymax, valid, lo),
        percentileOf(s.hist2, ymin, ymax, valid, hi),
      ]
    }

    /** The percentile ranges of |u|, |v| and the radius, in two passes. */
    function percentileRangeUVR(count, lo, hi, limit) {
      const s = glScratchBuffers()
      const cap = limit > 0 ? limit : 0
      let umin = Infinity
      let umax = -Infinity
      let vmin = Infinity
      let vmax = -Infinity
      let rmin = Infinity
      let rmax = -Infinity
      let valid = 0
      for (let i = 0; i < count; i += 1) {
        const r = s.radius[i]
        if (cap > 0 && r > cap) continue
        const u = s.u[i] < 0 ? -s.u[i] : s.u[i]
        const v = s.v[i] < 0 ? -s.v[i] : s.v[i]
        if (u < umin) umin = u
        if (u > umax) umax = u
        if (v < vmin) vmin = v
        if (v > vmax) vmax = v
        if (r < rmin) rmin = r
        if (r > rmax) rmax = r
        valid += 1
      }
      const filtered = cap > 0 && valid >= 16
      if (!filtered) {
        umin = Infinity; umax = -Infinity; vmin = Infinity; vmax = -Infinity; rmin = Infinity; rmax = -Infinity; valid = count
        for (let i = 0; i < count; i += 1) {
          const u = s.u[i] < 0 ? -s.u[i] : s.u[i]
          const v = s.v[i] < 0 ? -s.v[i] : s.v[i]
          const r = s.radius[i]
          if (u < umin) umin = u
          if (u > umax) umax = u
          if (v < vmin) vmin = v
          if (v > vmax) vmax = v
          if (r < rmin) rmin = r
          if (r > rmax) rmax = r
        }
      }
      if (!(umax > umin) || !(vmax > vmin) || !(rmax > rmin)) {
        return [umin, umax, vmin, vmax, rmin, rmax]
      }
      s.hist.fill(0)
      s.hist2.fill(0)
      s.hist3.fill(0)
      for (let i = 0; i < count; i += 1) {
        const r = s.radius[i]
        if (filtered && r > cap) continue
        const u = s.u[i] < 0 ? -s.u[i] : s.u[i]
        const v = s.v[i] < 0 ? -s.v[i] : s.v[i]
        s.hist[glBin(u, umin, umax)] += 1
        s.hist2[glBin(v, vmin, vmax)] += 1
        s.hist3[glBin(r, rmin, rmax)] += 1
      }
      return [
        percentileOf(s.hist, umin, umax, valid, lo),
        percentileOf(s.hist, umin, umax, valid, hi),
        percentileOf(s.hist2, vmin, vmax, valid, lo),
        percentileOf(s.hist2, vmin, vmax, valid, hi),
        percentileOf(s.hist3, rmin, rmax, valid, lo),
        percentileOf(s.hist3, rmin, rmax, valid, hi),
      ]
    }

    /**
     * The body's own frame: its long axis, its centre and its extent.
     *
     * Fixes two severe 3D-roll jitter sources:
     *   1. Off-canvas singularity outliers (fish's 0.3/k) are excluded before
     *      histogramming, keeping bin width <= 0.6 px instead of > 100 px.
     *   2. Covariance eigenvectors are sign-ambiguous (`±e`): crossing the
     *      `atan2` ±π branch cut used to flip `(eu, ev)` by 180° in one frame,
     *      inverting the 3D roll and jerking the fish anchor by up to 24 px.
     *      Anatomical bodies canonicalize onto their fixed half-plane, and
     *      `prevFrame` enforces temporal sign continuity + isotropy lock for
     *      every species so 180° flips are strictly zero.
     */
    const VERTICAL_AXIS_BODIES = new Set(['fish', 'squid', 'jelly', 'kelp'])
    const HORIZONTAL_AXIS_BODIES = new Set(['manta'])

    function glBodyFrame(buffer, count, size = CANVAS_SIZE, body = null, prevFrame = null) {
      const s = glScratchBuffers()
      const box = percentileRangeXY(buffer, count, 0.02, 0.98, size)
      const bx = [box[0], box[1]]
      const by = [box[2], box[3]]
      let cx = (bx[0] + bx[1]) / 2
      let cy = (by[0] + by[1]) / 2
      let sxx = 0
      let syy = 0
      let sxy = 0
      let n = 0
      for (let i = 0; i < count; i += 1) {
        const x = buffer[i * 3]
        const y = buffer[i * 3 + 1]
        if (x < bx[0] || x > bx[1] || y < by[0] || y > by[1]) continue
        const dx = x - cx
        const dy = y - cy
        sxx += dx * dx
        syy += dy * dy
        sxy += dx * dy
        n += 1
      }
      if (n > 1) {
        sxx /= n
        syy /= n
        sxy /= n
      } else {
        sxx = 1
        syy = 1
        sxy = 0
      }
      // Principal axis with isotropy protection & continuous sign alignment
      const aniso = Math.hypot(sxx - syy, 2 * sxy)
      const trace = sxx + syy
      let eu
      let ev
      if (prevFrame && trace > 1e-6 && aniso < 0.08 * trace) {
        eu = prevFrame.eu
        ev = prevFrame.ev
      } else {
        const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy)
        eu = Math.cos(theta)
        ev = Math.sin(theta)
        if (body && VERTICAL_AXIS_BODIES.has(body)) {
          if (ev < 0 || (ev === 0 && eu < 0)) { eu = -eu; ev = -ev }
        } else if (body && HORIZONTAL_AXIS_BODIES.has(body)) {
          if (eu < 0 || (eu === 0 && ev < 0)) { eu = -eu; ev = -ev }
        } else if (prevFrame) {
          if (eu * prevFrame.eu + ev * prevFrame.ev < 0) { eu = -eu; ev = -ev }
        } else if (Math.abs(ev) > Math.abs(eu) ? ev < 0 : eu < 0) {
          eu = -eu; ev = -ev
        }
        // Smooth axis transitions on stateful swirl clouds to prevent rapid spin
        if (prevFrame && (!body || (!VERTICAL_AXIS_BODIES.has(body) && !HORIZONTAL_AXIS_BODIES.has(body)))) {
          const blend = 0.2
          const bxu = prevFrame.eu * (1 - blend) + eu * blend
          const bxv = prevFrame.ev * (1 - blend) + ev * blend
          const bn = Math.hypot(bxu, bxv) || 1
          eu = bxu / bn
          ev = bxv / bn
        }
      }
      for (let i = 0; i < count; i += 1) {
        const dx = buffer[i * 3] - cx
        const dy = buffer[i * 3 + 1] - cy
        s.u[i] = dx * eu + dy * ev
        s.v[i] = -dx * ev + dy * eu
        s.radius[i] = Math.sqrt(dx * dx + dy * dy)
      }
      const ext = percentileRangeUVR(count, 0.02, 0.98, size)
      return { cx, cy, eu, ev, umax: ext[1], vmax: ext[3], rmax: ext[5], size, body }
    }

    /**
     * How thick the body is: a lens, thickest on its centre line.
     */
    function glThickness(frame) {
      return Math.max(
        3,
        Math.min(0.5 * Math.sqrt(Math.max(1, frame.vmax * frame.umax)), glDepthLimitOf(frame.size)),
      )
    }

    /**
     * Roll one point around the body's long axis.
     *
     * The source point cloud is flat — every point has the same z — so the
     * depth is synthesised here, once, and the renderer reads those numbers.
     * The body is a lens, not a sheet: it is thickest on its centre line and zero at the outline, and the roll turns that
     * lens around the long axis — the belly swings towards the viewer and
     * away again, which is what a swimming body actually does.
     */
    function glRollPoint(frame, thickness, cr, sr, u, v, out) {
      const limit = glDepthLimitOf(frame.size)
      const vn = frame.vmax > 0 ? v / frame.vmax : 0
      const belly = thickness * Math.sqrt(Math.max(0, 1 - vn * vn))
      const vc = v < -limit ? -limit : (v > limit ? limit : v)
      const vr = v * cr + belly * sr
      out.x = frame.cx + u * frame.eu - vr * frame.ev
      out.y = frame.cy + u * frame.ev + vr * frame.eu
      out.z = -vc * sr + belly * cr
      return out
    }

    /**
     * Roll the whole body and give every point a depth.
     */
    function glDepthPass(buffer, count, frame, roll) {
      const s = glScratchBuffers()
      const cr = Math.cos(roll)
      const sr = Math.sin(roll)
      const thickness = glThickness(frame)
      for (let i = 0; i < count; i += 1) {
        glRollPoint(frame, thickness, cr, sr, s.u[i], s.v[i], glPoint)
        s.x[i] = glPoint.x
        s.y[i] = glPoint.y
        s.z[i] = glPoint.z
      }
      return thickness
    }

    /**
     * Painter's order: the far points first, so the near ink lands last.
     *
     * The point cloud has no surface, so a depth buffer would cull the
     * points behind the ones already drawn — in arbitrary buffer order that
     * hollows the creature out. Sorting by depth and drawing back to front
     * keeps every point and lets the near ones cover the far ones.
     */
    function glSortByDepth(count, zmin, zmax) {
      const s = glScratchBuffers()
      const span = Math.max(1e-6, zmax - zmin)
      const BINS = 256
      s.buckets.fill(0)
      for (let i = 0; i < count; i += 1) {
        const b = Math.max(0, Math.min(BINS - 1, ((s.z[i] - zmin) / span * (BINS - 1)) | 0))
        s.buckets[b] += 1
      }
      let sum = 0
      for (let b = 0; b < BINS; b += 1) {
        const c = s.buckets[b]
        s.buckets[b] = sum
        sum += c
      }
      for (let i = 0; i < count; i += 1) {
        const b = Math.max(0, Math.min(BINS - 1, ((s.z[i] - zmin) / span * (BINS - 1)) | 0))
        s.order[s.buckets[b]] = i
        s.buckets[b] += 1
      }
    }

    /**
     * Where a point lands on the canvas: the shipped planar rotation
     * (ROT_FIT + yaw) and then the camera's perspective.
     *
     * three's PerspectiveCamera puts a world point (x, y, z) — the camera
     * sits at (0, 0, GL_CAM_Z) and looks at the origin — on the canvas as
     *   canvas = half + (canvas - half) * GL_CAM_Z / (GL_CAM_Z - z)
     * with z the depth in world units. The gate needs the same numbers the
     * renderer uses, so the formula lives here once.
     */
    function glScreenPoint(canvasX, canvasY, depth, yaw, half) {
      const cos = Math.cos(yaw)
      const sin = Math.sin(yaw)
      const ox = (canvasX - half) * ROT_FIT
      const oy = (canvasY - half) * ROT_FIT
      const rx = half + ox * cos - oy * sin
      const ry = half + ox * sin + oy * cos
      const zw = (depth / half) * GL_WORLD
      const k = GL_CAM_Z / Math.max(1e-3, GL_CAM_Z - zw)
      return { x: half + (rx - half) * k, y: half + (ry - half) * k }
    }

    /**
     * Where the head anchor lands on the canvas.
     *
     * The creature hangs by the head's *projected* position, so the body
     * swishes around a head that stays where the motion machine put it.
     */
    function glAnchorScreen(anchor, frame, thickness, roll, yaw, half) {
      const dx = anchor.hx - frame.cx
      const dy = anchor.hy - frame.cy
      const u = dx * frame.eu + dy * frame.ev
      const v = -dx * frame.ev + dy * frame.eu
      glRollPoint(frame, thickness, Math.cos(roll), Math.sin(roll), u, v, glPoint)
      return glScreenPoint(glPoint.x, glPoint.y, glPoint.z, yaw, half)
    }

    /** The soft round sprite canvas (kept for __internals compatibility; WebGL2 uses analytic GLSL). */
    function glSprite() {
      const size = 64
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const g = canvas.getContext('2d')
      if (g) {
        const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
        gradient.addColorStop(0, 'rgba(255,255,255,.95)')
        gradient.addColorStop(0.3, 'rgba(255,255,255,.4)')
        gradient.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = gradient
        g.fillRect(0, 0, size, size)
      }
      return canvas
    }

    /** The sRGB → linear transfer, three's own constants. */
    function glSrgbToLinear(value) {
      return value < 0.04045 ? value * 0.0773993808 : Math.pow(value * 0.9478672986 + 0.0521327014, 2.4)
    }

    /**
     * A CSS colour (`#rrggbb` or `rgb(r,g,b)`) as linear rgb.
     *
     * The palette is plain colour arithmetic, not a 3D concern: the ramp is
     * built without three so the gate can check the colours it ships.
     */
    function glParseColor(value) {
      const text = String(value).trim()
      if (text.charAt(0) === '#') {
        const hex = text.slice(1)
        const full = hex.length === 3 ? hex.replace(/(.)/g, '$1$1') : hex
        const num = parseInt(full.slice(0, 6), 16)
        if (!Number.isFinite(num)) return [0, 0, 0]
        return [
          glSrgbToLinear(((num >> 16) & 255) / 255),
          glSrgbToLinear(((num >> 8) & 255) / 255),
          glSrgbToLinear((num & 255) / 255),
        ]
      }
      const parts = text.replace(/^rgba?\(/, '').replace(/\)$/, '').split(',').map(Number)
      if (parts.length < 3 || parts.some(Number.isNaN)) return [0, 0, 0]
      return [
        glSrgbToLinear(parts[0] / 255),
        glSrgbToLinear(parts[1] / 255),
        glSrgbToLinear(parts[2] / 255),
      ]
    }

    /** The form's palette, sampled into a small ramp (cached per form). */
    const GL_PALETTES = new Map()
    function glPaletteFor(form, dark = false) {
      const key = `${form.id}:${form.body || 'jelly'}:${dark ? 'dark' : 'light'}`
      const hit = GL_PALETTES.get(key)
      if (hit) return hit
      if (BAKED && BAKED.glPalette && BAKED.glPalette[key]) {
        const lut = Float32Array.from(BAKED.glPalette[key])
        GL_PALETTES.set(key, lut)
        return lut
      }
      const lut = new Float32Array(64 * 3)
      for (let i = 0; i < 64; i += 1) {
        const rgb = glParseColor(paletteColor(form, i / 63, dark))
        lut[i * 3] = rgb[0]
        lut[i * 3 + 1] = rgb[1]
        lut[i * 3 + 2] = rgb[2]
      }
      GL_PALETTES.set(key, lut)
      return lut
    }

    // ── Native WebGL2 shaders ──────────────────────────────────────────────
    const GL_FS = `#version 300 es
precision highp float;
in vec4 vColor;
uniform float uOpacity;
uniform float uToneMap;
uniform float uExposure;
out vec4 outColor;
vec3 rrtOdt(vec3 v){
  return (v*(v+0.0245786)-0.000090537)/(v*(0.983729*v+0.4329510)+0.238081);
}
vec3 aces(vec3 c){
  const mat3 inM=mat3(vec3(0.59719,0.07600,0.02840),vec3(0.35458,0.90834,0.13383),vec3(0.04823,0.01566,0.83777));
  const mat3 outM=mat3(vec3(1.60475,-0.10208,-0.00327),vec3(-0.53108,1.10813,-0.07276),vec3(-0.07367,-0.00605,1.07602));
  return clamp(outM*rrtOdt(inM*(c*(uExposure/0.6))),0.0,1.0);
}
vec3 lin2srgb(vec3 c){
  vec3 lo=c*12.92;
  vec3 hi=1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-0.055;
  return mix(lo,hi,step(vec3(0.0031308),c));
}
void main(){
  float r=length(gl_PointCoord-vec2(0.5))*2.0;
  if(r>=1.0) discard;
  float sp=r<0.3?mix(0.95,0.40,r/0.3):mix(0.40,0.0,(r-0.3)/0.7);
  float a=clamp(vColor.a*uOpacity*sp,0.0,1.0);
  vec3 rgb=uToneMap>0.5?aces(vColor.rgb):vColor.rgb;
  rgb=lin2srgb(clamp(rgb,0.0,1.0));
  outColor=vec4(rgb*a,a);
}`

    const GL_VS_BUF = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aCol;
uniform float uPointScale;
uniform float uFovScale;
out vec4 vColor;
void main(){
  float vz=max(0.001,3.0-aPos.z);
  float cz=((100.1)*vz-20.0)/99.9;
  gl_Position=vec4(aPos.x*uFovScale,aPos.y*uFovScale,cz,vz);
  gl_PointSize=uPointScale/vz;
  vColor=aCol;
}`

    // GPU Vertex Shader: Jellyfish curtainBody + 22-block poseCurtain + 3D roll + perspective + palette
    const GL_VS_JELLY = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uBreathe;
uniform vec4 uFit;       // mx, my, scale, half
uniform vec4 uFrame;     // cx, cy, eu, ev
uniform vec4 uRoll;      // cr, sr, thickness, vmax
uniform vec4 uParams;    // depthLimit, rotFit, glWorld, colorMul
uniform vec2 uYawCS;     // cos(yaw), sin(yaw)
uniform float uPointScale;
uniform float uFovScale;
uniform vec2 uCAnchor[22];
uniform vec2 uCNode[22];
uniform vec2 uCCS[22];
uniform vec3 uPal[64];
uniform float uTide;   // 色潮相位 0..1（非潮档为 0）
out vec4 vColor;
void main(){
  int idx=gl_VertexID;
  float fi=float(idx+2400);
  float x=mod(fi,200.0);
  float y=fi/43.0;
  float k=5.0*cos(x/14.0)*cos(y/30.0);
  float e=y/8.0-13.0;
  float d=(k*k+e*e)/59.0+4.0;
  float a=atan(k,e);
  float px=200.0-3.0*sin(a*e)+k*(3.0+(4.0/d)*sin(d*d-2.0*uTime));
  float py=400.0-(d*0.5+e/99.0)*80.0;
  float rx=(px-200.0)*uBreathe;
  float ry=(400.0-py)*uBreathe;
  float halfS=uFit.w;
  float fx=halfS+(rx-uFit.x)*uFit.z;
  float fy=halfS+(ry-uFit.y)*uFit.z;
  int b=idx<3600?0:min(21,1+(idx-3600)/200);
  vec2 dxy=vec2(fx,fy)-uCAnchor[b];
  vec2 cs=uCCS[b];
  vec2 pos=uCNode[b]+vec2(dxy.x*cs.x-dxy.y*cs.y,dxy.x*cs.y+dxy.y*cs.x);
  vec2 rel=pos-uFrame.xy;
  float u=rel.x*uFrame.z+rel.y*uFrame.w;
  float v=-rel.x*uFrame.w+rel.y*uFrame.z;
  float vn=uRoll.w>0.0?v/uRoll.w:0.0;
  float belly=uRoll.z*sqrt(max(0.0,1.0-vn*vn));
  float vc=clamp(v,-uParams.x,uParams.x);
  float vr=v*uRoll.x+belly*uRoll.y;
  float sx=uFrame.x+u*uFrame.z-vr*uFrame.w;
  float sy=uFrame.y+u*uFrame.w+vr*uFrame.z;
  float sz=-vc*uRoll.y+belly*uRoll.x;
  float ox=(sx-halfS)*uParams.y;
  float oy=(sy-halfS)*uParams.y;
  float wx=((ox*uYawCS.x-oy*uYawCS.y)/halfS)*uParams.z;
  float wy=(-(ox*uYawCS.y+oy*uYawCS.x)/halfS)*uParams.z;
  float wz=(sz/halfS)*uParams.z;
  float vz=max(0.001,3.0-wz);
  float cz=((100.1)*vz-20.0)/99.9;
  gl_Position=vec4(wx*uFovScale,wy*uFovScale,cz,vz);
  gl_PointSize=uPointScale/vz;
  float p=fract(float(idx)/7600.0+uTide); int pi=clamp(int(floor(p*63.0+0.5)),0,63);
  vColor=vec4(uPal[pi]*uParams.w,1.0);
}`

    // GPU Vertex Shader: Fish fishBody + steady 3D roll + yaw + perspective + radial palette
    const GL_VS_FISH = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uBreathe;  // 0.6 + energy * 0.8
uniform float uStride;   // 13000 / total
uniform vec4 uFit;       // mx, my, scale, half
uniform vec4 uFrame;     // cx, cy, eu, ev
uniform vec4 uRoll;      // cr, sr, thickness, vmax
uniform vec4 uParams;    // depthLimit, rotFit, glWorld, colorMul
uniform vec2 uYawCS;     // cos(yaw), sin(yaw)
uniform float uRmax;
uniform float uPointScale;
uniform float uFovScale;
uniform vec3 uPal[64];
uniform float uTide;   // 色潮相位 0..1（非潮档为 0）
out vec4 vColor;
void main(){
  float x=13000.0-float(gl_VertexID)*uStride;
  float y=x/235.0;
  float tt=uTime*1.3;
  float k=(4.0+sin(y*2.0-tt)*3.0*uBreathe)*cos(x/29.0);
  float e=y/8.0-13.0;
  float d=sqrt(k*k+e*e);
  float q=3.0*sin(k*2.0)+0.3/(k+1e-6)+sin(y/25.0)*k*(9.0+4.0*sin(e*9.0-d*3.0+tt*2.0));
  float c=d-tt;
  float rx=q+30.0*cos(c);
  float ry=-(q*sin(c)+39.0*d);
  float halfS=uFit.w;
  float fx=halfS+(rx-uFit.x)*uFit.z;
  float fy=halfS+(ry-uFit.y)*uFit.z;
  vec2 rel=vec2(fx,fy)-uFrame.xy;
  float u=rel.x*uFrame.z+rel.y*uFrame.w;
  float v=-rel.x*uFrame.w+rel.y*uFrame.z;
  float rad=length(rel);
  float vn=uRoll.w>0.0?v/uRoll.w:0.0;
  float belly=uRoll.z*sqrt(max(0.0,1.0-vn*vn));
  float vc=clamp(v,-uParams.x,uParams.x);
  float vr=v*uRoll.x+belly*uRoll.y;
  float sx=uFrame.x+u*uFrame.z-vr*uFrame.w;
  float sy=uFrame.y+u*uFrame.w+vr*uFrame.z;
  float sz=-vc*uRoll.y+belly*uRoll.x;
  float ox=(sx-halfS)*uParams.y;
  float oy=(sy-halfS)*uParams.y;
  float wx=((ox*uYawCS.x-oy*uYawCS.y)/halfS)*uParams.z;
  float wy=(-(ox*uYawCS.y+oy*uYawCS.x)/halfS)*uParams.z;
  float wz=(sz/halfS)*uParams.z;
  float vz=max(0.001,3.0-wz);
  float cz=((100.1)*vz-20.0)/99.9;
  gl_Position=vec4(wx*uFovScale,wy*uFovScale,cz,vz);
  gl_PointSize=uPointScale/vz;
  float p=fract(rad/max(1.0,uRmax)+uTide); int pi=clamp(int(floor(p*63.0+0.5)),0,63);
  vColor=vec4(uPal[pi]*uParams.w,1.0);
}`

    function compileProgram(gl, vsSrc, fsSrc) {
      const vs = gl.createShader(gl.VERTEX_SHADER)
      gl.shaderSource(vs, vsSrc)
      gl.compileShader(vs)
      if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
        gl.deleteShader(vs)
        return null
      }
      const fs = gl.createShader(gl.FRAGMENT_SHADER)
      gl.shaderSource(fs, fsSrc)
      gl.compileShader(fs)
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        gl.deleteShader(vs)
        gl.deleteShader(fs)
        return null
      }
      const prog = gl.createProgram()
      gl.attachShader(prog, vs)
      gl.attachShader(prog, fs)
      gl.linkProgram(prog)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog)
        return null
      }
      return prog
    }

    /** Compute a lightweight 22-node spine frame for the GPU jellyfish path (~0.001 ms). */
    function chainBodyFrame(chain, size) {
      const n = chain.nodes
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      for (let b = 0; b < n; b += 1) {
        const x = chain.node[b * 2]
        const y = chain.node[b * 2 + 1]
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
      const cx = (x0 + x1) * 0.5
      const cy = (y0 + y1) * 0.5
      let dx = chain.node[(n - 1) * 2] - chain.node[0]
      let dy = chain.node[(n - 1) * 2 + 1] - chain.node[1]
      const dn = Math.hypot(dx, dy) || 1
      let eu = dx / dn
      let ev = dy / dn
      if (ev < 0 || (ev === 0 && eu < 0)) { eu = -eu; ev = -ev }
      const umax = Math.max(16, Math.hypot(x1 - x0, y1 - y0) * 0.5)
      const vmax = 18
      return { cx, cy, eu, ev, umax, vmax, rmax: umax, size, body: 'jelly' }
    }

    /**
     * The native WebGL2 stage (zero external 3D library dependency).
     *
     * Returns null when WebGL2 is not available. There is no second renderer:
     * the caller then draws nothing and says so once.
     */
    function createWebGLStage(host, dpr, size = CANVAS_SIZE) {
      if (!host || typeof document === 'undefined' || typeof document.createElement !== 'function') return null
      const canvas = document.createElement('canvas')
      canvas.className = 'tokenmonster-sprite tokenmonster-gl'
      canvas.setAttribute('aria-hidden', 'true')
      const edge = Math.round(size * dpr)
      canvas.width = edge
      canvas.height = edge
      canvas.style.width = `${size}px`
      canvas.style.height = `${size}px`
      let gl = null
      try {
        gl = canvas.getContext('webgl2', {
          alpha: true,
          antialias: false,
          depth: false,
          powerPreference: 'low-power',
          premultipliedAlpha: true,
        })
      } catch (error) {
        gl = null
      }
      if (!gl) return null

      const realGL = typeof gl.createProgram === 'function' && typeof gl.createShader === 'function'
      let bufProg = null
      let bufLocs = null
      if (realGL) {
        bufProg = compileProgram(gl, GL_VS_BUF, GL_FS)
        if (!bufProg) return null
        bufLocs = {
          uPointScale: gl.getUniformLocation(bufProg, 'uPointScale'),
          uFovScale: gl.getUniformLocation(bufProg, 'uFovScale'),
          uOpacity: gl.getUniformLocation(bufProg, 'uOpacity'),
          uToneMap: gl.getUniformLocation(bufProg, 'uToneMap'),
          uExposure: gl.getUniformLocation(bufProg, 'uExposure'),
        }
        gl.enable(gl.BLEND)
        gl.disable(gl.DEPTH_TEST)
        gl.clearColor(0, 0, 0, 0)
        gl.viewport(0, 0, edge, edge)
      }

      const layers = []
      for (let i = 0; i < 2; i += 1) {
        const positions = new Float32Array(GL_MAX_POINTS * 3)
        const colors = new Float32Array(GL_MAX_POINTS * 4)
        let vao = null
        let posBuf = null
        let colBuf = null
        if (realGL) {
          vao = gl.createVertexArray()
          gl.bindVertexArray(vao)
          posBuf = gl.createBuffer()
          gl.bindBuffer(gl.ARRAY_BUFFER, posBuf)
          gl.bufferData(gl.ARRAY_BUFFER, positions.byteLength, gl.DYNAMIC_DRAW)
          gl.enableVertexAttribArray(0)
          gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
          colBuf = gl.createBuffer()
          gl.bindBuffer(gl.ARRAY_BUFFER, colBuf)
          gl.bufferData(gl.ARRAY_BUFFER, colors.byteLength, gl.DYNAMIC_DRAW)
          gl.enableVertexAttribArray(1)
          gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0)
          gl.bindVertexArray(null)
        }
        layers.push({
          positions,
          colors,
          vao,
          posBuf,
          colBuf,
          count: 0,
          opacity: 1,
          dotPx: GL_DOT_PX,
          blending: GL_BLENDING_ADDITIVE,
          prevFrame: null,
        })
      }

      let emptyVao = null
      if (realGL) emptyVao = gl.createVertexArray()

      const buffers = new Map()
      const bufferOf = form => {
        const key = `${form.id}:${form.body || 'jelly'}`
        let buffer = buffers.get(key)
        if (!buffer) {
          buffer = new Float32Array(bufferLength(form))
          buffers.set(key, buffer)
        }
        return buffer
      }

      host.appendChild(canvas)
      return {
        gl,
        realGL,
        bufProg,
        bufLocs,
        gpuProgs: new Map(),
        emptyVao,
        layers,
        canvas,
        bufferOf,
        theme: null,
        blending: null,
        toneMapping: GL_TONE_NONE,
        toneMappingExposure: 1,
        lastDraw: null,
        chainAnchorF32: new Float32Array(44),
        chainNodeF32: new Float32Array(44),
        chainCsF32: new Float32Array(44),
        disposed: false,
        size,
        dpr,
      }
    }

    /** Lazily compile and cache a GPU vertex-shader program for direct species rendering. */
    function gpuProgramFor(stage, body) {
      if (!stage.realGL) return null
      if (stage.gpuProgs.has(body)) return stage.gpuProgs.get(body)
      const src = body === 'jelly' ? GL_VS_JELLY : body === 'fish' ? GL_VS_FISH : null
      if (!src) {
        stage.gpuProgs.set(body, null)
        return null
      }
      const gl = stage.gl
      const prog = compileProgram(gl, src, GL_FS)
      if (!prog) {
        stage.gpuProgs.set(body, null)
        return null
      }
      const entry = {
        prog,
        palKey: '',
        uTime: gl.getUniformLocation(prog, 'uTime'),
        uTide: gl.getUniformLocation(prog, 'uTide'),
        uBreathe: gl.getUniformLocation(prog, 'uBreathe'),
        uStride: gl.getUniformLocation(prog, 'uStride'),
        uFit: gl.getUniformLocation(prog, 'uFit'),
        uFrame: gl.getUniformLocation(prog, 'uFrame'),
        uRoll: gl.getUniformLocation(prog, 'uRoll'),
        uParams: gl.getUniformLocation(prog, 'uParams'),
        uYawCS: gl.getUniformLocation(prog, 'uYawCS'),
        uRmax: gl.getUniformLocation(prog, 'uRmax'),
        uPointScale: gl.getUniformLocation(prog, 'uPointScale'),
        uFovScale: gl.getUniformLocation(prog, 'uFovScale'),
        uOpacity: gl.getUniformLocation(prog, 'uOpacity'),
        uToneMap: gl.getUniformLocation(prog, 'uToneMap'),
        uExposure: gl.getUniformLocation(prog, 'uExposure'),
        uCAnchor: gl.getUniformLocation(prog, 'uCAnchor'),
        uCNode: gl.getUniformLocation(prog, 'uCNode'),
        uCCS: gl.getUniformLocation(prog, 'uCCS'),
        uPal: gl.getUniformLocation(prog, 'uPal'),
      }
      stage.gpuProgs.set(body, entry)
      return entry
    }

    /** Put the stage on another body's box, in place (zero context loss, zero shader rebuild). */
    function resizeWebGLStage(stage, size) {
      if (!stage || !(size > 0) || stage.size === size) return stage ? stage.size : 0
      stage.size = size
      const edge = Math.round(size * stage.dpr)
      stage.canvas.width = edge
      stage.canvas.height = edge
      stage.canvas.style.width = `${size}px`
      stage.canvas.style.height = `${size}px`
      if (stage.realGL) stage.gl.viewport(0, 0, edge, edge)
      return size
    }

    /** Release the GL resources; the browser caps live contexts at ~16. */
    function disposeWebGLStage(stage) {
      if (!stage) return
      stage.disposed = true
      if (stage.realGL && stage.gl) {
        const gl = stage.gl
        for (const layer of stage.layers) {
          if (layer.vao) gl.deleteVertexArray(layer.vao)
          if (layer.posBuf) gl.deleteBuffer(layer.posBuf)
          if (layer.colBuf) gl.deleteBuffer(layer.colBuf)
        }
        if (stage.emptyVao) gl.deleteVertexArray(stage.emptyVao)
        if (stage.bufProg) gl.deleteProgram(stage.bufProg)
        for (const entry of stage.gpuProgs.values()) {
          if (entry && entry.prog) gl.deleteProgram(entry.prog)
        }
        stage.gpuProgs.clear()
        const lose = gl.getExtension && gl.getExtension('WEBGL_lose_context')
        if (lose) lose.loseContext()
      }
      if (stage.canvas && stage.canvas.parentNode) stage.canvas.parentNode.removeChild(stage.canvas)
    }

    /** White ink means a dark surface, black ink a light one. */
    function glDarkInk(ink) {
      const bytes = inkBytes(ink, 1)
      return (bytes[0] + bytes[1] + bytes[2]) / 3 > 128
    }

    /** The ink's own opacity: 0.92 on a light surface, 0.95 on a dark one. */
    function glInkAlpha(ink) {
      return inkBytes(ink, 1)[3] / 255
    }

    /**
     * Draw one frame of the point cloud.
     *
     * The points are the ones `project()` produced, so the shape on screen is
     * the shape the geometry gates measure. What this function adds is the
     * screen mapping: the body rolls around its long axis, every point gets a
     * depth, and the camera's perspective shrinks the far side.
     *
     * Returns the head anchor's position on the canvas, so the caller can
     * hang the creature by its head. Null when the body has no head to hang
     * by.
     */
    /**
     * Prepare one layer: project the body, roll it around its long axis,
     * sort it back to front and write the vertices.
     *
     * Nothing here touches three — a layer is a pair of plain arrays and a
     * buffer — so the gate can run the shipped preparation and check what
     * comes out, instead of checking a copy of it.
     */
    function glPrepareLayer(slot, layer, buffer, time, yaw, roll, gain, inkAlpha, dark, total, glow) {
      const s = glScratchBuffers()
      // the box is the body's own: the curtain is drawn in 320 px, everything
      // else in 150 (see canvasSizeOf)
      const size = boxOf(layer.form)
      const half = size / 2
      const cos = Math.cos(yaw)
      const sin = Math.sin(yaw)
      const count = project(
        layer.form,
        time,
        size,
        size,
        buffer,
        layer.pulse != null ? layer.pulse : 0,
      )
      if (count <= 0) return { count: 0, frame: null, thickness: 0, opacity: 0 }
      const bodyId = layer.form.body || 'jelly'
      const prevFrame = slot.prevFrame && slot.prevFrame.body === bodyId ? slot.prevFrame : null
      const frame = glBodyFrame(buffer, count, size, bodyId, prevFrame)
      slot.prevFrame = frame
      const thickness = glDepthPass(buffer, count, frame, roll)
      let zmin = Infinity
      let zmax = -Infinity
      for (let i = 0; i < count; i += 1) {
        const z = s.z[i]
        if (z < zmin) zmin = z
        if (z > zmax) zmax = z
      }
      glSortByDepth(count, zmin, zmax)
      const lut = glPaletteFor(layer.form, dark)
      const positions = slot.positions
      const colors = slot.colors
      const rmax = frame.rmax || 1
      // rank 0 is monochrome ink; a halo may widen its sprite but must not
      // lift its colour, or a near-white body burns out under ACES
      const neutral = layer.form.id === FORMS[0].id
      // the feed's halo: the body burns brighter while it lasts
      const level = Math.max(0, Math.min(1, glow == null ? 0 : glow))
      for (let k = 0; k < count; k += 1) {
        const i = s.order[k]
        const ox = (s.x[i] - half) * ROT_FIT
        const oy = (s.y[i] - half) * ROT_FIT
        const rx = half + ox * cos - oy * sin
        const ry = half + ox * sin + oy * cos
        positions[k * 3] = ((rx - half) / half) * GL_WORLD
        positions[k * 3 + 1] = (-(ry - half) / half) * GL_WORLD
        positions[k * 3 + 2] = (s.z[i] / half) * GL_WORLD
        // the ramp runs along the radius: the body's core carries the first
        // colour of the form's palette, its extremities the last. A radial
        // ramp does not swim around when the body turns.
        //
        // The curtain is the exception: its source script colours the drawing
        // by sample index (`CData = i`), so the ramp runs head → tail down the
        // body. Both are cached per form in `glPaletteFor`.
        const alongBody = (layer.form.body || 'jelly') === 'jelly'
        let along = alongBody
          ? (count > 1 ? i / (count - 1) : 0)
          : s.radius[i] / rmax
        // the tide: the band travels along the same axis the palette walks
        // (see tideLutIndex); the tide marker picks the one tier that carries
        // it. The wrap is seamless because the band palette starts and ends
        // on the base.
        const idx = layer.form.tide
          ? tideLutIndex(along, time)
          : Math.max(0, Math.min(63, Math.round(along * 63)))
        const strength = buffer[i * 3 + 2]
        if (dark) {
          // on a dark surface the glow is additive: a faint sample simply
          // adds less light — and the halo adds more of it
          const boost = neutral ? 1 : 1 + 0.55 * level
          colors[k * 4] = lut[idx * 3] * boost
          colors[k * 4 + 1] = lut[idx * 3 + 1] * boost
          colors[k * 4 + 2] = lut[idx * 3 + 2] * boost
        } else {
          // on a light surface the ink is painted over the transcript: the
          // palette keeps its hue but loses brightness, or it would be
          // unreadable against the page. The halo does NOT lift it back —
          // the palette's contrast against a white transcript is 4.60:1 at
          // this factor, against a 4.5 bar, so there is no room to lift it,
          // and a bright creature on a white page would be an unreadable
          // one. On a light surface the halo shows through the wider sprite
          // instead of through a brighter colour.
          const dim = GL_LIGHT_INK
          colors[k * 4] = lut[idx * 3] * dim
          colors[k * 4 + 1] = lut[idx * 3 + 1] * dim
          colors[k * 4 + 2] = lut[idx * 3 + 2] * dim
        }
        // the point's own ink, the per-sample strength `project()` computed
        colors[k * 4 + 3] = strength
      }
      return {
        count,
        frame,
        thickness,
        opacity: Math.max(0, Math.min(1, (layer.weight / total) * inkAlpha * gain * (neutral ? 1 : 1 + 0.5 * level))),
      }
    }

    /**
     * Draw one frame of the point cloud.
     *
     * The points are the ones `project()` produced, so the shape on screen is
     * the shape the geometry gates measure. What this function adds is the
     * screen mapping: the body rolls around its long axis, every point gets a
     * depth, and the camera's perspective shrinks the far side.
     *
     * Returns the head anchor's position on the canvas, so the caller can
     * hang the creature by its head. Null when the body has no head to hang
     * by.
     */
    function drawWebGL(stage, layers, time, yaw, roll, gain, ink, anchor, glow) {
      const size = layers.length ? boxOf(layers[0].form) : stage.size || CANVAS_SIZE
      const half = size / 2
      const dark = glDarkInk(ink)
      const inkAlpha = glInkAlpha(ink)
      const total = layers.reduce((sum, layer) => sum + layer.weight, 0) || 1
      const level = Math.max(0, Math.min(1, glow == null ? 0 : glow))

      const blending = dark && level <= 0.01 ? GL_BLENDING_ADDITIVE : GL_BLENDING_NORMAL
      const tone = level > 0.01 ? GL_TONE_NONE : dark ? GL_TONE_ACES : GL_TONE_NONE
      const exposure = dark ? 1.3 : 1
      const dotPx = GL_DOT_PX * (1 + 1.7 * level)
      const pointScale = dotPx * GL_CAM_Z
      const fovScale = GL_CAM_Z / GL_WORLD

      stage.theme = dark
      stage.blending = blending
      stage.toneMapping = tone
      stage.toneMappingExposure = exposure

      const gl = stage.gl
      if (stage.realGL) {
        gl.clear(gl.COLOR_BUFFER_BIT)
        if (blending === GL_BLENDING_ADDITIVE) gl.blendFunc(gl.ONE, gl.ONE)
        else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      }

      let anchorFrame = null
      let anchorThickness = 0
      let anchorWeight = -1
      let drawnVerts = 0
      let drawnMode = 'cpu'
      let drawnOpacity = 0

      for (let li = 0; li < stage.layers.length; li += 1) {
        const slot = stage.layers[li]
        const layer = layers[li]
        slot.dotPx = dotPx
        slot.blending = blending
        if (!layer || layer.weight <= 0.004) {
          slot.count = 0
          continue
        }
        const form = layer.form
        const body = form.body || 'jelly'
        const neutral = form.id === FORMS[0].id
        const layerOpacity = Math.max(
          0,
          Math.min(1, (layer.weight / total) * inkAlpha * gain * (neutral ? 1 : 1 + 0.5 * level)),
        ) * (dark ? 1 - 0.38 * level : 1)

        // Direct GPU Vertex Shader fast path (0 CPU vertex loop, 0 KB vertex upload)
        const gpu = stage.realGL && layers.length === 1 ? gpuProgramFor(stage, body) : null
        const canGpu = gpu && (
          (body === 'jelly' && form.chain) ||
          (body === 'fish' && BAKED && BAKED.frame && BAKED.frame[`${form.id}:fish`])
        )
        if (canGpu) {
          const framing = framingOf(form, size, size)
          const fr = body === 'jelly'
            ? chainBodyFrame(form.chain, size)
            : BAKED.frame[`${form.id}:fish`]
          const thickness = glThickness(fr)
          const cr = Math.cos(roll)
          const sr = Math.sin(roll)
          const colorMul = dark ? (neutral ? 1 : 1 + 0.55 * level) : GL_LIGHT_INK
          const count = body === 'jelly' ? CURTAIN.count : Math.min(form.points, 13000)

          gl.useProgram(gpu.prog)
          gl.bindVertexArray(stage.emptyVao)
          gl.uniform1f(gpu.uTime, time)
          // the tide rides the same clock: one uniform, every frame (the
          // phase advances even when the palette LUT itself is unchanged)
          gl.uniform1f(gpu.uTide, form.tide ? tidePhaseOf(time) : 0)
          gl.uniform4f(gpu.uFit, framing.fit.mx, framing.fit.my, framing.scale, half)
          gl.uniform4f(gpu.uFrame, fr.cx, fr.cy, fr.eu, fr.ev)
          gl.uniform4f(gpu.uRoll, cr, sr, thickness, fr.vmax)
          gl.uniform4f(gpu.uParams, glDepthLimitOf(size), ROT_FIT, GL_WORLD, colorMul)
          gl.uniform2f(gpu.uYawCS, Math.cos(yaw), Math.sin(yaw))
          gl.uniform1f(gpu.uPointScale, pointScale)
          gl.uniform1f(gpu.uFovScale, fovScale)
          gl.uniform1f(gpu.uOpacity, layerOpacity)
          gl.uniform1f(gpu.uToneMap, tone === GL_TONE_ACES ? 1 : 0)
          gl.uniform1f(gpu.uExposure, exposure)

          const palKey = `${form.id}:${body}:${dark ? 'd' : 'l'}`
          if (gpu.palKey !== palKey) {
            gpu.palKey = palKey
            gl.uniform3fv(gpu.uPal, glPaletteFor(form, dark))
          }

          if (body === 'jelly') {
            const ch = form.chain
            const a32 = stage.chainAnchorF32
            const n32 = stage.chainNodeF32
            const cs32 = stage.chainCsF32
            for (let b = 0; b < 22; b += 1) {
              a32[b * 2] = ch.anchor[b * 2]
              a32[b * 2 + 1] = ch.anchor[b * 2 + 1]
              n32[b * 2] = ch.node[b * 2]
              n32[b * 2 + 1] = ch.node[b * 2 + 1]
              cs32[b * 2] = ch.cos[b]
              cs32[b * 2 + 1] = ch.sin[b]
            }
            gl.uniform1f(gpu.uBreathe, 1 + (layer.pulse || 0) * 0.14)
            gl.uniform2fv(gpu.uCAnchor, a32)
            gl.uniform2fv(gpu.uCNode, n32)
            gl.uniform2fv(gpu.uCCS, cs32)
          } else {
            gl.uniform1f(gpu.uBreathe, 0.6 + energyOf(form) * 0.8)
            gl.uniform1f(gpu.uStride, 13000 / Math.max(1, count))
            gl.uniform1f(gpu.uRmax, fr.rmax || 1)
          }

          slot.count = count
          slot.opacity = layerOpacity
          drawnVerts += count
          drawnMode = 'gpu'
          drawnOpacity = layerOpacity
          if (layer.weight >= anchorWeight) {
            anchorWeight = layer.weight
            anchorFrame = fr
            anchorThickness = thickness
          }
          gl.drawArrays(gl.POINTS, 0, count)
          continue
        }

        // Generic CPU-prepared buffer path (squid, manta, morphs, non-baked fallback)
        const buffer = stage.bufferOf(form)
        const prepared = glPrepareLayer(slot, layer, buffer, time, yaw, roll, gain, inkAlpha, dark, total, level)
        if (prepared.count <= 0) {
          slot.count = 0
          continue
        }
        if (layer.weight >= anchorWeight) {
          anchorWeight = layer.weight
          anchorFrame = prepared.frame
          anchorThickness = prepared.thickness
        }
        slot.count = prepared.count
        slot.opacity = prepared.opacity * (dark ? 1 - 0.38 * level : 1)
        drawnVerts += prepared.count
        drawnOpacity = slot.opacity

        if (stage.realGL) {
          const locs = stage.bufLocs
          gl.useProgram(stage.bufProg)
          gl.bindVertexArray(slot.vao)
          gl.bindBuffer(gl.ARRAY_BUFFER, slot.posBuf)
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, slot.positions.subarray(0, prepared.count * 3))
          gl.bindBuffer(gl.ARRAY_BUFFER, slot.colBuf)
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, slot.colors.subarray(0, prepared.count * 4))
          gl.uniform1f(locs.uPointScale, pointScale)
          gl.uniform1f(locs.uFovScale, fovScale)
          gl.uniform1f(locs.uOpacity, slot.opacity)
          gl.uniform1f(locs.uToneMap, tone === GL_TONE_ACES ? 1 : 0)
          gl.uniform1f(locs.uExposure, exposure)
          gl.drawArrays(gl.POINTS, 0, prepared.count)
        }
      }

      stage.lastDraw = {
        blending,
        toneMapping: tone,
        exposure,
        dotPx,
        opacity: drawnOpacity,
        verts: drawnVerts,
        mode: drawnMode,
      }
      if (gl && typeof gl.__onDraw === 'function') gl.__onDraw(stage)

      let anchorPos = null
      if (anchor && anchorFrame) {
        anchorPos = glAnchorScreen(anchor, anchorFrame, anchorThickness, roll, yaw, half)
      }
      return anchorPos
    }

    /**
     * The one-time "已降级" notice.
     *
     * The plugin has no toast service, so the notice is a plain element with
     * its own close button: a notice that cannot be dismissed would sit over
     * the transcript forever.
     */
    function showFallbackNotice(text) {
      try {
        if (typeof document === 'undefined' || !document.body) return
        if (document.querySelector('.tokenmonster-fallback')) return
        const node = document.createElement('div')
        node.className = 'tokenmonster-fallback'
        node.setAttribute('role', 'status')
        node.setAttribute('style', [
          'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483000',
          'max-width:280px', 'padding:8px 10px', 'border-radius:8px',
          'background:rgba(24,24,28,.92)', 'color:#f2f2f4', 'font:12px/1.5 system-ui,sans-serif',
          'display:flex', 'gap:8px', 'align-items:flex-start', 'box-shadow:0 4px 16px rgba(0,0,0,.3)',
        ].join(';'))
        const label = document.createElement('span')
        label.textContent = text
        const close = document.createElement('button')
        close.type = 'button'
        close.setAttribute('aria-label', 'close')
        close.setAttribute('style', [
          'flex:0 0 auto', 'border:0', 'background:transparent', 'color:inherit',
          'font:inherit', 'cursor:pointer', 'padding:0', 'line-height:1.2',
        ].join(';'))
        close.textContent = '×'
        close.addEventListener('click', () => {
          if (node.parentNode) node.parentNode.removeChild(node)
        })
        node.appendChild(label)
        node.appendChild(close)
        document.body.appendChild(node)
      } catch (error) {
        /* a notice is never worth breaking the stage over */
      }
    }


    // ──────────────────────────────── motion ────────────────────────────────

    /**
     * Edge inset: the movement box hugs the message area. The canvas safety
     * radius is ~69px; at 95% of it the silhouette may lean ~3px past the
     * boundary at the very worst, which reads as "brushing the glass"
     * without visibly cutting the body off. v2.1.0 used 58% and the jelly
     * kept hanging half-out of the frame.
     */
    const EDGE_TIGHT = 0.95
    /** Within this band of the movement box the creature fades out (clipping). */
    const EDGE_BAND = 20
    /** Cruise speed in px/s; each species scales it down (see SPECIES.speed). */
    const CRUISE_SPEED = 20
    /** Heading lag: how long the body takes to point where it is going. */
    const HEADING_TAU = 0.9
    const YAW_TAU = 0.35
    /**
     * Boundary band and the angle beyond which the heading is corrected.
     * The band scales with the movement box: a fixed 90 px would swallow a
     * small transcript and leave the creature permanently steering inward.
     */
    const BAND_RATIO = 0.28
    const BAND_MIN = 34
    const BAND_MAX = 96
    const BAND_ANGLE = Math.PI * 0.4
    /** Hard cap on how fast the body may swing: 220 °/s. */
    const MAX_TURN_RATE = 3.85
    /**
     * How fast the swim may change its speed, px/s².
     *
     * The mood table spans 0.35× (feeding) to 2.2× (startle) of the cruise,
     * and the switch used to land in a single frame: the fish went from
     * 18 px/s to 40 px/s between two frames. The eye reads that as a jolt
     * rather than as a fish speeding up. The speed ramps now, so the
     * sharpest mood change takes about 0.8 s.
     */
    const SPEED_ACCEL = 40
    /**
     * How fast the heading may change its RATE, rad/s².
     *
     * The heading was a pure first-order lag — the turn rate was
     * `error / tau` — so any jump in the TARGET was a jump in the rate: a
     * mood that moved the target put the error at π and the body spun up to
     * the 220 °/s ceiling within one frame, then spun back down when the
     * mood ended. The probe measured the rate changing by 100–170 °/s per
     * frame; that is the snap.
     *
     * The rate ramps now. The steady state is the same law — the ramp only
     * binds where the target jumps — and it puts a hard bound on the
     * rate's own step: TURN_ACCEL / 60 rad/s per frame, which the gate
     * asserts.
     */
    const TURN_ACCEL = 12
    /**
     * How fast the body's own rotation may slow down when it is pressed
     * against its bound, and how fast the scroll current ramps.
     *
     * The body's rotation was 6× slower at a bound, and that factor was a
     * switch: the body's rotation rate jumped the moment the head touched
     * the bound — it visibly locked and then unlocked. The blend ramps
     * instead. The scroll current had the same shape: ±12 px/s switched on
     * and off in one frame, which is a 12 px/s step in the vertical
     * velocity.
     */
    const YAW_GRIP_TAU = 0.02
    const YAW_RELEASE_TAU = 0.5
    const SCROLL_TAU = 0.25
    /**
     * How fast the head may be pulled back inside the area, px per frame.
     *
     * A head-anchored body's extent changes as it turns, so a hard clamp
     * snapped the head to the new bound every time the bound moved: the
     * fish jumped up to 8 px in a single frame, 22–42 times a minute (the
     * probe's own reading). The correction is capped now, so the head
     * glides in. The steady-state lag is the bound's own speed over this
     * rate — about 1.7 px for a body turning at the 220 °/s ceiling.
     */
    const PULL_RATE = 1.2
    /**
     * How close a mood's target has to be before the creature stops reading a
     * direction out of it, px. See `stepMotion`.
     */
    const ARRIVED_DIST = 8
    /**
     * The room a body needs, in px, before the fit test says it fits.
     *
     * The squid's body is 119.4 px tall and a 120 px window is "just" big
     * enough for it — but a body with 0.6 px of slack cannot move in it: the
     * head was pinned inside a sliver and the pull-in ran on every frame.
     * With the margin the window says "does not fit", the head stays in the
     * movement box and the layer clips the body, which is what a window
     * shorter than the body means anyway.
     */
    const BODY_FIT_MARGIN = 6
    /** Safety factor shared by rotation framing and the edge inset. */
    const ROT_FIT = 0.92
    /**
     * `place()` breathes the whole sprite by `1 + sin(now/320)·0.06`, so the
     * painted footprint is up to 6% wider than the projected one.
     *
     * This is the UPPER BOUND, for the gates: a clamp that promises "nothing
     * leaves the area" has to assume the worst case. The shipped code passes
     * the CURRENT breath instead (`breathOf(now)`), because a constant 1.06
     * made the head-anchored pull-in fire 2.5× more often on the fish (its
     * corrected frames went 616 → 1514 in three seeds × 120 s) — the bound
     * grew by 6% and the body spent a fifth of its time being dragged back.
     *
     * The two spaces are deliberately different: the gate holds the worst
     * case, the runtime holds the truth. Do NOT "unify" them — `check_display`
     * asserts this constant never reaches a call site.
     */
    const BREATHE_UPPER_BOUND = 1.06

    // interaction senses (all passive; never block a click or a selection)
    const STARTLE_RADIUS = 80
    const STARTLE_SPEED = 900
    /**
     * The pet radius measured from the motion pivot, kept as the fallback for
     * a body whose visible extent is unknown. The pet itself is measured from
     * the VISIBLE body (`PET_GAP`), because a 45 px radius around the pivot
     * misses the body it is supposed to pet: the curtain's own radius is
     * 73 px and its tail reaches 141 px, so clicking the animal's edge did
     * nothing at all.
     */
    const PET_RADIUS = 45
    /** How close to the VISIBLE body a click has to land to pet it, px. */
    const PET_GAP = 6
    const HUNGRY_AFTER = 300

    /** How long a dropped morsel waits to be eaten before it spoils, s. */
    const FOOD_TTL = 12
    /** How close the head has to come to a morsel to eat it, px. */
    const FOOD_EAT_DIST = 12
    /** How long the creature rests where it ate before swimming on, s. */
    const FOOD_PAUSE = 1.2
    /** A press-to-release drift longer than this is a selection, not a food drop, px. */
    const FOOD_CLICK_MAX_MOVE = 6
    /** The feed never crawls: the slowest the head closes on a morsel, px/s. */
    const FEED_MIN_SPEED = 40
    /**
     * A morsel in the frame the head cannot enter — the movement box is
     * inset from the message area by the body's own radius — is eaten once
     * the head has rested this close to the nearest reachable point, moving
     * no faster than FEED_SETTLE_SPEED, for FEED_SETTLE_TIME.
     */
    const FEED_SETTLE_SPEED = 6
    const FEED_SETTLE_TIME = 0.25

    /**
     * Whether a left click should drop a morsel: single (not the second
     * click of a double), not a drag (the pointer drifted
     * FOOD_CLICK_MAX_MOVE or less between down and up — selecting text is
     * not feeding), released with no text selected, inside the message
     * area, and not on an interactive element. Pure, so a gate can hold
     * every branch.
     */
    function shouldFeedClick(info) {
      if (!info || !info.inside) return false
      if (info.interactive) return false
      if (info.detail > 1) return false
      if (info.moved > FOOD_CLICK_MAX_MOVE) return false
      if (info.selected) return false
      return true
    }

    /** A left click in the message area drops a morsel there (spec §需求3). */
    function feedClick(motion, x, y) {
      motion.food = { x, y, t0: null }
      motion.foodStill = 0
    }
    /**
     * How long a pointer sense counts as live, and how fast the creature
     * swims at it.
     *
     * The pointer is remembered from its last move event, so the sense needs
     * an expiry or the creature would follow a mouse that left the room an
     * hour ago and never roam again. 2.5 s is long enough that a hand resting
     * on the mouse still reads as "here", and short enough that the roaming
     * resumes as soon as the user goes back to reading. The speed is the
     * source script's own: the body goes to the pointer at cruise, it does
     * not dash at it.
     */
    const FOLLOW_HOLD = 2.5
    const FOLLOW_SPEED = 1.4
    /**
     * The follow band, measured from the VISIBLE body (the hull for a
     * head-anchored body, the painted footprint for the curtain).
     *
     * The band is a PROXIMITY band: the creature follows when the pointer
     * comes NEAR, and lets go when the pointer goes away. The old rule was
     * the other way round — the pointer had to be far away before the
     * creature chased it — which meant a cursor resting on the animal was
     * ignored and a cursor 200 px away was chased.
     *
     * The release distance is LARGER than the enter distance: the hysteresis
     * has to sit outside the band, or the creature would enter the follow and
     * fall straight out of it again.
     */
    /**
     * The follow band (spec §需求1): the creature sprints to the pointer
     * from up to FOLLOW_ENTER_DIST away and lets go past FOLLOW_EXIT_DIST.
     *
     * 2.19.0 widened the band to 240/360 against an 1100×700 transcript. On
     * the real window (1286×673 — a transcript of about 1000×470) that band
     * covered 29 % of the water and read as "the mouse is far away and the
     * creature still comes": at 120 px it covers 9 %. A small window clamps
     * the band to the area's diagonal (see pickMood), and the release stays
     * outside the enter either way.
     */
    const FOLLOW_ENTER_DIST = 120
    const FOLLOW_EXIT_DIST = 180
    /**
     * The chase: how fast the creature swims at a pointer it has decided to
     * follow, px/s, and how much ground buys another slice of that speed.
     * A sprint that ignores the distance throws the animal across the
     * transcript; a chase that ignores it never arrives. Room = the distance
     * still to cover to the keep point: 2.6 px/s per px of room, capped.
     */
    const FOLLOW_SPRINT_CAP = 150
    const FOLLOW_SPRINT_RATIO = 2.6
    /**
     * How fast the chase may speed up and brake, px/s² — four-five times the
     * roam's SPEED_ACCEL, or a 150 px/s sprint would take 3.3 s to spin up
     * and the pointer would be gone.
     */
    const FOLLOW_ACCEL = 220
    /**
     * How fast the non-curtain bodies turn while chasing, s. The roam's
     * HEADING_TAU (0.9 s) is a wanderer's laziness; a chase points at the
     * hand.
     */
    const FOLLOW_HEADING_TAU = 0.3
    /**
     * How far the creature parks itself from the pointer, px. It is smaller
     * than the pet gap's neighbourhood and than the startle radius, so a hand
     * that came close still reaches the animal.
     */
    const FOLLOW_KEEP_DIST = 30
    /**
     * The brake: how far the animal still has to cover before it cruises at
     * its full follow speed.
     *
     * Without it the creature arrives at the keep point at 28 px/s with a
     * 0.9 s heading lag - a 25 px turning radius - and it ORBITS the cursor
     * instead of stopping in front of it. The brake has to read the distance
     * still to be covered, not the distance to the cursor: the cursor's
     * distance is what the catch-up term is for (a fast mouse has to be
     * catchable), and braking on it would mean a creature that stops 200 px
     * away because the mouse is far.
     */
    const FOLLOW_APPROACH_DIST = 60
    /**
     * The curtain's own locomotion: the head chases its target with the
     * source's first-order lag, and the body follows the head.
     *
     * The speed caps keep the two modes apart. Chasing a pointer may be fast
     * (the mouse can cross the transcript in a fraction of a second); roaming
     * must stay at the cruise pace, or the animal reads as being thrown
     * across the message area. The chase's lag and acceleration are the
     * chase's own too (CHAIN_CHASE_TAU / CHAIN_CHASE_ACCEL): a 1.875 s lag
     * and a 40 px/s² ramp would need 5 s to answer a hand across the window.
     */
    const CHAIN_HEAD_MAX_SPEED = 200
    const CHAIN_ROAM_SPEED = 20
    /** The chase's lag, s, and how hard its velocity may change, px/s². */
    const CHAIN_CHASE_TAU = 0.45
    const CHAIN_CHASE_ACCEL = 520
    /**
     * How far the chain's head target may move per frame, px. The tail is
     * 144 px long, so an unbounded target makes it swing like a whip.
     */
    const CHAIN_HEAD_MAX_STEP = 1.5
    /**
     * How far the tail keeps aiming at the pointer after the pointer went
     * quiet, before it relaxes back to its rest pose, seconds.
     */
    const CHAIN_SETTLE_DELAY = 2
    /** How fast the tail relaxes back to its rest pose, 1/s. */
    const CHAIN_RELAX_RATE = 0.8
    /**
     * How far ahead the curtain's head looks when it has nothing to chase:
     * the wander field gives it a direction, not a destination.
     */
    const CURTAIN_WANDER_DIST = 80

    /**
     * How long the creature waits at the input box, and how long it stays
     * away afterwards.
     *
     * The visit has to be bounded. The old rule held the creature against
     * the bottom edge for as long as the user typed — its target was 40 px
     * BELOW the area and `noWall` let it press into the clamp, so it froze
     * there instead of swimming: the probe measured a median step of 0.00 px
     * and 90 % of the time spent behind the composer. Now it comes to the
     * input, waits, and goes back to roaming; the gap keeps it from
     * sprinting back the moment the next key lands.
     */
    const ANTICIPATE_DWELL = 6
    const ANTICIPATE_GAP = 8
    /** The same, for the hungry visit to the input. */
    const LURK_DWELL = 7
    const LURK_GAP = 26
    const LURK_SPREAD = 16

    const TAU = Math.PI * 2

    function wrapAngle(value) {
      return ((value + Math.PI * 3) % TAU) - Math.PI
    }

    /** The element that actually scrolls the transcript. */
    function scrollElement() {
      const selectors = [
        '[data-conversation-scroll]',
        '[data-conversation-transcript]',
        '[class*="transcript"]',
      ]
      for (const selector of selectors) {
        try {
          const found = document.querySelector(selector)
          if (found) return found
        } catch (error) {
          /* a selector an older host does not understand — try the next */
        }
      }
      return null
    }

    /**
     * The composer seat's top edge, in viewport coordinates — or null.
     *
     * The host's scroll body (`[data-conversation-scroll]`) holds the
     * transcript AND the composer seat, so its rect runs all the way down to
     * the bottom of the input box. Everything the creature does in that
     * bottom strip is behind the composer: invisible, and it reads as "the
     * creature lives at the bottom of the window and never comes up".
     *
     * The seat is found structurally — the input lives inside the seat, and
     * the seat is the scroll body's own child — so no class name and no
     * host version is involved.
     */
    function composerEdgeOf(scrollBody) {
      try {
        if (!scrollBody || typeof scrollBody.querySelector !== 'function') return null
        const input = scrollBody.querySelector('textarea, [contenteditable="true"]')
        if (!input) return null
        let node = input
        while (node && node.parentElement && node.parentElement !== scrollBody) node = node.parentElement
        const rect = node && node.getBoundingClientRect ? node.getBoundingClientRect() : null
        if (!rect || !Number.isFinite(rect.top)) return null
        return rect.top
      } catch (error) {
        /* an older host without the markers — keep the whole area */
        return null
      }
    }

    /** Message-area rect in viewport coordinates. */
    function measureArea() {
      const scroll = scrollElement()
      const candidates = [scroll]
      // composer ancestor: the scrollable region above the input box
      try {
        const composer = document.querySelector('textarea, [contenteditable="true"]')
        let node = composer && composer.parentElement
        while (node && node.getBoundingClientRect && candidates.length < 4) {
          const rect = node.getBoundingClientRect()
          if (rect.width > 120 && rect.height > 120 && rect.height < (window.innerHeight || 800)) {
            candidates.push(node)
          }
          node = node.parentElement
        }
      } catch (error) {
        /* older host without the markers */
      }
      for (const element of candidates) {
        const rect = element && element.getBoundingClientRect ? element.getBoundingClientRect() : null
        if (rect && rect.width > 120 && rect.height > 120) {
          // only the scroll body holds the composer seat, so only it is
          // clipped: an ancestor of the composer CONTAINS it, and cutting
          // that at the composer's top would throw the column away
          let height = rect.height
          if (element === scroll) {
            const edge = composerEdgeOf(element)
            const clipped = edge == null ? 0 : edge - rect.top
            if (clipped > 120 && clipped < rect.height) height = clipped
          }
          return { x: rect.left, y: rect.top, w: rect.width, h: height, measured: true, element }
        }
      }
      // last resort: measure the composer for the bottom edge, never guess 56%
      const width = window.innerWidth || 1200
      const height = window.innerHeight || 800
      let bottom = height - 120
      try {
        const composer = document.querySelector('textarea, [contenteditable="true"]')
        if (composer) {
          const rect = composer.getBoundingClientRect()
          if (rect.top > 100) bottom = rect.top - 8
        }
      } catch (error) {
        /* keep the viewport fallback */
      }
      return {
        x: 0,
        y: 0,
        w: width,
        h: Math.max(220, bottom),
        measured: false,
        element: null,
      }
    }

    function bandOf(box) {
      const span = Math.min(box.x1 - box.x0, box.y1 - box.y0)
      return Math.min(BAND_MAX, Math.max(BAND_MIN, span * BAND_RATIO))
    }

    /**
     * Movement box: hugs the message area, leaving only the edge inset so the
     * creature can reach every corner and brush along the boundaries.
     *
     * The inset is the BODY's own half-width, not the sprite box's. Those used
     * to be the same thing (one 150 px box, bodies filling 94 % of it); they
     * are not any more, and the difference is what a 320 px stage for the
     * curtain was costing: an inset of 140 px per side instead of the 68 px
     * the body actually needs, which left the creature a 503×20 px strip to
     * swim in on a real 783×300 transcript (measured). The stage is there to
     * hold the tail; it is not there to push the body away from the walls.
     */
    function boundsOf(area, body = 'jelly') {
      // A body may overflow its own stage (the fish's k≈0 singularity does),
      // and it must not push the walls away when it does: the inset is capped
      // by the stage's own half, which is the pre-existing behaviour.
      const stageHalf = (canvasSizeOf(body) / 2) * ROT_FIT
      let inset = Math.min(bodyRadiusOf(body), stageHalf) * EDGE_TIGHT
      const spare = Math.min(area.w, area.h) - 2 * inset
      if (spare < 80) inset = Math.max(8, (Math.min(area.w, area.h) - 80) / 2)
      return {
        x0: inset,
        x1: Math.max(inset, area.w - inset),
        y0: inset,
        y1: Math.max(inset, area.h - inset),
      }
    }

    /**
     * How far a body reaches from its own centre, in its own box.
     *
     * The largest rank is the widest, and the framing is what decides how big
     * the body is, so this is the envelope `frame()` will produce — cached per
     * body, because the clamp asks for it on every area change.
     */
    const BODY_RADIUS = new Map()
    function bodyRadiusOf(body) {
      const id = body || 'jelly'
      const hit = BODY_RADIUS.get(id)
      if (hit != null) return hit
      if (BAKED && BAKED.radius && BAKED.radius[id] != null) {
        BODY_RADIUS.set(id, BAKED.radius[id])
        return BAKED.radius[id]
      }
      const box = canvasSizeOf(id)
      let radius = box / 4
      try {
        const rank = FORMS.length - 1
        const form = formFor(rank, SPECIES.find(item => item.body === id) || SPECIES[0])
        const framing = framingOf(form, box, box)
        radius = framing.fit.rmax * framing.scale
      } catch (error) {
        /* a body that cannot be framed falls back to a quarter of the box */
      }
      BODY_RADIUS.set(id, radius)
      return radius
    }

    /** Fresh locomotion state for one area. */
    function createMotion(area, body = 'jelly') {
      const box = boundsOf(area, body)
      const x = box.x0 + (box.x1 - box.x0) * 0.5
      const y = box.y0 + (box.y1 - box.y0) * 0.45
      const heading = Math.random() * TAU
      return {
        area,
        box,
        band: bandOf(box),
        pos: { x, y },
        heading,
        yaw: heading,
        seed: Math.random() * 100,
        // the 8×8 visit grid: which parts of the area the body has entered.
        // It must exist before the first frame — the first exploration commit
        // reads it, and an unvisited grid would throw on frame one.
        visited: new Set(),
        leanUntil: 0,
        // the hunger clock starts when the creature wakes up, not at the epoch:
        // a cold start must not read as "fed long ago" (it made the creature
        // dive for the composer and go hungry the moment it appeared)
        createdAt: performance.now() / 1000,
        lastFeedSeen: null,
        opacity: 0.95,
        senses: {},
        mood: null,
        gain: null,
        ring: null,
        petPulse: null,
        glow: null,
        rankSeen: null,
        hungerBias: 0,
        following: false,
        // the body this motion drives: 'jelly' is the only one with a chain,
        // and the chain is what moves it (see stepCurtainHead)
        body,
        locomotion: body === 'jelly' ? 'chain' : 'motion',
        // the head's own velocity, in px/s: the curtain's displacement comes
        // from it, not from the heading and the cruise speed
        headVel: { x: 0, y: 0 },
        // the box the visible body occupies around the pivot, refreshed each
        // frame before pickMood() so follow distances measure the creature
        // you can see and not the pivot it is drawn around
        extent: null,
        // visible reach of the painted body
        reach: 0,
        // the curtain's tail reach: the length of chain that trails behind
        // the bell, and therefore the room the bell has to leave for it
        tailReach: 0,
        // the curtain's painted footprint, tail included: the part the
        // message area can cut off, and the part the edge fade reads
        footprint: null,
        isCurtain: body === 'jelly',
        // when the creature may visit the input again: after the typing
        // visit, and after the hungry one
        anticipateCool: 0,
        nextLurk: 0,
        // the next tier's form, and the preview of it that the feed runs
        nextForm: null,
        preview: null,
        // the end of the window after a stream in which a feed lights nothing
        streamQuiet: 0,
        // a head-anchored body is pressed against its bound
        pulling: false,
        // the swim's own rate state: the speed and the turn rate ramp
        // instead of stepping (see SPEED_ACCEL / TURN_ACCEL). The speed
        // starts at zero: the creature is born swimming, and a ramp from
        // rest keeps even the first frame continuous.
        speed: 0,
        turnRate: 0,
        // how much of the "pressed against its bound" slowdown is in force;
        // it ramps, so the body's own rotation never jumps by 6×
        yawBlend: 0,
        // the scroll current, ramping in and out
        scrollV: 0,
      }
    }

    /** Keep the creature inside a new area without losing its heading. */
    function resetMotion(motion, area, body = 'jelly') {
      motion.area = area
      motion.box = boundsOf(area, body)
      motion.band = bandOf(motion.box)
      motion.pos.x = Math.min(motion.box.x1, Math.max(motion.box.x0, motion.pos.x))
      motion.pos.y = Math.min(motion.box.y1, Math.max(motion.box.y0, motion.pos.y))
      // a new area/species must not inherit the previous creature's follow
      // state, its head velocity or the extent it was measured against
      motion.following = false
      motion.chasing = false
      // …nor a morsel that was dropped in the old area (spec §需求3)
      motion.food = null
      motion.foodStill = 0
      motion.foodStep = null
      motion.extent = null
      motion.footprint = null
      motion.reach = 0
      motion.tailReach = 0
      motion.headVel.x = 0
      motion.headVel.y = 0
      motion.body = body
      motion.locomotion = body === 'jelly' ? 'chain' : 'motion'
      motion.isCurtain = body === 'jelly'
    }

    /**
     * Where the creature waits for a meal: the bottom of its own roaming
     * box, just above the input box.
     *
     * The target has to be INSIDE the movement box. The old target was 40 px
     * below the area, so the body pressed into the bottom wall and the clamp
     * ate the whole step — the creature stood still instead of swimming.
     * Hovering at the box's edge keeps the visit visible (the input box is
     * right below it) and keeps the body moving.
     */
    function waitingSpot(motion) {
      return { x: motion.area.w * 0.5, y: motion.box.y1 - 12 }
    }

    /**
     * Resolve the active mood from the passive senses. Priority:
     * startle > feed (a dropped morsel) > follow > anticipate > lurk.
     *
     * `follow` is the source script's own rule: while the pointer is in the
     * message area the body goes to it — no dwell threshold (the old
     * `curious` waited 0.8 s before it started). Since 2.17.1 the band is a
     * PROXIMITY band: the creature follows when the pointer comes NEAR
     * (within FOLLOW_ENTER_DIST of the visible body) and lets go when the
     * pointer goes away (past FOLLOW_EXIT_DIST). The hysteresis sits outside
     * the band, so a hand hovering at its edge does not flip the mood every
     * frame, and it lives only while the pointer is live (see the latch
     * below). A morsel is claimed in stepMotion, before this runs, and is
     * not displaced here; the pet is not a mood at all — it is an effect (a
     * pulse, a halo, a ring) that rides on whatever the creature is doing.
     *
     * Moods only change "where it wants to go and how fast" — never position,
     * so even a startle stays a smooth arc under MAX_TURN_RATE.
     */
    function pickMood(motion, seconds) {
      const senses = motion.senses
      const { pos } = motion
      const current = motion.mood && seconds < motion.mood.until ? motion.mood.kind : null

      const pointer = senses.pointer
      if (pointer) {
        const dx = pointer.x - pos.x
        const dy = pointer.y - pos.y
        const dist = Math.hypot(dx, dy) || 1
        // The rule is about the VISIBLE body, not the motion pivot: fish and
        // squid hang by a head with ~120px of body behind it, and the curtain
        // trails 144px of chain. A cursor touching the tail must not count as
        // "far away" - and a cursor 100px in FRONT of the fish must not count
        // as touching it either, which is why the distance is measured to the
        // body's own box and not to a radius.
        const gap = visibleGap(dx, dy, motion.extent)
        const box = motion.box
        // the band clamps to the area's diagonal: a small transcript cannot
        // host the full 120 px, and the release stays outside the enter
        const enter = Math.min(FOLLOW_ENTER_DIST, Math.max(24, Math.hypot(motion.area.w, motion.area.h) * 0.28))
        const exit = Math.min(FOLLOW_EXIT_DIST, enter * 1.6)
        const keep = Math.min(FOLLOW_KEEP_DIST, enter * 0.4)
        // the band this frame actually ran with: the constants are the
        // DESIGN numbers, and a small window clamps them (a 200x80 transcript
        // cannot host a 90 px band). The gates read this, so they measure the
        // band the creature saw and not the one the constant names.
        motion.followBand = { enter, exit, keep }
        let speed = Math.hypot(pointer.vx || 0, pointer.vy || 0)
        if (seconds - (senses.pointerAt || 0) > 0.15) speed = 0
        if (seconds >= (senses.startleCool || 0) && dist < STARTLE_RADIUS && speed > STARTLE_SPEED) {
          senses.startleCool = seconds + 4
          motion.mood = { kind: 'startle', until: seconds + 1.2, tx: pos.x - dx, ty: pos.y - dy, speed: 2.2 }
          motion.gain = { until: seconds + 0.5, peak: 1.3 }
          return
        }
        // The band is a PROXIMITY band: the creature follows when the pointer
        // comes NEAR, and lets go when it goes away. The old rule was the
        // other way round - the pointer had to be far away before the creature
        // chased it - so a cursor resting on the animal was ignored while a
        // cursor 200px away was chased.
        //
        // The hysteresis sits OUTSIDE the band: the release distance is
        // larger than the enter distance, or the creature would enter the
        // follow and fall straight out of it again.
        //
        // The keep point is anchored on the GEOMETRY - the line from the body
        // to the pointer - and not on the heading: a target built from the
        // heading is a target that rotates as the body turns, which is a
        // feedback loop (the body chases a target that runs away from it, and
        // the whole thing dithers on the spot).
        const ux = dx / dist
        const uy = dy / dist
        // How much room the animal needs between itself and the cursor: the
        // body's own leading edge. For most bodies that is the nose; for the
        // curtain it is the TAIL, because the tail points the way the animal
        // is going - so the bell has to stay a whole tail's length back for
        // the tail's tip to be the thing that stops beside the cursor.
        const back = keep + (motion.extent ? motion.extent.keepLead : 0)
        // the curtain's keep point lives on the roam's rectangle, not the box
        // wall: a chase at 200 px/s into a wall-clamped point turns its
        // velocity through the position clamp when the pointer flicks away
        // (measured: 2830 corrected frames in check_footprint's run)
        const inset = motion.locomotion === 'chain' ? roamInset(motion) : 0
        const keepPoint = {
          x: Math.min(box.x1 - inset, Math.max(box.x0 + inset, pointer.x - ux * back)),
          y: Math.min(box.y1 - inset, Math.max(box.y0 + inset, pointer.y - uy * back)),
        }
        // The chase's speed grows with the ground still to cover — that is
        // the catch-up term of the old formula, generalised: a mouse that
        // flees widens `room`, and the sprint rides after it up to the cap.
        // WHERE the animal should end up, and HOW fast it may go.
        //
        // The curtain's position is driven by the chain head's first-order lag,
        // and a lag has no speed of its own to brake with: its target has to
        // BE the place it stops. The other nine are driven by the motion
        // machine, whose speed the mood does control - so their target is the
        // cursor itself and the standoff lives in the speed.
        //
        // It has to be that way round. A target the animal has arrived at has
        // no direction left to hold (atan2 of a zero vector is due east), and
        // a target that flips from one side of the animal to the other as
        // the animal overshoots turns the whole thing into a bang-bang
        // controller: the heading flips, the yaw follows, the head-anchored
        // body's bound moves, and the pull-in drags the head 68 px across
        // the transcript. With the cursor as the target the direction never
        // flips, and the animal settles next to it still facing it.
        const curtain = motion.locomotion === 'chain'
        const aim = curtain ? keepPoint : { x: pointer.x, y: pointer.y }
        const aimDist = Math.hypot(aim.x - pos.x, aim.y - pos.y)
        const room = Math.max(0, aimDist - back)
        const approach = Math.min(1, room / FOLLOW_APPROACH_DIST)
        // the chase's speed in px/s: the sprint grows with the ground still to
        // cover, capped (spec §需求1) — a sprint that ignores the distance
        // throws the animal across the transcript, one that ignores it never
        // arrives. The approach brake then eases the last
        // FOLLOW_APPROACH_DIST into the keep point.
        const cruisePx = CRUISE_SPEED * (motion.cruiseMul || 1)
        const chasePx = Math.min(FOLLOW_SPRINT_CAP, cruisePx + FOLLOW_SPRINT_RATIO * room)
        const followSpeed = (chasePx / cruisePx) * approach
        const wasFollowing = motion.following
        // The latch lives only while the pointer is LIVE. It used to hold
        // until the pointer was `exit` away, and a pointer that had come
        // near once and then rested kept it on: the next approach was
        // answered from the RELEASE distance (measured: 360–400 px, for
        // 8 s and more), which is the "the mouse is far away and it
        // follows" of the 2.19.0 real-device round. A stale pointer lets
        // go, so the next approach has to come inside ENTER again.
        const live = seconds - (senses.pointerAt || 0) < FOLLOW_HOLD
        if (!live) motion.following = false
        else if (!motion.following && gap <= enter) motion.following = true
        else if (motion.following && gap >= exit) motion.following = false
        if (wasFollowing && !motion.following && current === 'follow') {
          // rewrite the surviving mood's target instead of freezing the old
          // pointer position - no speed step, but no coasting onto the hand
          motion.mood.tx = aim.x
          motion.mood.ty = aim.y
        }
        // The pointer has to be *live*, not merely remembered: a mouse that
        // crossed the transcript once leaves its last position behind, and a
        // creature that followed it forever would park there and stop
        // roaming (the coverage gate measures exactly that). The window is a
        // staleness limit on the sense, not a dwell threshold on the mood -
        // the follow starts on the first move event.
        //
        // It yields to a startle and to a feed: those two own the body for
        // their own few seconds, and a follow that overwrote them would cancel
        // the flinch the moment the user's hand came back.
        if (motion.following && current !== 'startle' && current !== 'feed' && seconds - (senses.pointerAt || 0) < FOLLOW_HOLD) {
          motion.mood = {
            kind: 'follow',
            until: seconds + FOLLOW_HOLD,
            tx: aim.x,
            ty: aim.y,
            // the speed adapts to the distance: close by it drifts, far away
            // it has to catch up, or a fast mouse simply outruns the animal
            speed: followSpeed,
          }
        }
      }

      // the user is typing: drift toward the composer and wait. The follow
      // outranks it — a pointer in the area is the stronger signal, which is
      // the priority the source script has.
      if (
        senses.typedUntil &&
        seconds < senses.typedUntil + 0.5 &&
        current !== 'startle' &&
        current !== 'follow' &&
        current !== 'feed' &&
        seconds >= (motion.anticipateCool || 0)
      ) {
        const spot = waitingSpot(motion)
        motion.mood = {
          kind: 'anticipate',
          until: Math.min(senses.typedUntil + 0.5, seconds + ANTICIPATE_DWELL),
          tx: spot.x,
          ty: spot.y,
          speed: 0.7,
          noWall: false,
        }
        // the gap is set once, when the visit starts — refreshing it every
        // frame would keep the creature at the input for as long as the
        // user typed, which is the bug this replaces
        if (current !== 'anticipate') motion.anticipateCool = seconds + ANTICIPATE_DWELL + ANTICIPATE_GAP
      }

      // hungry: a visit to the input, not a permanent pull toward it.
      //
      // The old rule bent the heading 35 % toward the composer on every
      // frame for as long as the creature went unfed, so five minutes
      // without a meal was enough to drag it to the bottom of the area and
      // keep it there. Now it visits the input every half-minute or so and
      // swims on in between.
      if (motion.lastFeedSeen != null && seconds - motion.lastFeedSeen > HUNGRY_AFTER) {
        motion.hungerBias = 0.35
        const busy = motion.mood && seconds < motion.mood.until
        if (!busy && seconds >= (motion.nextLurk || 0)) {
          const spot = waitingSpot(motion)
          motion.mood = { kind: 'lurk', until: seconds + LURK_DWELL, tx: spot.x, ty: spot.y, speed: 0.55, noWall: false }
          motion.nextLurk = seconds + LURK_GAP + Math.random() * LURK_SPREAD
        }
      } else {
        motion.hungerBias = 0
      }
    }

    /**
     * Exploration commit: sample a few candidate destinations, prefer cells
     * of the 8×8 visit grid that have never been entered, at a mid-range
     * cruise distance. This is what keeps the whole message area covered —
     * the pure heading field alone settles into a boundary-hugging rosette.
     */
    /** Area-relative 8×8 cell of a point (the coverage/exit bookkeeping). */
    function cellOf(x, y, area) {
      const gx = Math.min(7, Math.max(0, Math.floor((x / Math.max(1, area.w)) * 8)))
      const gy = Math.min(7, Math.max(0, Math.floor((y / Math.max(1, area.h)) * 8)))
      return gy * 8 + gx
    }

    /** How far a curtain destination is held off its cell's borders, px. */
    const CELL_EDGE_KEEP = 10

    /**
    /**
    /**
     * How close the curtain gets to a roam waypoint before it takes the next
     * one, px. The head's speed is the remaining distance over CURTAIN_TAU,
     * and 46 px over 1.875 s is 24.5 px/s — just above the top of the roam's
     * own pulse (24.4 px/s) — so a waypoint is never reached at a crawl.
     */
    const CURTAIN_ROAM_REACH = 46

    /**
     * How fast the curtain's roam velocity target may turn, rad/s. At the
     * roam speed (24 px/s) a turn this fast asks 24 px/s² of the velocity —
     * well inside SPEED_ACCEL — so the velocity keeps up and a U-turn is an
     * arc at full speed rather than a stop and a reverse. The arc's radius
     * is the speed over this: 20–24 px, where the other nine species turn
     * on 27–82 px at their own turn rates.
     */
    const CURTAIN_ROAM_TURN_RATE = 1.0

    /**
     * How long the roam's velocity target takes to settle into a new
     * direction once the arc has carried it most of the way there, s. The
     * rate cap alone would stop the turn dead on the frame the direction is
     * reached; this eases it out.
     */
    const CURTAIN_ROAM_TURN_EASE = 0.5

    /**
     * How much the heading field bends a leg of a walk along a wall: the
     * field's part across the way is taken at this share, so a field square
     * to the walk slopes the leg by 30°, and a field along it leaves it
     * straight. The walks would else be dead straight — measured: 24 s on
     * one line in a 300 px window — and the slow curves of the field are
     * what the roam reads as swimming.
     */
    const CURTAIN_ROAM_DRIFT = 0.577

    /**
     * How much the roam slows at the movement box's walls, as a share of its
     * cruise (see the wall factor in stepFrame).
     */
    const CURTAIN_WALL_SLOW = 1.0

    /**
     * How much the sprint at a morsel slows at the movement box's walls, as
     * a share of its speed (CURTAIN_WALL_SLOW is the roam's and the
     * follow's). A morsel in the frame outside the box is eaten from the
     * closest reachable point, and that point sits ON the box: at the full
     * slowdown the head crawled the last stretch (measured: 9.4 s for a
     * morsel 110 px along the bottom wall). Half of it still leaves the
     * wall's own acceleration (see curtainAccelOf) to stop the head inside
     * the box.
     */
    const CURTAIN_FEED_WALL_SLOW = 0.5

    /**
     * How much the curtain's acceleration grows near the movement box's
     * walls, as a share of its own. A head that arrives at a wall-clamped
     * mood target at speed must be able to STOP before the position clamp
     * eats its step: at the roam's own 40 px/s² a 51 px/s arrival pressed
     * the wall for 1.3 s (measured). Twenty times the acceleration stops it
     * in ~2 px.
     */
    const CURTAIN_WALL_ACCEL = 20

    /**
     * The curtain's acceleration for the regime it is in, px/s²: the chase's
     * and the roam's own, multiplied up near the movement box's walls (see
     * CURTAIN_WALL_ACCEL). The stage and the gates share this one formula.
     * `chasing` is the mood's regime (see chasingOf), not the follow's latch.
     */
    function curtainAccelOf(motion, chasing) {
      const base = chasing ? CHAIN_CHASE_ACCEL : SPEED_ACCEL
      const b = motion.box
      const wallNear = Math.max(
        0,
        Math.min(1, 1 - Math.min(motion.pos.x - b.x0, b.x1 - motion.pos.x, motion.pos.y - b.y0, b.y1 - motion.pos.y) / (motion.band || 1)),
      )
      return base * (1 + CURTAIN_WALL_ACCEL * wallNear)
    }

    /**
     * How close to the end of a walk's way the head creeps before it turns,
     * px. The leg aims at the way's end once less than a lookahead remains,
     * and the head's first-order lag slows it into that point — so the turn
     * at the end happens at about END_STOP over CURTAIN_TAU = 9.6 px/s, and
     * a U-turn there swings it 2·v/ω ≈ 19 px, inside the roam's own standoff
     * from the walls. (At the reach, 46 px, the turn happened at full speed
     * and swung 49 px: into the position clamp — measured as corrected
     * frames by check_footprint.)
     */
    const CURTAIN_ROAM_END_STOP = 18

    /**
     * How far the curtain's roam keeps off the movement box walls: half the
     * wall band, and never more than the box can spare (see roamWaypoint).
     */
    function roamInset(motion) {
      const box = motion.box
      const span = Math.min(box.x1 - box.x0, box.y1 - box.y0)
      return Math.min((motion.band || 0) / 2, span / 5)
    }

    /**
     * The curtain's roam: follow the heading field, and where the field runs
     * into a wall, walk the wall to its end.
     *
     * The roam used to be the first half only — the field, laid
     * CURTAIN_WANDER_DIST ahead and clamped onto the box — with the same
     * soft-wall steering as the other nine bodies behind it. Neither caught
     * the curtain: the steering corrects a HEADING, and this body is moved by
     * its head's velocity. A field that points into a corner for as long as
     * the slow sines hold it parks the animal there: the clamped target fell
     * on top of the body, and the head's own lag gave it no velocity at all
     * (measured on 2.18.0: 18–23 s at 0.5 px/s, in five of six roams).
     *
     * So the roam has two regimes, and a rectangle decides between them —
     * the box with half the wall band taken off every side:
     *
     *   · the point CURTAIN_WANDER_DIST ahead along the field lies inside
     *     it, and no wall has claimed the head (or has, and the field by now
     *     points within 45° of the way the head is going): that point is
     *     the target, re-taken every frame. In open water this is the old
     *     roam exactly.
     *   · it does not: the field runs into a wall. The head takes a way
     *     along the rectangle instead — of the four it runs, the one that
     *     turns it least and still has CURTAIN_ROAM_REACH ahead — and keeps
     *     it, leg after leg, until that way runs out at the end of the
     *     rectangle. Then it takes the least turn again, which at a corner
     *     is the way round it. Two ways that turn it equally (a head-on
     *     arrival) are decided by the field's own component along them,
     *     else towards the longer half of the box. Each leg is bent by the
     *     field's part across it (CURTAIN_ROAM_DRIFT).
     *
     * A walk is held to the end of the rectangle on purpose. Ending it as
     * soon as the field "leads inside again" reads as reasonable and is not:
     * with a lookahead of 80 px the field is followable again 80 px from any
     * wall it points into, so the head came back at every such point — an
     * 80 px loop round a corner the field pointed into, a 60 × 45 px
     * racetrack at an end wall, one lap every 10 s (measured).
     *
     * Every target is inside the rectangle, and the head swims straight at
     * it, so the head stays inside. Along a way its speed is the remaining
     * distance over the lag: the full pulse out in the open, easing to about
     * CURTAIN_ROAM_END_STOP over CURTAIN_TAU at the end of a run — the turn
     * there is taken slow on purpose (see CURTAIN_ROAM_END_STOP). A push away
     * from the walls was tried first and is structurally wrong for a body
     * moved by its velocity: a direction field plus a repulsion has a line
     * where the two balance, on both sides of which what is left points back
     * at it, and the animal creeps into it (measured: 3–4 s under 3 px/s at
     * each wall).
     *
     * Measured on the roam alone (the exploration commits off), two windows
     * × twelve seeds × 120 s: no frame under 3 px/s; 3–13 reversals of the
     * velocity per 120 s, the closest pair 2.5 s apart; no 6 s window with
     * less than 41 px of ground covered.
     */
    function roamWaypoint(motion, field) {
      const box = motion.box
      const { pos } = motion
      const keep = roamInset(motion)
      const x0 = box.x0 + keep
      const x1 = box.x1 - keep
      const y0 = box.y0 + keep
      const y1 = box.y1 - keep
      const reach = Math.min(CURTAIN_ROAM_REACH, Math.min(x1 - x0, y1 - y0) / 2)
      const dirX = Math.cos(field)
      const dirY = Math.sin(field)
      const leadX = pos.x + dirX * CURTAIN_WANDER_DIST
      const leadY = pos.y + dirY * CURTAIN_WANDER_DIST
      const open = leadX >= x0 && leadX <= x1 && leadY >= y0 && leadY <= y1
      const walk = motion.roamWalk
      // the field leads into open water, and no wall has claimed the head —
      // or has, and the field by now points the way the head is going
      // anyway: follow it
      if (open && (!walk || Math.abs(wrapAngle(field - Math.atan2(walk.uy, walk.ux))) <= Math.PI / 4)) {
        motion.roam = { x: leadX, y: leadY }
        motion.roamWalk = null
        return
      }
      // the field runs into a wall: walk straight on, leg after leg on the
      // same way, while there is a leg left in it. A way that is running out
      // (less than a lookahead of it left) aims at its end, and the head's
      // own lag slows into that point; the way is given up only at
      // CURTAIN_ROAM_END_STOP, so the turn at the end is taken slow
      const held = walk ? motion.roam : null
      if (held && held.x >= x0 && held.x <= x1 && held.y >= y0 && held.y <= y1) {
        const runHeld = walk.ux ? (walk.ux > 0 ? x1 - pos.x : pos.x - x0) : walk.uy > 0 ? y1 - pos.y : pos.y - y0
        const swapAt = runHeld < CURTAIN_WANDER_DIST ? CURTAIN_ROAM_END_STOP : reach
        if (Math.hypot(held.x - pos.x, held.y - pos.y) >= swapAt) {
          return
        }
      }
      const vel = motion.headVel
      const moving = Math.hypot(vel.x, vel.y) > 1 ? Math.atan2(vel.y, vel.x) : motion.heading
      // the four ways the rectangle runs, each with the leg it has left
      const ways = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
        .map(([ux, uy]) => {
          const runway = ux ? (ux > 0 ? x1 - pos.x : pos.x - x0) : uy > 0 ? y1 - pos.y : pos.y - y0
          const far = Math.max(0, Math.min(CURTAIN_WANDER_DIST, runway))
          // the field's part across the way bends the leg towards it
          const across = (dirX * uy - dirY * ux) * far * CURTAIN_ROAM_DRIFT
          const x = Math.min(x1, Math.max(x0, pos.x + ux * far + uy * across))
          const y = Math.min(y1, Math.max(y0, pos.y + uy * far - ux * across))
          return { ux, uy, x, y, runway, dist: Math.hypot(x - pos.x, y - pos.y), turn: Math.abs(wrapAngle(Math.atan2(uy, ux) - moving)) }
        })
        .filter(way => way.runway >= CURTAIN_ROAM_END_STOP)
      const kept = walk && ways.find(way => way.ux === walk.ux && way.uy === walk.uy)
      let best = kept || null
      if (!best) {
        // the run is used up — the head is at the end of the rectangle — and
        // the field does not lead on from there: take the least turn
        const least = Math.min(...ways.map(way => way.turn))
        const ties = ways.filter(way => way.turn <= least + Math.PI / 180)
        // two ways that turn the head equally: the field's own preference
        // along them, else the longer half of the box
        best =
          ties.find(way => way.ux * dirX + way.uy * dirY > 1e-3) ||
          ties.slice().sort((a, b) => b.runway - a.runway)[0] ||
          ways[0]
      }
      motion.roam = best ? { x: best.x, y: best.y } : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
      motion.roamWalk = best ? { ux: best.ux, uy: best.uy } : null
    }

    /**
     * The same point, held off its own cell's borders: at least a quarter of
     * the cell — and at most CELL_EDGE_KEEP px — inside on each axis. It
     * never leaves the cell it is in.
     *
     * The curtain arrives by lag (its speed is the remaining distance over a
     * time constant), so the end of every commit is a creep — and a commit
     * ends when the destination CELL is entered. A destination hugging that
     * cell's border, approached from the far side, had the curtain creeping
     * across the border for seconds (measured: 3–4 s under 3 px/s in a
     * 300 px window). Held off the border, the cell is entered while the
     * destination is still a dozen px away, and the commit ends before the
     * creep begins.
     */
    function cellInterior(point, area) {
      const keep = (value, size) => {
        const low = Math.floor(value / size) * size
        const margin = Math.min(CELL_EDGE_KEEP, size / 4)
        return Math.min(low + size - margin, Math.max(low + margin, value))
      }
      return { x: keep(point.x, area.w / 8), y: keep(point.y, area.h / 8) }
    }

    function exploreTarget(motion) {
      const box = motion.box
      const { pos } = motion
      const w = box.x1 - box.x0
      const h = box.y1 - box.y0
      // 12 random candidates plus the four corner CELLS of the area grid,
      // clamped into the box — percentage insets can land a pixel outside
      // the corner cells and leave them permanently unvisited
      const candidates = []
      for (let k = 0; k < 12; k += 1) {
        candidates.push([box.x0 + w * (0.02 + Math.random() * 0.96), box.y0 + h * (0.02 + Math.random() * 0.96)])
      }
      const area = motion.area
      for (const [fx, fy] of [[0.0625, 0.0625], [0.9375, 0.0625], [0.0625, 0.9375], [0.9375, 0.9375]]) {
        candidates.push([
          Math.min(box.x1 - 10, Math.max(box.x0 + 10, area.w * fx)),
          Math.min(box.y1 - 10, Math.max(box.y0 + 10, area.h * fy)),
        ])
      }

      let best = null
      let bestScore = -Infinity
      for (const [x, y] of candidates) {
        const fresh = motion.visited && motion.visited.has(cellOf(x, y, area)) ? 0 : 1
        const dist = Math.hypot(x - pos.x, y - pos.y)
        // an unvisited cell always wins; among equals take the nearest,
        // so every commit clears at least one new cell when one is reachable
        let score = fresh * 10000 - dist
        // corner cells are the hardest to reach: out-rank other fresh cells
        // until they are done, or the sweep keeps deferring them
        if (fresh && (x < area.w * 0.14 || x > area.w * 0.86) && (y < area.h * 0.14 || y > area.h * 0.86)) {
          score += 4000
        }
        if (score > bestScore) {
          bestScore = score
          best = { x, y }
        }
      }
      return best || { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }
    }

    /**
     * The regime the body is in this frame: a CHASE — the follow, or the
     * sprint at a dropped morsel (the feed mood that carries `morsel`; the
     * store's own feed keeps the roam's dynamics) — or the roam.
     *
     * The regime is read from the MOOD and not from the follow's hysteresis
     * latch (`motion.following`): the latch says whether the creature is
     * willing to follow, the mood says what it is doing right now. Read from
     * the latch, the chase's lag, speed cap and acceleration leaked into the
     * roam of a creature whose pointer had come near and then rested — the
     * curtain roamed at 100–178 px/s against its own 17–40 (measured on
     * 2.19.0) — and, the other way round, a follow still braking after its
     * pointer went stale would lose the chase's braking.
     */
    function chasingOf(motion, seconds) {
      const mood = motion.mood
      if (!mood || seconds >= mood.until) return false
      return mood.kind === 'follow' || (mood.kind === 'feed' && mood.morsel === true)
    }

    /**
     * Locomotion: a smooth heading field, a first-order lag, a constant cruise
     * and boundary steering that only fires while the body is heading at a wall.
     * The body then turns to face wherever it is going.
     *
     * `head` is `{ anchor, bearing }` for a head-anchored body (see
     * `HEAD_ANCHORED_BODIES`), or null. It is applied *here* rather than in
     * the stage so the clamp and the paint can never disagree about the yaw,
     * and so the coverage gate exercises the path that actually ships.
     */
    function stepMotion(motion, dt, seconds, feedAt, head) {
      const box = motion.box
      const { pos } = motion
      const area = motion.area
      // the curtain is driven by its chain, not by this machine
      const curtain = motion.locomotion === 'chain'

      // feedAt arrives in ms (performance.now); everything here runs in seconds
      const fedTime = feedAt / 1000
      // a feed only counts when it is newer than the last one seen; the first
      // frame must not read as a meal (that made every cold start dive for
      // the composer with an ink ring for no reason)
      if (motion.lastFeedSeen == null) motion.lastFeedSeen = motion.createdAt
      if (fedTime > motion.lastFeedSeen) {
        motion.lastFeedSeen = fedTime
        // a store feed aims at the dropped morsel when there is one (the
        // menu's 投喂一次 and a token bump both land where the click did)
        const spot = motion.food ? { x: motion.food.x, y: motion.food.y } : waitingSpot(motion)
        motion.mood = {
          kind: 'feed',
          until: seconds + 3,
          tx: spot.x,
          ty: spot.y,
          speed: 0.35,
          noWall: false,
        }
        motion.gain = { until: seconds + 0.9, peak: 1.5 }
        motion.ring = { t0: seconds, max: 64 }
        // the creature wears its colours while it eats — unless this is the
        // tail of a stream: the usage settles right after the output stops,
        // and that bump must not send the creature back into a tier on its
        // way to rest (see STREAM_SETTLE_QUIET). It is still a meal: the
        // hunger clock saw it, the ring is paid, the swim is on.
        const settling = seconds < (motion.streamQuiet || 0)
        if (!settling) {
          motion.glow = { t0: seconds, until: seconds + GLOW_MS / 1000 }
          // …and it wears the NEXT TIER's form for as long as the halo burns:
          // the meal shows what the creature is about to grow into
          if (motion.nextForm) motion.preview = { form: motion.nextForm, until: motion.glow.until }
        }
      }
      // the preview ends with the halo
      if (motion.preview && seconds >= motion.preview.until) motion.preview = null

      // a left click in the message area dropped a morsel (spec §需求3): the
      // creature sprints to it and eats it. Its clock is stamped on the first
      // frame that sees it: the click handler runs on the DOM's clock, not
      // this one.
      if (motion.food && motion.food.t0 == null) motion.food.t0 = seconds
      if (motion.food && seconds - motion.food.t0 > FOOD_TTL) motion.food = null
      const resting = seconds < (motion.pauseUntil || 0)
      if (motion.food && !resting) {
        // The morsel outranks the follow (spec §4.3: 惊吓 > 食物 > 跟随) —
        // only a startle owns the body ahead of it. It used to yield to a
        // follow, and the pointer sits ON the morsel it has just dropped:
        // the creature tracked the cursor to its standoff (33–94 px short)
        // and never came within reach. A hand that trembles on the mouse
        // kept that follow alive for good (measured on 2.19.0: 0 of 40
        // drops eaten with the pointer live at the morsel).
        const busy = motion.mood && seconds < motion.mood.until && motion.mood.kind === 'startle'
        if (!busy) {
          const fdx = motion.food.x - pos.x
          const fdy = motion.food.y - pos.y
          // the sprint is the follow's own curve (spec §4.1), aimed at the
          // morsel itself. At the roam's pace the head covered 250 px in
          // the morsel's whole life, and a drop farther than that spoilt.
          // The follow's brake is made to PARK; a morsel is met at a pace,
          // so the closing speed never drops under FEED_MIN_SPEED (the
          // manta took 4.8 s to cover the last 20 px without it).
          const cruiseNow = CRUISE_SPEED * (motion.cruiseMul || 1)
          const roomTo = Math.max(0, Math.hypot(fdx, fdy) - FOOD_EAT_DIST)
          const feedSpeed =
            Math.max(
              FEED_MIN_SPEED,
              Math.min(FOLLOW_SPRINT_CAP, cruiseNow + FOLLOW_SPRINT_RATIO * roomTo) * Math.min(1, roomTo / FOLLOW_APPROACH_DIST),
            ) / cruiseNow
          // feeding is intent: it outranks the soft walls, the way an
          // explore commit does — steered off near an edge, the head turned
          // away from a morsel lying by the wall
          motion.mood = { kind: 'feed', until: seconds + 1, tx: motion.food.x, ty: motion.food.y, speed: feedSpeed, noWall: true, morsel: true }
          // Eaten when the morsel TOUCHES the painted body — the fish carries
          // 100 px of hull behind its head, and the pivot is not where the
          // body is — or when it lies in the frame the head cannot enter:
          // the movement box is inset from the message area by the body's
          // own radius, and the 66–71 px frame all round the transcript
          // held 239 of 500 dropped spots that could never be eaten. There
          // the head eats it from the closest point it can reach, once it
          // has rested on that point.
          const reachX = Math.min(box.x1, Math.max(box.x0, motion.food.x))
          const reachY = Math.min(box.y1, Math.max(box.y0, motion.food.y))
          const still = (motion.foodStep == null ? Infinity : motion.foodStep) < FEED_SETTLE_SPEED
          motion.foodStill =
            still && Math.hypot(reachX - pos.x, reachY - pos.y) <= FOOD_EAT_DIST ? (motion.foodStill || 0) + dt : 0
          if (paintedGap(motion.extent, fdx, fdy) <= FOOD_EAT_DIST || motion.foodStill >= FEED_SETTLE_TIME) {
            // the meal: the same feedback a store meal pays, paid where the
            // morsel was. The bond is counted by the stage (the store is the
            // DOM's to write): the frame loop watches `motion.ate`.
            motion.food = null
            motion.foodStill = 0
            motion.ate = (motion.ate || 0) + 1
            motion.gain = { until: seconds + 0.9, peak: 1.5 }
            motion.ring = { t0: seconds, max: 64 }
            motion.glow = { t0: seconds, until: seconds + GLOW_MS / 1000 }
            if (motion.nextForm) motion.preview = { form: motion.nextForm, until: motion.glow.until }
            motion.lastFeedSeen = seconds
            motion.pauseUntil = seconds + FOOD_PAUSE
          }
        }
      }
      // after a meal the creature rests where it ate for FOOD_PAUSE — the
      // mood aims at its own position, so the head's lag brings it to a stop
      if (resting && !(motion.mood && seconds < motion.mood.until && (motion.mood.kind === 'startle' || motion.mood.kind === 'follow'))) {
        motion.mood = { kind: 'pause', until: (motion.pauseUntil || 0) + 0.5, tx: pos.x, ty: pos.y, speed: 0, noWall: false }
      }

      // the model is streaming: the creature wears its final form with the
      // feed's halo burning for as long as the stream runs (spec §需求4) —
      // the `until` is kept a fall ahead of `now`, so when the stream stops
      // the halo simply runs out and fades over GLOW_FALL. A feed preview
      // makes no sense here: the creature is already wearing the last tier.
      if (motion.streaming) {
        motion.glow = { t0: motion.glow ? motion.glow.t0 : seconds, until: seconds + GLOW_FALL + GLOW_RISE }
        motion.preview = null
        // …and for STREAM_SETTLE_QUIET past this frame the feed above leaves
        // the halo and the preview alone (the usage's settle bump)
        motion.streamQuiet = seconds + STREAM_SETTLE_QUIET
      }

      // two incommensurate sines plus a third slow one make a lazy,
      // non-repeating heading field that also cuts chords across the middle
      let desired =
        0.95 * Math.sin(0.052 * seconds + motion.seed) +
        0.34 * Math.sin(0.131 * seconds + motion.seed * 1.7) +
        0.6 * Math.sin(0.013 * seconds + motion.seed * 2.9) +
        0.024 * seconds

      // moods aim override the wandering field
      let mood = motion.mood && seconds < motion.mood.until ? motion.mood : null
      let speedMul = 1
      let wallOff = false

      // exploration commit: with nothing else in mind, cruise toward the
      // least-visited part of the area every so often — but leave plenty of
      // free wander between commits, or the swim reads as target-chasing.
      // A passive drifter never commits: it has no reason to be anywhere in
      // particular. No shipped species opts out today, but the switch stays.
      if (!mood && motion.explore !== false && seconds >= (motion.nextExplore || 0)) {
        // the curtain's destination is held off its cell's borders — see
        // cellInterior
        const target = curtain ? cellInterior(exploreTarget(motion), area) : exploreTarget(motion)
        const dist = Math.hypot(target.x - pos.x, target.y - pos.y)
        // the commit must live long enough to actually arrive: expiry
        // mid-flight would deadlock on far, never-reached cells
        // the curtain cruises at its own head's speed, so its budget is
        // computed from that and not from the motion machine's cruise
        const cruise = curtain ? CHAIN_ROAM_SPEED : CRUISE_SPEED * 0.9 * (motion.cruiseMul || 1)
        const budget = Math.min(55, dist / cruise + 6)
        motion.mood = { kind: 'explore', until: seconds + budget, tx: target.x, ty: target.y, speed: 0.9, noWall: true }
        // the jelly commits more often than the others (spec §需求5: the
        // roam should read as exploring, not pacing) — the others keep their
        // long, lazy gaps
        motion.nextExplore = seconds + budget + (curtain ? 4 + Math.random() * 5 : 10 + Math.random() * 8)
        mood = motion.mood
      }
      // an explore commit ends once its destination CELL is entered (distance
      // alone is not enough: corner cells are thin strips a stopping body can
      // miss entirely), or when the budget runs out
      if (mood && mood.kind === 'explore' && motion.visited.has(cellOf(mood.tx, mood.ty, area))) {
        motion.mood = null
        mood = null
      }
      // the regime this frame runs in (see chasingOf); the stage and the
      // gates read the same flag
      const chasing = chasingOf(motion, seconds)
      motion.chasing = chasing
      if (mood) {
        if (mood.tx != null) {
          const tdx = mood.tx - pos.x
          const tdy = mood.ty - pos.y
          // A target the creature has already reached is not a direction. It
          // used to read as atan2(0, 0) - due east - so a creature that had
          // arrived at its keep point snapped round to face the world's x
          // axis and swam off.
          //
          // The threshold is 8 px, not 1: a target that is a pixel away
          // gives a direction made of nothing but rounding, and the heading
          // chased it - which turned the yaw, which moved the head-anchored
          // body's bound, which let the pull-in drag the head 68 px across
          // the transcript in one go.
          if (tdx * tdx + tdy * tdy > ARRIVED_DIST * ARRIVED_DIST) desired = Math.atan2(tdy, tdx)
        }
        // A mood's speed of ZERO is a speed, not a missing one: the follow's
        // brake brings it to zero when the animal has arrived, and `|| 1`
        // turned that zero into "no multiplier given" - the animal then
        // cruised at full speed straight into the cursor it had just
        // reached.
        speedMul = mood.speed == null ? 1 : mood.speed
        wallOff = !!mood.noWall
      }
      // the curtain's roam — follow the field, walk a way when the field runs
      // into a wall (see roamWaypoint). A mood owns the head meanwhile, and
      // the waypoint it leaves behind would be a place the animal has already
      // been — so it is dropped, and the roam that resumes after the mood
      // takes a fresh one.
      //
      // It is read here, before the soft-wall block, and that is load
      // bearing: the block below steers a HEADING towards the middle of the
      // box, which is the other nine bodies' wall law. The curtain is moved
      // by its head's velocity and keeps off the walls by where its roam
      // points, so it must take the field as it is.
      if (curtain) {
        if (mood && mood.tx != null) {
          motion.roam = null
          motion.roamWalk = null
        } else {
          // the jelly's own slow sway (spec §需求5): a 12.6 s ±20° component
          // on top of the field — the walks bend, and the tail streaming
          // behind the heading swings with them
          roamWaypoint(motion, desired + 0.35 * Math.sin(0.5 * seconds))
        }
      }
      // the wander direction: the curtain drifts along it between the
      // exploration commits, because it has no heading of its own to drift
      // along (its heading belongs to the chain head)
      motion.wander = { x: Math.cos(desired), y: Math.sin(desired) }
      // soft walls: correct the heading, never the position — except while a
      // lean mood is active (feeding/anticipating is intent, it outranks walls)
      //
      // The correction aims at the middle of the box, which asks for a
      // reversal: the body slows on the way in and pivots back out. Two
      // alternatives were measured and are both worse. Aiming *along* the
      // wall (grazing the boundary, the way a swimmer follows a tank) gives
      // wider corner arcs but leaves the body drifting along the edge,
      // where the position clamp stops it dead (224–505 clamped frames per
      // minute). Keeping the speed up at the wall makes it worse still
      // (505 frames). So: slow down, turn back, and keep the pivot — a blob
      // that deforms can turn on the spot, and the alternative is a freeze.
      const band = motion.band
      const inset = Math.min(pos.x - box.x0, box.x1 - pos.x, pos.y - box.y0, box.y1 - pos.y)
      let push = 0
      if (!wallOff && inset < band) {
        const inward = Math.atan2(box.y0 + (box.y1 - box.y0) / 2 - pos.y, box.x0 + (box.x1 - box.x0) / 2 - pos.x)
        const diff = wrapAngle(inward - desired)
        if (Math.abs(diff) > BAND_ANGLE) {
          push = Math.min(1, (1 - inset / band) ** 1.5)
          desired += diff * push
        }
      }

      // the chase points at the hand (FOLLOW_HEADING_TAU); the roam wanders
      // (HEADING_TAU), turning much faster near a wall — otherwise it presses
      // into the edge for a second or two and the position clamp eats the
      // whole step
      const tau = chasing ? FOLLOW_HEADING_TAU : HEADING_TAU * (1 - 0.78 * push)
      const turn = wrapAngle(desired - motion.heading)
      // The turn RATE ramps. It used to be a pure lag — the rate was
      // `error / tau` — so a jump in the target (a mood that moved it) was
      // a jump in the rate: the body spun up to the ceiling in one frame
      // and spun back down when the mood ended. The steady state is the
      // same law; the ramp only binds where the target jumps, and it caps
      // the rate's own step at TURN_ACCEL / 60 rad/s per frame.
      //
      // The curtain does not use this law at all: its heading belongs to the
      // chain head (see stepCurtainHead), and its own rotation follows that
      // heading through the YAW_TAU lag below.
      if (!curtain) {
        const rateTarget = Math.max(-MAX_TURN_RATE, Math.min(MAX_TURN_RATE, turn / tau))
        const rateStep = TURN_ACCEL * dt
        motion.turnRate += Math.max(-rateStep, Math.min(rateStep, rateTarget - motion.turnRate))
        motion.heading = wrapAngle(motion.heading + motion.turnRate * dt)
      }

      // ease off in the turns and into the walls; species cruise at their own
      // pace — the jelly drifts, the fish cruises. The turn slowdown stays
      // where it is: easing less (0.18) keeps the corner arcs rounder but
      // costs the roam its coverage (15min 94% vs the 98–100% target),
      // because the body overshoots the wall it is correcting away from.
      const slow = (1 - 0.3 * Math.min(1, Math.abs(turn) / 0.35)) * (1 - 0.45 * push)
      // The speed ramps too: the mood multiplier, the wall slowdown and the
      // turn slowdown all step, and every one of them used to land in a
      // single frame — a mood change from feeding to normal is +186 % of
      // the cruise in one frame. The ramp caps the speed's own step at
      // SPEED_ACCEL / 60 px/s per frame.
      const targetSpeed = CRUISE_SPEED * slow * speedMul * (motion.cruiseMul || 1)
      // the chase ramps its speed four-five times faster than the roam: a
      // 150 px/s sprint that spins up at the roam's 40 px/s² needs 3.3 s, and
      // the pointer is gone (see FOLLOW_ACCEL)
      const speedStep = (chasing ? FOLLOW_ACCEL : SPEED_ACCEL) * dt
      // The curtain is not moved by this machine at all: its position belongs
      // to the chain head, which chases the mood's target with the source's
      // own lag (stepCurtainHead). What this function still does for it is
      // pick the target and keep the wander field going.
      if (!curtain) {
        motion.speed += Math.max(-speedStep, Math.min(speedStep, targetSpeed - motion.speed))
        const step = motion.speed * dt
        pos.x += Math.cos(motion.heading) * step
        pos.y += Math.sin(motion.heading) * step
      }

      // scroll current: a fast transcript drag nudges the water, ≤ 12 px/s.
      // It ramps in and out — the old code switched the current on and off
      // in one frame, which is a 12 px/s step in the vertical velocity.
      const senses = motion.senses
      const scrollTarget =
        senses.scrollAt && seconds - senses.scrollAt < 0.4
          ? Math.max(-12, Math.min(12, senses.scrollVy || 0))
          : 0
      motion.scrollV += (scrollTarget - motion.scrollV) * Math.min(1, dt / SCROLL_TAU)
      if (!curtain) pos.y += motion.scrollV * dt

      pos.x = Math.min(box.x1 + 2, Math.max(box.x0 - 2, pos.x))
      pos.y = Math.min(box.y1 + 2, Math.max(box.y0 - 2, pos.y))

      // exploration bookkeeping: which cell of the 8×8 grid was just entered.
      // Grid cells are area-relative — the same口径 the coverage test uses —
      // so a commit ends only when its CELL is truly entered, not merely
      // when the body came within exit radius of the target point
      if (!motion.visited) motion.visited = new Set()
      motion.visited.add(cellOf(pos.x, pos.y, area))

      // the body follows the heading with its own, faster, lag
      //
      // A head-anchored body turns more slowly while it is pressed against
      // its bound: its footprint changes as it turns, and near the edge that
      // footprint is what moves the head. Turning fast there made the bound
      // jump — the fish's bound moves up to 3.5 px in a single frame — and
      // the head snapped with it (the 3–8 px jerks, 22–42 times a minute).
      // The slower lag caps the footprint's motion at about 0.65 px per
      // frame, under the pull-in's own rate, so the head follows it
      // smoothly. In open water the body still turns at full speed.
      // The 6× was a switch, and it had two edges. The grip (the head
      // reaches the bound) is load-bearing: the bound moves with the body's
      // footprint, so a body that keeps turning moves the bound away from
      // its own head. It stays immediate. The release (the head gets clear
      // again) is not: the body fell behind the heading while it was held,
      // so letting go used to whip it round to catch up — the rotation rate
      // jumped in one frame. The release ramps.
      const pullTarget = motion.pulling ? 1 : 0
      const blendTau = pullTarget ? YAW_GRIP_TAU : YAW_RELEASE_TAU
      motion.yawBlend += (pullTarget - motion.yawBlend) * Math.min(1, dt / blendTau)
      const yawTau = YAW_TAU * (1 + 5 * motion.yawBlend)
      motion.yaw = wrapAngle(motion.yaw + wrapAngle(motion.heading - motion.yaw) * Math.min(1, dt / yawTau))

      // a head-anchored body trails behind its head, so the head may not sit
      // on the box edge with its back to a wall: pull it in by exactly what
      // the body reaches in that direction. A static inset large enough for
      // the worst case (~121 px) would shrink the movement box until two rows
      // of the 8×8 coverage grid became unreachable — 75% is the ceiling then,
      // against a 90% bar — so the box stays and only the head moves.
      if (head && head.anchor) {
        const extent = headExtentOf(head.anchor, head.bearing === null ? 0 : motion.yaw + head.bearing, motion.breathe)
        // Pull the head in so the whole BODY stays inside the area — but
        // only when the body fits along that axis. In a window shorter than
        // the body the pull-in inverts (or collapses to a sliver) and the
        // head is pushed out of the window: the fish's head reached 73 px
        // above an 80 px window, and the creature stopped roaming what the
        // user can actually see (29 of 64 grid cells instead of 60). When
        // the body cannot fit, the head stays in the movement box and the
        // layer clips the body — which is what a small window means anyway.
        const loX = -extent.dx0
        const hiX = area.w - extent.dx1
        const loY = -extent.dy0
        const hiY = area.h - extent.dy1
        // The body fits only if it fits the area AND the head still has
        // somewhere to go: the head's allowed range has to overlap the
        // movement box, or the two constraints contradict each other. The
        // squid's body is 119.4 px tall and a 120 px window is "just" big
        // enough for it, which left the head pinned inside a 0.6 px sliver
        // — and the fit test flipped between "fits" and "does not fit" as
        // the body turned, so the two behaviours disagreed.
        const fitsX =
          extent.dx1 - extent.dx0 <= area.w - BODY_FIT_MARGIN && loX <= box.x1 && hiX >= box.x0
        const fitsY =
          extent.dy1 - extent.dy0 <= area.h - BODY_FIT_MARGIN && loY <= box.y1 && hiY >= box.y0
        // The head stays inside the movement box. The body's fit may pull it
        // further in, but it never pushes it out: the old clamp put the head
        // into the range the BODY needs, and for a long body in a small
        // window that range is tighter than the box — the squid's head was
        // pushed 3.2 px outside the box.
        pos.x = Math.min(Math.max(pos.x, box.x0), box.x1)
        pos.y = Math.min(Math.max(pos.y, box.y0), box.y1)
        if (fitsX) pos.x = pullIn(pos.x, loX, hiX, dt)
        if (fitsY) pos.y = pullIn(pos.y, loY, hiY, dt)
        // The head is against its bound — or close enough that the next
        // footprint change will push it there: the footprint has to change
        // slowly, so the turn starts slowing down BEFORE the bound is hit.
        //
        // The flag has a hysteresis. It used to switch off the moment the
        // head cleared the bound, and the yaw then accelerated, the bound
        // jumped (up to 8.9 px) and the head lagged again — the fish's body
        // left the message area by 17 px. It now stays on until the head is
        // well clear.
        const pressed = (fitsX && (pos.x <= loX + 10 || pos.x >= hiX - 10)) || (fitsY && (pos.y <= loY + 10 || pos.y >= hiY - 10))
        const clear =
          !(fitsX && (pos.x <= loX + 40 || pos.x >= hiX - 40)) && !(fitsY && (pos.y <= loY + 40 || pos.y >= hiY - 40))
        motion.pulling = pressed || (motion.pulling && !clear)
      } else {
        motion.pulling = false
      }

      const hungry = motion.lastFeedSeen != null && seconds - motion.lastFeedSeen > HUNGRY_AFTER
      // For the curtain the strip that can actually be cut is the TAIL, not
      // the pivot: fade by the footprint's distance to the message area. The
      // scalar reach used here was the tail's reach in EVERY direction, which
      // is not where the tail is: the footprint's own box says how close the
      // painted ink actually comes to the edge.
      const curtainExtent = motion.footprint
      const edge = motion.isCurtain && curtainExtent
        ? Math.min(
          pos.x + curtainExtent.dx0,
          motion.area.w - (pos.x + curtainExtent.dx1),
          pos.y + curtainExtent.dy0,
          motion.area.h - (pos.y + curtainExtent.dy1),
        )
        : Math.min(pos.x - box.x0, box.x1 - pos.x, pos.y - box.y0, box.y1 - pos.y)
      const wanted = (edge < EDGE_BAND ? 0.55 : 0.95) * (hungry ? 0.7 : 1)
      motion.opacity += (wanted - motion.opacity) * Math.min(1, dt * 3)
      return motion
    }

    /**
     * Where the curtain's head is going, in message-area coordinates.
     *
     * The source's own rule: the head chases the pointer, and the body
     * follows the head. Here the head chases the MOOD's target - the keep
     * point when the pointer is near, the waiting spot when the user is
     * typing, the exploration target when the animal is roaming - and the
     * tail points the same way, so the animal always swims where it looks
     * like it is going.
     */
    function curtainTarget(motion, seconds) {
      const mood = motion.mood && seconds < motion.mood.until ? motion.mood : null
      if (mood && mood.tx != null) {
        // the EXPLORE mood's target is clamped onto the movement box: the
        // coverage gate counts the head into AREA-relative cells, so an edge
        // commit must be allowed to drive the head to the box wall (slowed
        // for it — see the wall factor and curtainAccelOf in stepFrame).
        // Every other mood waits INSIDE the roam's rectangle: a wall-clamped
        // target is what pressed the head into the clamp during the typing
        // dives (measured: 177 frames of 0.02–0.09 px).
        const box = motion.box
        if (mood.kind === 'explore') {
          // 10 px inside the box: the head stops at the wall's own slowdown
          // before the clamp, and the coverage margin (12 px) still holds
          return { x: Math.min(box.x1 - 10, Math.max(box.x0 + 10, mood.tx)), y: Math.min(box.y1 - 10, Math.max(box.y0 + 10, mood.ty)) }
        }
        if (mood.morsel === true) {
          // a dropped morsel is gone after the closest approach: the head may
          // run right up to the movement box, or a morsel in the 66–71 px
          // frame outside it could never be reached at all
          return { x: Math.min(box.x1 - 1, Math.max(box.x0 + 1, mood.tx)), y: Math.min(box.y1 - 1, Math.max(box.y0 + 1, mood.ty)) }
        }
        const inset = roamInset(motion)
        return {
          x: Math.min(box.x1 - inset, Math.max(box.x0 + inset, mood.tx)),
          y: Math.min(box.y1 - inset, Math.max(box.y0 + inset, mood.ty)),
        }
      }
      // no mood: the roam swims to its waypoint, so the animal keeps roaming
      // between the exploration commits. The point is inside the movement
      // box and at least CURTAIN_ROAM_REACH away (see roamWaypoint), so the
      // head never arrives at it and never slows below the roam's own pace.
      const roam = motion.roam
      if (roam) return { x: roam.x, y: roam.y }
      // not stepped yet (a gate reading a fresh motion): along the field
      const wander = motion.wander || { x: 1, y: 0 }
      return {
        x: motion.pos.x + wander.x * CURTAIN_WANDER_DIST,
        y: motion.pos.y + wander.y * CURTAIN_WANDER_DIST,
      }
    }

    /**
     * The shipped frame sequence, shared by the rAF loop and the gates:
     * extent → mood → swim → head → chain. Keeping this in one function
     * means a gate can never measure a different order than the stage does.
     */
    function stepFrame(motion, dt, seconds, feedAt, head, chain, size, bodyBearing, interact) {
      motion.bearing = bodyBearing == null ? 0 : bodyBearing
      // how far the head actually moved this frame — a morsel's "rested on
      // the reachable point" reads it (see the food block in stepMotion)
      const foodPrevX = motion.pos.x
      const foodPrevY = motion.pos.y
      motion.breathe = breathOf(seconds * 1000)
      // the visible body, measured from the previous frame's pose: the follow
      // distances have to measure the creature you can SEE, not the pivot it
      // is drawn around. The box is in the body's own axes (`extent.yaw` turns
      // a world offset into them), so a turning body does not change the
      // distance the rule reads.
      motion.extent = extentOf(motion, head, chain, size, motion.breathe)
      // the painted footprint, in the AREA's axes: the part the message area
      // can cut off, so it is what the edge fade reads. For the curtain it is
      // the bell plus the tail; for the head-anchored bodies it is the hull
      // as it is painted right now.
      motion.footprint = chain
        ? footprintExtentOf(chain, size, 0, 22, motion.breathe)
        : head && head.anchor
          ? headExtentOf(head.anchor, motion.yaw + (head.bearing == null ? 0 : head.bearing), motion.breathe)
          : {
              dx0: -bodyRadiusOf(motion.body || 'jelly') * ROT_FIT * motion.breathe,
              dx1: bodyRadiusOf(motion.body || 'jelly') * ROT_FIT * motion.breathe,
              dy0: -bodyRadiusOf(motion.body || 'jelly') * ROT_FIT * motion.breathe,
              dy1: bodyRadiusOf(motion.body || 'jelly') * ROT_FIT * motion.breathe,
            }
      motion.reach = Math.max(
        Math.abs(motion.footprint.dx0),
        Math.abs(motion.footprint.dx1),
        Math.abs(motion.footprint.dy0),
        Math.abs(motion.footprint.dy1),
      )
      motion.tailReach = chain ? chainReach(chain) * ROT_FIT * motion.breathe : 0
      if (interact) pickMood(motion, seconds)
      else {
        motion.mood = null
        motion.hungerBias = 0
        motion.following = false
        // a dropped morsel goes with the response it was dropped into
        // (spec §需求3: 关闭响应 → 食物消失)
        motion.food = null
      }
      stepMotion(motion, dt, seconds, feedAt, head)
      if (chain) {
        // The head chases the target with the source's first-order lag, plus a
        // gentle bell-contraction propulsion cadence while roaming freely.
        const target = curtainTarget(motion, seconds)
        // the jelly's propulsion (spec §需求5): a contract-and-glide pulse.
        // The bell squeezes (motion.pulse drives the breathe term) and the
        // head rides the jet, then glides while the bell relaxes. The chase
        // pulses faster — a hand that flicks away is chased in bursts, not
        // at a constant rush. Roam: 20 × (0.8…2.7) = 16…54 px/s; chase:
        // 200 × (0.55…1.1) = 110…220 px/s.
        //
        // The regime is the mood's (see chasingOf): a follow, or the sprint
        // at a dropped morsel — never the follow's latch on its own.
        const chasing = motion.chasing
        const pulseT = chasing ? 0.75 : 1.6
        const phase = (seconds % pulseT) / pulseT
        const jet = Math.pow(Math.max(0, Math.sin(Math.PI * phase)), 1.5)
        motion.pulse = jet
        const pulseCadence = chasing ? 0.55 + 0.55 * jet : 0.8 + 1.9 * jet
        // the bell squeezes on the jet (the breathe term carries it to the
        // shader's uBreathe and to the paint transform)
        motion.breathe *= 1 - 0.1 * jet
        // Near the movement box's walls the roam slows to a stop (the wall
        // factor reaches 1 at the wall): a head whose velocity points into a
        // wall it is already at decelerates through the wall's own
        // acceleration (curtainAccelOf) and stops before the position clamp
        // eats its step — at the roam's 40 px/s² a 51 px/s arrival pressed
        // the wall for 1.3 s (0.2–0.34 px corrected per frame, which the
        // smoothness gate counts as a bypass of the speed ramp). The other nine bodies slow at their walls the
        // same way (stepMotion's `slow`). The follow slows too: its arrival
        // is a lag into a fixed point, but its TURNS at the walls are not.
        const b = motion.box
        const wallNear = Math.max(0, Math.min(1, 1 - Math.min(motion.pos.x - b.x0, b.x1 - motion.pos.x, motion.pos.y - b.y0, b.y1 - motion.pos.y) / (motion.band || 1)))
        const morsel = !!motion.mood && motion.mood.morsel === true
        const chase =
          (chasing ? CHAIN_HEAD_MAX_SPEED : CHAIN_ROAM_SPEED * pulseCadence) *
          (1 - (morsel ? CURTAIN_FEED_WALL_SLOW : CURTAIN_WALL_SLOW) * wallNear)
        // the roam turns much faster near a wall, the way the other nine
        // bodies do (stepMotion's `tau`): a jet-speed head whose velocity
        // direction turns at the roam's own 57°/s skims the wall for ~0.9 s
        // while a mood's target swings it round — pressed into the clamp the
        // whole time
        stepCurtainHead(
          motion,
          dt,
          target,
          chase,
          chasing ? Infinity : CURTAIN_ROAM_TURN_RATE,
          curtainAccelOf(motion, chasing),
        )
        // Single-space world-aligned chain: bodyYaw = 0 at render time, so the
        // bell stays centered near (mid, mid) with a tiny elastic lead (<= 6 px)
        // along the true swimming heading, and all 21 trailing blocks stream
        // behind (-headDir) while bending softly along message-area walls.
        const mid = size / 2
        // Drive the chain directly from the TURN_ACCEL-smoothed heading
        // (avoiding double lag through motion.yaw) so the bell turns cleanly
        // into its velocity vector without backing up on sharp reversals.
        const hx = Math.cos(motion.heading)
        const hy = Math.sin(motion.heading)
        const pointer = motion.senses.pointer
        const quiet = !pointer || seconds - (motion.senses.pointerAt || 0) >= FOLLOW_HOLD + CHAIN_SETTLE_DELAY
        const lead = quiet
          ? 0
          : motion.chasing
            ? Math.min(6, Math.max(1.5, (motion.speed / CHAIN_HEAD_MAX_SPEED) * 6))
            : Math.min(5, (motion.speed / CHAIN_ROAM_SPEED) * 5)
        let chainTarget = { x: mid + hx * lead, y: mid + hy * lead }
        chainTarget = limitChainTarget(chainTarget, chain.target.x, chain.target.y, CHAIN_HEAD_MAX_STEP)
        chain.target = chainTarget
        stepChain(chain, dt, chainTarget, 0, {
          dir: { x: hx, y: hy },
          pos: motion.pos,
          area: motion.area,
          scale: ROT_FIT * motion.breathe * 1.07,
          half: mid,
        })
      }
      // read here, where every body's displacement is final — the curtain's
      // is made by its chain head, after stepMotion
      motion.foodStep = Math.hypot(motion.pos.x - foodPrevX, motion.pos.y - foodPrevY) / dt
      return motion
    }

    /**
     * The rank-up ring: one expanding stroke that marks the new tier.
     *
     * It used to be an arc painted onto the Canvas 2D pass. That pass is
     * gone, and a ring does not need a renderer: it is one SVG circle in the
     * same layer as the point cloud, so it costs no draw call per frame and
     * takes exactly the transform the body takes.
     */
    function createRankRing(host, size = CANVAS_SIZE) {
      if (typeof document === 'undefined' || !host || typeof document.createElementNS !== 'function') return null
      const offset = size / 2
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', `0 0 ${size} ${size}`)
      svg.setAttribute('width', String(size))
      svg.setAttribute('height', String(size))
      svg.setAttribute('aria-hidden', 'true')
      svg.setAttribute('class', 'tokenmonster-sprite tokenmonster-ring')
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
      circle.setAttribute('cx', String(offset))
      circle.setAttribute('cy', String(offset))
      circle.setAttribute('r', '0')
      circle.setAttribute('fill', 'none')
      circle.setAttribute('stroke-width', '1.2')
      svg.appendChild(circle)
      host.appendChild(svg)
      return { svg, circle, shown: false }
    }

    function resizeRankRing(ring, size) {
      if (!ring || !(size > 0)) return
      const offset = String(size / 2)
      ring.svg.setAttribute('viewBox', `0 0 ${size} ${size}`)
      ring.svg.setAttribute('width', String(size))
      ring.svg.setAttribute('height', String(size))
      ring.circle.setAttribute('cx', offset)
      ring.circle.setAttribute('cy', offset)
    }

    /**
     * One frame of the ring. `p` runs 0…1 over its 1.4 s life; 0 retires it.
     * The stroke is the page ink, so the ring reads on both themes.
     */
    function paintRankRing(ring, p, max, ink) {
      if (!ring) return
      if (p > 0) {
        ring.shown = true
        ring.circle.setAttribute('stroke', ink)
        ring.circle.setAttribute('opacity', ((1 - p) * 0.7).toFixed(3))
        ring.circle.setAttribute('r', (8 + p * max).toFixed(2))
        return
      }
      if (!ring.shown) return
      ring.shown = false
      ring.circle.setAttribute('r', '0')
    }

    /**
     * Roaming stage: one rAF loop owns motion, the point cloud and placement.
     * The layer is clipped to the message area, so the creature can never
     * spill into the header, the composer or the sidebar.
     *
     * There is one creature and it lives on the WebGL path. With no WebGL
     * there is no second renderer to fall back to — the stage says so once
     * and leaves the transcript alone.
     */
    function useRoamingStage(layerRef, liveRef, active) {
      useEffect(() => {
        if (!active) return undefined
        const layer = layerRef.current
        if (!layer) return undefined

        const dpr = Math.min(DPR_LIMIT, window.devicePixelRatio || 1)
        const startBody = (liveRef.current.form && liveRef.current.form.body) || 'jelly'
        const startSize = canvasSizeOf(startBody)

        // The canvas is created here and not by React, because a canvas
        // keeps the context type it was asked for and a lost context cannot
        // be revived on the same element: the only way back to a working
        // stage is a new canvas. Creating it may throw on a weak driver.
        let stage = null
        let disposed = false
        let lost = false
        let stopped = false
        let restores = 0
        try {
          stage = createWebGLStage(layer, dpr, startSize)
        } catch (error) {
          stage = null
        }
        if (!stage) {
          showFallbackNotice(pickTexts().fallback)
          return undefined
        }
        // the rank-up ring lives beside the point cloud and takes the same
        // transform, so it stays centred on the body
        let ring = createRankRing(layer, startSize)
        /** The box the creature is drawn in — it changes with the species. */
        let size = startSize

        const half = () => size / 2
        const first = measureArea()
        let motion = createMotion(first, startBody)
        // `getComputedStyle` walks ancestors; scrolling fires this callback
        // every frame even when the rect and the ink never change.
        let inkElement = null
        let ink = 'rgba(0,0,0,0.92)'

        const applyArea = next => {
          const left = `${Math.round(next.x)}px`
          const top = `${Math.round(next.y)}px`
          const width = `${Math.round(next.w)}px`
          const height = `${Math.round(next.h)}px`
          if (layer.style.left !== left) layer.style.left = left
          if (layer.style.top !== top) layer.style.top = top
          if (layer.style.width !== width) layer.style.width = width
          if (layer.style.height !== height) layer.style.height = height
          const surface = next.element || document.body
          if (surface !== inkElement) {
            inkElement = surface
            ink = inkFor(surface)
          }
          if (motion.area === next) return
          resetMotion(motion, next, (liveRef.current.form && liveRef.current.form.body) || 'jelly')
        }
        applyArea(first)

        // the curtain's chain, one per body: every jelly rank draws the same
        // body, so a rank morph's two layers share one chain
        const chains = new Map()
        const keyOf = form => `${form.id}:${form.body || 'jelly'}`
        let drawn = liveRef.current.form
        let previous = drawn
        let drawnKey = keyOf(drawn)
        let morphAt = -1
        let switchFadeAt = -1
        // the last form switch was a hard cut (a preview), not a morph
        let cut = false
        // the preview form whose anchor has been warmed already
        let warmedKey = ''
        let idleWarmId = 0
        let foodMark = null
        let ateSeen = 0
        let raf = 0
        const started = performance.now()
        let last = started
        let offscreen = false

        const place = (anchor, yaw, anchorPos, scaled) => {
          const half = size / 2
          // a head-anchored body is placed so the head lands on `motion.pos`:
          // the canvas point of the anchor, rotated by the same ROT_FIT +
          // yaw the paint pass uses, becomes the canvas origin. The 3D path
          // uses the anchor's *projected* position instead, so the body
          // swishes around a head that stays where the motion machine put it.
          let ox = half
          let oy = half
          if (anchor) {
            if (anchorPos) {
              ox = anchorPos.x
              oy = anchorPos.y
            } else {
              const ax = (anchor.hx - half) * ROT_FIT
              const ay = (anchor.hy - half) * ROT_FIT
              ox = half + ax * Math.cos(yaw) - ay * Math.sin(yaw)
              oy = half + ax * Math.sin(yaw) + ay * Math.cos(yaw)
            }
          }
          const breathe = scaled === false ? 1 : 1 + Math.sin(last / 320) * 0.06
          // Compensate CSS scale(breathe) around transform-origin 50% 50% so the
          // head anchor (ox, oy) stays glued to motion.pos with 0.000 px surge.
          const tx = motion.pos.x - half - (ox - half) * breathe
          const ty = motion.pos.y - half - (oy - half) * breathe
          const transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${breathe.toFixed(4)})`
          // the rank-up ring rides the same transform as the body, so it stays
          // centred on a creature that is breathing and drifting
          if (stage) stage.canvas.style.transform = transform
          if (ring) ring.svg.style.transform = transform
          layer.style.opacity = '1'
        }

        // ── the 3D path's lifecycle ─────────────────────────────────────────
        // A lost context cannot be revived on the same canvas, so the stage
        // is rebuilt on a fresh one. Until it is back nothing is drawn: a
        // lost context must never leave a stale frame on the page.

        function onLost(event) {
          if (!stage || stage.disposed) return
          event.preventDefault()
          lost = true
        }

        function onRestored() {
          if (disposed) return
          restores += 1
          if (restores > GL_RESTORE_LIMIT) {
            // the driver is not coming back
            fallBack()
            return
          }
          lost = false
          if (!rebuild()) {
            fallBack()
            return
          }
          last = performance.now()
          raf = requestAnimationFrame(frame)
        }

        function detachStage() {
          if (!stage) return
          stage.canvas.removeEventListener('webglcontextlost', onLost)
          stage.canvas.removeEventListener('webglcontextrestored', onRestored)
        }

        function attachStage() {
          if (!stage) return
          stage.canvas.addEventListener('webglcontextlost', onLost)
          stage.canvas.addEventListener('webglcontextrestored', onRestored)
        }

        function rebuild() {
          if (disposed) return null
          detachStage()
          if (stage) {
            disposeWebGLStage(stage)
            stage = null
          }
          try {
            stage = createWebGLStage(layer, dpr, size)
          } catch (error) {
            stage = null
          }
          attachStage()
          return stage
        }

        function fallBack() {
          // nothing can draw any more: stop the loop, then say so once
          cancelAnimationFrame(raf)
          stopped = true
          detachStage()
          if (stage) {
            disposeWebGLStage(stage)
            stage = null
          }
          lost = false
          showFallbackNotice(pickTexts().fallback)
        }

        attachStage()

        // Idle-precompile GPU species shaders off the critical path so the
        // first switch to fish/jelly avoids Windows ANGLE D3D11 compile stalls.
        let shaderWarmId = 0
        if (stage && stage.realGL) {
          const scheduleShader = typeof window.requestIdleCallback === 'function'
            ? cb => window.requestIdleCallback(cb, { timeout: 1000 })
            : typeof setTimeout === 'function'
              ? cb => setTimeout(cb, 250)
              : null
          if (scheduleShader) {
            shaderWarmId = scheduleShader(() => {
              if (!disposed && stage && stage.realGL) {
                gpuProgramFor(stage, 'jelly')
                gpuProgramFor(stage, 'fish')
              }
            })
          }
        }

        const frame = now => {
          if (stopped) return
          const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
          last = now
          const time = (now - started) / 1000
          const seconds = now / 1000

          // the visible reach and the extent of the visible body are measured
          // inside stepFrame(), from the same chain and anchor the paint uses:
          // measuring them here meant the gates (which call stepFrame) saw a
          // different threshold than the stage did
          motion.cruiseMul = liveRef.current.cruiseMul || 1
          motion.explore = liveRef.current.explore !== false
          motion.nextForm = liveRef.current.nextForm || null
          motion.streaming = !!liveRef.current.streaming

          const bearing = liveRef.current.bearing
          // the feed previews the next tier: while the halo burns, the body
          // wears the form it would grow into
          const preview = motion.preview
          const form = preview ? preview.form : liveRef.current.form
          if (preview) {
            if (keyOf(form) !== drawnKey) {
              // a hard cut, not a cross-fade: a morph paints two forms at
              // once and the morph frame costs 1.4–2.4× a single form (the
              // jelly's larva alone already sits at the budget's edge), so
              // the halo's burst has to carry the cut on its own
              drawn = form
              drawnKey = keyOf(drawn)
              previous = drawn
              morphAt = -1
              cut = true
            }
          } else if (keyOf(form) !== drawnKey) {
            const sameBody = (drawn.body || 'jelly') === (form.body || 'jelly')
            previous = drawn
            drawn = form
            drawnKey = keyOf(drawn)
            // Same-species rank-up keeps the 0.9 s cross-fade morph. Cross-species
            // switches cut cleanly with a 120 ms opacity fade-in so we never compute
            // two species at once or render a 320 px jelly inside a 150 px box.
            if (sameBody && !cut) {
              morphAt = seconds
            } else {
              previous = drawn
              morphAt = -1
              if (!sameBody) {
                switchFadeAt = seconds
                const nextBody = drawn.body || 'jelly'
                const nextSize = canvasSizeOf(nextBody)
                if (nextSize !== size) {
                  size = nextSize
                  resizeWebGLStage(stage, size)
                  resizeRankRing(ring, size)
                }
                resetMotion(motion, motion.area, nextBody)
              }
            }
            cut = false
          }
          const morph = morphAt < 0 ? 1 : Math.min(1, (seconds - morphAt) / 0.9)
          const switchGain = switchFadeAt < 0 ? 1 : Math.min(1, (seconds - switchFadeAt) / 0.12)
          if (switchGain >= 1) switchFadeAt = -1

          // Keep stage size synced even on preview / initial mismatch
          const nextSize = canvasSizeOf(drawn.body || 'jelly')
          if (nextSize !== size) {
            size = nextSize
            resizeWebGLStage(stage, size)
            resizeRankRing(ring, size)
            resetMotion(motion, motion.area, drawn.body || 'jelly')
          }

          // Defer preview anchor warm-up off the hot frame when unbaked (with
          // BAKED tables headAnchorOf is O(1) and needs no warm-up at all).
          const nextForm = liveRef.current.nextForm
          if (!BAKED && nextForm && keyOf(nextForm) !== warmedKey) {
            warmedKey = keyOf(nextForm)
            const warmForm = nextForm
            const warmSize = size
            const schedule = typeof window.requestIdleCallback === 'function'
              ? cb => window.requestIdleCallback(cb, { timeout: 500 })
              : typeof setTimeout === 'function'
                ? cb => setTimeout(cb, 32)
                : null
            if (schedule) {
              idleWarmId = schedule(() => {
                if (!disposed) headAnchorOf(warmForm, warmSize, warmSize)
              })
            }
          }

          // head-anchored bodies lead with the head; the anchor cross-fades
          // over a morph so a rank-up does not teleport the body, and the
          // clamp covers both forms while they are on screen together
          const drawnAnchor = headAnchorOf(drawn, size, size)
          const previousAnchor = morph < 1 ? headAnchorOf(previous, size, size) : null
          let anchor = drawnAnchor
          if (drawnAnchor && previousAnchor) {
            const hx = previousAnchor.hx + (drawnAnchor.hx - previousAnchor.hx) * morph
            const hy = previousAnchor.hy + (drawnAnchor.hy - previousAnchor.hy) * morph
            const hull = mergeHulls(drawnAnchor.hull, previousAnchor.hull, previousAnchor.hx - hx, previousAnchor.hy - hy)
            let reach = 0
            for (const [dx, dy] of hull) reach = Math.max(reach, Math.hypot(dx, dy))
            // both bodies are on screen during the morph, so the clamp has to
            // carry the roomier of the two paddings
            anchor = { body: drawnAnchor.body, pad: Math.max(drawnAnchor.pad || 0, previousAnchor.pad || 0), hx, hy, hull, reach }
          }
          const head = anchor ? { anchor, bearing } : null
          // the chain is a per-body instance; build it before the shared
          // frame step so mood → swim → chain → clamp runs in one place
          let chain = null
          if ((drawn.body || 'jelly') === 'jelly') {
            chain = chains.get('jelly')
            if (!chain) {
              chain = createChain(drawn, size, size)
              chains.set('jelly', chain)
            }
          }
          stepFrame(
            motion,
            dt,
            seconds,
            store.snapshot().feedAt,
            head,
            chain,
            size,
            bearing,
            store.snapshot().interact,
          )
          // the dropped morsel: a ring that fades as it spoils. The meal's
          // bond is counted here, in the DOM layer — the store is its to
          // write, and stepMotion only raises the flag.
          if (motion.food && motion.food.t0 != null) {
            if (!foodMark) {
              foodMark = document.createElement('div')
              foodMark.className = 'tokenmonster-food'
              layer.appendChild(foodMark)
            }
            const age = seconds - motion.food.t0
            foodMark.style.left = `${Math.round(motion.food.x)}px`
            foodMark.style.top = `${Math.round(motion.food.y)}px`
            foodMark.style.opacity = String(Math.max(0.15, 1 - age / FOOD_TTL))
            foodMark.style.color = ink
          } else if (foodMark) {
            foodMark.remove()
            foodMark = null
          }
          if (motion.ate && motion.ate !== ateSeen) {
            ateSeen = motion.ate
            store.set({ bond: (store.snapshot().bond || 0) + 1 })
          }
          // The chained curtain lives directly in world orientation (no second
          // rigid bodyYaw rotation); every other body uses motion.yaw + bearing.
          const bodyYaw = chain ? 0 : (bearing === null ? 0 : motion.yaw + bearing)

          const feedPulse = feedPulseOf(motion, seconds)
          const glow = glowAmount(motion.glow, seconds)
          const petPulse = motion.petPulse && seconds < motion.petPulse.until
            ? Math.sin(((motion.petPulse.until - seconds) / motion.petPulse.dur) * Math.PI)
            : 0
          const bodyPulse = Math.max(0, feedPulse, petPulse)
          const pulseOf = form => ((form.body || 'jelly') === 'jelly' ? 0 : bodyPulse)

          // rank-up: an ink ring plus a brief darkening of the whole body
          const rank = liveRef.current.rank
          if (motion.rankSeen == null) motion.rankSeen = rank
          if (rank > motion.rankSeen) {
            motion.rankSeen = rank
            motion.ring = { t0: seconds, max: 70 }
            motion.gain = { until: seconds + 2, peak: 1.35 }
          }

          const layers = morph < 1
            ? [{ form: previous, weight: 1 - morph }, { form: drawn, weight: morph }]
            : [{ form: drawn, weight: 1 }]
          // the chain gives the curtain its motion: the head chases the pointer
          // inside the canvas and the blocks trail behind it — the source's own
          // model (`baseM(1) += (Pos − baseM(1))/30` plus the tangent filter).
          // With no pointer inside the area the head is left where it is, so a
          // lonely creature keeps the pose it had instead of snapping upright.
          // chain stepping and the footprint clamp already ran in stepFrame()
          const posed = layers.map(layer => ({
            ...layer,
            pulse: pulseOf(layer.form),
            form: chain ? { ...layer.form, chain } : layer.form,
          }))
          const boosted = motion.gain && seconds < motion.gain.until
            ? 1 + (motion.gain.peak - 1) * Math.max(0, (motion.gain.until - seconds) / 0.9)
            : 1
          // the body rolls around its own long axis — that roll is where
          // most of the 3D read comes from
          const roll = Math.sin(time * GL_ROLL_RATE) * GL_ROLL

          let anchorPos = null
          if (stage && !lost) {
            anchorPos = drawWebGL(
              stage,
              posed,
              time,
              bodyYaw,
              roll,
              boosted * motion.opacity * switchGain,
              ink,
              anchor,
              glow,
            )
          }
          place(anchor, bodyYaw, anchorPos)

          // rank-up: one expanding stroke, drawn over the fresh frame
          if (motion.ring) {
            const p = (seconds - motion.ring.t0) / 1.4
            if (p >= 1) {
              motion.ring = null
              paintRankRing(ring, 0, 0, ink)
            } else {
              paintRankRing(ring, p, motion.ring.max, ink)
            }
          }
          raf = requestAnimationFrame(frame)
        }

        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const bearing = liveRef.current.bearing
          const stillYaw = bearing === null ? motion.yaw : motion.yaw + bearing
          // the same head anchor as the animated path, so a reduced-motion
          // creature does not sit somewhere else than the roaming one
          const stillAnchor = headAnchorOf(drawn, size, size)
          // one static frame of the same renderer: the creature holds still,
          // it does not change its appearance. The reduced-motion path does
          // NOT pose the curtain's chain, so only the body is painted and the
          // existing 71px inset already exceeds its 69px radius — no tail
          // clamp is needed here, and adding one would move a creature whose
          // tail is not drawn.
          const stillPos = drawWebGL(
            stage,
            [{ form: drawn, weight: 1, pulse: 0 }],
            0,
            stillYaw,
            0,
            1,
            ink,
            stillAnchor,
          )
          place(stillAnchor, stillYaw, stillPos, false)
          layer.style.opacity = '0.6'
          return undefined
        }

        const remeasure = () => applyArea(measureArea())
        let pending = false
        let lastScrollTop = null
        let lastScrollTime = 0
        const onScroll = event => {
          // water current: the creature drifts gently with the moving content
          if (store.snapshot().interact && event && event.target && event.target.scrollTop != null) {
            const now = performance.now()
            const top = event.target.scrollTop
            if (lastScrollTop != null && now > lastScrollTime) {
              const vy = ((top - lastScrollTop) / Math.max(16, now - lastScrollTime)) * 1000 * -0.3
              motion.senses.scrollVy = Math.max(-12, Math.min(12, vy))
              motion.senses.scrollAt = now / 1000
            }
            lastScrollTop = top
            lastScrollTime = now
          }
          if (pending) return
          pending = true
          requestAnimationFrame(() => {
            pending = false
            remeasure()
          })
        }

        // passive interaction senses — nothing here can block a click,
        // a selection or a scroll; every listener is read-only
        let lastPointer = null
        const onPointerMove = event => {
          if (!store.snapshot().interact) return
          const area = motion.area
          const x = event.clientX - area.x
          const y = event.clientY - area.y
          const now = performance.now()
          if (lastPointer) {
            const dts = Math.max(0.004, (now - lastPointer.t) / 1000)
            motion.senses.pointer = { x, y, vx: (x - lastPointer.x) / dts, vy: (y - lastPointer.y) / dts }
          } else {
            motion.senses.pointer = { x, y, vx: 0, vy: 0 }
          }
          lastPointer = { x, y, t: now }
          motion.senses.pointerAt = now / 1000
        }
        // the press behind a food drop: a left press that did not land on the
        // creature and did not drag into a selection
        let press = null
        const onPointerDown = event => {
          press = null
          if (!store.snapshot().interact) return
          const target = event.target
          if (target && target.closest && target.closest('a,button,input,textarea,[role="button"],[contenteditable="true"]')) return
          const area = motion.area
          const x = event.clientX - area.x
          const y = event.clientY - area.y
          // The pet is measured from the VISIBLE BODY: a 45 px radius around
          // the pivot misses the animal it is supposed to pet (the curtain's
          // own radius is 73 px and its tail reaches 141 px, so clicking the
          // animal's edge did nothing at all). The gap is small on purpose:
          // it must not swallow the text around the creature. And it is the
          // distance to the ink, not to a radius around the pivot: a click on
          // the fish's flank is a click on the fish.
          const px = x - motion.pos.x
          const py = y - motion.pos.y
          const gap = motion.extent ? paintedGap(motion.extent, px, py) : Math.hypot(px, py)
          const petted = motion.extent ? gap <= PET_GAP : Math.hypot(px, py) <= PET_RADIUS
          press = { x: event.clientX, y: event.clientY, petted }
          if (petted) {
            const seconds = performance.now() / 1000
            if (seconds - (motion.senses.lastPet || 0) > 1) {
              motion.senses.lastPet = seconds
              motion.petPulse = { until: seconds + 1, dur: 1 }
              motion.gain = { until: seconds + 0.9, peak: 1.6 }
              motion.ring = { t0: seconds, max: 40 }
              // a click on the creature is a feeding as well as a pet: the
              // creature dives for the composer and wears its colours for
              // three seconds. The pet feedback above stays — a click is
              // both, and neither half is taken away.
              store.set({
                bond: (store.snapshot().bond || 0) + 1,
                feedAt: performance.now(),
              })
            }
          }
        }
        const onType = () => {
          if (!store.snapshot().interact) return
          motion.senses.typedUntil = performance.now() / 1000 + 2
        }
        // a left click in the message area that is not on the creature drops
        // a morsel where it landed (spec §需求3). A click ON the creature is
        // the pet (and its own feeding) — handled on pointerdown above; this
        // is the click that landed on the water. Text selection (a drag) and
        // interactive elements are not food.
        const onClickFeed = event => {
          if (!store.snapshot().interact) return
          if (event.button !== 0 || !press) return
          const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y)
          const petted = press.petted
          press = null
          if (petted) return
          const a = motion.area
          const x = event.clientX - a.x
          const y = event.clientY - a.y
          const inside = x >= 0 && y >= 0 && x <= a.w && y <= a.h
          const target = event.target
          const interactive = !!(target && target.closest && target.closest('a,button,input,textarea,select,summary,[role="button"],[role="link"],[contenteditable]'))
          // released with text selected: that click ended a selection
          // (spec §4.2), it did not drop a morsel
          const selected = !!window.getSelection && !window.getSelection().isCollapsed
          if (!shouldFeedClick({ detail: event.detail, moved, interactive, inside, selected })) return
          feedClick(motion, x, y)
        }
        document.addEventListener('pointermove', onPointerMove, { passive: true })
        document.addEventListener('pointerdown', onPointerDown, { passive: true })
        document.addEventListener('click', onClickFeed, { passive: true })
        document.addEventListener('input', onType, { passive: true, capture: true })
        const observer = new ResizeObserver(remeasure)
        observer.observe(document.documentElement)
        const scroller = scrollElement()
        if (scroller) observer.observe(scroller)
        window.addEventListener('resize', remeasure)
        window.addEventListener('scroll', onScroll, true)

        const onVisibility = () => {
          cancelAnimationFrame(raf)
          if (!document.hidden && !offscreen) {
            last = performance.now()
            raf = requestAnimationFrame(frame)
          }
        }
        document.addEventListener('visibilitychange', onVisibility)

        // the creature is clipped to the message area; when that area slides
        // out of the viewport there is nothing to look at, so the loop stops
        let visibility = null
        if (typeof IntersectionObserver === 'function') {
          visibility = new IntersectionObserver(entries => {
            const visible = entries.some(entry => entry.isIntersecting)
            if (visible === offscreen) return
            offscreen = !visible
            onVisibility()
          })
          visibility.observe(stage.canvas)
        }

        raf = requestAnimationFrame(frame)
        return () => {
          disposed = true
          cancelAnimationFrame(raf)
          if (idleWarmId) {
            if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleWarmId)
            else if (typeof clearTimeout === 'function') clearTimeout(idleWarmId)
          }
          if (shaderWarmId) {
            if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(shaderWarmId)
            else if (typeof clearTimeout === 'function') clearTimeout(shaderWarmId)
          }
          observer.disconnect()
          if (visibility) visibility.disconnect()
          window.removeEventListener('resize', remeasure)
          window.removeEventListener('scroll', onScroll, true)
          document.removeEventListener('visibilitychange', onVisibility)
          document.removeEventListener('pointermove', onPointerMove)
          document.removeEventListener('pointerdown', onPointerDown)
          document.removeEventListener('click', onClickFeed)
          document.removeEventListener('input', onType, true)
          detachStage()
          if (stage) {
            disposeWebGLStage(stage)
            stage = null
          }
          if (ring && ring.svg.parentNode) ring.svg.parentNode.removeChild(ring.svg)
        }
      }, [layerRef, liveRef, active])
    }

    // ────────────────────────────────── ui ─────────────────────────────────

    const TEXTS = {
      zh: {
        label: 'TokenMonster',
        sleep: '暂停 TokenMonster',
        wake: '唤醒 TokenMonster',
        running: '运行中 · 在对话消息区游弋',
        off: '已暂停 · 不渲染',
        groupState: '状态',
        groupSpecies: '物种',
        groupInfo: '成长',
        current: '当前',
        interact: '互动',
        interactOn: '开 · 光标/抚摸/投喂有反应',
        interactOff: '关 · 仅自主游弋',
        feedOnce: '投喂一次',
        feedHint: '触发一次进食反应，不消耗 token',
        rankLabel: '等级',
        rankMaxed: '已达满级 · 可蜕壳重养',
        molt: '蜕壳 · 重养',
        moltHint: '等级归零，保留亲密度与图鉴',
        moltConfirm: '确认蜕壳',
        moltDone: shell => `已蜕壳 · 第 ${shell} 壳`,
        bondLabel: '亲密度',
        dexDone: '图鉴完成',
        toNext: left => `距下一级 ${left.toLocaleString()} tokens`,
        commandHint: '暂停/唤醒，更换物种或互动',
        shortcutToggle: '显示 / 隐藏 TokenMonster',
        fallback: '三维渲染不可用，生命体已收起',
      },
      en: {
        label: 'TokenMonster',
        sleep: 'Pause TokenMonster',
        wake: 'Wake TokenMonster',
        running: 'Running · roaming the message area',
        off: 'Paused · not rendered',
        groupState: 'State',
        groupSpecies: 'Species',
        groupInfo: 'Growth',
        current: 'current',
        interact: 'Interact',
        interactOn: 'On · reacts to cursor, pets and food',
        interactOff: 'Off · roams on its own',
        feedOnce: 'Feed once',
        feedHint: 'Triggers a feeding response, costs no tokens',
        rankLabel: 'Rank',
        rankMaxed: 'Maxed out · molt to grow again',
        molt: 'Molt · start over',
        moltHint: 'Rank resets, bond and dex are kept',
        moltConfirm: 'Confirm molt',
        moltDone: shell => `Molted · shell ${shell}`,
        bondLabel: 'Bond',
        dexDone: 'Dex complete',
        toNext: left => `${left.toLocaleString()} tokens to the next rank`,
        commandHint: 'Pause or wake it, change species, interact',
        shortcutToggle: 'Show / hide TokenMonster',
        fallback: '3D rendering unavailable, the creature stays hidden',
      },
    }

    function pickTexts() {
      const lang = (typeof navigator !== 'undefined' && navigator.language) || ''
      return { ...(lang.toLowerCase().startsWith('zh') ? TEXTS.zh : TEXTS.en), lang: lang.toLowerCase().startsWith('zh') ? 'zh' : 'en' }
    }

    function usageTotal(usage) {
      if (!usage || typeof usage !== 'object') return 0
      const pick = key => (Number.isFinite(usage[key]) ? usage[key] : 0)
      return pick('uncachedInputTokens') + pick('cacheReadTokens') + pick('cacheWriteTokens') + pick('outputTokens')
    }

    /** Session token consumption from the Host's `tokenUsage` projection. */
    function useTokenUsage(props) {
      const hook = props && typeof props.useProjection === 'function' ? props.useProjection : null
      if (!hook) return { tokens: 0, known: false }
      const usage = hook('tokenUsage')
      return { tokens: usageTotal(usage), known: usage !== undefined && usage !== null }
    }

    /** The session's own state selector: is the model producing right now. */
    const selectRunning = session => !!(session && session.running)

    /** The session's model-output state, from the Host's `useSession`. */
    function useSessionRunning(props) {
      const hook = props && typeof props.useSession === 'function' ? props.useSession : null
      if (!hook) return false
      return hook(selectRunning)
    }

    /** How long the final form stays on at least once the stream starts, s. */
    const STREAM_MIN_STAY = 1.5

    /** How long the stream must be off before the final form lets go, s. */
    const STREAM_OFF_DELAY = 0.2

    /**
     * How long after the last streaming frame a feed leaves the halo and the
     * next tier's preview alone, s.
     *
     * The session's usage settles just after a stream ends, and that last
     * bump arrives as a feed like any other: the creature went back to ink
     * for a blink, lit up in the SECOND tier's colours for three seconds, and
     * only then rested — third, first, second, first, after every reply. The
     * bump is the tail of the meal the creature has been eating all along the
     * stream (it wore the final form through it), not a new one.
     */
    const STREAM_SETTLE_QUIET = 2

    /**
     * The model-streaming hold: the final form comes on the frame the session
     * starts streaming, stays on at least STREAM_MIN_STAY, and lets go only
     * after the stream has been off for STREAM_OFF_DELAY — a pause between
     * chunks must not flash the form off and on. Pure, so a gate can hold it
     * against a fake clock. `hold` is `{ since, running, offAt }`.
     */
    function stepStreamHold(hold, running, now) {
      // a stream that starts after the last one let go starts its own minimum
      // stay: the hold's `since` used to survive its own release, so every
      // stream after the first was exempt from the stay
      if (running) return { since: hold && hold.running ? hold.since : now, running: true }
      if (!hold || !hold.running) return hold || { since: now, running: false }
      const offAt = hold.offAt == null ? now : hold.offAt
      if (now - hold.since >= STREAM_MIN_STAY && now - offAt >= STREAM_OFF_DELAY) {
        return { since: hold.since, running: false, offAt }
      }
      return { since: hold.since, running: true, offAt }
    }

    /**
     * One look at the hold, the way the probe takes it: the next hold, the
     * state the store should carry, and — when the hold can still change its
     * mind with the signal steady — how many seconds the probe may wait
     * before it has to look again. `wait` is null when nothing more can
     * change on its own.
     */
    function tickStreamHold(hold, running, now) {
      const next = stepStreamHold(hold, running, now)
      if (running || !next.running) return { hold: next, streaming: !!next.running, wait: null }
      // the signal is off and the hold is still on: it lets go once BOTH the
      // minimum stay and the off-delay have run out
      const settle = Math.max(next.since + STREAM_MIN_STAY, (next.offAt == null ? now : next.offAt) + STREAM_OFF_DELAY)
      return { hold: next, streaming: true, wait: Math.max(0, settle - now) }
    }

    /**
     * The probe's own clockwork for the hold. `clock` reads wall-clock
     * seconds, `timers` is `{ set(fn, ms), clear(id) }`, and
     * `report(streaming)` is where the state goes — the store's, in the
     * plugin. Everything the clockwork touches is handed in, so a gate can
     * run this very wiring against a fake clock and fake timers.
     *
     * The hold used to be looked at only when the session's `running`
     * flipped, and the look that saw the stream end found the off-delay not
     * run out yet — and asked nobody to look again. The final form stayed on,
     * halo and all, until the next stream: the creature never went back to
     * its own rank (2.19.1, "对话停止物种未回到第一档状态").
     */
    function streamHoldDriver(clock, timers, report) {
      let hold = null
      let running = false
      let timer = null
      const drop = () => {
        if (timer == null) return
        timers.clear(timer)
        timer = null
      }
      const step = () => {
        timer = null
        const tick = tickStreamHold(hold, running, clock())
        hold = tick.hold
        report(tick.streaming)
        if (tick.wait != null) timer = timers.set(step, tick.wait * 1000 + 16)
      }
      return {
        /** The session's state, as of this render. */
        signal(value) {
          running = !!value
          // the signal may have flipped since the pending look was armed:
          // that look is no longer the right one
          drop()
          step()
        },
        /** The probe is gone: the state it reported must not outlive it. */
        release() {
          drop()
          hold = null
          running = false
          report(false)
        },
      }
    }

    /**
     * The rank the creature wears: its own rank when idle, and the last form
     * of its species while the model streams (spec §需求4) — whichever of the
     * two is higher, so a creature that has grown past the last tier by
     * tokens alone is not knocked back down by a stream.
     */
    function shownRankOf(rank, streaming) {
      return streaming ? Math.max(rank, FORMS.length - 1) : rank
    }

    /**
     * Invisible session-scoped probe: the overlay is root-scoped and cannot read
     * a session projection, so it reports usage into the shared store instead.
     */
    function TokenProbe(props) {
      const { tokens, known } = useTokenUsage(props)
      const running = useSessionRunning(props)
      // every ref is taken before every effect: the Host is real React, but
      // the preview and test shims key hooks by call order alone
      const driveRef = useRef(null)
      const last = useRef(tokens)
      if (!driveRef.current) {
        driveRef.current = streamHoldDriver(
          () => performance.now() / 1000,
          { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id) },
          streaming => {
            if (streaming !== !!store.snapshot().streaming) store.set({ streaming })
          },
        )
      }
      // the hold runs on wall-clock seconds. The signal is taken when the
      // Host's own session subscription flips; the look that lets the hold go
      // once the stream has ended comes from the driver's own timer, because
      // no render comes to bring it
      useEffect(() => {
        driveRef.current.signal(running)
      }, [running])
      useEffect(() => () => driveRef.current.release(), [])
      useEffect(() => {
        if (!known) return
        const snapshot = store.snapshot()
        const patch = { tokens, known: true }
        if (tokens < last.current) {
          // the session counter restarted — a new conversation, not a meal
          last.current = tokens
        } else if (tokens > last.current) {
          last.current = tokens
          patch.feedAt = performance.now()
        }
        // the counter restarts with every conversation, so a molt baseline
        // recorded in an earlier session no longer applies: drop it, or the
        // new session would have to burn the old session's tokens again
        // before the creature grows at all
        if (snapshot.shellBase > 0 && tokens < snapshot.shellBase) patch.shellBase = 0
        const base = patch.shellBase != null ? patch.shellBase : snapshot.shellBase
        const reached = Math.max(snapshot.best, progressOf(tokens, base))
        if (reached > snapshot.best) patch.best = reached
        store.set(patch)
      }, [tokens, known])
      return null
    }

    /** The roaming creature, clipped to the message area. */
    function MonsterStage() {
      const [snap, setSnap] = useState(() => store.snapshot())
      useEffect(() => store.subscribe(setSnap), [])
      const layerRef = useRef(null)
      const liveRef = useRef({ form: FORMS[0], bearing: SPECIES[0].bearing })

      const rank = rankOf(snap)
      const species = SPECIES.find(item => item.id === snap.species) || SPECIES[0]
      // the model's output state holds the creature in its final form (spec
      // §需求4): it wears the last tier while the session streams, and
      // returns to its own rank when the stream stops — and no feed preview
      // rides on the halo then, because there is no next tier to show
      const streaming = !!snap.streaming
      const form = formFor(shownRankOf(rank, streaming), species)
      liveRef.current.form = form
      // the next tier, shown for the three seconds of the feed's halo
      liveRef.current.nextForm = streaming || rank + 1 >= FORMS.length ? null : formFor(rank + 1, species)
      liveRef.current.bearing = species.bearing
      liveRef.current.rank = rank
      liveRef.current.cruiseMul = species.speed || 1
      liveRef.current.explore = species.explore !== false
      liveRef.current.streaming = streaming

      useRoamingStage(layerRef, liveRef, snap.enabled)
      if (!snap.enabled) return null

      return h(
        'div',
        { ref: layerRef, className: 'tokenmonster-layer', 'aria-hidden': 'true' },
        h(Style),
      )
    }

    /** Component-local styles; unmounting removes them with the tree. */
    function Style() {
      return h('style', {
        dangerouslySetInnerHTML: {
          __html: `
.tokenmonster-layer{position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none;
z-index:4;opacity:0;transition:opacity .25s linear;contain:strict;will-change:transform}
.tokenmonster-sprite{position:absolute;left:0;top:0;display:block;will-change:transform;
transform-origin:50% 50%}
.tokenmonster-gl{z-index:0}
.tokenmonster-ring{z-index:1;overflow:visible;pointer-events:none}
.tokenmonster-food{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;
border:2px solid currentColor;opacity:.9;pointer-events:none;will-change:opacity}
@media (prefers-reduced-motion:reduce){.tokenmonster-layer{transition:none}}
`,
        },
      })
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // invisible probe keeps the overlay fed with this session's usage
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register({ name: 'conversation.composer.dock', id: 'tokenmonster.probe', order: 60 }, TokenProbe),
        )

        // the creature itself, roaming inside the message area
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'tokenmonster.stage' }, MonsterStage),
        )

        // the only control surface: pause/wake plus species, from the slash menu
        if (typeof ctx.inject !== 'function') return
        ctx.inject(['commandUi'], commandCtx => {
          const dispose = commandCtx.commandUi.register({
            name: 'tokenmonster',
            label: () => pickTexts().label,
            description: () => pickTexts().commandHint,
            available: () => true,
            ui: {
              kind: 'popupSelect',
              options: async () => {
                const texts = pickTexts()
                const snapshot = store.snapshot()
                const reached = reachedOf(snapshot)
                const rank = formIndexFor(reached)
                const next = FORMS[rank + 1]
                const rows = [
                  {
                    id: 'toggle',
                    label: snapshot.enabled ? texts.sleep : texts.wake,
                    detail: snapshot.enabled ? texts.running : texts.off,
                    group: { name: 'state', label: texts.groupState },
                    active: !snapshot.enabled,
                  },
                  {
                    id: 'interact',
                    label: texts.interact,
                    detail: snapshot.interact ? texts.interactOn : texts.interactOff,
                    group: { name: 'state', label: texts.groupState },
                    active: !!snapshot.interact,
                  },
                  {
                    id: 'feed',
                    label: texts.feedOnce,
                    detail: texts.feedHint,
                    group: { name: 'state', label: texts.groupState },
                  },
                ]
                SPECIES.forEach(species => {
                  rows.push({
                    id: `species:${species.id}`,
                    label: species.label[texts.lang],
                    detail: species.id === snapshot.species ? texts.current : undefined,
                    group: { name: 'species', label: texts.groupSpecies },
                    active: species.id === snapshot.species,
                  })
                })
                const bondNote = snapshot.bond >= 10 ? ` · ${texts.bondLabel} +${Math.min(20, Math.floor(snapshot.bond / 10) * 2)}%` : ''
                // the dex counts only species that still exist: a pet list written before a
                // species was removed still names it, and that must not count
                const dexed = String(snapshot.pets || '').split(',').filter(Boolean)
                  .filter(id => SPECIES.some(species => species.id === id)).length
                const dexNote = dexed >= SPECIES.length ? ` · ${texts.dexDone}` : ''
                const shellNote = snapshot.shell > 0 ? ` · ${texts.moltDone(snapshot.shell)}` : ''
                rows.push({
                  id: 'rank',
                  label: `${texts.rankLabel} ${rank + 1}/${FORMS.length}`,
                  detail: next
                    ? `${texts.toNext(next.at - reached)}${bondNote}${dexNote}${shellNote}`
                    : `${texts.rankMaxed}${bondNote}${dexNote}${shellNote}`,
                  group: { name: 'info', label: texts.groupInfo },
                })
                if (rank >= FORMS.length - 1) {
                  rows.push({
                    id: snapshot.pendingMolt ? 'molt:confirm' : 'molt',
                    label: snapshot.pendingMolt ? texts.moltConfirm : texts.molt,
                    detail: texts.moltHint,
                    group: { name: 'info', label: texts.groupInfo },
                  })
                }
                return rows
              },
              onSelect: option => {
                if (!option || !option.id) return
                if (option.id === 'toggle') {
                  setEnabled(!store.snapshot().enabled)
                  return
                }
                if (option.id === 'interact') {
                  store.set({ interact: !store.snapshot().interact })
                  return
                }
                if (option.id === 'feed') {
                  store.set({ feedAt: performance.now() })
                  return
                }
                if (option.id === 'molt') {
                  store.set({ pendingMolt: true })
                  return
                }
                if (option.id === 'molt:confirm') {
                  const snapshot = store.snapshot()
                  // the shell breaks here: the tokens eaten so far do not count
                  // towards the new body, so the ladder really starts at zero
                  store.set({
                    best: 0,
                    pendingMolt: false,
                    shell: (snapshot.shell || 0) + 1,
                    shellBase: snapshot.tokens || 0,
                  })
                  return
                }
                if (option.id.startsWith('species:')) {
                  const id = normalizeSpecies(option.id.slice('species:'.length))
                  const pets = String(store.snapshot().pets || '').split(',').filter(Boolean)
                  if (!pets.includes(id)) pets.push(id)
                  store.set({ species: id, pets: pets.join(',') })
                }
              },
            },
          })
          commandCtx.effect(() => dispose)
        })

        // the display toggle also answers to a key: the host's shortcut
        // registry files it in the Mod+/ cheatsheet and lets the user rebind it
        ctx.inject(['shortcuts'], scope => {
          scope.effect(() =>
            scope.shortcuts.register({
              id: 'tokenmonster.toggle',
              label: () => pickTexts().shortcutToggle,
              aliases: ['tokenmonster', 'toggle tokenmonster', 'show tokenmonster'],
              defaults: {
                'desktop:macos': { code: 'KeyM', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'KeyM', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'KeyM', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'KeyM', modifiers: ['primary', 'alt', 'shift'] },
                'web:windows': { code: 'KeyM', modifiers: ['primary', 'alt', 'shift'] },
              },
              regions: ['page', 'editable'],
              modals: [],
              resolve: () => ({
                status: 'handled',
                run: () => setEnabled(!store.snapshot().enabled),
              }),
            }),
          )
        })
      },
      __internals: {
        FORMS,
        SPECIES,
        BODY_MAX,
        BODY_FLOOR,
        GLOW_MS,
        GLOW_RISE,
        GLOW_FALL,
        glowAmount,
        feedPulseOf,
        glowRampFor,
        HEAD_ANCHORED_BODIES,
        HULL_PAD,
        BODY_FIT_MARGIN,
        ANCHOR_FRAMES,
        ANCHOR_WINDOW,
        ANCHOR_SAMPLING,
        ANCHOR_PULSES,
        headAnchorOf,
        headExtentOf,
        SHADE_BODIES,
        CRUISE_SPEED,
        PULL_RATE,
        FOLLOW_ENTER_DIST,
        FOLLOW_EXIT_DIST,
        FOLLOW_KEEP_DIST,
        FOLLOW_HOLD,
        FOLLOW_SPEED,
        PET_RADIUS,
        PET_GAP,
        CHAIN_HEAD_MAX_SPEED,
        CHAIN_ROAM_SPEED,
        CHAIN_HEAD_MAX_STEP,
        CHAIN_SETTLE_DELAY,
        CHAIN_RELAX_RATE,
        CURTAIN_WANDER_DIST,
        CURTAIN_TAU,
        RANK0_INK,
        SPEED_ACCEL,
        TURN_ACCEL,
        YAW_GRIP_TAU,
        YAW_RELEASE_TAU,
        SCROLL_TAU,
        GL_FOV,
        GL_CAM_Z,
        GL_WORLD,
        GL_DEPTH_LIMIT,
        GL_ROLL,
        GL_ROLL_RATE,
        GL_DOT_PX,
        GL_MAX_POINTS,
        GL_LIGHT_INK,
        GL_BLENDING_NORMAL,
        GL_BLENDING_ADDITIVE,
        GL_TONE_NONE,
        GL_TONE_ACES,
        glBodyFrame,
        glThickness,
        glDepthPass,
        glScreenPoint,
        glAnchorScreen,
        glSortByDepth,
        glRollPoint,
        glScratchBuffers,
        createRankRing,
        paintRankRing,
        createWebGLStage,
        disposeWebGLStage,
        drawWebGL,
        glPrepareLayer,
        glSprite,
        glPaletteFor,
        project,
        projectBody,
        rawShape,
        CURTAIN,
        CURTAIN_BLOCKS,
        CURTAIN_TAU,
        CANVAS_SIZE,
        canvasSizeOf,
        boxOf,
        resizeWebGLStage,
        glDepthLimitOf,
        bodyRadiusOf,
        ENVELOPE_FILL_BODY,
        EDGE_TIGHT,
        ROT_FIT,
        BREATHE_UPPER_BOUND,
        breathOf,
        createChain,
        stepChain,
        poseCurtain,
        chainReach,
        footprintExtentOf,
        extentOf,
        visibleGap,
        paintedGap,
        reachAlong,
        stepCurtainHead,
        roamWaypoint,
        CURTAIN_ROAM_REACH,
        CURTAIN_ROAM_TURN_RATE,
        swimVector,
        curtainTarget,
        safeChainTarget,
        limitChainTarget,
        framingOf,
        pointsOf,
        shade,
        bufferLength,
        paletteColor,
        formIndexFor,
        growthFor,
        progressOf,
        reachedOf,
        cellOf,
        rankOf,
        shownRankOf,
        stepStreamHold,
        tickStreamHold,
        streamHoldDriver,
        STREAM_MIN_STAY,
        STREAM_OFF_DELAY,
        STREAM_SETTLE_QUIET,
        tidePhaseOf,
        tideLutIndex,
        TIDE_CYCLE,
        TIDE_FLUSH,
        TIDE_BASE,
        shouldFeedClick,
        feedClick,
        FOOD_TTL,
        FOOD_EAT_DIST,
        FOOD_PAUSE,
        FOOD_CLICK_MAX_MOVE,
        FEED_MIN_SPEED,
        FEED_SETTLE_SPEED,
        FEED_SETTLE_TIME,
        FOLLOW_SPRINT_CAP,
        FOLLOW_SPRINT_RATIO,
        FOLLOW_ACCEL,
        FOLLOW_HEADING_TAU,
        FOLLOW_APPROACH_DIST,
        chasingOf,
        CHAIN_CHASE_TAU,
        CHAIN_CHASE_ACCEL,
        curtainAccelOf,
        usageTotal,
        measureArea,
        boundsOf,
        inkFor,
        createMotion,
        resetMotion,
        stepMotion,
        stepFrame,
        pickMood,
        isEnabled: () => store.snapshot().enabled,
        setEnabled,
        setSpecies: value => store.set({ species: normalizeSpecies(value) }),
        setFeed: () => store.set({ feedAt: performance.now() }),
        setTokens: tokens => store.set({ tokens, known: true }),
        store,
      },
    }
  },
})
