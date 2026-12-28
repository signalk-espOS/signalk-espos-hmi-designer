// Builds a first layout from the paths a vessel has: one page per group
// (navigation, wind, depth, engines, batteries, tanks, switches,
// environment), an instrument where the paths for one exist and a tile
// per reading otherwise. The groups, labels and units follow the idea of
// DisplaySK's generator (OpenFairWind/DisplaySK, Apache-2.0); the code is
// this designer's own.

import type { DisplayDefaults, PathMeta } from './api'
import { deriveDisplayDefaults } from './api'
import type { PathInfo } from './pathSearch'
import type { Screen, TankFluid, Widget, WidgetKind } from './schema'
import { TANK_FLUIDS } from './schema'

export interface GenerateOptions {
  /** The page the widgets go on, in device pixels: the display less
   *  the status strip and the tab strip. */
  pageW: number
  pageH: number
  /** The kinds the target display renders; anything else is left out
   *  or shown as a plain value. */
  kinds: ReadonlySet<WidgetKind>
  /** The server's meta for a path, when the caller has it: its
   *  displayUnits carry the units the boat's owner chose. */
  meta?: (path: string) => PathMeta | undefined
  /** Pages at most, so the tab strip still has room for each title. */
  maxPages?: number
}

export interface GenerateResult {
  screens: Screen[]
  /** Readings that had no room on their group's pages. */
  skipped: string[]
}

type Group =
  | 'Navigation'
  | 'Wind'
  | 'Depth'
  | 'Engines'
  | 'Batteries'
  | 'Tanks'
  | 'Switches'
  | 'Environment'

const GROUPS: readonly Group[] = [
  'Navigation',
  'Wind',
  'Depth',
  'Engines',
  'Batteries',
  'Tanks',
  'Switches',
  'Environment'
]

/** A widget before it has a place: how many grid cells it takes. */
interface Item {
  group: Group
  cols: number
  rows: number
  /** The widget without id and geometry. */
  make: () => { type: WidgetKind; label?: string; [k: string]: unknown }
  /** For the skipped list. */
  name: string
}

/** A reading shown as a value tile: where it goes and its label. A
 *  label function gets the match, so `propulsion.port.revolutions`
 *  reads "Port RPM". */
interface Reading {
  group: Group
  re: RegExp
  label: string | ((m: RegExpMatchArray) => string)
}

