import { describe, expect, it } from 'vitest'
import { createSavedCopy } from '../webapp/src/savedCopy'

const A = { name: 'A' }
const B = { name: 'B' }

/** A copy shown here: a read of A that landed. */
function showing(copy: object): ReturnType<typeof createSavedCopy> {
  const c = createSavedCopy()
  c.read().answered(copy, false).landed()
  return c
}

describe('createSavedCopy', () => {
  it('knows a copy once a read of it lands', () => {
    const c = createSavedCopy()
    expect(c.state()).toBe('reading')
    c.read().answered(A, false).landed()
    expect(c.state()).toBe('known')
  })

  it('knows none saved from a read that found none', () => {
    const c = createSavedCopy()
    c.read().answered(null, false).settle()
    expect(c.state()).toBe('known')
  })

  it('asks over a copy a read found and did not show', () => {
    const c = showing(A)
    c.read().answered(B, false)
    expect(c.state()).toBe('unseen')
  })

  it('keeps asking when a matching answer comes after a differing one', () => {
    // two reads at once, the canvas edited so neither lands: the one that
    // found A answers last and must not clear what the other found
    const c = showing(A)
    const first = c.read()
    const second = c.read()
    first.answered(B, false)
    second.answered(A, false).settle()
    expect(c.state()).toBe('unseen')
  })

  it('keeps asking when a read lands after another found a differing copy', () => {
    // the matching read answered first and waited for the canvas (an
    // import ahead of it); the differing one answered in that time
    const c = showing(A)
    const waiting = c.read().answered(A, false)
    c.read().answered(B, false)
    waiting.landed()
    expect(c.state()).toBe('unseen')
  })

  it('knows a differing copy once it is shown with nothing found against it', () => {
    const c = showing(A)
    c.read().answered(B, false).landed()
    expect(c.state()).toBe('known')
    c.read().answered(B, false).settle()
    expect(c.state()).toBe('known')
  })

  it('marks a copy pending whatever the turn of the read that said so', () => {
    const c = showing(A)
    const older = c.read()
    c.read().answered(A, false).settle()
    older.answered(A, true)
    expect(c.state()).toBe('pending')
  })

  it('keeps asking after a save when a read meanwhile found another copy', () => {
    const c = showing(A)
    const saving = c.save(JSON.stringify(A))
    c.read().answered(B, false)
    saving.stored()
    expect(c.state()).toBe('unseen')
  })

  it('knows the copy a save stored when reads meanwhile found only it', () => {
    const c = showing(B)
    const saving = c.save(JSON.stringify(A))
    c.read().answered(A, false)
    saving.stored()
    expect(c.state()).toBe('known')
  })

  it('leaves the state as it was when a save fails', () => {
    const c = showing(A)
    c.read().answered(B, false)
    const saving = c.save(JSON.stringify(A))
    saving.ended()
    expect(c.state()).toBe('unseen')
  })

  it('stops collecting for a read that failed or a save that ended', () => {
    const c = showing(A)
    const failed = c.read()
    failed.failed()
    const saving = c.save(JSON.stringify(A))
    saving.ended()
    c.read().answered(B, false).landed()
    expect(c.state()).toBe('known')
  })

  it('moves only from the state named', () => {
    const c = createSavedCopy()
    c.move('reading', 'unread')
    expect(c.state()).toBe('unread')
    c.move('reading', 'unseen')
    expect(c.state()).toBe('unread')
  })
  it('keeps asking when a read lands after a matching one came in', () => {
    // the first read found B and waited for the canvas; the second found
    // A, which may be the newer
    const c = showing(A)
    const waiting = c.read().answered(B, false)
    c.read().answered(A, false)
    waiting.landed()
    expect(c.state()).toBe('unseen')
  })

  it('stays pending after a save when a read meanwhile was still storing', () => {
    const c = showing(A)
    const saving = c.save(JSON.stringify(A))
    c.read().answered(A, true)
    saving.stored()
    expect(c.state()).toBe('pending')
    c.read().answered(A, false).landed()
    expect(c.state()).toBe('known')
  })

  it('keeps the copy of the later save when answers come in reverse', () => {
    const c = showing(A)
    const first = c.save(JSON.stringify(A))
    const second = c.save(JSON.stringify(B))
    second.stored(false)
    first.stored(false)
    // either may be on the server where the plugin keeps no order
    expect(c.state()).toBe('unseen')
    expect(c.read().answered(B, false).matches).toBe(true)
  })

  it('keeps asking when a read lands after a save stored', () => {
    const c = showing(A)
    const waiting = c.read().answered(A, false)
    c.save(JSON.stringify(B)).stored()
    waiting.landed()
    expect(c.state()).toBe('unseen')
  })
  it('counts a read that found none against one that found a copy', () => {
    const c = createSavedCopy()
    const first = c.read()
    c.read().answered(null, false).settle()
    first.answered(A, false).landed()
    expect(c.state()).toBe('unseen')
  })

  it('asks when a read finds none where a copy was known', () => {
    const c = showing(A)
    c.read().answered(null, false)
    expect(c.state()).toBe('unseen')
  })
  it('stays pending on none saved while the plugin was still storing', () => {
    const c = createSavedCopy()
    c.read().answered(null, true).settle()
    expect(c.state()).toBe('pending')
    const d = showing(A)
    d.read().answered(null, true).settle()
    expect(d.state()).toBe('pending')
  })
  it('keeps the state when two saves of one copy answer in reverse', () => {
    const c = showing(A)
    const first = c.save(JSON.stringify(B))
    const second = c.save(JSON.stringify(B))
    second.stored()
    first.stored()
    expect(c.state()).toBe('known')
  })
  it('asks after overlapping saves a plugin stored without an order', () => {
    const c = showing(A)
    const first = c.save(JSON.stringify(A))
    const second = c.save(JSON.stringify(B))
    first.stored(false)
    second.stored(false)
    // the plugin may have stored them the other way round
    expect(c.state()).toBe('unseen')
  })

  it('knows a lone save a plugin stored without an order', () => {
    const c = showing(A)
    c.save(JSON.stringify(B)).stored(false)
    expect(c.state()).toBe('known')
  })
  it('keeps the state for an older save the plugin stored in order', () => {
    const c = showing(A)
    const first = c.save(JSON.stringify(A))
    const second = c.save(JSON.stringify(B))
    second.stored(true)
    // a plugin that keeps the order refuses A after B, so A came first
    first.stored(true)
    expect(c.state()).toBe('known')
  })

  it('keeps pending when an older save of the same copy answers last', () => {
    const c = showing(A)
    const first = c.save(JSON.stringify(B))
    const second = c.save(JSON.stringify(B))
    c.read().answered(B, true)
    second.stored()
    expect(c.state()).toBe('pending')
    first.stored()
    expect(c.state()).toBe('pending')
  })

  it('keeps unseen when an older save of the same copy answers last', () => {
    const c = showing(A)
    const first = c.save(JSON.stringify(B))
    const second = c.save(JSON.stringify(B))
    c.read().answered({ name: 'C' }, false)
    second.stored()
    expect(c.state()).toBe('unseen')
    first.stored()
    expect(c.state()).toBe('unseen')
  })
  it('still asks over a copy when a waiting read kept only two', () => {
    const c = showing(A)
    const waiting = c.read()
    c.read().answered(A, false)
    c.read().answered(B, false)
    c.read().answered({ name: 'C' }, false)
    waiting.answered(B, false).settle()
    expect(c.state()).toBe('unseen')
  })
})
