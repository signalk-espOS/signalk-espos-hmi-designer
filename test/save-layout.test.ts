import { afterEach, describe, expect, it, vi } from 'vitest'
import { SaveRefused, saveLayout } from '../webapp/src/api'
import type { Layout } from '../webapp/src/schema'

const layout = { schema: 1, widgets: [] } as unknown as Layout

function answer(status: number, body: string): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(body, { status })))
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('saveLayout', () => {
  it('numbers the saves of this page in order', async () => {
    const orders: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        orders.push(new Headers(init.headers).get('X-Save-Order') ?? '')
        return Promise.resolve(new Response('{"ok":true}'))
      })
    )
    await saveLayout(layout)
    await saveLayout(layout)
    const [a, b] = orders.map((o) => /^([\w-]+):(\d+)$/.exec(o))
    expect(a?.[1]).toBe(b?.[1])
    expect(Number(b?.[2])).toBe(Number(a?.[2]) + 1)
  })

  it('is refused when the plugin says it stored nothing', async () => {
    answer(409, '{"error":"a later save","stored":false}')
    await expect(saveLayout(layout)).rejects.toBeInstanceOf(SaveRefused)
  })

  it('is refused when Signal K turns the user away', async () => {
    answer(401, 'Unauthorized')
    await expect(saveLayout(layout)).rejects.toBeInstanceOf(SaveRefused)
  })

  it('stays open on a proxy timeout, which may still be stored', async () => {
    answer(504, '<html>Gateway Timeout</html>')
    const err = await saveLayout(layout).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(SaveRefused)
  })
})
