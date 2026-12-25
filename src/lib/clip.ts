// The part of a recording kept when exporting it. Plain numbers, no browser
// APIs, so scripts/clip.test.mjs can run it under node.

/** The shortest part that can be kept, in seconds. */
export const MIN_CLIP = 0.5

/** Move one end of the part, keeping it at least MIN_CLIP long and inside the
 *  recording. Null when the whole recording is selected. */
export function moveClip(
  clip: { from: number; to: number } | null,
  duration: number,
  end: 'from' | 'to',
  value: number,
): { from: number; to: number } | null {
  const cur = clip ?? { from: 0, to: duration }
  const min = Math.min(MIN_CLIP, duration)
  const from = end === 'from' ? Math.max(0, Math.min(value, cur.to - min)) : cur.from
  const to = end === 'to' ? Math.min(duration, Math.max(value, cur.from + min)) : cur.to
  return from <= 0 && to >= duration ? null : { from, to }
}

/** The part as sample indices into decoded audio `length` samples long. An end
 *  at the recording's own end keeps every sample: the measured duration and
 *  the decoded one differ by a few milliseconds. */
export function clipSamples(clip: { from: number; to: number }, sampleRate: number, length: number): [number, number] {
  const start = Math.max(0, Math.min(length, Math.round(clip.from * sampleRate)))
  const end = Math.max(start, Math.min(length, Math.round(clip.to * sampleRate)))
  return [start, end]
}
