/**
 * Pass a recording to Universal Video in the same browser (the two share an
 * origin). It is left in IndexedDB, which Video reads once and empties: nothing
 * goes over the network.
 *
 * The database, store and row shape here have to match Universal Video's
 * src/lib/handoff.ts.
 */
const DB_NAME = 'universal-handoff'
const STORE = 'files'

/** Only the hosted pair share an origin; a self-hosted copy has no /video/ beside it. */
export const canSendToVideo = () => window.location.hostname === 'opensource.unisim.co.uk'

export function leaveForVideo(name: string, blob: Blob): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'to' })
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ to: 'video', name, type: blob.type || 'video/mp4', blob, at: Date.now() })
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}
