import { describe, expect, it } from 'vitest'
import { createReplacements } from '../webapp/src/replacements'

describe('createReplacements', () => {
  it('lands a lone claim at once', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    r.claim().land((n) => got.push(`a:${n}`))
    expect(got).toEqual(['a:'])
  })

  it('lets a newer claim win over an older one', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    expect(load.newest()).toBe(false)
    imp.land(() => got.push('import'))
    load.land(() => got.push('load'))
    expect(got).toEqual(['import'])
  })

  it('gives a pending Load the canvas back after a bad file', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    imp.none('import failed: bad')
    expect(got).toEqual([])
    load.land((n) => got.push(`${n}loaded`))
    expect(got).toEqual(['import failed: bad; loaded'])
  })

  it('lands an answered Load when the newer file fails', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const imp = r.claim()
    load.land((n) => got.push(`${n}loaded`))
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
    load.land((n) => got.push(`${n}loaded`))
    expect(got).toEqual(['a failed; b failed; loaded'])
  })

  it('lands a generation overtaken by an import that fails', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const load = r.claim()
    const gen = r.claim()
    const imp = r.claim()
    load.land(() => got.push('load'))
    gen.land((n) => got.push(`${n}generated`))
    expect(got).toEqual([])
    imp.none('import failed')
    expect(got).toEqual(['import failed; generated'])
  })

  it('drops older claims once one lands, and takes new ones after', () => {
    const r = createReplacements(() => undefined)
    const got: string[] = []
    const old = r.claim()
    r.claim().land(() => got.push('new'))
    old.none('late')
    old.land(() => got.push('old'))
    r.claim().land(() => got.push('next'))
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
})
