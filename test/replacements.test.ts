import { describe, expect, it } from 'vitest'
import { createReplacements } from '../webapp/src/replacements'

describe('createReplacements', () => {
  it('lands a lone claim at once', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    r.claim().land((n) => {
      got.push(`a:${n}`)
      return undefined
    })
    expect(got).toEqual(['a:'])
  })

  it('lets a newer claim win over an older one', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    expect(load.newest()).toBe(false)
    imp.land(() => {
      got.push('import')
      return undefined
    })
    load.land(() => {
      got.push('load')
      return undefined
    })
    expect(got).toEqual(['import'])
  })

  it('gives a pending Load the canvas back after a bad file', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    imp.none('import failed: bad')
    expect(got).toEqual([])
    load.land((n) => {
      got.push(`${n}loaded`)
      return undefined
    })
    expect(got).toEqual(['import failed: bad; loaded'])
  })

  it('lands an answered Load when the newer file fails', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    load.land((n) => {
      got.push(`${n}loaded`)
      return undefined
    })
    expect(got).toEqual([])
    imp.none('import failed: bad')
    expect(got).toEqual(['import failed: bad; loaded'])
  })

  it('steps back over several claims that end with nothing', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const a = r.claim()
    const b = r.claim()
    a.none('a failed')
    b.none('b failed')
    load.land((n) => {
      got.push(`${n}loaded`)
      return undefined
    })
    expect(got).toEqual(['a failed; b failed; loaded'])
  })

  it('lands a generation overtaken by an import that fails', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const gen = r.claim()
    const imp = r.claim()
    load.land(() => {
      got.push('load')
      return undefined
    })
    gen.land((n) => {
      got.push(`${n}generated`)
      return undefined
    })
    expect(got).toEqual([])
    imp.none('import failed')
    expect(got).toEqual(['import failed; generated'])
  })

  it('drops older claims once one lands, and takes new ones after', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const old = r.claim()
    r.claim().land(() => {
      got.push('new')
      return undefined
    })
    old.none('late')
    old.land(() => {
      got.push('old')
      return undefined
    })
    r.claim().land(() => {
      got.push('next')
      return undefined
    })
    expect(got).toEqual(['new', 'next'])
  })

  it('reports every message when all claims end with nothing', () => {
    const said: string[] = []
    const r = createReplacements((m) => said.push(m))
    const load = r.claim()
    const imp = r.claim()
    expect(imp.newest()).toBe(true)
    imp.none('import failed: bad')
    expect(said).toEqual([])
    load.none('no saved layout on server')
    expect(said).toEqual(['no saved layout on server; import failed: bad'])
  })

  it('hands the canvas back when the newer claim declines its answer', () => {
    const said: string[] = []
    const r = createReplacements((m) => said.push(m))
    const got: string[] = []
    const load = r.claim()
    const gen = r.claim()
    gen.land(() => 'generate: dropped, the display changed meanwhile')
    // the decline shows while the Load still waits
    expect(said).toEqual(['generate: dropped, the display changed meanwhile'])
    load.land((n) => {
      got.push(`${n}loaded`)
      return undefined
    })
    expect(got).toEqual([
      'generate: dropped, the display changed meanwhile; loaded'
    ])
  })

  it('lands an answered Load when the newer claim declines', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    load.land((n) => {
      got.push(`${n}loaded`)
      return undefined
    })
    imp.land(() => 'import: dropped, the display changed meanwhile')
    expect(got).toEqual([
      'import: dropped, the display changed meanwhile; loaded'
    ])
  })

  it('reports a decline when no claim before it is left', () => {
    const said: string[] = []
    const r = createReplacements((m) => said.push(m))
    r.claim().land(() => 'load: dropped, the layout changed meanwhile')
    expect(said).toEqual(['load: dropped, the layout changed meanwhile'])
  })

  it('takes a declined claim out of the race for good', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const gen = r.claim()
    gen.land(() => 'dropped')
    gen.land(() => {
      got.push('gen')
      return undefined
    })
    load.land(() => {
      got.push('load')
      return undefined
    })
    expect(got).toEqual(['load'])
  })

  it('hands the canvas on when taking an answer over throws', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const newer = r.claim()
    newer.land(() => {
      throw new Error('bad layout')
    })
    load.land((n) => {
      got.push(`${n}loaded`)
      return undefined
    })
    expect(got).toEqual(['not shown: bad layout; loaded'])
  })
})
