/** Saves of the layout to the SK server, so a read of the saved layout
 *  can tell whether it may be older than the copy the server holds. The
 *  server may hold a new copy before its save answers, and a read sent
 *  while a save runs may be answered from before or after it, so a read
 *  sent while a save runs is stale, and so is one with any save started
 *  or ended after it was sent. A save that got no answer (a deadline, a
 *  lost connection) may still land on the server, as it does not stop a
 *  write when the browser goes, so it keeps every read stale until a
 *  save sent after it is stored. */
export type SaveOutcome = 'saved' | 'unordered' | 'refused' | 'unknown'

export interface ServerWrites {
  /** Call as the save is sent; the result with its outcome once it
   *  answered or failed. */
  start(): (outcome: SaveOutcome) => void
  /** Call as the read is sent; the result says whether it is stale. */
  since(): () => boolean
  /** As since(), for a read sent knowing a save that got no answer may
   *  still land: stale only if a save runs or starts or ends meanwhile. */
  sinceSent(): () => boolean
  /** Whether a save that got no answer still keeps reads stale. */
  unanswered(): boolean
  /** Whether a save is waiting for its answer now. */
  running(): boolean
  /** Call as a fence is sent (the plugin refusing every save sent so
   *  far); the result with whether it went through. A fence writes no
   *  layout, so it makes no read stale; one that went through settles the
   *  saves that got no answer before it was sent. */
  fence(): (ok: boolean) => void
}

export function createServerWrites(): ServerWrites {
  let events = 0
  let running = 0
  // the event count when the last save that got no answer gave up, or -1
  let unansweredAt = -1
  return {
    start() {
      const startedAt = ++events
      running++
      let ended = false
      return (outcome) => {
        if (ended) return
        ended = true
        running--
        events++
        if (outcome === 'unknown') unansweredAt = events
        // the server stores saves in the order they reach it, so only a
        // save sent after the unanswered one gave up is surely newer; one
        // stored by a plugin that did not hold the order ('unordered')
        // settles nothing
        else if (outcome === 'saved' && startedAt > unansweredAt)
          unansweredAt = -1
      }
    },
    since() {
      const at = events
      const during = running > 0 || unansweredAt >= 0
      return () => during || events !== at
    },
    sinceSent() {
      const at = events
      const during = running > 0
      return () => during || events !== at
    },
    unanswered() {
      return unansweredAt >= 0
    },
    running() {
      return running > 0
    },
    fence() {
      const sentAt = events
      return (ok) => {
        if (ok && unansweredAt >= 0 && unansweredAt <= sentAt) unansweredAt = -1
      }
    }
  }
}
