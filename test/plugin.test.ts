import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import express, { type Request, type Response } from 'express'
import type { PluginRouter, ServerAPI } from '@signalk/server-api'
import type { Service } from 'bonjour-service'
import plugin from '../src/index'

// bonjour-service opens real multicast sockets. Replace it with a browser
// the tests drive by hand. vi.mock is hoisted above the imports, so the
// fake has to be hoisted with it.
const mdns = vi.hoisted(() => {
  class FakeBrowser {
    private readonly up: Array<(svc: Service) => void> = []
    stop = vi.fn()
    on(event: 'up', cb: (svc: Service) => void): this {
      if (event === 'up') this.up.push(cb)
      return this
    }
    emitUp(svc: Service): void {
      for (const cb of this.up) cb(svc)
    }
  }
  const instances: Array<{
    type: string
    browser: FakeBrowser
    destroy: () => void
  }> = []
  class Bonjour {
    destroy = vi.fn()
    find(opts: { type: string }): FakeBrowser {
      const browser = new FakeBrowser()
      instances.push({ type: opts.type, browser, destroy: this.destroy })
      return browser
    }
  }
  return { Bonjour, instances }
})
vi.mock('bonjour-service', () => ({ Bonjour: mdns.Bonjour }))

const PREFIX = '/plugins/signalk-hmi-designer'

/** The ServerAPI members the plugin touches; nothing else is called. */
function fakeApp(dataDir: string): {
  app: ServerAPI
  status: string[]
  errors: string[]
} {
  const status: string[] = []
  const errors: string[] = []
  const api: Pick<ServerAPI, 'setPluginStatus' | 'getDataDirPath' | 'error'> = {
    setPluginStatus: (msg) => {
      status.push(msg)
    },
    getDataDirPath: () => dataDir,
    error: (msg) => {
      errors.push(msg)
    }
  }
  return { app: api as ServerAPI, status, errors }
}

function listeningUrl(server: Server): string {
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('no TCP address')
  return `http://127.0.0.1:${addr.port}`
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()))
  })
}

interface Mounted {
  base: string
  status: string[]
  errors: string[]
  close: () => Promise<void>
}

/**
 * Mount the plugin's router on a real express app the way SignalK does:
 * JSON bodies are parsed before the plugin sees them and the router
 * lives under /plugins/<id>.
 */
async function mount(dataDir: string): Promise<Mounted> {
  const { app, status, errors } = fakeApp(dataDir)
  const p = plugin(app)
  if (!p.registerWithRouter) throw new Error('plugin has no registerWithRouter')
  const router = express.Router()
  // PluginRouter adds access() on top of an express router; the gating
  // is the server's, so the router stands in for every level.
  Object.assign(router, { access: () => router })
  p.registerWithRouter(router as unknown as PluginRouter)
  const server = express()
    .use(express.json())
    .use(PREFIX, router)
    .listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  return {
    base: `${listeningUrl(server)}${PREFIX}`,
    status,
    errors,
    close: () => closeServer(server)
  }
}

interface UpstreamRequest {
  method: string | undefined
  url: string | undefined
  headers: IncomingHttpHeaders
  body: string
}

interface UpstreamReply {
  status?: number
  contentType?: string
  body: Buffer | string
}

interface Upstream {
  url: string
  seen: UpstreamRequest[]
  close: () => Promise<void>
}

/** A stand-in for a cockpit panel that records what the proxy sends it. */
async function upstream(reply: UpstreamReply): Promise<Upstream> {
  const seen: UpstreamRequest[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8')
      })
      res.statusCode = reply.status ?? 200
      if (reply.contentType) res.setHeader('content-type', reply.contentType)
      res.end(reply.body)
    })
  }).listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  return { url: listeningUrl(server), seen, close: () => closeServer(server) }
}

/** A port nothing listens on: bind an ephemeral one, then release it. */
async function closedPort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('no TCP address')
  await closeServer(server)
  return addr.port
}

