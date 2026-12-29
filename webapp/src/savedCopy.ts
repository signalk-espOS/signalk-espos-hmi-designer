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
  /** Call as a save is sent; `stored` once it stored (`ordered` false
   *  when the plugin kept no save order), `ended` when it failed or got
   *  no answer. */
  save(copy: string): { stored(ordered?: boolean): void; ended(): void }
}

// what a read that found no saved layout records: no layout is JSON null
const NONE = 'null'

/**
 * Each save and read of the saved layout on its way collects the copies
 * the other reads found meanwhile ('' for one the plugin was still
 * storing, 'null' for none saved). The plugin takes no snapshot in the
 * order the reads were sent, so a copy other than its own may be another
 * page's save stored after it: only one that ran with no such find marks
 * the copy known, and what a read found holds whatever its turn and
 * whether it is shown.
 */

export function createSavedCopy(): SavedCopy {
  let state: SavedCopyState = 'reading'
  // the copy last shown or stored here
  let known: string | null = null
  const watching = new Set<Set<string>>()
  // every answer a read got and every save stored: a read waiting for
  // the canvas lands as known only if none came in meanwhile, as any of
  // them may be newer
  let answers = 0
  // saves are numbered as sent: one stored after a later one was stored
  // does not make its copy the known one
  let savesSent = 0
  let lastStored = -1
  const saving = new Set<{ copy: string; overlapped: boolean }>()
  const settle = (
    copy: string | null,
    pending: boolean,
    found: ReadonlySet<string>
  ): void => {
    known = copy
    const own = copy ?? NONE
    const other = [...found].some((c) => c !== own && c !== '')
    state = other ? 'unseen' : pending || found.has('') ? 'pending' : 'known'
  }
  return {
    state: () => state,
    move(from, to) {
      if (state === from) state = to
    },
    read() {
      const found = new Set<string>()
      watching.add(found)
      return {
        answered(saved, pending) {
          watching.delete(found)
          const copy =
            saved === null || saved === undefined ? null : JSON.stringify(saved)
          const mark = pending ? '' : (copy ?? NONE)
          // settling asks only whether a copy differs from its own, which
          // two distinct copies always answer, so a read that never
          // settles keeps no more than that
          for (const w of watching)
            if (mark === '' || w.size - (w.has('') ? 1 : 0) < 2) w.add(mark)
          if (copy !== known) state = 'unseen'
          else if (pending && state === 'known') state = 'pending'
          const answersAt = ++answers
          return {
            found: copy,
            matches: copy === known,
            settle: () => settle(copy, pending, found),
            landed: () => {
              if (answers === answersAt) settle(copy, pending, found)
              else {
                // another answer came in while this one waited: either
                // may be the newer, so Save asks
                known = copy
                state = 'unseen'
              }
            }
          }
        },
        failed() {
          watching.delete(found)
        }
      }
    },
    save(copy) {
      const found = new Set<string>()
      const n = savesSent++
      watching.add(found)
      // another save of a different copy on its way at the same time: a
      // plugin that keeps no order may store the two in either order,
      // whatever the answers say
      const me = { copy, overlapped: false }
      for (const other of saving)
        if (other.copy !== copy) other.overlapped = me.overlapped = true
      saving.add(me)
      return {
        stored(ordered = true) {
          watching.delete(found)
          saving.delete(me)
          // a read waiting for the canvas lands after it as unsure
          answers++
          if (n < lastStored) {
            // stored after a later save of this page. A plugin that keeps
            // the order would have refused it after the later one, so it
            // came first; where the plugin keeps none, either may be the
            // one on the server, which matters only when the two differ
            if (!ordered && copy !== known) state = 'unseen'
            return
          }
          lastStored = n
          settle(copy, false, found)
          if (!ordered && me.overlapped && state === 'known') state = 'unseen'
        },
        ended() {
          watching.delete(found)
          saving.delete(me)
        }
      }
    }
  }
}
