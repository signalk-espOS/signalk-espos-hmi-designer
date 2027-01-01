// Pixel-perfect canvas preview backed by LVGL compiled to WebAssembly.
// The wasm module IS the firmware's widget_factory.cpp, so what renders
// here is bit-identical to what the panel draws — same arc rendering,
// same Montserrat fonts, same theme.
//
// Lazy-loaded: the wasm bundle is ~1.3 MB and only fetched when the
// user actually picks WASM preview mode. The first `<WasmCanvas>`
// mount kicks off the dynamic import; subsequent mounts reuse the
// cached module.
//
// One-screen surface: this component renders the active screen's
// widgets only. Screen switches in the designer call back into the
// wasm bridge with the new screen's widget list.

import React, { useEffect, useRef, useState } from 'react'
import {
  PANEL_SCREEN,
  parseTabIconArt,
  resolvePanelTheme,
  type TabIconArt,
  type Layout,
  type PanelThemeMode,
  type Screen
} from './schema'
import type { MetaZone, NotificationRow } from './api'
import type { SkValue } from './skStream'
import { type ChartModule, createChartFeed } from './chartFeed'
import {
  resizeWasmDisplay,
  type DisplaySize,
  type ResizableWasm
} from './wasmResize'

// Shape of the bound emscripten module we use. We only declare what
// we actually touch — the rest stays opaque so unrelated emscripten
// API changes don't ripple into TypeScript build errors here.
interface JlpWasmModule extends ResizableWasm, ChartModule {
  _jlp_init: (w: number, h: number) => number
  _jlp_apply_layout: (jsonPtr: number) => number
  _jlp_set_value_float: (pathPtr: number, v: number) => void
  _jlp_set_value_int: (pathPtr: number, v: number) => void
  _jlp_set_value_bool: (pathPtr: number, v: number) => void
  /** Bundles from before the helm widgets lack it. */
  _jlp_set_value_string?: (pathPtr: number, textPtr: number) => void
  _jlp_set_path_meta: (pathPtr: number, metaJsonPtr: number) => void
  _jlp_set_notifications: (snapshotJsonPtr: number) => void
  /** Missing from bundles built before the panel themes. */
  _jlp_set_theme?: (modePtr: number) => number
  /** The kinds and fields this bundle renders; missing from old ones. */
  _jlp_widget_catalog?: () => number
  /** The tab icons' artwork as JSON; missing from bundles before them. */
  _jlp_icons?: () => number
  _malloc: (n: number) => number
  _free: (p: number) => void
  stringToUTF8: (str: string, ptr: number, maxBytes: number) => void
  lengthBytesUTF8: (str: string) => number
  UTF8ToString: (ptr: number) => string
}

// Module-level singleton: the wasm runtime is global (one lv_disp,
// one canvas binding). Re-mounting the component just re-points the
// canvas; we don't tear LVGL down between mounts.
let modulePromise: Promise<JlpWasmModule> | null = null
let bundleKinds: ReadonlySet<string> | null | undefined

/** The kinds the loaded bundle renders, or null when it cannot say. */
function rendererKinds(mod: JlpWasmModule): ReadonlySet<string> | null {
  if (bundleKinds !== undefined) return bundleKinds
  bundleKinds = null
  const cat = mod._jlp_widget_catalog
  if (cat) {
    try {
      const parsed: unknown = JSON.parse(mod.UTF8ToString(cat()))
      if (parsed && typeof parsed === 'object')
        bundleKinds = new Set(Object.keys(parsed))
    } catch {
      bundleKinds = null
    }
  }
  return bundleKinds
}
let currentCanvas: HTMLCanvasElement | null = null
let inited = false
// The LVGL display size, from jlp_init and every jlp_resize since.
const wasmSize: DisplaySize = { w: 0, h: 0 }