const READINGS: readonly Reading[] = [
  { group: 'Navigation', re: /^navigation\.speedOverGround$/, label: 'SOG' },
  {
    group: 'Navigation',
    re: /^navigation\.courseOverGroundTrue$/,
    label: 'COG'
  },
  {
    group: 'Navigation',
    re: /^navigation\.courseOverGroundMagnetic$/,
    label: 'COG M'
  },
  { group: 'Navigation', re: /^navigation\.speedThroughWater$/, label: 'STW' },
  { group: 'Navigation', re: /^navigation\.headingMagnetic$/, label: 'HDG' },
  { group: 'Navigation', re: /^navigation\.headingTrue$/, label: 'HDG T' },
  { group: 'Navigation', re: /^navigation\.rateOfTurn$/, label: 'ROT' },
  { group: 'Navigation', re: /^navigation\.log$/, label: 'Log' },
  { group: 'Navigation', re: /^navigation\.trip\.log$/, label: 'Trip' },
  {
    group: 'Navigation',
    re: /^navigation\.course\.calcValues\.distance$/,
    label: 'DTW'
  },
  {
    group: 'Navigation',
    re: /^navigation\.course\.calcValues\.bearingTrue$/,
    label: 'BTW'
  },
  {
    group: 'Navigation',
    re: /^navigation\.course\.calcValues\.crossTrackError$/,
    label: 'XTE'
  },
  {
    group: 'Navigation',
    re: /^navigation\.course\.calcValues\.velocityMadeGood$/,
    label: 'VMG'
  },
  { group: 'Wind', re: /^environment\.wind\.speedApparent$/, label: 'AWS' },
  { group: 'Wind', re: /^environment\.wind\.angleApparent$/, label: 'AWA' },
  { group: 'Wind', re: /^environment\.wind\.speedTrue$/, label: 'TWS' },
  { group: 'Wind', re: /^environment\.wind\.angleTrueWater$/, label: 'TWA' },
  { group: 'Wind', re: /^environment\.wind\.directionTrue$/, label: 'TWD' },
  {
    group: 'Wind',
    re: /^environment\.wind\.speedOverGround$/,
    label: 'Wind SOG'
  },
  {
    group: 'Depth',
    re: /^environment\.depth\.belowTransducer$/,
    label: 'Depth'
  },
  {
    group: 'Depth',
    re: /^environment\.depth\.belowKeel$/,
    label: 'Below keel'
  },
  {
    group: 'Depth',
    re: /^environment\.depth\.belowSurface$/,
    label: 'Depth surf.'
  },
  {
    group: 'Depth',
    re: /^environment\.water\.temperature$/,
    label: 'Water'
  },
  { group: 'Depth', re: /^environment\.tide\.heightNow$/, label: 'Tide' },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.revolutions$/,
    label: (m) => `${words(m[1])} RPM`
  },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.temperature$/,
    label: (m) => `${words(m[1])} temp`
  },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.coolantTemperature$/,
    label: (m) => `${words(m[1])} coolant`
  },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.oilPressure$/,
    label: (m) => `${words(m[1])} oil`
  },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.fuel\.rate$/,
    label: (m) => `${words(m[1])} fuel`
  },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.runTime$/,
    label: (m) => `${words(m[1])} hours`
  },
  {
    group: 'Engines',
    re: /^propulsion\.([^.]+)\.alternatorVoltage$/,
    label: (m) => `${words(m[1])} alt.`
  },
  {
    group: 'Batteries',
    re: /^electrical\.batteries\.([^.]+)\.voltage$/,
    label: (m) => `${words(m[1])} V`
  },
  {
    group: 'Batteries',
    re: /^electrical\.batteries\.([^.]+)\.current$/,
    label: (m) => `${words(m[1])} A`
  },
  {
    group: 'Batteries',
    re: /^electrical\.batteries\.([^.]+)\.capacity\.stateOfCharge$/,
    label: (m) => `${words(m[1])} SoC`
  },
  {
    group: 'Batteries',
    re: /^electrical\.solar\.([^.]+)\.panelPower$/,
    label: (m) => `Solar ${words(m[1])}`
  },
  {
    group: 'Tanks',
    re: /^tanks\.([^.]+)\.([^.]+)\.currentLevel$/,
    label: (m) => tankLabel(m[1], m[2])
  },
  {
    group: 'Environment',
    re: /^environment\.outside\.temperature$/,
    label: 'Air'
  },
  {
    group: 'Environment',
    re: /^environment\.outside\.pressure$/,
    label: 'Baro'
  },
  {
    group: 'Environment',
    re: /^environment\.outside\.(?:relativeHumidity|humidity)$/,
    label: 'Humidity'
  },
  {
    group: 'Environment',
    re: /^environment\.inside\.temperature$/,
    label: 'Cabin'
  },
  {
    group: 'Environment',
    re: /^environment\.inside\.([^.]+)\.temperature$/,
    label: (m) => words(m[1])
  }
]

/** SI units shown the way a boat reads them, when the server's meta has
 *  no displayUnits for the path. */
function fallbackDisplay(
  path: string,
  units: string | undefined
): DisplayDefaults {
  switch (units) {
    case 'm/s':
      return { unit: 'kn', scale: 1.943844, offset: 0, decimals: 1 }
    case 'rad':
      return { unit: '°', scale: 180 / Math.PI, offset: 0, decimals: 0 }
    case 'rad/s':
      return {
        unit: '°/min',
        scale: (180 / Math.PI) * 60,
        offset: 0,
        decimals: 0
      }
    case 'K':
      return { unit: '°C', scale: 1, offset: -273.15, decimals: 1 }
    case 'ratio':
      return { unit: '%', scale: 100, offset: 0, decimals: 0 }
    case 'Hz':
      // revolutions per second
      return { unit: 'rpm', scale: 60, offset: 0, decimals: 0 }
    case 'Pa':
      return path.startsWith('environment.')
        ? { unit: 'hPa', scale: 0.01, offset: 0, decimals: 0 }
        : { unit: 'bar', scale: 1e-5, offset: 0, decimals: 1 }
    case 'm':
      // a log or a distance to go is miles; a depth or a tide is metres
      return /log|distance|crossTrack/i.test(path)
        ? { unit: 'nm', scale: 1 / 1852, offset: 0, decimals: 1 }
        : { unit: 'm', scale: 1, offset: 0, decimals: 1 }
    case 'm3/s':
      return { unit: 'L/h', scale: 3.6e6, offset: 0, decimals: 1 }
    case 's':
      return path.endsWith('runTime')
        ? { unit: 'h', scale: 1 / 3600, offset: 0, decimals: 0 }
        : { unit: 's', scale: 1, offset: 0, decimals: 0 }
    case 'V':
    case 'A':
      return { unit: units, scale: 1, offset: 0, decimals: 1 }
    case 'W':
      return { unit: 'W', scale: 1, offset: 0, decimals: 0 }
    default:
      return { unit: units ?? '', scale: 1, offset: 0, decimals: 1 }
  }
}

