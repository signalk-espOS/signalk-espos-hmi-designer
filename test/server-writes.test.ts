import { describe, expect, it } from 'vitest'
import { createServerWrites } from '../webapp/src/serverWrites'

describe('createServerWrites', () => {
  it('keeps a read with no save since', () => {
    const w = createServerWrites()
    const done = w.start()
    done('saved')
    expect(w.since()()).toBe(false)
  })

  it('drops a read sent before a save started', () => {
    const w = createServerWrites()
    const stale = w.since()
    w.start()
    expect(stale()).toBe(true)
  })

  it('drops a read sent while a save was running', () => {
    const w = createServerWrites()
    const done = w.start()
    const stale = w.since()
    expect(stale()).toBe(true)
    done('saved')
    expect(stale()).toBe(true)
    expect(w.since()()).toBe(false)
  })

  it('counts a save that ends twice once', () => {
    const w = createServerWrites()
    const done = w.start()
    done('saved')
    const stale = w.since()
    done('saved')
    expect(stale()).toBe(false)
  })

  it('keeps reads stale after a save with no answer', () => {
    const w = createServerWrites()
    w.start()('unknown')
    expect(w.since()()).toBe(true)
    expect(w.unanswered()).toBe(true)
    // a refusal stores nothing, so it settles nothing
    w.start()('refused')
    expect(w.since()()).toBe(true)
  })

  it('settles an unanswered save only by a save sent after it', () => {
    const w = createServerWrites()
    const early = w.start()
    const overlapping = w.start()
    early('unknown')
    overlapping('saved')
    expect(w.unanswered()).toBe(true)
    w.start()('saved')
    expect(w.unanswered()).toBe(false)
    expect(w.since()()).toBe(false)
  })

  it('reads past an unanswered save only when asked to', () => {
    const w = createServerWrites()
    w.start()('unknown')
    const quiet = w.sinceSent()
    expect(quiet()).toBe(false)
    const busy = w.sinceSent()
    w.start()
    expect(busy()).toBe(true)
    expect(w.sinceSent()()).toBe(true)
  })

  it('settles by a fence what got no answer before it', () => {
    const w = createServerWrites()
    w.start()('unknown')
    const read = w.since()
    const done = w.fence()
    w.fence()(false)
    expect(w.unanswered()).toBe(true)
    done(true)
    expect(w.unanswered()).toBe(false)
    // a fence writes no layout
    expect(w.running()).toBe(false)
    expect(w.sinceSent()()).toBe(false)
    expect(read()).toBe(true)
  })

  it('settles nothing by a fence sent before the save gave up', () => {
    const w = createServerWrites()
    const save = w.start()
    const done = w.fence()
    save('unknown')
    done(true)
    expect(w.unanswered()).toBe(true)
  })

  it('tells a save waiting for its answer', () => {
    const w = createServerWrites()
    expect(w.running()).toBe(false)
    const done = w.start()
    expect(w.running()).toBe(true)
    done('unknown')
    expect(w.running()).toBe(false)
  })

  it('settles nothing by a save the plugin did not order', () => {
    const w = createServerWrites()
    w.start()('unknown')
    w.start()('unordered')
    expect(w.unanswered()).toBe(true)
    w.start()('saved')
    expect(w.unanswered()).toBe(false)
  })
})
