import { deflateSync } from 'node:zlib'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type ChartModule,
  createChartFeed,
  retryAfter,
  TILE_BYTES,
  tileUrl
} from '../webapp/src/chartFeed'

interface Call {
  fn: string
  args: Array<string | number>
  px?: Uint8Array
}

/** A stand-in for the renderer: a heap with a bump allocator that records
 *  what the feed hands it, strings decoded. */
function fakeModule(): { mod: ChartModule; calls: Call[]; live: Set<number> } {
  const heap = new Uint8Array(1 << 20)
  const live = new Set<number>()
  let next = 8
  const calls: Call[] = []
  const str = (p: number): string => {
    let end = p
    while (heap[end] !== 0) end++
    return new TextDecoder().decode(heap.subarray(p, end))
  }
  const mod: ChartModule = {
    HEAPU8: heap,
    _malloc(n) {
      const p = next
      next += n + 8
      live.add(p)
      return p
    },
    _free(p) {
      live.delete(p)
    },
    lengthBytesUTF8: (s) => new TextEncoder().encode(s).length,
    stringToUTF8(s, p) {
      const b = new TextEncoder().encode(s)
      heap.set(b, p)
      heap[p + b.length] = 0
    },
    _jlp_map_tile(c, t, z, x, y, px, len) {
      calls.push({
        fn: 'tile',
        args: [str(c), str(t), z, x, y, len],
        px: heap.slice(px, px + len)
      })
      return 0
    },
    _jlp_map_tile_failed(c, t, z, x, y, ms) {
      calls.push({ fn: 'failed', args: [str(c), str(t), z, x, y, ms] })
    },
    _jlp_map_targets(json) {
      calls.push({ fn: 'targets', args: [str(json)] })
    }
  }
  return { mod, calls, live }
}

const respond = (status: number, body?: BodyInit): Response =>
  new Response(body ?? null, { status })

describe('chart tiles', () => {
  it('hands an inflated tile to the renderer', async () => {
    const { mod, calls, live } = fakeModule()
    const px = new Uint8Array(TILE_BYTES).map((_, i) => i & 0xff)
    const fetchFn = vi.fn(async () => respond(200, deflateSync(px)))
    const feed = createChartFeed(() => mod, fetchFn)
    await feed.jlpTile('auto', 'night', 12, 2200, 1340)
    expect(fetchFn).toHaveBeenCalledWith(
      '/plugins/signalk-espos-charts/tiles/auto/night/12/2200/1340',
      expect.anything()
    )
    expect(calls).toHaveLength(1)
    expect(calls[0]?.args).toEqual([
      'auto',
      'night',
      12,
      2200,
      1340,
      TILE_BYTES
    ])
    expect(calls[0]?.px).toEqual(px)
    expect(live.size).toBe(0)
  })

  it('asks again soon when the renderer is busy, later when there is no tile', async () => {
    for (const [status, ms] of [
      [503, 5000],
      [429, 5000],
      [502, 5000],
      [404, 60000],
      [401, 60000]
    ] as const) {
      const { mod, calls } = fakeModule()
      const feed = createChartFeed(
        () => mod,
        async () => respond(status)
      )
      await feed.jlpTile('odc', 'day', 9, 1, 2)
      expect(calls).toEqual([
        { fn: 'failed', args: ['odc', 'day', 9, 1, 2, ms] }
      ])
    }
    expect(retryAfter(500)).toBe(5000)
  })

  it('settles a tile whose fetch or inflate fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const fetchFn of [
      async (): Promise<Response> => {
        throw new TypeError('offline')
      },
      async (): Promise<Response> => respond(200, 'not zlib')
    ]) {
      const { mod, calls } = fakeModule()
      await createChartFeed(() => mod, fetchFn).jlpTile('a', 'dark', 3, 4, 5)
      expect(calls).toEqual([
        { fn: 'failed', args: ['a', 'dark', 3, 4, 5, 5000] }
      ])
    }
    warn.mockRestore()
  })

  it('escapes the chart id', () => {
    expect(tileUrl('a/b c', 'day', 1, 2, 3)).toBe(
      '/plugins/signalk-espos-charts/tiles/a%2Fb%20c/day/1/2/3'
    )
  })
})

describe('AIS targets', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('polls while a chart wants targets and stops after', async () => {
    const { mod, calls } = fakeModule()
    const fetchFn = vi.fn(async () => respond(200, '{"targets":[]}'))
    const feed = createChartFeed(() => mod, fetchFn)
    feed.jlpTargets(18520.4)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/plugins/signalk-espos-charts/targets?range=18520',
      expect.anything()
    )
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(calls.filter((c) => c.fn === 'targets')).toHaveLength(2)
    feed.jlpTargets(0)
    await vi.advanceTimersByTimeAsync(10000)
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('drops targets the plugin has not renewed for 10 s', async () => {
    const { mod, calls } = fakeModule()
    let up = true
    const feed = createChartFeed(
      () => mod,
      async () => {
        if (!up) throw new TypeError('offline')
        return respond(200, '{"targets":[]}')
      }
    )
    feed.jlpTargets(1000)
    await vi.advanceTimersByTimeAsync(0)
    up = false
    await vi.advanceTimersByTimeAsync(12000)
    expect(calls.at(-1)).toEqual({ fn: 'targets', args: [''] })
    feed.stop()
  })
  it('drops targets while a request hangs', async () => {
    const { mod, calls } = fakeModule()
    let n = 0
    const feed = createChartFeed(
      () => mod,
      () =>
        n++ === 0
          ? Promise.resolve(respond(200, '{"targets":[]}'))
          : new Promise<Response>(() => {})
    )
    feed.jlpTargets(1000)
    await vi.advanceTimersByTimeAsync(12000)
    expect(calls.at(-1)).toEqual({ fn: 'targets', args: [''] })
    feed.stop()
  })
})
