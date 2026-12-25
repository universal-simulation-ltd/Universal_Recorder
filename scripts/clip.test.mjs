// The part of a recording kept on export (src/lib/clip.ts).
import assert from 'node:assert/strict'
import { MIN_CLIP, clipSamples, moveClip } from '../src/lib/clip.ts'

assert.deepEqual(moveClip(null, 10, 'from', 2), { from: 2, to: 10 })
assert.deepEqual(moveClip({ from: 2, to: 10 }, 10, 'to', 6), { from: 2, to: 6 })
// The whole recording is "no trim".
assert.equal(moveClip({ from: 2, to: 10 }, 10, 'from', 0), null)
// The ends can't cross or close up.
assert.deepEqual(moveClip({ from: 2, to: 6 }, 10, 'from', 9), { from: 6 - MIN_CLIP, to: 6 })
assert.deepEqual(moveClip({ from: 2, to: 6 }, 10, 'to', 0), { from: 2, to: 2 + MIN_CLIP })
assert.deepEqual(clipSamples({ from: 1, to: 2 }, 48000, 480000), [48000, 96000])
// Past the decoded end is clamped to it.
assert.deepEqual(clipSamples({ from: 9, to: 10.02 }, 100, 1000), [900, 1000])
console.log('clip: ok')