async function proxy(
  base: string,
  body: unknown
): Promise<globalThis.Response> {
  return fetch(`${base}/device-proxy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}

let dataDir: string
let mounted: Mounted | undefined
const cleanups: Array<() => Promise<void>> = []

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(tmpdir(), 'hmi-designer-'))
})

afterEach(async () => {
  await mounted?.close()
  mounted = undefined
  for (const c of cleanups.splice(0)) await c()
  await fs.rm(dataDir, { recursive: true, force: true })
})

describe('plugin shell', () => {
  it('identifies itself and exposes an object schema', () => {
    const p = plugin(fakeApp(dataDir).app)
    expect(p.id).toBe('signalk-hmi-designer')
    expect(p.name).toBe('HMI Designer')
    const schema = typeof p.schema === 'function' ? p.schema() : p.schema
    expect(schema).toMatchObject({ type: 'object' })
  })

  it('reports Running on start and Stopped on stop', async () => {
    const { app, status } = fakeApp(dataDir)
    const p = plugin(app)
    p.start({}, () => {})
    await p.stop()
    expect(status).toEqual(['Running', 'Stopped'])
  })
})

describe('GET /status', () => {
  it('answers with the plugin id', async () => {
    mounted = await mount(dataDir)
    const res = await fetch(`${mounted.base}/status`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      plugin: 'signalk-hmi-designer'
    })
  })
})

describe('layout persistence', () => {
  it('is 404 until a layout has been saved', async () => {
    mounted = await mount(dataDir)
    const res = await fetch(`${mounted.base}/layout`)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'no layout saved yet' })
  })

  it('logs a read failure and answers without its details', async () => {
    await fs.mkdir(path.join(dataDir, 'layout.json'))
    mounted = await mount(dataDir)
    const res = await fetch(`${mounted.base}/layout`)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({
      error: 'could not read the saved layout'
    })
    expect(mounted.errors).toHaveLength(1)
    expect(mounted.errors[0]).toContain('EISDIR')
  })

  it('rejects a PUT without a JSON object body', async () => {
    mounted = await mount(dataDir)
    const res = await fetch(`${mounted.base}/layout`, { method: 'PUT' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'body must be JSON object',
      stored: false
    })
  })

  it('round-trips the last saved layout', async () => {
    mounted = await mount(dataDir)
    const first = { schema: 1, widgets: [{ kind: 'label', id: 'a' }] }
    const second = { schema: 1, widgets: [] }
    for (const layout of [first, second]) {
      const put = await fetch(`${mounted.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(layout)
      })
      expect(put.status).toBe(200)
      expect(await put.json()).toEqual({ ok: true })
    }
    const get = await fetch(`${mounted.base}/layout`)
    expect(get.status).toBe(200)
    expect(get.headers.get('content-type')).toContain('application/json')
    expect(await get.json()).toEqual(second)
  })

  it('stores saves sent at once one after the other', async () => {
    const m = await mount(dataDir)
    mounted = m
    const layouts = Array.from({ length: 8 }, (_, i) => ({
      schema: 1,
      widgets: [{ kind: 'label', id: `w${i}`, text: 'x'.repeat(20_000) }]
    }))
    const puts = await Promise.all(
      layouts.map((layout) =>
        fetch(`${m.base}/layout`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(layout)
        })
      )
    )
    expect(puts.map((r) => r.status)).toEqual(layouts.map(() => 200))
    const get = await fetch(`${m.base}/layout`)
    const kept = (await get.json()) as { widgets: { id: string }[] }
    expect(layouts.map((l) => l.widgets[0]?.id)).toContain(kept.widgets[0]?.id)
    expect(await fs.readdir(dataDir)).toEqual(['layout.json'])
  })

  it('refuses a save from a page older than one it stored', async () => {
    const m = await mount(dataDir)
    mounted = m
    const put = (id: string, order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [{ kind: 'label', id }] })
      })
    expect((await put('newer', 'pageA:2')).status).toBe(200)
    const late = await put('older', 'pageA:1')
    expect(late.status).toBe(409)
    expect(await late.json()).toMatchObject({ stored: false })
    // another page numbers its own saves
    expect((await put('other', 'pageB:0')).status).toBe(200)
    expect((await put('again', 'pageA:3')).status).toBe(200)
    const get = await fetch(`${m.base}/layout`)
    expect(await get.json()).toMatchObject({ widgets: [{ id: 'again' }] })
  })

  it('keeps the order of every page while it runs', async () => {
    const m = await mount(dataDir)
    mounted = m
    const put = (order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [] })
      })
    expect((await put('first:2')).status).toBe(200)
    for (let i = 0; i < 100; i++) await put(`p${i}:0`)
    expect((await put('first:1')).status).toBe(409)
  })

  it('keeps the order across a restart and a clock step', async () => {
    const put = (base: string, order: string): ReturnType<typeof fetch> =>
      fetch(`${base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [] })
      })
    const first = await mount(dataDir)
    const stored = await put(first.base, 'pageA:5')
    expect(await stored.json()).toEqual({ ok: true, ordered: true })
    await first.close()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 30 * 24 * 3600 * 1000)
      const second = await mount(dataDir)
      mounted = second
      expect((await put(second.base, 'pageB:0')).status).toBe(200)
      expect((await put(second.base, 'pageA:4')).status).toBe(409)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets an earlier save land when a later one stored nothing', async () => {
    const m = await mount(dataDir)
    mounted = m
    const put = (order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [] })
      })
    // a directory where the layout goes makes the rename fail
    await fs.mkdir(path.join(dataDir, 'layout.json'))
    expect((await put('pageA:5')).status).toBe(500)
    await fs.rmdir(path.join(dataDir, 'layout.json'))
    expect((await put('pageA:4')).status).toBe(200)
  })

  it('reads the save order in its first form', async () => {
    await fs.writeFile(
      path.join(dataDir, 'layout-order.json'),
      JSON.stringify({ pageA: { seq: 5, at: 0 } })
    )
    const m = await mount(dataDir)
    mounted = m
    const put = (order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [] })
      })
    expect((await put('pageA:4')).status).toBe(409)
    expect((await put('pageA:6')).status).toBe(200)
  })

  it('stores nothing while the save order cannot be read', async () => {
    await fs.writeFile(path.join(dataDir, 'layout-order.json'), '{"pageA":')
    const m = await mount(dataDir)
    mounted = m
    const res = await fetch(`${m.base}/layout`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Save-Order': 'pageA:9'
      },
      body: JSON.stringify({ schema: 1, widgets: [] })
    })
    expect(res.status).toBe(500)
    expect(await res.json()).toMatchObject({ stored: false })
    await expect(fs.stat(path.join(dataDir, 'layout.json'))).rejects.toThrow()
  })

  it('stores a save without an order even when the order cannot be read', async () => {
    await fs.writeFile(path.join(dataDir, 'layout-order.json'), '{"pageA":')
    const m = await mount(dataDir)
    mounted = m
    const res = await fetch(`${m.base}/layout`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schema: 1, widgets: [] })
    })
    expect(res.status).toBe(200)
    expect(
      JSON.parse(await fs.readFile(path.join(dataDir, 'layout.json'), 'utf8'))
    ).toEqual({ schema: 1, widgets: [] })
  })

  it('refuses the saves a fence holds back, and only those', async () => {
    const m = await mount(dataDir)
    mounted = m
    const put = (id: string, order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [{ kind: 'label', id }] })
      })
    const fence = (order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout/fence`, {
        method: 'POST',
        headers: { 'X-Save-Order': order }
      })
    expect((await put('kept', 'pageA:0')).status).toBe(200)
    expect((await fence('pageA:3')).status).toBe(200)
    // a save sent before the fence that arrives late is refused
    expect((await put('late', 'pageA:2')).status).toBe(409)
    expect((await put('later', 'pageA:4')).status).toBe(200)
    // a fence never lowers the order
    expect((await fence('pageA:1')).status).toBe(200)
    expect((await put('old', 'pageA:3')).status).toBe(409)
    expect((await fence('nonsense')).status).toBe(400)
    const get = await fetch(`${m.base}/layout`)
    expect(await get.json()).toMatchObject({ widgets: [{ id: 'later' }] })
  })

  it('marks a read that a stalled save is still ahead of', async () => {
    const m = await mount(dataDir)
    mounted = m
    const put = (id: string, order: string): ReturnType<typeof fetch> =>
      fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Save-Order': order },
        body: JSON.stringify({ schema: 1, widgets: [{ kind: 'label', id }] })
      })
    expect((await put('kept', 'pageA:0')).status).toBe(200)
    const settled = await fetch(`${m.base}/layout`)
    expect(settled.headers.get('x-layout-pending')).toBeNull()
    let release = (): void => {}
    const rename = fs.rename.bind(fs)
    const stall = vi.spyOn(fs, 'rename').mockImplementationOnce(
      (from, to) =>
        new Promise<void>((resolve, reject) => {
          release = () => {
            release = () => {}
            rename(from, to).then(resolve, reject)
          }
        })
    )
    try {
      const stalled = put('late', 'pageA:1')
      await vi.waitFor(() => expect(stall).toHaveBeenCalled())
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let answered = false
      const read = fetch(`${m.base}/layout`).finally(() => {
        answered = true
      })
      // the read's wait runs on the faked clock, the HTTP round trip on
      // real I/O, so step one and give the other its turn
      for (let i = 0; i < 100 && !answered; i++) {
        await vi.advanceTimersByTimeAsync(1_000)
        await new Promise((r) => setImmediate(r))
      }
      vi.useRealTimers()
      const res = await read
      expect(res.status).toBe(200)
      expect(res.headers.get('x-layout-pending')).toBe('1')
      // the last copy stored, not the one still on its way
      expect(await res.json()).toMatchObject({ widgets: [{ id: 'kept' }] })
      release()
      expect((await stalled).status).toBe(200)
      const after = await fetch(`${m.base}/layout`)
      expect(after.headers.get('x-layout-pending')).toBeNull()
      expect(await after.json()).toMatchObject({ widgets: [{ id: 'late' }] })
    } finally {
      vi.useRealTimers()
      release()
      stall.mockRestore()
    }
  })

  it('drops the oldest page only once the layout is stored', async () => {
    const order = path.join(dataDir, 'layout-order.json')
    const pages = Array.from({ length: 1000 }, (_, i) => [`p${i}`, 1])
    await fs.writeFile(order, JSON.stringify(pages))
    const m = await mount(dataDir)
    mounted = m
    const rename = fs.rename.bind(fs)
    let during: unknown
    const spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      if (String(to).endsWith('layout.json'))
        during = JSON.parse(await fs.readFile(order, 'utf-8'))
      return rename(from, to)
    })
    try {
      const res = await fetch(`${m.base}/layout`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Save-Order': 'pageNew:0'
        },
        body: JSON.stringify({ schema: 1, widgets: [] })
      })
      expect(res.status).toBe(200)
    } finally {
      spy.mockRestore()
    }
    // a stop before the layout lands would still find the oldest page
    expect((during as unknown[]).length).toBe(1001)
    const after = JSON.parse(await fs.readFile(order, 'utf-8')) as [
      string,
      number
    ][]
    expect(after.length).toBe(1000)
    expect(after[0]?.[0]).toBe('p1')
    expect(after.at(-1)?.[0]).toBe('pageNew')
  })

  it('costs no page its place for a save a stop cut short', async () => {
    const order = path.join(dataDir, 'layout-order.json')
    const pages: unknown[] = Array.from({ length: 1000 }, (_, i) => [
      `p${i}`,
      1
    ])
    // what a stop between writing the order and the layout leaves
    pages.push(['pageNew', 0, 1])
    await fs.writeFile(order, JSON.stringify(pages))
    const m = await mount(dataDir)
    mounted = m
    const res = await fetch(`${m.base}/layout`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Save-Order': 'p999:2'
      },
      body: JSON.stringify({ schema: 1, widgets: [] })
    })
    expect(res.status).toBe(200)
    const after = JSON.parse(await fs.readFile(order, 'utf-8')) as unknown[][]
    expect(after.map((e) => e[0])).toContain('p0')
    // the cut-short page still refuses its earlier saves
    expect(after.find((e) => e[0] === 'pageNew')).toEqual(['pageNew', 0, 1])
  })

  it('keeps a page that settled a Load among the pages it remembers', async () => {
    const order = path.join(dataDir, 'layout-order.json')
    await fs.writeFile(
      order,
      JSON.stringify([
        ['pageA', 3],
        ['pageB', 1]
      ])
    )
    const m = await mount(dataDir)
    mounted = m
    // a fence that raises nothing still moves the page to the newest end
    const res = await fetch(`${m.base}/layout/fence`, {
      method: 'POST',
      headers: { 'X-Save-Order': 'pageA:1' }
    })
    expect(res.status).toBe(200)
    const kept: unknown = JSON.parse(await fs.readFile(order, 'utf-8'))
    expect(kept).toEqual([
      ['pageB', 1],
      ['pageA', 3]
    ])
  })

  it('creates the data dir and leaves no temp file behind', async () => {
    const nested = path.join(dataDir, 'not', 'yet', 'there')
    mounted = await mount(nested)
    const put = await fetch(`${mounted.base}/layout`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schema: 1, widgets: [] })
    })
    expect(put.status).toBe(200)
    expect(await fs.readdir(nested)).toEqual(['layout.json'])
  })
})

