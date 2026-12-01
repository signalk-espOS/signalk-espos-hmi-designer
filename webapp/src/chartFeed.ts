// Tiles and AIS targets for the renderer's chart widget, from the
// signalk-espos-charts plugin on this server. On a panel the firmware
// fetches them itself; in the browser the renderer asks the page through
// Module.jlpTile and Module.jlpTargets, and the page hands the results
// back through jlp_map_tile, jlp_map_tile_failed and jlp_map_targets.

const PLUGIN = '/plugins/signalk-espos-charts'
/** 256 x 256 RGB565, once inflated. */
export const TILE_BYTES = 256 * 256 * 2
const TARGETS_MS = 2000
// The renderer keeps the last targets until told otherwise. A panel drops
// them once they are this old, so a dead plugin does not leave ships
// frozen on the chart.
const TARGETS_STALE_MS = 10000
// A request that has not answered by then is given up, so polling goes on.
const TARGETS_TIMEOUT_MS = 5000

/** The renderer's side of the chart feed; older bundles lack it. */
export interface ChartModule {
  _jlp_map_tile?(
    chart: number,
    theme: number,
    z: number,
    x: number,
    y: number,
    px: number,
    len: number
  ): number
  _jlp_map_tile_failed?(
    chart: number,
    theme: number,
    z: number,
    x: number,
    y: number,
    retryMs: number
  ): void
  _jlp_map_targets?(json: number): void
  _malloc(n: number): number
  _free(p: number): void
  HEAPU8: Uint8Array
  stringToUTF8(s: string, ptr: number, max: number): void
  lengthBytesUTF8(s: string): number
}

export interface ChartFeed {
  jlpTile(
    chart: string,
    theme: string,
    z: number,
    x: number,
    y: number
  ): Promise<void>
  jlpTargets(rangeM: number): void
  stop(): void
}

/** How long to wait before asking again for a tile the plugin did not
 *  deliver: soon when it is busy or failed, a minute for a tile it does
 *  not have (or a server without the plugin), as the panel does. */
export function retryAfter(status: number): number {
  return status === 429 || status >= 500 ? 5000 : 60000
}

export function tileUrl(
  chart: string,
  theme: string,
  z: number,
  x: number,
  y: number
): string {
  return `${PLUGIN}/tiles/${encodeURIComponent(chart)}/${encodeURIComponent(theme)}/${z}/${x}/${y}`
}

async function inflate(
  body: ReadableStream<BufferSource>
): Promise<Uint8Array> {
  const out = body.pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(out).arrayBuffer())
}

function withStrings<T>(
  mod: ChartModule,
  strs: string[],
  fn: (ptrs: number[]) => T
): T {
  const ptrs: number[] = []
  try {
    for (const s of strs) {
      const len = mod.lengthBytesUTF8(s) + 1
      const p = mod._malloc(len)
      ptrs.push(p)
      mod.stringToUTF8(s, p, len)
    }
    return fn(ptrs)
  } finally {
    for (const p of ptrs) mod._free(p)
  }
}

/** `module` returns the renderer once it has loaded: the callbacks go to
 *  the module factory, before there is a module to call back into. */
export function createChartFeed(
  module: () => ChartModule | null,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
  now: () => number = () => Date.now()
): ChartFeed {
  let range = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let polling = false
  let lastOk = 0

  const sendTargets = (json: string): void => {
    const mod = module()
    const set = mod?._jlp_map_targets
    if (!mod || !set) return
    withStrings(mod, [json], ([p = 0]) => set.call(mod, p))
  }

  const poll = async (): Promise<void> => {
    // Checked on every tick, so a request that hangs cannot keep old
    // targets on the chart.
    if (range > 0 && lastOk !== 0 && now() - lastOk > TARGETS_STALE_MS) {
      sendTargets('')
      lastOk = 0
    }
    if (polling || range <= 0) return
    polling = true
    try {
      const res = await fetchFn(
        `${PLUGIN}/targets?range=${Math.round(range)}`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: AbortSignal.timeout(TARGETS_TIMEOUT_MS)
        }
      )
      if (res.ok) {
        const text = await res.text()
        if (range > 0) {
          sendTargets(text)
          lastOk = now()
        }
      }
    } catch {
      // Unreachable or timed out; the next ticks ask again.
    } finally {
      polling = false
    }
  }

  return {
    async jlpTile(chart, theme, z, x, y) {
      const failed = (retryMs: number): void => {
        const mod = module()
        const fail = mod?._jlp_map_tile_failed
        if (!mod || !fail) return
        withStrings(mod, [chart, theme], ([c = 0, t = 0]) =>
          fail.call(mod, c, t, z, x, y, retryMs)
        )
      }
      let px: Uint8Array
      try {
        const res = await fetchFn(tileUrl(chart, theme, z, x, y), {
          credentials: 'same-origin'
        })
        if (!res.ok || !res.body) {
          failed(retryAfter(res.status))
          return
        }
        px = await inflate(res.body)
      } catch (e) {
        console.warn('[chart] tile', chart, theme, z, x, y, e)
        failed(5000)
        return
      }
      const mod = module()
      const put = mod?._jlp_map_tile
      if (!mod || !put) return
      const p = mod._malloc(px.length)
      try {
        // HEAPU8 is read after _malloc: growing the heap replaces it.
        mod.HEAPU8.set(px, p)
        withStrings(mod, [chart, theme], ([c = 0, t = 0]) =>
          put.call(mod, c, t, z, x, y, p, px.length)
        )
      } finally {
        mod._free(p)
      }
    },

    jlpTargets(rangeM) {
      range = rangeM > 0 ? rangeM : 0
      if (range === 0) {
        if (timer !== undefined) clearInterval(timer)
        timer = undefined
        lastOk = 0
        return
      }
      if (timer === undefined) {
        timer = setInterval(() => void poll(), TARGETS_MS)
      }
      void poll()
    },

    stop() {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
      range = 0
    }
  }
}