/** "starboardEngine" or "house_bank" as "Starboard engine", "House bank". */
export function words(id: string | undefined): string {
  if (!id) return ''
  const s = id
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const FLUID_NAMES: Record<string, string> = {
  fuel: 'Fuel',
  freshWater: 'Water',
  blackWater: 'Black',
  wasteWater: 'Grey',
  lubrication: 'Oil',
  liveWell: 'Live well',
  baitWell: 'Bait well',
  gas: 'Gas',
  ballast: 'Ballast'
}

function tankLabel(type: string | undefined, id: string | undefined): string {
  const key = type ?? ''
  const name = Object.prototype.hasOwnProperty.call(FLUID_NAMES, key)
    ? (FLUID_NAMES[key] ?? words(type))
    : words(type)
  // tanks.fuel.0 is "Fuel"; a second tank is "Fuel 1"; a named one keeps it
  if (id === undefined || id === '0') return name
  return /^\d+$/.test(id) ? `${name} ${id}` : `${name} ${words(id)}`
}

const LABEL_MAX = 18

function labelFor(info: PathInfo | undefined, fallback: string): string {
  const own = info?.displayName?.trim()
  return (own && own.length > 0 ? own : fallback).slice(0, LABEL_MAX)
}

/** The paths whose meta the generator would use: fetch these before
 *  calling `generateScreens`, so the tiles take the owner's units. */
export function generateMetaPaths(info: readonly PathInfo[]): string[] {
  return info
    .filter(
      (i) =>
        !i.announced &&
        (READINGS.some((r) => r.re.test(i.path)) ||
          // a tank shows its volume in the capacity's unit
          /^tanks\.[^.]+\.[^.]+\.capacity$/.test(i.path))
    )
    .map((i) => i.path)
}

export function generateScreens(
  info: readonly PathInfo[],
  opts: GenerateOptions
): GenerateResult {
  const byPath = new Map<string, PathInfo>()
  for (const i of info) byPath.set(i.path, i)
  const has = (p: string): boolean => {
    const i = byPath.get(p)
    return i !== undefined && !i.announced
  }
  const can = (k: WidgetKind): boolean => opts.kinds.has(k)
  const used = new Set<string>()
  const items: Item[] = []

  const display = (path: string): DisplayDefaults => {
    const m = opts.meta?.(path)
    const d = m ? deriveDisplayDefaults(m) : null
    return d ?? fallbackDisplay(path, m?.units ?? byPath.get(path)?.units)
  }
  const volumeDisplay = (path: string): boolean => {
    const m = opts.meta?.(path)
    return m !== undefined && deriveDisplayDefaults(m) !== null
  }
  // A unitless reading leaves out its zero offset, which tells it from
  // the '' / 1 / 0 block widgets used to start with, as the importer does.
  const displayOf = (
    path: string
  ): { unit: string; scale: number; offset?: number; decimals: number } => {
    const d = display(path)
    return {
      unit: d.unit,
      scale: d.scale,
      ...(d.unit === '' && d.offset === 0 ? {} : { offset: d.offset }),
      decimals: d.decimals
    }
  }

  // Instruments first: they take the paths they draw, so no tile
  // repeats what the dial already shows.
  if (
    can('compass') &&
    (has('navigation.headingMagnetic') || has('navigation.headingTrue'))
  ) {
    const ref: 'magnetic' | 'true' = has('navigation.headingMagnetic')
      ? 'magnetic'
      : 'true'
    items.push({
      group: 'Navigation',
      cols: 2,
      rows: 2,
      name: 'Compass',
      make: () => ({ type: 'compass', label: 'Heading', heading_ref: ref })
    })
    used.add(
      ref === 'magnetic'
        ? 'navigation.headingMagnetic'
        : 'navigation.headingTrue'
    )
  }
  if (can('heel') && has('navigation.attitude')) {
    items.push({
      group: 'Navigation',
      cols: 1,
      rows: 1,
      name: 'Heel',
      make: () => ({ type: 'heel', label: 'Heel' })
    })
  }
  if (can('rudder') && has('steering.rudderAngle')) {
    items.push({
      group: 'Navigation',
      cols: 2,
      rows: 1,
      name: 'Rudder',
      make: () => ({ type: 'rudder', label: 'Rudder' })
    })
  }
  if (can('wind') && has('environment.wind.angleApparent')) {
    items.push({
      group: 'Wind',
      cols: 2,
      rows: 2,
      name: 'Wind',
      // the dial's speed readout in the server's unit
      make: () => ({
        type: 'wind',
        label: 'Wind',
        ...(has('environment.wind.speedApparent')
          ? { display: displayOf('environment.wind.speedApparent') }
          : {})
      })
    })
    used.add('environment.wind.angleApparent')
    used.add('environment.wind.speedApparent')
  }

  // A battery with a state of charge is one battery widget with its
  // voltage, current and time; one without stays plain readings.
  if (can('battery')) {
    for (const i of info) {
      const m =
        /^electrical\.batteries\.([^.]+)\.capacity\.stateOfCharge$/.exec(i.path)
      if (!m || i.announced) continue
      const base = `electrical.batteries.${m[1]}`
      const opt = (p: string): string | undefined => (has(p) ? p : undefined)
      const voltage = opt(`${base}.voltage`)
      const current = opt(`${base}.current`)
      const time = opt(`${base}.capacity.timeRemaining`)
      const label = labelFor(byPath.get(base), words(m[1]))
      items.push({
        group: 'Batteries',
        // the body lies on its side, with its readings beneath
        cols: 2,
        rows: 1,
        name: label,
        make: () => ({
          type: 'battery',
          label,
          bind: i.path,
          ...(voltage ? { voltage_bind: voltage } : {}),
          ...(current ? { current_bind: current } : {}),
          ...(time ? { time_bind: time } : {})
        })
      })
      for (const p of [i.path, voltage, current, time]) if (p) used.add(p)
    }
  }
  if (can('tank')) {
    for (const i of info) {
      const m = /^tanks\.([^.]+)\.([^.]+)\.currentLevel$/.exec(i.path)
      if (!m || i.announced) continue
      const capacity = `tanks.${m[1]}.${m[2]}.capacity`
      const label = labelFor(
        byPath.get(`tanks.${m[1]}.${m[2]}`),
        tankLabel(m[1], m[2])
      )
      const fluid = (TANK_FLUIDS as readonly string[]).includes(m[1] ?? '')
        ? (m[1] as TankFluid)
        : undefined
      items.push({
        group: 'Tanks',
        cols: 1,
        rows: 2,
        name: label,
        make: () => ({
          type: 'tank',
          label,
          bind: i.path,
          ...(fluid ? { fluid } : {}),
          ...(has(capacity) ? { capacity_bind: capacity } : {}),
          // the volume in the server's unit; without its meta the tank
          // keeps its litres
          ...(has(capacity) && volumeDisplay(capacity)
            ? { display: displayOf(capacity) }
            : {})
        })
      })
      used.add(i.path)
    }
  }
  if (can('toggle')) {
    // An NMEA 2000 switch bank names a switch by bank and number
    // (`bank.12.3`), so bank 6 comes before bank 10.
    const byNumber = [...info].sort((a, b) =>
      a.path.localeCompare(b.path, 'en', { numeric: true })
    )
    for (const i of byNumber) {
      const m = /^electrical\.switches\.(.+)\.state$/.exec(i.path)
      // only a switch a plugin takes a PUT on can be switched from here
      if (!m || !i.writable) continue
      const label = labelFor(
        byPath.get(`electrical.switches.${m[1]}`) ?? i,
        words(m[1]?.replaceAll('.', ' '))
      )
      items.push({
        group: 'Switches',
        cols: 1,
        rows: 1,
        name: label,
        make: () => ({ type: 'toggle', label, bind: i.path })
      })
      used.add(i.path)
    }
  }

  if (can('value')) {
    for (const r of READINGS) {
      for (const i of info) {
        if (i.announced || used.has(i.path)) continue
        const m = r.re.exec(i.path)
        if (!m) continue
        const label = labelFor(
          i,
          typeof r.label === 'string' ? r.label : r.label(m)
        )
        const d = displayOf(i.path)
        used.add(i.path)
        items.push({
          group: r.group,
          cols: 1,
          rows: 1,
          name: label,
          make: () => ({
            type: 'value',
            label,
            bind: i.path,
            display: d
          })
        })
      }
    }
  }

  return place(items, opts)
}

const GAP = 8

/** Cells across and down: tiles of about 240 × 160 px, at least two of
 *  each so an instrument (2 × 2) fits a page. */
function gridOf(w: number, h: number): { cols: number; rows: number } {
  return {
    cols: Math.max(2, Math.min(6, Math.floor(w / 240))),
    rows: Math.max(2, Math.min(4, Math.floor(h / 160)))
  }
}

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'page'
  )
}