describe('POST /device-proxy', () => {
  it('requires a url', async () => {
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, {})
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'url required' })
  })

  it('rejects a url that does not parse', async () => {
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, { url: 'not a url' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid url' })
  })

  it('rejects schemes other than http and https', async () => {
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, { url: 'ftp://panel.local/hello' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'only http(s) supported' })
  })

  it('rejects methods other than GET, POST and PUT', async () => {
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, {
      url: 'http://panel.local/layout',
      method: 'DELETE'
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'method must be GET, POST or PUT'
    })
  })

  // PUT is what the brightness control uses: espOS's /api/v1/config only
  // accepts PUT, so a proxy that dropped it would make brightness read-only.
  it('forwards a PUT with its body', async () => {
    const panel = await upstream({
      status: 200,
      contentType: 'application/json',
      body: Buffer.from('{"ok":true}')
    })
    cleanups.push(panel.close)
    mounted = await mount(dataDir)

    const res = await proxy(mounted.base, {
      url: `${panel.url}/api/v1/config`,
      method: 'PUT',
      body: { cockpit: { brightness: 80 } }
    })
    expect(res.status).toBe(200)
    expect(panel.seen).toHaveLength(1)
    const req = panel.seen[0]
    expect(req).toBeDefined()
    expect(req?.method).toBe('PUT')
    expect(JSON.parse(req?.body ?? '{}')).toEqual({
      cockpit: { brightness: 80 }
    })
  })

  it('forwards a GET and passes status, content-type and bytes through', async () => {
    const bmp = Buffer.from([0x42, 0x4d, 0x00, 0xff, 0x10])
    const panel = await upstream({
      status: 201,
      contentType: 'image/bmp',
      body: bmp
    })
    cleanups.push(panel.close)
    mounted = await mount(dataDir)

    const res = await proxy(mounted.base, { url: `${panel.url}/screenshot` })
    expect(res.status).toBe(201)
    expect(res.headers.get('content-type')).toBe('image/bmp')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bmp)

    expect(panel.seen).toHaveLength(1)
    const req = panel.seen[0]
    expect(req?.method).toBe('GET')
    expect(req?.url).toBe('/screenshot')
    expect(req?.headers.accept).toBe('application/json')
    expect(req?.body).toBe('')
  })

  it('forwards a POST as JSON by default, upper-casing the method', async () => {
    const panel = await upstream({
      contentType: 'application/json',
      body: '{"applied":true}'
    })
    cleanups.push(panel.close)
    mounted = await mount(dataDir)

    const res = await proxy(mounted.base, {
      url: `${panel.url}/layout`,
      method: 'post',
      body: { schema: 1, widgets: [] }
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ applied: true })

    const req = panel.seen[0]
    expect(req?.method).toBe('POST')
    expect(req?.headers['content-type']).toBe('application/json')
    expect(req?.body).toBe('{"schema":1,"widgets":[]}')
  })

  it('sends a string body verbatim and keeps the caller content-type', async () => {
    const panel = await upstream({ body: 'ok' })
    cleanups.push(panel.close)
    mounted = await mount(dataDir)

    const res = await proxy(mounted.base, {
      url: `${panel.url}/cmd`,
      method: 'POST',
      body: 'brightness=40',
      headers: { 'Content-Type': 'text/plain', 'X-Num': 5, 'X-Str': 'yes' }
    })
    expect(res.status).toBe(200)

    const req = panel.seen[0]
    expect(req?.headers['content-type']).toBe('text/plain')
    expect(req?.body).toBe('brightness=40')
    // Only string header values are forwarded.
    expect(req?.headers['x-str']).toBe('yes')
    expect(req?.headers['x-num']).toBeUndefined()
  })

  it('answers 502 when the device cannot be reached', async () => {
    const port = await closedPort()
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, {
      url: `http://127.0.0.1:${port}/hello`
    })
    expect(res.status).toBe(502)
    const body = (await res.json()) as { error: unknown }
    expect(typeof body.error).toBe('string')
    expect(body.error).not.toBe('')
  })
})

