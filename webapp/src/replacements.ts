/** One Load, Generate or file import racing for the canvas. */
export interface Claim {
  /** No claim has come in after this one, so its messages are the
   *  ones to show. */
  newest: () => boolean
  /** Its answer is ready; `f` runs when this claim decides, with the
   *  messages of newer claims that stepped aside leading its own. `f`
   *  returns nothing once it took the canvas, or why it would not (an
   *  edit or a new display since it started): then it steps aside as
   *  `none` would, and the claims before it still get their turn. */
  land: (f: (note: string) => string | undefined) => void
  /** It ended with nothing to show, saying `msg`; it steps aside for the
   *  claims before it. When every claim ends so, `report` gets all
   *  their messages. */
  none: (msg: string) => void
}

interface Entry {
  land?: (note: string) => string | undefined
  none?: string
}

/**
 * The claims since the last one that landed, oldest first. The newest
 * that may still show something decides: once it has its answer it
 * lands and the older ones are dropped, and while it waits they wait
 * too. One that ends with nothing (a file it cannot use, nothing to
 * generate, no saved layout) steps aside, and so does one that declines
 * its answer when it decides. Each checks for edits made since it
 * started when it decides; this only orders them.
 */
export function createReplacements(report: (msg: string) => void): {
  claim: () => Claim
} {
  let list: Entry[] = []
  const resolve = (): void => {
    const notes: string[] = []
    // a claim that declined just now has no message of its own on screen
    let declinedNow = false
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i]
      if (e === undefined) continue
      if (e.none !== undefined) {
        if (e.none !== '') notes.unshift(e.none)
        continue
      }
      if (!e.land) {
        if (declinedNow) report(notes.join('; '))
        return
      }
      let declined: string | undefined
      try {
        declined = e.land(notes.length > 0 ? `${notes.join('; ')}; ` : '')
      } catch (err) {
        // an answer that breaks while it is taken over still hands the
        // canvas on
        declined = `not shown: ${err instanceof Error ? err.message : String(err)}`
      }
      if (declined === undefined) {
        list = []
        return
      }
      e.land = undefined
      e.none = declined
      if (declined !== '') {
        notes.unshift(declined)
        declinedNow = true
      }
    }
    list = []
    if (notes.length > 0) report(notes.join('; '))
  }
  const claim = (): Claim => {
    const me: Entry = {}
    list.push(me)
    // a claim decides once: a second answer, or one after it was dropped, is ignored
    const open = (): boolean =>
      list.includes(me) && me.none === undefined && me.land === undefined
    return {
      newest: () => list[list.length - 1] === me,
      land: (f) => {
        if (!open()) return
        me.land = f
        resolve()
      },
      none: (msg) => {
        if (!open()) return
        me.none = msg
        resolve()
      }
    }
  }
  return { claim }
}
