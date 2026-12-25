/** Saves of the layout to the SK server, so a read of the saved layout
 *  can tell whether it may be older than the copy the server holds. The
 *  server may hold a new copy before its save answers, and a read sent
 *  while a save runs may be answered from before or after it, so a read
 *  sent while a save runs is stale, and so is one with any save started
 *  or ended after it was sent. */
export interface ServerWrites {
  /** Call as the save is sent; the result once it answered or failed. */
  start(): () => void
  /** Call as the read is sent; the result says whether it is stale. */
  since(): () => boolean
}

export function createServerWrites(): ServerWrites {
  let events = 0
  let running = 0
  return {
    start() {
      events++
      running++
      let ended = false
      return () => {
        if (ended) return
        ended = true
        running--
        events++
      }
    },
    since() {
      const at = events
      const during = running > 0
      return () => during || events !== at
    }
  }
}