const loadModule = async (
  canvas: HTMLCanvasElement
): Promise<JlpWasmModule> => {
  currentCanvas = canvas
  if (modulePromise) return modulePromise
  modulePromise = (async () => {
    // Vite copies /public/wasm/* into the build output verbatim. At
    // runtime the file sits next to index.html (when served by the
    // signalk-server) under /signalk-espos-hmi-designer/wasm/.
    // The base path is derived from the document so it works both in
    // `npm run dev` and in production. No bare relative string may reach
    // the import: Vite 8.3.5 tries to resolve one at build time despite
    // @vite-ignore, and the file only exists in public/.
    const base = new URL(
      './wasm/jlp_wasm.js',
      typeof document !== 'undefined' ? document.baseURI : 'file:///'
    ).href
    const imported = (await import(/* @vite-ignore */ base)) as {
      default: (opts: unknown) => Promise<JlpWasmModule>
    }
    // The chart widget asks for tiles only after jlp_init, by when the
    // module is set.
    let loaded: JlpWasmModule | null = null
    const chart = createChartFeed(() => loaded)
    const mod = await imported.default({
      canvas,
      jlpTile: (c: string, t: string, z: number, x: number, y: number) =>
        chart.jlpTile(c, t, z, x, y),
      jlpTargets: (rangeM: number) => chart.jlpTargets(rangeM),
      // Restrict SDL2's keyboard + mouse capture to the canvas
      // element. By default the emscripten SDL2 port installs key
      // listeners on the document, which swallows every key on the
      // page — typing in the inspector inputs stops working, F12 +
      // Ctrl-Shift-R get intercepted, etc. Setting these targets
      // BEFORE module init scopes capture to the canvas only.
      // pointer-events: none on the canvas means the canvas itself
      // never gets focus, so LVGL won't receive UI input from the
      // page either — but that's fine, the designer drives LVGL via
      // the jlp_apply_layout / jlp_set_value_* bridge, not via
      // keyboard or mouse.
      keyEventTarget: canvas,
      mouseEventTarget: canvas,
      print: (s: string) => console.warn('[jlp-wasm]', s),
      printErr: (s: string) => console.error('[jlp-wasm]', s)
    })
    loaded = mod
    return mod
  })()
  return modulePromise
}

// Helper: round-trip a JS string through wasm heap to a const char*.
const withCString = <T,>(
  mod: JlpWasmModule,
  s: string,
  fn: (ptr: number) => T
): T => {
  const len = mod.lengthBytesUTF8(s) + 1
  const ptr = mod._malloc(len)
  try {
    mod.stringToUTF8(s, ptr, len)
    return fn(ptr)
  } finally {
    mod._free(ptr)
  }
}

const applyScreen = (
  mod: JlpWasmModule,
  screen: Screen,
  theme: Layout['theme'],
  statusOverlay: boolean
): string | null => {
  // Wrap the single screen into the top-level layout shape the
  // wasm bridge expects. The theme rides along so the preview paints
  // the same background and default colours as the panel; a bundle
  // built before the entry point learned about it ignores the block.
  // status_overlay moves the page below the panel's status strip.
  const doc = {
    schema: 1,
    name: 'designer',
    status_overlay: statusOverlay,
    ...(theme ? { theme } : {}),
    screens: [screen]
  }
  const json = JSON.stringify(doc)
  const errStr = withCString(mod, json, (p) => {
    const errPtr = mod._jlp_apply_layout(p)
    return mod.UTF8ToString(errPtr)
  })
  return errStr || null
}

// Push SK meta (zones + description) for every path the designer
// has fetched so the wasm zone_registry can color widgets the same
// way the device does. Meta is per-path keyed; pushing the same
// path twice just overwrites in-place. Cheap enough to call before
// every layout apply (a typical helm has well under 50 bound
// paths).
const pushAllMeta = (
  mod: JlpWasmModule,
  zonesMap?: Map<string, MetaZone[]>,
  descMap?: Map<string, string>
): void => {
  const seen = new Set<string>()
  zonesMap?.forEach((_, p) => seen.add(p))
  descMap?.forEach((_, p) => seen.add(p))
  for (const path of seen) {
    const meta: { zones?: MetaZone[]; description?: string } = {}
    const z = zonesMap?.get(path)
    if (z && z.length > 0) meta.zones = z
    const d = descMap?.get(path)
    if (d) meta.description = d
    const json = JSON.stringify(meta)
    withCString(mod, path, (pathPtr) => {
      withCString(mod, json, (metaPtr) => {
        mod._jlp_set_path_meta(pathPtr, metaPtr)
      })
    })
  }
}

// Replace the wasm notifications snapshot in one shot. The wasm
// bridge diffs against its current set so removals propagate
// (cleared notifications drop out of the list widget). Safe to
// call before layout apply: the registry survives applies, and
// the list widget reads from it at build time.
const pushNotifications = (
  mod: JlpWasmModule,
  rows?: NotificationRow[]
): void => {
  const arr = rows ?? []
  const json = JSON.stringify(arr)
  withCString(mod, json, (p) => mod._jlp_set_notifications(p))
}