describe('POST /device-proxy to another Signal K server', () => {
  it("answers in the designer's words when that server refuses", async () => {
    const remote = await upstream({ status: 401, body: '{}' })
    cleanups.push(remote.close)
    mounted = await mount(dataDir)
    const r = await proxy(mounted.base, {
      url: `${remote.url}/plugins/signalk-espos-hmi/displays/salon/hello`
    })
    expect(r.status).toBe(401)
    const host = new URL(remote.url).host
    expect(await r.json()).toEqual({ error: `${host} refused this (401)` })
    expect(remote.seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      'GET /plugins/signalk-espos-hmi/displays/salon/hello',
      'POST /signalk/v1/access/requests'
    ])
  })

  it('sends its token there, and keeps one that is only short of admin', async () => {
    const remote = await upstream({ status: 403, body: '{}' })
    cleanups.push(remote.close)
    await fs.writeFile(
      path.join(dataDir, 'remote-access.json'),
      JSON.stringify({
        clientId: 'c',
        servers: { [remote.url]: { token: 'tok' } }
      })
    )
    mounted = await mount(dataDir)
    const r = await proxy(mounted.base, {
      url: `${remote.url}/plugins/signalk-espos-hmi/displays/salon/layout`,
      method: 'POST',
      body: {}
    })
    expect(r.status).toBe(403)
    expect(((await r.json()) as { error: string }).error).toContain('admin')
    expect(remote.seen).toHaveLength(1)
    expect(remote.seen[0]?.headers.authorization).toBe('Bearer tok')
  })
})

