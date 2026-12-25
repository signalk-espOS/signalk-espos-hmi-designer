/** One Load, Generate or file import racing for the canvas. */
export interface Claim {
  /** No claim has come in after this one, so its messages are the
   *  ones to show. */
  newest: () => boolean
  /** Its answer is ready; `f` runs when this claim decides, with the
   *  messages of newer claims that stepped aside leading its own. */
  land: (f: (note: string) => void) => void
  /** It ended with nothing to show, saying `msg`; it steps aside for the
   *  claims before it. When every claim ends so, `report` gets all
   *  their messages. */
  none: (msg: string) => void
}

interface Entry {
  land?: (note: string) => void
  none?: string
}

/**
 * The claims since the last one that landed, oldest first. The newest
 * that may still show something decides: once it has its answer it
 * lands and the older ones are dropped, and while it waits they wait
 * too. One that ends with nothing (a file it cannot use, nothing to
 * generate, no saved layout) steps aside. Each checks for edits made
 * since it started when it lands; this only orders them.
 */
export function createReplacements(report: (msg: string) => void): {
  claim: () => Claim
} {
  let list: Entry[] = []
  const resolve = (): void => {
    const notes: string[] = []
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i]
      if (e === undefined) continue
      if (e.none !== undefined) {
        if (e.none !== '') notes.unshift(e.none)
        continue
      }
      if (!e.land) return
      list = []
      e.land(notes.length > 0 ? `${notes.join('; ')}; ` : '')
      return
    }
    list = []
    if (notes.length > 0) report(notes.join('; '))
  }
  const claim = (): Claim => {
    const me: Entry = {}
    list.push(me)
    const open = (): boolean => list.includes(me)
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