function place(items: Item[], opts: GenerateOptions): GenerateResult {
  const { cols, rows } = gridOf(opts.pageW, opts.pageH)
  const cw = opts.pageW / cols
  const ch = opts.pageH / rows
  const maxPages = opts.maxPages ?? 8
  const screens: Screen[] = []
  const skipped: string[] = []
  const ids = new Set<string>()
  const freshId = (base: string): string => {
    const b = slug(base)
    let id = b
    for (let n = 2; ids.has(id); n++) id = `${b}_${n}`
    ids.add(id)
    return id
  }
  const pageIds = new Set<string>()

  const present = GROUPS.filter((g) => items.some((i) => i.group === g))
  for (const [gi, group] of present.entries()) {
    // Every group gets its first page before any takes a second one.
    const later = present.length - gi - 1
    // the big ones first, so tiles fill the gaps around them
    const mine = items
      .filter((i) => i.group === group)
      .sort((a, b) => b.cols * b.rows - a.cols * a.rows)
    let pages: { screen: Screen; free: boolean[][] }[] = []
    const newPage = (): { screen: Screen; free: boolean[][] } | null => {
      if (screens.length + pages.length + later >= maxPages) return null
      const title = pages.length === 0 ? group : `${group} ${pages.length + 1}`
      let id = slug(title)
      for (let n = 2; pageIds.has(id); n++) id = `${slug(title)}_${n}`
      pageIds.add(id)
      const p = {
        screen: { id, title, widgets: [] as Widget[] },
        free: Array.from({ length: rows }, () =>
          Array<boolean>(cols).fill(true)
        )
      }
      pages.push(p)
      return p
    }
    const fit = (
      free: boolean[][],
      it: Item
    ): { c: number; r: number } | null => {
      const iw = Math.min(it.cols, cols)
      const ih = Math.min(it.rows, rows)
      for (let r = 0; r + ih <= rows; r++)
        for (let c = 0; c + iw <= cols; c++) {
          let ok = true
          for (let y = r; ok && y < r + ih; y++)
            for (let x = c; ok && x < c + iw; x++) if (!free[y]?.[x]) ok = false
          if (ok) return { c, r }
        }
      return null
    }
    for (const it of mine) {
      let spot: { c: number; r: number } | null = null
      let page: { screen: Screen; free: boolean[][] } | null = null
      for (const p of pages) {
        spot = fit(p.free, it)
        if (spot) {
          page = p
          break
        }
      }
      if (!spot) {
        page = newPage()
        spot = page ? fit(page.free, it) : null
      }
      if (!page || !spot) {
        skipped.push(it.name)
        continue
      }
      const iw = Math.min(it.cols, cols)
      const ih = Math.min(it.rows, rows)
      for (let y = spot.r; y < spot.r + ih; y++)
        for (let x = spot.c; x < spot.c + iw; x++) {
          const row = page.free[y]
          if (row) row[x] = false
        }
      const x0 = Math.round(spot.c * cw + GAP / 2)
      const y0 = Math.round(spot.r * ch + GAP / 2)
      const x1 = Math.round((spot.c + iw) * cw - GAP / 2)
      const y1 = Math.round((spot.r + ih) * ch - GAP / 2)
      const body = it.make()
      page.screen.widgets.push({
        ...body,
        id: freshId(body.label ?? body.type),
        x: x0,
        y: y0,
        w: x1 - x0,
        h: y1 - y0
      } as unknown as Widget)
    }
    screens.push(...pages.map((p) => p.screen))
    pages = []
  }
  return { screens, skipped }
}