describe('POST /device-proxy through signalk-espos-manager', () => {
  const g = globalThis as { __signalk_esposManager?: unknown }
  afterEach(() => {
    delete g.__signalk_esposManager
  })

  it('sends a known panel through the broker, which adds the key', async () => {
    const panel = await upstream({ status: 200, body: Buffer.from('{}') })
    cleanups.push(panel.close)
    const calls: Array<{ url: string; method?: string }> = []
    g.__signalk_esposManager = {
      version: 1,
      request: async (
        url: string,
        init: { method?: string; headers?: Record<string, string> }
      ) => {
        calls.push({ url, method: init.method })
        return fetch(url, {
          ...init,
          headers: { ...init.headers, Authorization: 'Bearer k' }
        })
      }
    }
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, {
      url: `${panel.url}/layout`,
      method: 'POST',
      body: { schema: 1 }
    })
    expect(res.status).toBe(200)
    expect(calls).toEqual([{ url: `${panel.url}/layout`, method: 'POST' }])
    expect(panel.seen[0]?.headers.authorization).toBe('Bearer k')
    expect(panel.seen[0]?.body).toBe('{"schema":1}')
  })

  it('proxies directly when the broker does not know the host', async () => {
    const panel = await upstream({ status: 200, body: Buffer.from('{}') })
    cleanups.push(panel.close)
    g.__signalk_esposManager = { version: 1, request: async () => undefined }
    mounted = await mount(dataDir)
    const res = await proxy(mounted.base, { url: `${panel.url}/hello` })
    expect(res.status).toBe(200)
    expect(panel.seen).toHaveLength(1)
    expect(panel.seen[0]?.headers.authorization).toBeUndefined()
  })
})

