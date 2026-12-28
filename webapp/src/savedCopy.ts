/** The SK server's saved layout as this canvas knows it: still being
 *  read at start, unreadable, there but never shown, read while the
 *  plugin was still storing a save (which may yet replace it), or none or
 *  shown (or written from here). 'unsettled' is never stored: it is
 *  'known' while a save with no answer may still replace it (saveOver in
 *  App.tsx). */
export type SavedCopyState =
  'reading' | 'unread' | 'unseen' | 'pending' | 'unsettled' | 'known'

/** A read's answer, as the reads and saves around it saw it. */
export interface ReadAnswer {
  /** The copy it found, as JSON, or null for none saved. */
  found: string | null
  /** Whether it found the copy last shown or stored here. */
  matches: boolean
  /** Records what it found without showing it. */
  settle(): void
  /** Records it as shown: what another read found while it waited for
   *  the canvas still counts. */
  landed(): void
}

export interface SavedCopy {
  state(): SavedCopyState
  /** Moves from `from` to `to`, and only from there. */
  move(from: SavedCopyState, to: SavedCopyState): void
  /** Call as a read is sent; `answered` once it answers, `failed` if it
   *  does not. */
  read(): {
    answered(saved: unknown, pending: boolean): ReadAnswer
    failed(): void
  }
  /** Call as a save is sent; `stored` once it stored, `ended` when it
   *  failed or got no answer. */
  save(copy: string): { stored(): void; ended(): void }
}

/**
 * Each save and read of the saved layout on its way collects the copies
 * the other reads found meanwhile ('' for one the plugin was still
 * storing). The plugin takes no snapshot in the order the reads were
 * sent, so a copy other than its own may be another page's save stored
 * after it: only one that ran with no such find marks the copy known, and
 * what a read found holds whatever its turn and whether it is shown.
 */
export function createSavedCopy(): SavedCopy {
  let state: SavedCopyState = 'reading'
  // the copy last shown or stored here
  let known: string | null = null
  const watching = new Set<string[]>()
  // reads that found another copy than the known one, or one still being
  // stored: a read waiting for the canvas lands without clearing them
  let doubts = 0
  const settle = (
    copy: string | null,
    pending: boolean,
    clean: boolean
  ): void => {
    known = copy
    state = pending ? 'pending' : clean ? 'known' : 'unseen'
  }
  const cleanFor = (found: string[], copy: string | null): boolean =>
    found.every((c) => c === copy)
  return {
    state: () => state,
    move(from, to) {
      if (state === from) state = to
    },
    read() {
      const found: string[] = []
      watching.add(found)
      return {
        answered(saved, pending) {
          watching.delete(found)
          const copy =
            saved === null || saved === undefined ? null : JSON.stringify(saved)
          const mark = pending ? '' : copy
          if (mark !== null) for (const w of watching) w.push(mark)
          if (copy !== null && copy !== known) {
            state = 'unseen'
            doubts++
          } else if (pending) {
            if (state === 'known') state = 'pending'
            doubts++
          }
          const clean = cleanFor(found, copy)
          const doubtsAt = doubts
          return {
            found: copy,
            matches: copy === known,
            settle: () => settle(copy, pending, clean),
            landed: () => settle(copy, pending, clean && doubts === doubtsAt)
          }
        },
        failed() {
          watching.delete(found)
        }
      }
    },
    save(copy) {
      const found: string[] = []
      watching.add(found)
      return {
        stored() {
          watching.delete(found)
          settle(copy, false, cleanFor(found, copy))
        },
        ended() {
          watching.delete(found)
        }
      }
    }
  }
}
