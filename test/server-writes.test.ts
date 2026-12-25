import { describe, expect, it } from 'vitest'
import { createServerWrites } from '../webapp/src/serverWrites'

describe('createServerWrites', () => {
  it('keeps a read with no save since', () => {
    const w = createServerWrites()
    const done = w.start()
    done()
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
    done()
    expect(stale()).toBe(true)
    expect(w.since()()).toBe(false)
  })

  it('counts a save that ends twice once', () => {
    const w = createServerWrites()
    const done = w.start()
    done()
    const stale = w.since()
    done()
    expect(stale()).toBe(false)
  })
})