describe('GET /devices', () => {
  type Handler = (req: Request, res: Response) => void | Promise<void>

  /** Record the handlers the plugin registers instead of serving them. */
  function captureRoutes(): {
    router: PluginRouter
    routes: Map<string, Handler>
  } {
    const routes = new Map<string, Handler>()
    const record = (method: string) => (route: string, handler: Handler) => {
      routes.set(`${method} ${route}`, handler)
    }
    // Only the three verbs the plugin uses; nothing else on the router is touched.
    const router = {
      get: record('GET'),
      put: record('PUT'),
      post: record('POST')
    }
    return { router: router as unknown as PluginRouter, routes }
  }

  function jsonSink(): {
    res: Response
    payload: () => unknown
    calls: () => number
  } {
    let payload: unknown
    let calls = 0
    const res = {
      json: (body: unknown) => {
        payload = body
        calls++
        return res
      }
    }
    return {
      res: res as unknown as Response,
      payload: () => payload,
      calls: () => calls
    }
  }

  interface Browse {
    sink: ReturnType<typeof jsonSink>
    browser: (typeof mdns.instances)[number]['browser']
    servers: (typeof mdns.instances)[number]['browser']
    secure: (typeof mdns.instances)[number]['browser']
    destroy: () => void
  }

  /** Start a /devices request against the fake mDNS and hand back the browsers. */
  function browse(): Browse {
    const { router, routes } = captureRoutes()
    const p = plugin(fakeApp(dataDir).app)
    if (!p.registerWithRouter)
      throw new Error('plugin has no registerWithRouter')
    p.registerWithRouter(router)
    const handler = routes.get('GET /devices')
    if (!handler) throw new Error('GET /devices not registered')
    const sink = jsonSink()
    void handler({} as Request, sink.res)
    const inst = mdns.instances.find((i) => i.type === 'signalk-player')
    const sk = mdns.instances.find((i) => i.type === 'signalk-http')
    const sks = mdns.instances.find((i) => i.type === 'signalk-https')
    if (!inst || !sk || !sks)
      throw new Error('route did not open every mDNS browser')
    return {
      sink,
      browser: inst.browser,
      servers: sk.browser,
      secure: sks.browser,
      destroy: inst.destroy
    }
  }

  const svc = (partial: Partial<Service>): Service => partial as Service

  beforeEach(() => {
    mdns.instances.length = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists panels that answered within the window, keyed by .local name', async () => {
    const { sink, browser } = browse()
    const panel = svc({
      name: 'espos-1a2b',
      host: 'espos-1a2b.local.',
      port: 8081,
      addresses: ['192.168.0.118'],
      txt: { fw: '1.2.3' }
    })
    browser.emitUp(panel)
    browser.emitUp(panel) // a repeat answer must not duplicate the entry
    expect(sink.calls()).toBe(0)

    await vi.advanceTimersByTimeAsync(1500)
    expect(sink.calls()).toBe(1)
    expect(sink.payload()).toEqual({
      devices: [
        {
          url: 'http://espos-1a2b.local:8081',
          name: 'espos-1a2b',
          txt: { fw: '1.2.3' }
        }
      ]
    })
  })

  it('leaves port 80 out of the url', async () => {
    const { sink, browser } = browse()
    browser.emitUp(
      svc({ name: 'espos-1a2b', host: 'espos-1a2b.local.', port: 80 })
    )
    await vi.advanceTimersByTimeAsync(1500)
    expect(sink.payload()).toEqual({
      devices: [{ url: 'http://espos-1a2b.local', name: 'espos-1a2b', txt: {} }]
    })
  })

  it('falls back to the first IPv4 address when there is no host', async () => {
    const { sink, browser } = browse()
    browser.emitUp(
      svc({ name: 'bare', port: 8081, addresses: ['fe80::1', '192.168.0.5'] })
    )
    await vi.advanceTimersByTimeAsync(1500)
    expect(sink.payload()).toEqual({
      devices: [{ url: 'http://192.168.0.5:8081', name: 'bare', txt: {} }]
    })
  })

  it('skips answers without a port or address', async () => {
    const { sink, browser } = browse()
    browser.emitUp(svc({ name: 'no-port', host: 'no-port.local' }))
    browser.emitUp(svc({ name: 'no-host', port: 8081 }))
    await vi.advanceTimersByTimeAsync(1500)
    expect(sink.payload()).toEqual({ devices: [] })
  })

  it('stops browsing and tears the instance down after the window', async () => {
    const { browser, servers, secure, destroy } = browse()
    await vi.advanceTimersByTimeAsync(1499)
    expect(browser.stop).not.toHaveBeenCalled()
    expect(destroy).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(browser.stop).toHaveBeenCalledTimes(1)
    expect(servers.stop).toHaveBeenCalledTimes(1)
    expect(secure.stop).toHaveBeenCalledTimes(1)
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it("adds another server's browser displays", async () => {
    const remote = await upstream({
      contentType: 'application/json',
      body: JSON.stringify({ displays: [{ id: 'salon', name: 'Salon' }] })
    })
    cleanups.push(remote.close)
    const port = Number(new URL(remote.url).port)
    const { sink, servers } = browse()
    // Named by host, with an address that is not this machine's.
    servers.emitUp(
      svc({ name: 'boat2', host: 'localhost', addresses: ['192.0.2.7'], port })
    )
    await vi.advanceTimersByTimeAsync(1500)
    await vi.waitFor(() => expect(sink.calls()).toBe(1))
    expect(sink.payload()).toEqual({
      devices: [
        {
          url: `http://localhost:${port}/plugins/signalk-espos-hmi/displays/salon`,
          name: `Salon (browser display)`,
          txt: {}
        }
      ]
    })
    expect(remote.seen[0]?.url).toBe('/plugins/signalk-espos-hmi/displays')
  })

  it('names a server that answered with an error', async () => {
    const remote = await upstream({ status: 500, body: '{}' })
    cleanups.push(remote.close)
    const port = Number(new URL(remote.url).port)
    const { sink, servers } = browse()
    servers.emitUp(
      svc({ name: 'boat2', host: 'localhost', addresses: ['192.0.2.7'], port })
    )
    await vi.advanceTimersByTimeAsync(1500)
    await vi.waitFor(() => expect(sink.calls()).toBe(1))
    expect(sink.payload()).toEqual({
      devices: [],
      failed: [`http://localhost:${port}`]
    })
  })

  it('offers a server that wants a login as an entry, without asking it', async () => {
    const remote = await upstream({ status: 401, body: '{}' })
    cleanups.push(remote.close)
    const port = Number(new URL(remote.url).port)
    const { sink, servers } = browse()
    servers.emitUp(
      svc({ name: 'boat2', host: 'localhost', addresses: ['192.0.2.7'], port })
    )
    await vi.advanceTimersByTimeAsync(1500)
    await vi.waitFor(() => expect(sink.calls()).toBe(1))
    expect(sink.payload()).toEqual({
      devices: [
        {
          url: `http://localhost:${port}/plugins/signalk-espos-hmi/displays`,
          name: 'Signal K server: connect to ask for access',
          txt: {}
        }
      ]
    })
    expect(remote.seen.map((r) => r.method)).toEqual(['GET'])
  })

  it('reaches a server over HTTPS when it offers both', async () => {
    const { sink, servers, secure } = browse()
    const boat2 = { name: 'boat2', host: 'localhost', addresses: ['192.0.2.7'] }
    // Port 9 (discard) answers nothing, so the scan names what it tried.
    servers.emitUp(svc({ ...boat2, port: 9 }))
    secure.emitUp(svc({ ...boat2, port: 9 }))
    servers.emitUp(svc({ ...boat2, port: 9 }))
    await vi.advanceTimersByTimeAsync(1500)
    await vi.waitFor(() => expect(sink.calls()).toBe(1))
    expect(sink.payload()).toEqual({
      devices: [],
      failed: ['https://localhost:9']
    })
  })

  it('keeps two servers on one host apart', async () => {
    const { sink, servers, secure } = browse()
    const host = { host: 'localhost', addresses: ['192.0.2.7'] }
    servers.emitUp(svc({ ...host, name: 'boat2', port: 9 }))
    servers.emitUp(svc({ ...host, name: 'test', port: 7 }))
    secure.emitUp(svc({ ...host, name: 'test', port: 9 }))
    await vi.advanceTimersByTimeAsync(1500)
    await vi.waitFor(() => expect(sink.calls()).toBe(1))
    const failed = (sink.payload() as { failed?: string[] }).failed
    expect([...(failed ?? [])].sort()).toEqual([
      'http://localhost:9',
      'https://localhost:9'
    ])
  })

  it('leaves this server out', async () => {
    const { sink, servers } = browse()
    servers.emitUp(svc({ name: 'me', addresses: ['127.0.0.1'], port: 3000 }))
    await vi.advanceTimersByTimeAsync(1500)
    expect(sink.payload()).toEqual({ devices: [] })
  })
})

describe('route access', () => {
  it('offers no fence and keeps no order on a server that gates no plugin route', async () => {
    const dir = await fs.mkdtemp(path.join(tmpdir(), 'hmi-nogate-'))
    const p = plugin(fakeApp(dir).app)
    const router = express.Router()
    p.registerWithRouter?.(router as PluginRouter)
    const server = express()
      .use(express.json())
      .use(PREFIX, router)
      .listen(0, '127.0.0.1')
    await new Promise<void>((resolve) => server.once('listening', resolve))
    try {
      const res = await fetch(`${listeningUrl(server)}${PREFIX}/layout/fence`, {
        method: 'POST',
        headers: { 'X-Save-Order': 'pageA:0' }
      })
      // the status the Designer reads as "no fence here"
      expect(res.status).toBe(404)
      // nor does a numbered save leave an order behind that would refuse
      // the page's own saves later
      const put = await fetch(`${listeningUrl(server)}${PREFIX}/layout`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Save-Order': 'pageA:5'
        },
        body: JSON.stringify({ schema: 1, widgets: [] })
      })
      expect(put.status).toBe(200)
      expect(await put.json()).toEqual({ ok: true })
      await expect(
        fs.stat(path.join(dir, 'layout-order.json'))
      ).rejects.toThrow()
    } finally {
      await closeServer(server)
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('opens the read routes to read-only users and keeps the writes admin-only', () => {
    const scoped: string[] = []
    const direct: string[] = []
    const record = (into: string[], method: string) => (route: string) => {
      into.push(`${method} ${route}`)
    }
    const router = {
      get: record(direct, 'GET'),
      put: record(direct, 'PUT'),
      post: record(direct, 'POST'),
      access: (level: string) => {
        expect(level).toBe('readonly')
        return {
          get: record(scoped, 'GET'),
          put: record(scoped, 'PUT'),
          post: record(scoped, 'POST')
        }
      }
    }
    const p = plugin(fakeApp(tmpdir()).app)
    p.registerWithRouter?.(router as unknown as PluginRouter)
    expect(scoped.sort()).toEqual([
      'GET /devices',
      'GET /layout',
      'GET /status'
    ])
    expect(direct.sort()).toEqual([
      'POST /device-proxy',
      'POST /layout/fence',
      'PUT /layout'
    ])
  })
})
