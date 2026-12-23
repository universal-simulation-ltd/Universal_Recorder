// Countdown prefs — "Mute the countdown beep" and the v2 → v3 migration.
//
//   npm run test:countdown-prefs
//
// Runs under Node's type-stripping, so `countdownPrefs.ts` is imported directly
// (it imports nothing for exactly that reason).
//
// What is pinned: the option was "Beep countdown before recording" (ticked by
// default, stored as v2 `{enabled}`); it is now "Mute the countdown beep"
// (unticked by default, stored as v3 `{muted}`), and the seconds picker gained
// "No countdown" (`seconds: 0`). A fresh user must get the beeping 3s count;
// anyone who turned the old option OFF used to start instantly, so they migrate
// to Off (not a muted 3s count); Reset clears both keys. The second half covers the
// countdown itself: ending the share while it runs cancels the start.
import assert from 'node:assert/strict'
import {
  COUNTDOWN_CHOICES,
  COUNTDOWN_PREFS_KEY,
  DEFAULT_COUNTDOWN_PREFS,
  LEGACY_COUNTDOWN_PREFS_KEY,
  clearCountdownPrefs,
  loadCountdownPrefs,
  saveCountdownPrefs,
} from '../src/lib/countdownPrefs.ts'

function memStore(init = {}) {
  const m = new Map(Object.entries(init))
  return {
    m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: k => { m.delete(k) },
  }
}

let n = 0
function test(name, fn) { fn(); n++; console.log(`ok - ${name}`) }

test('defaults: unticked (beep plays), 3 seconds', () => {
  assert.deepEqual(DEFAULT_COUNTDOWN_PREFS, { muted: false, seconds: 3 })
})

test('fresh user: nothing stored → unmuted, and nothing is written', () => {
  const s = memStore()
  assert.deepEqual(loadCountdownPrefs(s), { muted: false, seconds: 3 })
  assert.equal(s.m.size, 0)
})

test('picker choices: Off (0) / 3 / 5 / 10', () => {
  assert.deepEqual(COUNTDOWN_CHOICES, [0, 3, 5, 10])
})

test('v2 enabled:false (used to start instantly) → Off, unmuted, migrated', () => {
  const s = memStore({ [LEGACY_COUNTDOWN_PREFS_KEY]: JSON.stringify({ enabled: false, seconds: 5 }) })
  assert.deepEqual(loadCountdownPrefs(s), { muted: false, seconds: 0 })
  assert.equal(s.getItem(LEGACY_COUNTDOWN_PREFS_KEY), null)
  assert.deepEqual(JSON.parse(s.getItem(COUNTDOWN_PREFS_KEY)), { muted: false, seconds: 0 })
  // and it sticks on the next read
  assert.deepEqual(loadCountdownPrefs(s), { muted: false, seconds: 0 })
})

test('v3 Off (seconds 0) is a valid stored choice and round-trips', () => {
  const s = memStore()
  saveCountdownPrefs({ muted: false, seconds: 0 }, s)
  assert.deepEqual(loadCountdownPrefs(s), { muted: false, seconds: 0 })
})

test('v3 {muted:true} (already migrated from v2 on 2026-10-09) is kept as-is', () => {
  // Indistinguishable from a real "mute the beep" choice, so it is not rewritten.
  const s = memStore({ [COUNTDOWN_PREFS_KEY]: JSON.stringify({ muted: true, seconds: 5 }) })
  assert.deepEqual(loadCountdownPrefs(s), { muted: true, seconds: 5 })
})

test('v2 enabled:true → unmuted, seconds kept', () => {
  const s = memStore({ [LEGACY_COUNTDOWN_PREFS_KEY]: JSON.stringify({ enabled: true, seconds: 10 }) })
  assert.deepEqual(loadCountdownPrefs(s), { muted: false, seconds: 10 })
})

test('v3 wins over a leftover v2', () => {
  const s = memStore({
    [COUNTDOWN_PREFS_KEY]: JSON.stringify({ muted: false, seconds: 3 }),
    [LEGACY_COUNTDOWN_PREFS_KEY]: JSON.stringify({ enabled: false, seconds: 5 }),
  })
  assert.deepEqual(loadCountdownPrefs(s), { muted: false, seconds: 3 })
})

test('garbage values fall back to defaults', () => {
  assert.deepEqual(loadCountdownPrefs(memStore({ [COUNTDOWN_PREFS_KEY]: '{"muted":"yes","seconds":-1}' })), DEFAULT_COUNTDOWN_PREFS)
  assert.deepEqual(loadCountdownPrefs(memStore({ [LEGACY_COUNTDOWN_PREFS_KEY]: 'not json' })), DEFAULT_COUNTDOWN_PREFS)
})

test('save round-trips', () => {
  const s = memStore()
  saveCountdownPrefs({ muted: true, seconds: 10 }, s)
  assert.deepEqual(loadCountdownPrefs(s), { muted: true, seconds: 10 })
})

test('reset clears both keys → defaults', () => {
  const s = memStore({
    [COUNTDOWN_PREFS_KEY]: JSON.stringify({ muted: true, seconds: 5 }),
    [LEGACY_COUNTDOWN_PREFS_KEY]: JSON.stringify({ enabled: false, seconds: 5 }),
  })
  clearCountdownPrefs(s)
  assert.equal(s.m.size, 0)
  assert.deepEqual(loadCountdownPrefs(s), DEFAULT_COUNTDOWN_PREFS)
})

