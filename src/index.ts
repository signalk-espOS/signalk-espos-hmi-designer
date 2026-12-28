import type { Plugin, PluginRouter, ServerAPI } from '@signalk/server-api'
import type { Request, Response } from 'express'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { Bonjour, type Service } from 'bonjour-service'
import {
  CertChangedError,
  HMI_DISPLAYS,
  RemoteAccess,
  adminMessage,
  approveMessage,
  hmiOrigin,
  localAddresses,
  originOf,
  type RemoteScan
} from './remote.js'

/** How long a scan waits for other servers to list their displays. */
const REMOTE_SCAN_MS = 5000

/** A cockpit panel found on the LAN via mDNS. */
interface DiscoveredDevice {
  url: string
  name: string
  txt: Record<string, string>
}

// The npm package was renamed to signalk-espos-hmi-designer; the plugin id
// stays so existing installs keep their saved layout and settings.
const PLUGIN_ID = 'signalk-hmi-designer'
const LAYOUT_FILE = 'layout.json'
// The save order per designer page, kept beside the layout so a restart
// does not let a save the plugin held back land.
const ORDER_FILE = 'layout-order.json'
// The pages whose order is kept, the ones that saved last; a page drops out
// only after this many others saved since, long after any save of it could
// still be on its way. Counted, not timed, so a clock step drops nothing.
const ORDER_PAGES = 1000
// how long a read of the layout waits for queued saves before it reads anyway
const READ_WAIT_MS = 10_000

/**
 * signalk-espos-manager's device broker (its src/broker/), present while
 * that plugin runs. Looked up per request: it comes and goes with the
 * manager, and a server without it proxies directly as before.
 */
interface EsposDeviceBroker {
  readonly version: number
  request(
    url: string,
    init?: {
      method?: string
      headers?: Record<string, string>
      body?: string
      signal?: AbortSignal
    }
  ): Promise<globalThis.Response | undefined>
}

function esposBroker(): EsposDeviceBroker | undefined {
  const b = (globalThis as { __signalk_esposManager?: unknown })
    .__signalk_esposManager as EsposDeviceBroker | undefined
  return b?.version === 1 && typeof b.request === 'function' ? b : undefined
}

interface ProxyBody {
  url?: unknown
  body?: unknown
  method?: unknown
  headers?: unknown
}

/**
 * The base URL of an mDNS answer. Prefers the .local name: it survives a
 * DHCP lease change, whereas the address does not. Falls back to the
 * first IPv4.
 */
function serviceHost(svc: Service): string | undefined {
  return svc.host ?? svc.addresses?.find((a: string) => a.includes('.'))
}

function serviceUrl(
  svc: Service,
  scheme: 'http' | 'https' = 'http'
): string | undefined {
  const host = serviceHost(svc)
  if (!host || !svc.port) return undefined
  const name = host.replace(/\.$/, '')
  const plain = scheme === 'http' ? 80 : 443
  return svc.port === plain
    ? `${scheme}://${name}`
    : `${scheme}://${name}:${svc.port}`
}

/**
 * Whether an mDNS answer is this host. Compared by address only: behind
 * TLS, a reverse proxy or a port mapping the port a request arrives on
 * need not be the one Signal K advertises.
 */
function isThisHost(svc: Service): boolean {
  const mine = localAddresses()
  return (svc.addresses ?? []).some((a: string) => mine.has(a))
}

/** `p`, or `fallback` once `ms` have passed. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      () => {
        clearTimeout(t)
        resolve(fallback)
      }
    )
  })
}

/** The designer numbers its saves per page, so one it gave up on that
 *  arrives after a later one was stored cannot replace it. */
function saveOrder(req: Request): { page: string; seq: number } | undefined {
  const m = /^([\w-]{1,64}):(\d{1,15})$/.exec(req.get('X-Save-Order') ?? '')
  if (!m?.[1] || !m[2]) return undefined
  return { page: m[1], seq: Number(m[2]) }
}