// Push every known SK value into the wasm subject registry. MUST be
// called AFTER applyScreen — the subjects only exist once widget
// builders ran get_or_create during the layout build. Routes each
// value to the typed setter that matches what the bridge expects
// for its subject kind (which the designer doesn't directly know;
// we use the JS value's runtime type as a proxy, matching how
// SubjectKind is chosen by each build_*).
const pushAllValues = (
  mod: JlpWasmModule,
  values?: Map<string, SkValue>
): void => {
  if (!values || values.size === 0) return
  for (const [path, v] of values) {
    if (v === null || v === undefined) continue
    withCString(mod, path, (pathPtr) => {
      if (typeof v === 'boolean') {
        mod._jlp_set_value_bool(pathPtr, v ? 1 : 0)
      } else if (typeof v === 'number') {
        // Arc / bar / range widgets use float subjects; toggles use
        // int subjects (the typed setters are no-ops if the subject
        // kind doesn't match, so it's safe to call both).
        mod._jlp_set_value_float(pathPtr, v)
        mod._jlp_set_value_int(pathPtr, Math.round(v))
      } else if (typeof v === 'string' && mod._jlp_set_value_string) {
        // The autopilot's state, mode and available actions.
        const set = mod._jlp_set_value_string
        withCString(mod, v, (textPtr) => set(pathPtr, textPtr))
      }
    })
  }
}

export interface WasmCanvasProps {
  layout: Layout
  activeIdx: number
  /** Width/height of the device — matches the device's /hello.display. */
  displayW: number
  displayH: number
  /** When false, the canvas hides itself but the wasm module stays
   *  initialized and bound to this DOM element. Toggling back to
   *  true shows the most recent LVGL render instantly — without
   *  this, switching mirror→WASM would unmount the canvas and lose
   *  the SDL binding for the rest of the session (emscripten SDL
   *  binds to one DOM canvas at module init; you can't rebind to a
   *  new element). */
  visible: boolean
  /** SK zone metadata per bound path. Pushed into the wasm bridge so
   *  the LVGL widgets render with the same per-state colors the
   *  device shows. Zones live in raw units. */
  pathZones?: Map<string, MetaZone[]>
  /** Optional per-path SK description (used by label widgets that
   *  prefer the human-readable name over the raw value). */
  pathDescriptions?: Map<string, string>
  /** Live SK values per bound path. Pushed into the wasm subject
   *  registry so widgets show real readings (arc fills, bar levels,
   *  toggle state, label text) instead of defaults. */
  skValues?: Map<string, SkValue>
  /** Flat snapshot of the device-known notifications. Pushed into
   *  the wasm notifications registry so list widgets render the
   *  same rows the device's list shows. Empty / undefined means
   *  "no notifications" — the wasm registry will clear. */
  notifications?: NotificationRow[]
  /** Panel theme to preview: `auto` follows the layout's `theme.mode`,
   *  the others override it the way the panel's own setting does. */
  panelTheme?: PanelThemeMode
  /** Called with status / error strings so the toolbar can surface them. */
  onStatus?: (msg: string) => void
  /** Called once the bundle is loaded with its tab icon artwork, by
   *  name; empty when the bundle has none. */
  onIconArt?: (art: Map<string, TabIconArt>) => void
  /** Shown size relative to the device, set through the canvas's CSS
   *  size. A CSS transform on an ancestor instead throws off the SDL
   *  WebGL output, which reads the element's on-screen box. */
  cssScale?: number
}

