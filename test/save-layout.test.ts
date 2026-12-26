import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FenceUnavailable,
  SaveRefused,
  fenceSaves,
  saveLayout
} from '../webapp/src/api'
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
    expect(a).toBeTruthy()
    expect(b).toBeTruthy()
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

  it('fences the saves sent so far', async () => {
    const sent: Array<[string, string]> = []
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        sent.push([url, new Headers(init.headers).get('X-Save-Order') ?? ''])
        return Promise.resolve(new Response('{"ok":true}'))
      })
    )
    await saveLayout(layout)
    await fenceSaves()
    const [save, fence] = sent
    expect(fence?.[0]).toMatch(/\/layout\/fence$/)
    expect(save?.[1]).toMatch(/^[\w-]+:\d+$/)
    expect(fence?.[1]).toBe(save?.[1])
  })

  it('tells a plugin that cannot fence from one out of reach', async () => {
    answer(404, 'Not Found')
    await expect(fenceSaves()).rejects.toBeInstanceOf(FenceUnavailable)
    answer(403, 'Forbidden')
    await expect(fenceSaves()).rejects.toBeInstanceOf(FenceUnavailable)
    answer(504, '<html>Gateway Timeout</html>')
    const err = await fenceSaves().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(FenceUnavailable)
  })

  it('says whether the plugin held the save order', async () => {
    answer(200, '{"ok":true,"ordered":true}')
    expect(await saveLayout(layout)).toEqual({ ordered: true })
    answer(200, '{"ok":true}')
    expect(await saveLayout(layout)).toEqual({ ordered: false })
  })
})