// ── The countdown itself ────────────────────────────────────────────────────
// Ending the share ("Stop sharing") during the count must cancel the start: the
// recorder never runs, nothing is reported as finished, every source is let go.
// recorder.ts has type-only imports, so it loads here over stubbed browser APIs.

class Track extends EventTarget {
  constructor(kind) { super(); this.kind = kind; this.readyState = 'live' }
  getSettings() { return {} }
  stop() { this.readyState = 'ended' } // like the real one: no event for our own stop()
  end() { this.readyState = 'ended'; this.dispatchEvent(new Event('ended')) }
}
class Stream {
  constructor(tracks = []) { this.tracks = tracks }
  getTracks() { return this.tracks }
  getVideoTracks() { return this.tracks.filter(t => t.kind === 'video') }
  getAudioTracks() { return this.tracks.filter(t => t.kind === 'audio') }
}
const node = () => ({
  connect() {}, start() {}, stop() {}, frequency: {}, fftSize: 0,
  gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
  getByteTimeDomainData() {}, stream: new Stream([new Track('audio')]),
})
let contexts = []
let onResume = () => {} // runs once the sources are in, just before the count
class Ctx {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; contexts.push(this) }
  createMediaStreamDestination() { return node() }
  createAnalyser() { return node() }
  createMediaStreamSource() { return node() }
  createOscillator() { return node() }
  createGain() { return node() }
  async resume() { onResume() }
  async close() { this.state = 'closed' }
}
let recorderStarts = 0
class Recorder {
  static isTypeSupported() { return true }
  state = 'inactive'
  start() { recorderStarts++; this.state = 'recording' }
  stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['x']) }); this.onstop() }
}
const FAST = 50 // countdown timers run this many times faster
let shared
const stubs = {
  window: {
    AudioContext: Ctx,
    setInterval: (f, ms) => setInterval(f, ms / FAST),
    clearInterval,
    setTimeout: (f, ms) => setTimeout(f, ms / FAST),
    clearTimeout,
  },
  navigator: {
    mediaDevices: {
      getUserMedia: async () => { const t = new Track('audio'); shared.push(t); return new Stream([t]) },
      getDisplayMedia: async ({ audio }) => {
        const tracks = [new Track('video'), ...(audio ? [new Track('audio')] : [])]
        shared.push(...tracks)
        return new Stream(tracks)
      },
    },
  },
  MediaStream: Stream,
  MediaRecorder: Recorder,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
}
for (const [k, value] of Object.entries(stubs)) {
  Object.defineProperty(globalThis, k, { value, configurable: true, writable: true })
}
const { AudioRecorder } = await import('../src/lib/recorder.ts')
const wait = ms => new Promise(r => setTimeout(r, ms))

/** Start a take; `onTick` gets the seconds left and the tracks captured so far. */
async function take(sources, onTick = () => {}) {
  shared = []
  contexts = []
  recorderStarts = 0
  const seen = { ticks: [], ended: 0 }
  const rec = new AudioRecorder()
  seen.started = await rec.start({
    sources,
    countdownSeconds: 3,
    onCountdownTick: left => { seen.ticks.push(left); onTick(left, shared) },
    onEnded: () => { seen.ended++ },
  })
  return { rec, seen }
}

async function testAsync(name, fn) { await fn(); n++; console.log(`ok - ${name}`) }

for (const [sources, kind] of [[['mic', 'screen'], 'video'], [['system'], 'audio'], [['mic', 'system'], 'audio']]) {
  for (const at of [2, 0]) { // mid-count, and in the short beat after the last beep
    await testAsync(`share ended at ${at} (${sources.join(' + ')}) → cancelled, all released`, async () => {
      const { seen } = await take(sources, (left, tracks) => {
        if (left === at) setTimeout(() => tracks.findLast(t => t.kind === kind).end(), 1)
      })
      assert.equal(seen.started, false)
      const ticks = seen.ticks.length
      await wait(4000 / FAST)
      assert.equal(seen.ticks.length, ticks, 'the count carried on')
      assert.equal(seen.ticks.at(-1), at)
      assert.equal(recorderStarts, 0)
      assert.equal(seen.ended, 0)
      assert.ok(shared.every(t => t.readyState === 'ended'), 'a source is still live')
      assert.ok(contexts.every(c => c.state === 'closed'), 'audio is still open')
    })
  }
}

await testAsync('share ended before the count begins → cancelled without counting', async () => {
  onResume = () => shared.find(t => t.kind === 'video').end()
  const { seen } = await take(['mic', 'screen'])
  onResume = () => {}
  assert.deepEqual([seen.started, seen.ticks, seen.ended, recorderStarts], [false, [], 0, 0])
  assert.ok(shared.every(t => t.readyState === 'ended'))
})

await testAsync('share left alone → counts 3, 2, 1, 0 and records', async () => {
  const { rec, seen } = await take(['mic', 'screen'])
  assert.equal(seen.started, true)
  assert.deepEqual(seen.ticks, [3, 2, 1, 0])
  assert.equal(recorderStarts, 1)
  assert.equal((await rec.stop()).blob.size, 1)
})

await testAsync('share ended while recording → onEnded once, and the take is kept', async () => {
  const { rec, seen } = await take(['mic', 'screen'])
  shared.find(t => t.kind === 'video').end()
  assert.equal(seen.ended, 1)
  assert.equal((await rec.stop()).blob.size, 1)
  assert.ok(shared.every(t => t.readyState === 'ended'))
})

console.log(`\n${n} passed`)