export function WasmCanvas({
  layout,
  activeIdx,
  displayW,
  displayH,
  pathZones,
  pathDescriptions,
  skValues,
  notifications,
  visible,
  panelTheme = 'auto',
  onStatus,
  onIconArt,
  cssScale = 1
}: WasmCanvasProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [modReady, setModReady] = useState<JlpWasmModule | null>(null)
  // Kept so the apply status does not hide that the preview has the
  // wrong size.
  const sizeWarning = useRef<string | null>(null)

  // First mount → kick off the wasm load, then init LVGL once the
  // module resolves. Subsequent mounts (e.g. mode toggling) reuse
  // the already-loaded module.
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    let cancelled = false
    onStatus?.('loading wasm…')
    loadModule(c)
      .then((mod) => {
        if (cancelled) return
        if (!inited) {
          const rc = mod._jlp_init(displayW, displayH)
          if (rc !== 0) {
            onStatus?.(`init failed: ${rc}`)
            return
          }
          inited = true
          wasmSize.w = displayW
          wasmSize.h = displayH
        } else if (currentCanvas !== c) {
          // Emscripten SDL binds to one canvas at module init. We
          // can't re-bind to a different canvas after the fact, so
          // remount-with-different-element warns instead of
          // attempting (and silently failing).
          onStatus?.(
            'wasm bound to a different canvas; refresh the page to rebind'
          )
        }
        setModReady(mod)
      })
      .catch((e) =>
        onStatus?.(`load failed: ${e instanceof Error ? e.message : String(e)}`)
      )
    return () => {
      cancelled = true
    }
    // displayW/H only matter on first init; the module is a singleton
    // so re-running on every change is wasted work. The intentionally-
    // empty dep array is correct here. Later sizes go through the
    // resize effect below.
  }, []) // eslint-disable-line

  useEffect(() => {
    if (!modReady || !onIconArt) return
    const icons = modReady._jlp_icons
    onIconArt(
      icons ? parseTabIconArt(modReady.UTF8ToString(icons())) : new Map()
    )
  }, [modReady, onIconArt])

  // Follow the connected device's size. Declared before the apply effect
  // so a size change and a layout change in the same render resize first
  // and then rebuild at the new size.
  useEffect(() => {
    if (!modReady) return
    const err = resizeWasmDisplay(modReady, wasmSize, displayW, displayH)
    sizeWarning.current = err
    if (err) onStatus?.(err)
  }, [modReady, displayW, displayH, onStatus])

  // Re-apply the layout whenever the active screen, any of its
  // widgets, or any path meta changes. The wasm-side build is fast
  // (<5 ms for the four-widget smoke test); fine to do on every
  // state mutation. Meta MUST be pushed BEFORE the layout apply —
  // zone_registry.match() is consulted as widgets build, and any
  // path without a meta entry at that moment renders with the
  // fallback color even if the meta arrives a tick later.
  useEffect(() => {
    if (!modReady) return
    const screen = layout.screens[activeIdx] ?? layout.screens[0]
    if (!screen) return
    pushAllMeta(modReady, pathZones, pathDescriptions)
    pushNotifications(modReady, notifications)
    // A stream widget cannot render here: its content is a live MJPEG
    // pull the preview has no business making. A kind the bundle predates
    // would abort the whole wasm apply. Either gets a same-geometry static
    // label so the rest of the screen still previews true.
    const kinds = rendererKinds(modReady)
    const previewScreen: Screen = {
      ...screen,
      widgets: screen.widgets.map((w) =>
        w.type === 'stream' || (kinds && !kinds.has(w.type))
          ? {
              id: w.id,
              type: 'label' as const,
              x: w.x,
              y: w.y,
              w: w.w,
              h: w.h,
              label:
                w.type === 'stream'
                  ? 'stream — live on the panel only'
                  : `${w.type} — preview needs a newer renderer`,
              bg_color: w.bg_color,
              fg_color: w.fg_color
            }
          : w
      )
    }
    // Before the apply, so the build below already uses it. Setting it
    // also rebuilds the previous layout, which costs a few ms.
    const setTheme = modReady._jlp_set_theme
    const themeErr = setTheme
      ? withCString(modReady, panelTheme, (p) =>
          modReady.UTF8ToString(setTheme(p))
        )
      : ''
    const err = applyScreen(
      modReady,
      previewScreen,
      layout.theme,
      layout.status_overlay ?? true
    )
    if (err) {
      onStatus?.(`apply: ${err}`)
      return
    }
    // Values flow AFTER apply: subjects are created during the
    // build, so any path's lv_subject_t exists only once apply
    // succeeds. Re-pushing every known value here is cheap and
    // covers both fresh applies and downstream value updates.
    pushAllValues(modReady, skValues)
    onStatus?.(
      sizeWarning.current ??
        (themeErr ? `theme: ${themeErr}` : `${screen.widgets.length} widgets`)
    )
  }, [
    modReady,
    displayW,
    displayH,
    layout,
    activeIdx,
    pathZones,
    pathDescriptions,
    skValues,
    notifications,
    panelTheme,
    onStatus
  ])

  const shown = resolvePanelTheme(layout.theme, panelTheme)

  return (
    <canvas
      ref={canvasRef}
      width={displayW}
      height={displayH}
      style={{
        // Always mounted (see `visible` prop docstring); just hide
        // it when another preview mode owns the canvas. Layout
        // still applies in the background so toggling back is
        // instant.
        display: visible ? 'block' : 'none',
        position: 'absolute',
        top: 0,
        left: 0,
        width: `${displayW * cssScale}px`,
        height: `${displayH * cssScale}px`,
        // Sit BEHIND tile chrome (the chrome bar bumps to z=50 in
        // wasm mode via app.css; outline stays visible via
        // !important on the same selector). pointer-events: none so
        // clicks pass through to the React-Grid-Layout tiles.
        zIndex: 10,
        pointerEvents: 'none',
        // The wasm screen paints the theme background itself; this only
        // shows around it and while the module loads, so keep it in step.
        // Night ignores the layout's bg, as the panel does.
        background:
          shown !== 'night' && layout.theme?.bg
            ? layout.theme.bg
            : PANEL_SCREEN[shown]
      }}
    />
  )
}