/**
 * SignalK plugin entry for the HMI Designer webapp.
 *
 * The plugin itself is mostly a thin shell: SignalK serves the
 * compiled React webapp from public/, and this entrypoint exposes a
 * couple of REST helpers under /plugins/signalk-hmi-designer/ that
 * the webapp uses:
 *
 *   GET  /status           — liveness; included so the appstore badge
 *                            shows the plugin as "running".
 *   POST /device-proxy     — forwards a request to a target device on
 *                            the local network. Used by the designer to
 *                            POST /layout to discovered devices without
 *                            tripping browser CORS, and to GET /hello
 *                            for capability discovery.
 *
 *   GET  /devices          — browses mDNS for panels, and for other
 *                            Signal K servers whose signalk-espos-hmi
 *                            displays the designer can push to.
 *
 *   GET/PUT /layout        — the saved layout; saves are stored in the
 *                            order each page sent them (X-Save-Order).
 *   POST /layout/fence     — refuses the saves a page sent so far, before
 *                            it reads the saved layout.
 */
const plugin = (app: ServerAPI): Plugin => {
  const remote = new RemoteAccess(() => app.getDataDirPath())
  let layoutWrites: Promise<void> = Promise.resolve()
  // The highest save number per designer page (X-Save-Order) that was
  // stored or fenced; a save numbered at or below it is refused. Kept on
  // disk, in the order the pages last saved, for the last ORDER_PAGES
  // pages: dropping one sooner would let a save it holds back land.
  let savedOrder: Map<string, number> | undefined
  // Pages whose save was numbered but whose layout was not yet stored (a
  // stop in between leaves them so): kept, so the saves they refuse stay
  // refused, but not counted among the pages kept, so they cost no other
  // page its place.
  let openPages = new Set<string>()
  const orderFile = (): string => path.join(app.getDataDirPath(), ORDER_FILE)
  const loadOrder = async (): Promise<Map<string, number>> => {
    if (savedOrder) return savedOrder
    const loaded = new Map<string, number>()
    const open = new Set<string>()
    let text: string | undefined
    try {
      text = await fs.readFile(orderFile(), 'utf8')
    } catch (err) {
      // a read that failed is no empty order: left unset, the next save
      // tries again and stores nothing meanwhile
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    if (text !== undefined) {
      const raw = JSON.parse(text) as unknown
      const bad = (): Error => new Error(`${ORDER_FILE} holds no save order`)
      if (Array.isArray(raw)) {
        for (const e of raw as unknown[]) {
          if (
            !Array.isArray(e) ||
            typeof e[0] !== 'string' ||
            typeof e[1] !== 'number'
          )
            throw bad()
          loaded.set(e[0], e[1])
          if (e[2] === 1) open.add(e[0])
        }
      } else if (typeof raw === 'object' && raw !== null) {
        // the first form, { page: { seq, at } }, from before the count
        for (const [page, v] of Object.entries(raw)) {
          const seq = (v as { seq?: unknown } | null)?.seq
          if (typeof seq !== 'number') throw bad()
          loaded.set(page, seq)
        }
      } else throw bad()
    }
    savedOrder = loaded
    openPages = open
    return loaded
  }
  const writeOrder = async (
    next: Map<string, number>,
    open: Set<string>
  ): Promise<void> => {
    const dir = app.getDataDirPath()
    await fs.mkdir(dir, { recursive: true })
    const tmp = `${orderFile()}.tmp`
    // an older plugin reads the first two fields and ignores the mark
    const rows = [...next].map(([p, n]) => (open.has(p) ? [p, n, 1] : [p, n]))
    await fs.writeFile(tmp, JSON.stringify(rows))
    await fs.rename(tmp, orderFile())
    savedOrder = next
    openPages = open
  }
  // The oldest pages go first, open ones aside: those are not counted.
  const trimmed = (
    order: Map<string, number>,
    open: Set<string>
  ): Map<string, number> => {
    const next = new Map(order)
    let counted = [...next.keys()].filter((p) => !open.has(p)).length
    for (const p of next.keys()) {
      if (counted <= ORDER_PAGES) break
      if (open.has(p)) continue
      next.delete(p)
      counted--
    }
    return next
  }
  // Sets a page's number and writes the order out; the page moves to the
  // end, as the one that saved last. `trim: false` is for a save whose
  // layout is not written yet: the page stays open, and the oldest page is
  // dropped only once that layout is in place (closeOrder), so a stop in
  // between costs no other page its place.
  const setOrder = async (
    page: string,
    seq: number,
    trim = true
  ): Promise<void> => {
    const next = new Map(await loadOrder())
    next.delete(page)
    next.set(page, seq)
    const open = new Set(openPages)
    if (trim) open.delete(page)
    else open.add(page)
    await writeOrder(trim ? trimmed(next, open) : next, open)
  }
  return {
    id: PLUGIN_ID,
    name: 'HMI Designer',
    description:
      'Drag-and-drop designer for runtime-rendering HMI display devices',

    schema: () => ({
      type: 'object',
      properties: {}
    }),

    start: () => {
      app.setPluginStatus('Running')
    },

    stop: () => {
      app.setPluginStatus('Stopped')
    },

    registerWithRouter(router: PluginRouter) {
      // Anyone allowed to read the server may browse for panels and open
      // the saved layout; saving it and talking to a panel stay admin-only.
      // Servers before 2.34 have no access() and gate no plugin route.
      const gated = typeof router.access === 'function'
      const readable = gated ? router.access('readonly') : router
      // Browse the LAN for cockpit panels so the webapp does not have to
      // guess a hostname. Devices advertise `_signalk-player._tcp`;
      // espOS names them per-MAC (espos-<mac4>), so no hardcoded default
      // can be right and a typed URL goes stale the moment a panel is
      // reflashed or replaced.
      readable.get('/devices', (_req: Request, res: Response) => {
        const bonjour = new Bonjour()
        const found = new Map<string, DiscoveredDevice>()
        // Other Signal K servers on the LAN may run signalk-espos-hmi
        // with displays of their own. A server with SSL on advertises both
        // services under one instance name, and HTTPS keeps the
        // designer's token off the wire; two servers on one host stay two.
        const plain = new Map<string, string>()
        const secure = new Map<string, string>()
        const skBrowsers = (['http', 'https'] as const).map((scheme) => {
          const b = bonjour.find({ type: `signalk-${scheme}`, protocol: 'tcp' })
          b.on('up', (svc) => {
            const url = serviceUrl(svc, scheme)
            const host = serviceHost(svc)
            if (!url || !host || isThisHost(svc)) return
            const key = `${host}\n${svc.name ?? ''}`
            ;(scheme === 'https' ? secure : plain).set(key, originOf(url))
          })
          return b
        })
        const browser = bonjour.find({
          type: 'signalk-player',
          protocol: 'tcp'
        })
        browser.on('up', (svc) => {
          const url = serviceUrl(svc)
          if (!url) return
          found.set(url, {
            url,
            name: svc.name ?? serviceHost(svc) ?? url,
            txt: (svc.txt ?? {}) as Record<string, string>
          })
        })
        // mDNS is lossy and answers trickle in; give responders a moment,
        // then return whatever answered rather than holding the request.
        setTimeout(() => {
          browser.stop()
          for (const b of skBrowsers) b.stop()
          bonjour.destroy()
          const servers = new Set(secure.values())
          for (const [key, origin] of plain) {
            if (!secure.has(key)) servers.add(origin)
          }
          if (servers.size === 0) {
            res.json({ devices: [...found.values()] })
            return
          }
          // A slow or broken server must not hold back what answered.
          void Promise.all(
            [...servers].map(async (origin) => ({
              origin,
              ...(await within<RemoteScan>(
                remote.displays(origin),
                REMOTE_SCAN_MS,
                { displays: [], status: 'failed' }
              ))
            }))
          ).then((answers) => {
            const devices = [...found.values()]
            const limited: string[] = []
            const failed: string[] = []
            for (const a of answers) {
              devices.push(...a.displays)
              // Asking a server for admin is the user's call, not the
              // scan's: in a marina the LAN is shared with other boats.
              // Connecting to this entry asks (see /device-proxy).
              if (a.status === 'locked') {
                devices.push({
                  url: `${a.origin}${HMI_DISPLAYS}`,
                  name: 'Signal K server: connect to ask for access',
                  txt: {}
                })
              }
              if (a.status === 'limited') limited.push(a.origin)
              if (a.status === 'failed') failed.push(a.origin)
            }
            res.json({
              devices,
              ...(limited.length ? { limited } : {}),
              ...(failed.length ? { failed } : {})
            })
          })
        }, 1500)
      })

      readable.get('/status', (_req: Request, res: Response) => {
        res.json({ ok: true, plugin: PLUGIN_ID })
      })

      // Layout persistence — stored in the plugin's private data dir
      // so the webapp can reload its last-pushed layout after a
      // browser refresh.
      readable.get('/layout', async (_req: Request, res: Response) => {
        // after the saves already accepted, so a read never returns a copy
        // one of them is about to replace; bounded, so a stalled write
        // does not keep the saved copy from being read
        const caughtUp = await within(
          layoutWrites.then(() => true),
          READ_WAIT_MS,
          false
        )
        // past the wait the copy on disk is still sent, as it may be the
        // one thing worth seeing, but marked: a save ahead of the read may
        // yet replace it, so the page must not take it as current
        if (!caughtUp) res.set('X-Layout-Pending', '1')
        // a cached answer revalidated later would keep the mark, or drop it
        res.set('Cache-Control', 'no-store')
        try {
          const file = path.join(app.getDataDirPath(), LAYOUT_FILE)
          const data = await fs.readFile(file, 'utf-8')
          res.type('application/json').send(data)
        } catch (err) {
          const e = err as NodeJS.ErrnoException
          if (e.code === 'ENOENT') {
            res.status(404).json({ error: 'no layout saved yet' })
            return
          }
          // The file system's message names server paths, and anyone who
          // can read the layout sees this answer.
          app.error(`could not read ${LAYOUT_FILE}: ${e.message}`)
          res.status(500).json({ error: 'could not read the saved layout' })
        }
      })

      router.put('/layout', async (req: Request, res: Response) => {
        if (!req.body || typeof req.body !== 'object') {
          res
            .status(400)
            .json({ error: 'body must be JSON object', stored: false })
          return
        }
        const body = JSON.stringify(req.body)
        // Only where the server gates plugin writes: elsewhere anyone could
        // number a save after a page's and shut that page out for good, as
        // with the fence below
        const order = gated ? saveOrder(req) : undefined
        // One write at a time, in the order the saves arrive: two at once
        // would share the temporary file.
        let superseded = false
        const write = layoutWrites.then(async () => {
          let before: Map<string, number> | undefined
          let beforeOpen = openPages
          if (order) {
            before = await loadOrder()
            beforeOpen = openPages
            const known = before.get(order.page)
            if (known !== undefined && order.seq <= known) {
              superseded = true
              return
            }
            // written before the layout, so no save it refuses can land
            // after a restart
            await setOrder(order.page, order.seq, false)
          }
          const dir = app.getDataDirPath()
          const file = path.join(dir, LAYOUT_FILE)
          const tmp = `${file}.tmp`
          try {
            await fs.mkdir(dir, { recursive: true })
            await fs.writeFile(tmp, body)
            await fs.rename(tmp, file)
          } catch (err) {
            // nothing was stored, so the order goes back as it was (a page
            // it dropped included) and an earlier save of the page may
            // still land; if even this fails, the order stays as written
            if (before)
              await writeOrder(before, beforeOpen).catch((e: Error) => {
                app.error(`could not write ${ORDER_FILE}: ${e.message}`)
              })
            throw err
          }
          // only a numbered save loaded the order; one without a number
          // must not fail over a file it never needed, once it is stored
          const kept = order ? savedOrder : undefined
          if (order && kept) {
            const open = new Set(openPages)
            open.delete(order.page)
            // the save is stored; a page left open and a list one page too
            // long until the next write are safe, so a failure here only
            // waits for that one
            await writeOrder(trimmed(kept, open), open).catch((e: Error) => {
              app.error(`could not write ${ORDER_FILE}: ${e.message}`)
            })
          }
        })
        layoutWrites = write.catch(() => undefined)
        try {
          await write
          if (superseded) {
            res.status(409).json({
              error:
                'refused to keep the order: a later save from this page, or a Load, came first',
              stored: false
            })
            return
          }
          // tells the page the order was held, which an older plugin does not
          res.json(order ? { ok: true, ordered: true } : { ok: true })
        } catch (err) {
          // nothing replaced the saved file: the rename is the last step
          // the file system's message names server paths
          app.error(`could not store the layout: ${(err as Error).message}`)
          res
            .status(500)
            .json({ error: 'could not store the layout', stored: false })
        }
      })

      // A page whose save got no answer asks for every save it sent so far
      // to be refused from now on, so it can read the saved layout without
      // one of them landing after the read. In turn with the writes, so a
      // save already queued is stored or refused before this answers.
      // A fence makes the plugin refuse, for good, the saves a page sent
      // before it, so it is offered only where the server gates writes to
      // plugin routes (2.34+, with access()): elsewhere anyone could shut a
      // page out. There a Load goes ahead unfenced and says so.
      if (gated) {
        router.post('/layout/fence', async (req: Request, res: Response) => {
          const order = saveOrder(req)
          if (!order) {
            res.status(400).json({ error: 'X-Save-Order must be <page>:<n>' })
            return
          }
          const fence = layoutWrites.then(async () => {
            const known = (await loadOrder()).get(order.page)
            // written even when nothing rises, so the page moves to the
            // newest end and is the last one to be dropped
            await setOrder(
              order.page,
              known === undefined ? order.seq : Math.max(known, order.seq)
            )
          })
          layoutWrites = fence.catch(() => undefined)
          try {
            await fence
            res.json({ ok: true })
          } catch (err) {
            // the file system's message names server paths
            app.error(
              `could not write ${ORDER_FILE}: ${(err as Error).message}`
            )
            res.status(500).json({ error: 'could not keep the save order' })
          }
        })
      } else {
        // answered here rather than left to the server, so the page is
        // sure to read it as "no fence" and go on with its Load
        router.post('/layout/fence', (_req: Request, res: Response) => {
          res
            .status(404)
            .json({ error: 'this server does not gate plugin writes' })
        })
      }

      // Forward arbitrary GET/POST to a device on the local network.
      // The webapp can't talk to a device directly because the browser
      // sees that as a cross-origin call. Sending it via the SK server
      // origin keeps everything same-origin and inherits SK auth. A panel
      // that signalk-espos-manager knows is reached through the manager,
      // which adds the panel's API key; the key never reaches this plugin.
      router.post('/device-proxy', async (req: Request, res: Response) => {
        const b = (req.body ?? {}) as ProxyBody
        if (typeof b.url !== 'string') {
          res.status(400).json({ error: 'url required' })
          return
        }
        const url = b.url
        // NOTE: the target is NOT restricted to private addresses -- this
        // parses the URL to catch typos and rejects non-http(s) schemes, but
        // any reachable host is forwarded to. The proxy runs with the SK
        // server's network position and inherits its auth, so an authenticated
        // webapp user can reach anything the server can. That was already true
        // for GET/POST; PUT raises the stakes because it can change state.
        // An allowlist of discovered panels would close this.
        let parsed: URL
        try {
          parsed = new URL(url)
        } catch {
          res.status(400).json({ error: 'invalid url' })
          return
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          res.status(400).json({ error: 'only http(s) supported' })
          return
        }

        const method =
          typeof b.method === 'string' ? b.method.toUpperCase() : 'GET'
        // PUT is here for espOS's config API (/api/v1/config), which the
        // brightness control writes to; the device's layout API uses POST.
        if (method !== 'GET' && method !== 'POST' && method !== 'PUT') {
          res.status(400).json({ error: 'method must be GET, POST or PUT' })
          return
        }

        const headers: Record<string, string> = { Accept: 'application/json' }
        if (b.headers && typeof b.headers === 'object') {
          for (const [k, v] of Object.entries(
            b.headers as Record<string, unknown>
          )) {
            if (typeof v === 'string') headers[k] = v
          }
        }

        const init: RequestInit = { method, headers }
        if (method === 'POST' || method === 'PUT') {
          const payload =
            typeof b.body === 'string' ? b.body : JSON.stringify(b.body ?? {})
          init.body = payload
          if (!('Content-Type' in headers))
            headers['Content-Type'] = 'application/json'
        }

        try {
          const controller = new AbortController()
          // 30s timeout: device's /layout apply budget is 10s and
          // /screenshot can take up to 6s; allow a healthy margin
          // for the upstream + buffered response so an in-flight
          // apply that just exceeded the device-side budget can
          // still propagate its 504 back to the browser rather
          // than abort here first.
          const t = setTimeout(() => controller.abort(), 30_000)
          init.signal = controller.signal
          let upstream: globalThis.Response | undefined
          // A browser display on another Signal K server: the designer's
          // own access there, not the panel broker.
          const hmi = hmiOrigin(url)
          const token = hmi ? await remote.token(hmi) : undefined
          const broker = hmi ? undefined : esposBroker()
          if (broker) {
            try {
              upstream = await broker.request(url, {
                method,
                headers,
                body: typeof init.body === 'string' ? init.body : undefined,
                signal: controller.signal
              })
            } catch (err) {
              // The panel itself not answering is the answer; a manager
              // failing for any other reason must not cut the designer off.
              if (controller.signal.aborted) throw err
              const msg = err instanceof Error ? err.message : String(err)
              app.debug(`espos-manager could not send ${url}: ${msg}`)
            }
          }
          if (hmi) {
            try {
              upstream = await remote.fetch(url, init, { auth: true })
            } catch (err) {
              if (!(err instanceof CertChangedError)) throw err
              clearTimeout(t)
              // The access there is gone; ask the server as it is now.
              const asked = await remote.request(hmi)
              res.status(401).json({
                error: asked
                  ? `${err.message}: ${approveMessage(hmi)}`
                  : err.message
              })
              return
            }
          }
          upstream ??= await fetch(url, init)
          if (hmi && (upstream.status === 401 || upstream.status === 403)) {
            clearTimeout(t)
            // The refusal's body is not read: release the connection.
            controller.abort()
            // A token that works but carries too little: asking again
            // would only pile up requests there.
            if (token && upstream.status === 403) {
              res.status(403).json({ error: adminMessage(hmi) })
              return
            }
            if (token) await remote.forget(hmi, token)
            const asked = await remote.request(hmi)
            res.status(401).json({
              error: asked
                ? approveMessage(hmi)
                : `${new URL(hmi).host} refused this (${upstream.status})`
            })
            return
          }
          // Read as a Buffer so binary responses (BMP screenshots etc)
          // pass through unmangled. The timeout covers the body too: a
          // screenshot can stall after its headers.
          const body = Buffer.from(await upstream.arrayBuffer())
          clearTimeout(t)
          res.status(upstream.status)
          const ct = upstream.headers.get('content-type')
          if (ct) res.setHeader('content-type', ct)
          res.send(body)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          res.status(502).json({ error: msg })
        }
      })
    }
  }
}

export default plugin
