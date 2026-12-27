// Turns a KIP or SKip configuration (the JSON either app downloads from
// its settings) into designer screens: one screen per dashboard, each
// widget where KIP had it, scaled to the page. The mapping of KIP's
// widgets, units and grid follows the idea of DisplaySK's importer
// (OpenFairWind/DisplaySK, Apache-2.0); the code is this designer's own.

import type { DisplayConfig, Screen, Widget, WidgetKind } from './schema'

/** KIP lays a dashboard out on a 24 × 24 grid that fills the screen;
 *  configuration version 11 had 12 × 12, which KIP doubles on upgrade. */
const KIP_GRID = 24
const KIP_GRID_V11 = 12

/** A table entry for a key the file supplies: never an inherited
 *  property such as `constructor`. */
function own<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : undefined
}

const KIP_COLORS: Record<string, string> = {
  blue: '#3298ff',
  green: '#00d000',
  orange: '#ff9100',
  yellow: '#ffdf00',
  pink: '#fc0fc0',
  purple: '#a020f0',
  grey: '#b5b5b5'
}

/** A KIP measure (`convertUnitTo`) as SI = shown × a + b, and the unit
 *  the tile prints. */
const KIP_MEASURES: Record<string, { a: number; b: number; unit: string }> = {
  knots: { a: 0.514444444, b: 0, unit: 'kn' },
  'm/s': { a: 1, b: 0, unit: 'm/s' },
  kph: { a: 1 / 3.6, b: 0, unit: 'km/h' },
  mph: { a: 0.44704, b: 0, unit: 'mph' },
  K: { a: 1, b: 0, unit: 'K' },
  celsius: { a: 1, b: 273.15, unit: '°C' },
  fahrenheit: { a: 5 / 9, b: 273.15 - (32 * 5) / 9, unit: '°F' },
  m: { a: 1, b: 0, unit: 'm' },
  mm: { a: 0.001, b: 0, unit: 'mm' },
  feet: { a: 0.3048, b: 0, unit: 'ft' },
  inch: { a: 0.0254, b: 0, unit: 'in' },
  fathom: { a: 1.8288, b: 0, unit: 'fm' },
  nm: { a: 1852, b: 0, unit: 'nm' },
  km: { a: 1000, b: 0, unit: 'km' },
  mi: { a: 1609.344, b: 0, unit: 'mi' },
  V: { a: 1, b: 0, unit: 'V' },
  mV: { a: 0.001, b: 0, unit: 'mV' },
  A: { a: 1, b: 0, unit: 'A' },
  mA: { a: 0.001, b: 0, unit: 'mA' },
  W: { a: 1, b: 0, unit: 'W' },
  kW: { a: 1000, b: 0, unit: 'kW' },
  rad: { a: 1, b: 0, unit: 'rad' },
  deg: { a: Math.PI / 180, b: 0, unit: '°' },
  'rad/s': { a: 1, b: 0, unit: 'rad/s' },
  'deg/s': { a: Math.PI / 180, b: 0, unit: '°/s' },
  'deg/min': { a: Math.PI / 180 / 60, b: 0, unit: '°/min' },
  rpm: { a: 1 / 60, b: 0, unit: 'rpm' },
  Hz: { a: 1, b: 0, unit: 'Hz' },
  Pa: { a: 1, b: 0, unit: 'Pa' },
  hPa: { a: 100, b: 0, unit: 'hPa' },
  mbar: { a: 100, b: 0, unit: 'mbar' },
  kPa: { a: 1000, b: 0, unit: 'kPa' },
  bar: { a: 1e5, b: 0, unit: 'bar' },
  psi: { a: 6894.757, b: 0, unit: 'psi' },
  liter: { a: 0.001, b: 0, unit: 'L' },
  gallon: { a: 0.00378541, b: 0, unit: 'gal' },
  m3: { a: 1, b: 0, unit: 'm³' },
  'm3/s': { a: 1, b: 0, unit: 'm³/s' },
  'l/min': { a: 0.001 / 60, b: 0, unit: 'L/min' },
  'l/h': { a: 1 / 3.6e6, b: 0, unit: 'L/h' },
  'g/min': { a: 0.00378541 / 60, b: 0, unit: 'gal/min' },
  'g/h': { a: 0.00378541 / 3600, b: 0, unit: 'gal/h' },
  'm/m3': { a: 1, b: 0, unit: 'm/m³' },
  'nm/l': { a: 1852 / 0.001, b: 0, unit: 'nm/L' },
  'nm/g': { a: 1852 / 0.00378541, b: 0, unit: 'nm/gal' },
  'km/l': { a: 1000 / 0.001, b: 0, unit: 'km/L' },
  mpg: { a: 1609.344 / 0.00378541, b: 0, unit: 'mpg' },
  'm/J': { a: 1, b: 0, unit: 'm/J' },
  'nm/J': { a: 1852, b: 0, unit: 'nm/J' },
  'nm/kWh': { a: 1852 / 3.6e6, b: 0, unit: 'nm/kWh' },
  'km/kWh': { a: 1000 / 3.6e6, b: 0, unit: 'km/kWh' },
  C: { a: 1, b: 0, unit: 'C' },
  Ah: { a: 3600, b: 0, unit: 'Ah' },
  mW: { a: 0.001, b: 0, unit: 'mW' },
  J: { a: 1, b: 0, unit: 'J' },
  kWh: { a: 3.6e6, b: 0, unit: 'kWh' },
  ohm: { a: 1, b: 0, unit: 'Ω' },
  kiloohm: { a: 1000, b: 0, unit: 'kΩ' },
  mmHg: { a: 133.322387415, b: 0, unit: 'mmHg' },
  inHg: { a: 3386.389, b: 0, unit: 'inHg' },
  'kg/m3': { a: 1, b: 0, unit: 'kg/m³' },
  Days: { a: 86400, b: 0, unit: 'd' },
  KHz: { a: 1000, b: 0, unit: 'kHz' },
  MHz: { a: 1e6, b: 0, unit: 'MHz' },
  GHz: { a: 1e9, b: 0, unit: 'GHz' },
  grad: { a: Math.PI / 200, b: 0, unit: 'gon' },
  pdeg: { a: 1, b: 0, unit: '°' },
  percent: { a: 0.01, b: 0, unit: '%' },
  percentraw: { a: 1, b: 0, unit: '%' },
  ratio: { a: 1, b: 0, unit: '' },
  s: { a: 1, b: 0, unit: 's' },
  Minutes: { a: 60, b: 0, unit: 'min' },
  Hours: { a: 3600, b: 0, unit: 'h' },
  unitless: { a: 1, b: 0, unit: '' },
  ' ': { a: 1, b: 0, unit: '' },
  '': { a: 1, b: 0, unit: '' }
}

/** KIP widgets that have nothing to match here, by name for the
 *  skipped list. */
const KIP_NAMES: Record<string, string> = {
  'widget-ais-radar': 'an AIS radar',
  'widget-iframe': 'a web page',
  'widget-video': 'a video',
  'widget-solar-charger': 'a solar charger',
  'widget-charger': 'a charger',
  'widget-alternator': 'an alternator',
  'widget-inverter': 'an inverter',
  'widget-ac': 'an AC monitor',
  'widget-anchor-alarm': 'an anchor alarm',
  'widget-hoekens-anchor-alarm': 'an anchor alarm',
  'widget-racer-line': 'a start line',
  'widget-racer-timer': 'a race timer',
  'widget-racetimer': 'a race timer',
  'widget-position': 'a position',
  'widget-datetime': 'a date and time',
  'widget-tutorial': 'the tutorial',
  'widget-login': 'a login'
}

export class KipError extends Error {}

/** A path's unit as the server presents it: shown = SI × scale + offset. */
export interface KipUnits {
  unit: string
  scale: number
  offset: number
}

export interface KipImportOptions {
  pageW: number
  pageH: number
  /** The kinds the target display renders. */
  kinds: ReadonlySet<WidgetKind>
  /** The server's units per path. SKip shows a reading in these once
   *  they are known, its stored unit only until then. */
  units?: (path: string) => KipUnits | undefined
}

export interface KipSkip {
  dashboard: string
  widget: string
  reason: string
}

export interface KipImportResult {
  /** "KIP", "SKip", or "KIP or SKip" when the file does not say. */
  source: string
  screens: Screen[]
  skipped: KipSkip[]
  /** Widgets brought in with something left behind: a control that only
   *  shows its state, a unit kept as Signal K's, a switch it could not take. */
  partial: KipSkip[]
}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const num = (v: unknown): number | undefined => {
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && v !== ''
        ? Number(v)
        : NaN
  return Number.isFinite(n) ? n : undefined
}

/** Whether a parsed JSON file looks like a KIP or SKip configuration,
 *  so an import can tell it from a layout. */
export function isKipConfig(json: unknown): boolean {
  if (Array.isArray(json))
    return json.some(
      (d) => isObj(d) && (Array.isArray(d.configuration) || 'selector' in d)
    )
  return (
    isObj(json) &&
    (Array.isArray(json.dashboards) ||
      Array.isArray(json.configuration) ||
      (isObj(json.widget) && 'layout' in json))
  )
}

interface Dashboard {
  name: string
  nodes: Obj[]
}

function dashboardsOf(json: unknown): {
  source: string
  /** Undefined when the file names no version (a dashboard on its own),
   *  which leaves open whether its scales are in SI. */
  si: boolean | undefined
  grid: number
  list: Dashboard[]
  datasets: Map<string, Obj>
} {
  let raw: unknown[]
  if (
    isObj(json) &&
    isObj(json.widget) &&
    'layout' in json &&
    !Array.isArray(json.dashboards)
  )
    throw new KipError(
      'a KIP configuration older than version 11: open it once in KIP to upgrade it, then download it again'
    )
  if (isObj(json) && Array.isArray(json.dashboards)) raw = json.dashboards
  else if (isObj(json) && Array.isArray(json.configuration)) raw = [json]
  else if (
    Array.isArray(json) &&
    json.some((d) => isObj(d) && Array.isArray(d.configuration))
  )
    raw = json
  else if (Array.isArray(json) && json.some((n) => isObj(n) && 'selector' in n))
    raw = [{ name: 'Dashboard', configuration: json }]
  else throw new KipError('not a KIP or SKip configuration (no dashboards)')
  const app = isObj(json) && isObj(json.app) ? json.app : undefined
  const version = num(app?.configVersion)
  // KIP stops at config version 12, SKip goes on from 13 and keeps
  // gauge scales in SI units from 22 on.
  const source =
    version === undefined ? 'KIP or SKip' : version > 12 ? 'SKip' : 'KIP'
  const list = raw.filter(isObj).map((d, i) => ({
    name:
      typeof d.name === 'string' && d.name.trim() !== ''
        ? d.name.trim()
        : `Dashboard ${i + 1}`,
    nodes: Array.isArray(d.configuration) ? d.configuration.filter(isObj) : []
  }))
  // KIP 11 and later keep a chart's path in app.dataSets, named by the
  // chart's datasetUUID.
  const datasets = new Map<string, Obj>()
  for (const ds of Array.isArray(app?.dataSets) ? app.dataSets : [])
    if (isObj(ds) && typeof ds.uuid === 'string') datasets.set(ds.uuid, ds)
  return {
    source,
    si: version === undefined ? undefined : version >= 22,
    grid: version === 11 ? KIP_GRID_V11 : KIP_GRID,
    list,
    datasets
  }
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The dashboard's widgets with groups opened up, each with its box as
 *  a share of the page. */
function leaves(
  nodes: Obj[],
  box: Box,
  cols: number,
  rows: number
): { node: Obj; box: Box }[] {
  const out: { node: Obj; box: Box }[] = []
  const n = (v: unknown): number => {
    const x = num(v)
    return x !== undefined && x >= 0 ? x : 0
  }
  for (const nd of nodes) {
    // kept on the grid, whatever the file says
    const x = Math.min(n(nd.x), cols - 1)
    const y = Math.min(n(nd.y), rows - 1)
    const w = Math.min(n(nd.w) || 1, cols - x)
    const h = Math.min(n(nd.h) || 1, rows - y)
    const b: Box = {
      x: box.x + (box.w * x) / cols,
      y: box.y + (box.h * y) / rows,
      w: (box.w * w) / cols,
      h: (box.h * h) / rows
    }
    const sub = isObj(nd.subGridOpts) ? nd.subGridOpts : undefined
    const kids =
      sub && Array.isArray(sub.children) ? sub.children.filter(isObj) : null
    if (kids) {
      // a group lays its children on a grid as wide as itself
      const kc = Math.max(w, ...kids.map((k) => n(k.x) + (n(k.w) || 1)))
      const kr = Math.max(h, ...kids.map((k) => n(k.y) + (n(k.h) || 1)))
      out.push(...leaves(kids, b, kc, kr))
    } else out.push({ node: nd, box: b })
  }
  return out.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
}

/** A KIP path as a self path, or null for another vessel's, none, or a
 *  member of an object (SKip's navigation.attitude#/roll), which a panel
 *  cannot subscribe to. */
/** What the panel's heel gauge reads. */
const HEEL_PATHS = new Set([
  'navigation.attitude',
  'navigation.attitude.roll',
  'navigation.attitude.pitch'
])

/** The paths the panel's wind dial reads, by KIP's name for each. */
const WIND_PATHS: ReadonlyArray<readonly [string, string]> = [
  ['appWindAngle', 'environment.wind.angleApparent'],
  ['appWindSpeed', 'environment.wind.speedApparent'],
  ['trueWindAngle', 'environment.wind.angleTrueWater'],
  ['trueWindSpeed', 'environment.wind.speedTrue']
]

/** Angular's named date formats in the en-US locale KIP ships with. */
const ANGULAR_FORMATS: Record<string, string> = {
  short: 'M/d/yy, h:mm a',
  medium: 'MMM d, y, h:mm:ss a',
  long: 'MMMM d, y, h:mm:ss a z',
  full: 'EEEE, MMMM d, y, h:mm:ss a zzzz',
  shortDate: 'M/d/yy',
  mediumDate: 'MMM d, y',
  longDate: 'MMMM d, y',
  fullDate: 'EEEE, MMMM d, y',
  shortTime: 'h:mm a',
  mediumTime: 'h:mm:ss a',
  longTime: 'h:mm:ss a z',
  fullTime: 'h:mm:ss a zzzz'
}

/** The positions a position widget binds. */
const POSITION_PATHS = [
  'navigation.position',
  'navigation.course.nextPoint.position',
  'navigation.courseGreatCircle.nextPoint.position',
  'navigation.courseRhumbline.nextPoint.position'
]

/** Signal K paths whose value is an object: a path below one names a
 *  field inside it, which a panel cannot subscribe to. */
const OBJECT_PATHS = [
  'navigation.position',
  'navigation.attitude',
  'navigation.course.nextPoint.position',
  'navigation.courseGreatCircle.nextPoint.position',
  'navigation.courseRhumbline.nextPoint.position',
  'environment.current'
]

export function kipPath(p: unknown): string | null {
  if (typeof p !== 'string') return null
  let s = p.trim()
  if (s.startsWith('vessels.self.')) s = s.slice('vessels.self.'.length)
  else if (s.startsWith('self.')) s = s.slice('self.'.length)
  else if (s.startsWith('vessels.')) return null
  if (s.includes('#') || OBJECT_PATHS.some((o) => s.startsWith(`${o}.`)))
    return null
  return s !== '' && /^[A-Za-z0-9_.:-]+$/.test(s) ? s : null
}

/** A widget body before it has an id and a place. */
type Part = { type: WidgetKind; label?: string; [k: string]: unknown }

/** One converted KIP widget: its parts, each on a share of its box. */
interface Converted {
  parts: { part: Part; cell: Box }[]
  name: string
  reason?: string
  /** What the parts leave out of the KIP widget. */
  notes?: string[]
}

const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 }

function labelOf(path: string): string {
  const last = path.split('.').slice(-1)[0] ?? path
  const s = last.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Several parts in one KIP widget, side by side in two columns at
 *  most, or in one row for a wide widget. */
function spread(
  name: string,
  parts: Part[],
  node: Obj,
  notes: string[] = []
): Converted {
  const wide = (num(node.w) ?? 1) > (num(node.h) ?? 1)
  const across = parts.length > 2 ? 2 : wide ? parts.length : 1
  const down = Math.ceil(parts.length / across)
  return {
    name,
    notes,
    parts: parts.map((part, i) => ({
      part,
      cell: {
        x: (i % across) / across,
        y: Math.floor(i / across) / down,
        w: 1 / across,
        h: 1 / down
      }
    }))
  }
}

function convert(
  node: Obj,
  si: boolean | undefined,
  can: (k: WidgetKind) => boolean,
  units: ((path: string) => KipUnits | undefined) | undefined,
  datasets: ReadonlyMap<string, Obj> = new Map()
): Converted {
  const input = isObj(node.input) ? node.input : {}
  const wp = isObj(input.widgetProperties) ? input.widgetProperties : {}
  // KIP 12 hosts every widget in "widget-host2" and names the kind in
  // widgetProperties.type; older files put the kind in the selector.
  const host =
    typeof node.selector === 'string' && /^widget-host\d*$/.test(node.selector)
  const sel = String((host ? wp.type : node.selector) ?? wp.type ?? '')
  const cfg = isObj(wp.config) ? wp.config : {}
  const paths = cfg.paths
  const slot = (k: string): Obj | undefined =>
    isObj(paths) && isObj(paths[k]) ? (paths[k] as Obj) : undefined
  const pathOf = (k: string): string | null => kipPath(slot(k)?.path)
  const name = typeof cfg.displayName === 'string' ? cfg.displayName.trim() : ''
  const color = own(KIP_COLORS, String(cfg.color ?? '').toLowerCase())
  const tint = color ? { fg_color: color } : {}
  const title = name || own(KIP_NAMES, sel) || sel || 'widget'
  const none = (reason: string): Converted => ({
    parts: [],
    name: title,
    reason
  })
  const notes: string[] = []
  // KIP can pin a reading to one source; a panel shows whichever the
  // server sends
  for (const v of Array.isArray(paths)
    ? paths
    : isObj(paths)
      ? Object.values(paths)
      : []) {
    const src = isObj(v) ? v.source : undefined
    if (typeof src === 'string' && src !== '' && src !== 'default')
      notes.push(`source "${src}" of ${String(v.path)} not taken over`)
  }
  const one = (part: Part): Converted => ({
    parts: [{ part, cell: WHOLE }],
    name: title,
    notes
  })
  const missing = (k: string): Converted => {
    const raw = slot(k)?.path
    return none(
      typeof raw !== 'string' || !raw
        ? 'no path set'
        : raw.includes('#') || OBJECT_PATHS.some((o) => raw.includes(`${o}.`))
          ? `path "${raw}" is a member of an object, which a panel cannot bind`
          : `path "${raw}" is not this vessel's`
    )
  }

  // The tile's format and, for a gauge, its scale in the shown unit:
  // the server's for a reading when it has one (SKip shows those), else
  // the one the file stored.
  const shown = (
    k: string,
    measureOf?: unknown,
    fixed = false,
    pathOfReading: string | null = pathOf(k)
  ): { display: DisplayConfig; a: number; b: number } => {
    const m = String(measureOf ?? slot(k)?.convertUnitTo ?? '')
    const server =
      !fixed && pathOfReading && units ? units(pathOfReading) : undefined
    let u = own(KIP_MEASURES, m)
    if (server && server.scale !== 0)
      u = {
        a: 1 / server.scale,
        b: -server.offset / server.scale,
        unit: server.unit
      }
    if (!u) {
      // a unit with no fixed factor (a time of day, minutes of latitude)
      // is shown as Signal K sends it, and said so
      const note = `unit "${m}" shown in Signal K's unit`
      if (!notes.includes(note)) notes.push(note)
      u = { a: 1, b: 0, unit: '' }
    }
    const dec = num(cfg.numDecimal)
    // 1 / 0.514444444 is 1.9438444…; ten digits are plenty
    const tidy = (v: number): number => Number(v.toPrecision(10))
    const offset = tidy(-u.b / u.a) || 0
    return {
      display: {
        unit: u.unit,
        scale: tidy(1 / u.a),
        // a unitless reading leaves out its zero offset, which tells it
        // from the '' / 1 / 0 block widgets used to start with
        ...(u.unit === '' && offset === 0 ? {} : { offset }),
        decimals:
          dec === undefined ? 1 : Math.max(0, Math.min(3, Math.round(dec)))
      },
      a: u.a,
      b: u.b
    }
  }
  const scaled = (
    k: string
  ): {
    display: DisplayConfig
    min: number
    max: number
    unsure: boolean
  } | null => {
    const s = shown(k)
    const sc = isObj(cfg.displayScale) ? cfg.displayScale : {}
    // The scale as the file stored it, which may not be the unit shown.
    const stored = own(KIP_MEASURES, String(slot(k)?.convertUnitTo ?? '')) ?? {
      a: 1,
      b: 0
    }
    const bound = (v: unknown): number | undefined => {
      const x = num(v)
      if (x === undefined) return undefined
      // SKip 22 and later keep the scale in SI, the others in their unit
      const raw = si ? x : x * stored.a + stored.b
      return (raw - s.b) / s.a
    }
    const lo = bound(sc.lower)
    const hi = bound(sc.upper)
    if (lo === undefined || hi === undefined || !(hi > lo)) return null
    // read as KIP and SKip before 22 store it; SKip 22 and later keep it
    // in SI, which a file with no version cannot tell
    const unsure = si === undefined && (stored.a !== 1 || stored.b !== 0)
    if (unsure) {
      const note = `range read in ${s.display.unit || 'its unit'}, as the file names no version: check it`
      if (!notes.includes(note)) notes.push(note)
    }
    // six digits keep a small range such as 0..0.0004 m3/s apart
    const r = (v: number): number => Number(v.toPrecision(6))
    // a range finer than that keeps its bounds as they are
    return r(hi) > r(lo)
      ? { display: s.display, min: r(lo), max: r(hi), unsure }
      : { display: s.display, min: lo, max: hi, unsure }
  }

  switch (sel) {
    case 'widget-numeric': {
      const path = pathOf('numericPath')
      if (!path) return missing('numericPath')
      if (!can('value')) return none('the display has no value tile')
      return one({
        type: 'value',
        label: name || labelOf(path),
        bind: path,
        display: shown('numericPath').display,
        ...tint
      })
    }
    // Both show a text value, which a label here cannot: it shows
    // numbers only.
    case 'widget-text':
      return none('a text reading has no widget here')
    case 'widget-multi-state-switch':
      return none('a multi-state switch has no widget here')
    case 'widget-label':
      if (!can('label')) return none('the display has no label')
      return one({ type: 'label', label: name || 'Label', ...tint })
    case 'widget-gauge-ng-radial':
    case 'widget-gauge-steel':
    case 'widget-gauge-ng-linear':
    case 'widget-simple-linear':
    case 'widget-slider': {
      const path = pathOf('gaugePath')
      if (!path) return missing('gaugePath')
      const kind: WidgetKind =
        sel === 'widget-slider'
          ? 'slider'
          : sel.includes('linear')
            ? 'bar'
            : 'arc'
      const sc = scaled('gaugePath')
      // a gauge with a doubtful range only reads wrong; a slider would
      // command values its owner never set
      if (kind === 'slider' && sc?.unsure)
        return none(
          'its range may be in SI or in its unit, as the file names no version'
        )
      const label = name || labelOf(path)
      if (!can(kind) || !sc) {
        // a gauge with no scale reads as a plain number
        if (kind === 'slider' || !can('value'))
          return none(sc ? `the display has no ${kind}` : 'no scale set')
        notes.push(
          sc
            ? `a value tile, as the display has no ${kind}`
            : 'a value tile, as no scale is set'
        )
        return one({
          type: 'value',
          label,
          bind: path,
          display: shown('gaugePath').display,
          ...tint
        })
      }
      const gauge = isObj(cfg.gauge) ? cfg.gauge : {}
      return one({
        type: kind,
        label,
        bind: path,
        display: sc.display,
        min: sc.min,
        max: sc.max,
        ...(kind === 'bar' && gauge.subType === 'vertical'
          ? { vertical: true }
          : {}),
        ...tint
      })
    }
    case 'widget-gauge-ng-compass':
    case 'widget-gauge-steel-compass': {
      const path = pathOf('gaugePath')
      if (!path) return missing('gaugePath')
      if (can('compass') && /^navigation\.heading(Magnetic|True)$/.test(path))
        return one({
          type: 'compass',
          label: name || 'Heading',
          heading_ref: path.endsWith('True') ? 'true' : 'magnetic'
        })
      if (!can('value')) return none('the display has no compass for this path')
      return one({
        type: 'value',
        label: name || labelOf(path),
        bind: path,
        display: shown('gaugePath', 'deg', true).display
      })
    }
    case 'widget-wind-steer':
    case 'widget-windsteer':
    case 'widget-racesteer':
      if (!can('wind')) return none('the display has no wind instrument')
      // the dial reads these paths itself; a source chosen in KIP is lost
      for (const [k, own] of WIND_PATHS) {
        const raw = slot(k)?.path
        if (
          typeof raw === 'string' &&
          raw.trim() !== '' &&
          kipPath(raw) !== own
        )
          notes.push(`reads ${own}, not ${raw}`)
      }
      {
        const app = slot('appWindSpeed')
          ? shown(
              'appWindSpeed',
              undefined,
              false,
              'environment.wind.speedApparent'
            ).display
          : undefined
        // The dial shows one speed format for both winds: the apparent's,
        // else the true wind's. Where the true wind's differs from the
        // apparent's, that is the notice, and its own fallback notice
        // would name a conversion the dial never makes.
        const kept = notes.length
        const tru = slot('trueWindSpeed')
          ? shown(
              'trueWindSpeed',
              undefined,
              false,
              'environment.wind.speedTrue'
            ).display
          : undefined
        // m/s and Signal K's unit are the same numbers
        if (
          app &&
          tru &&
          (app.scale !== tru.scale || (app.offset ?? 0) !== (tru.offset ?? 0))
        ) {
          notes.length = kept
          const asked = String(slot('trueWindSpeed')?.convertUnitTo ?? '')
          notes.push(
            `true wind speed shown in ${app.unit || "Signal K's unit"}, not ${tru.unit || asked || "Signal K's unit"}`
          )
        }
        const display = app ?? tru
        return one({
          type: 'wind',
          label: name || 'Wind',
          ...(display ? { display } : {})
        })
      }
    case 'widget-heel-gauge':
    case 'widget-horizon':
    case 'widget-sea-horizon':
      if (!can('heel')) return none('the display has no heel gauge')
      // the gauge reads navigation.attitude itself
      for (const v of Object.values(isObj(paths) ? paths : {})) {
        const raw = isObj(v) ? v.path : undefined
        // the gauge itself reads fields of navigation.attitude
        const own =
          typeof raw === 'string'
            ? raw.trim().replace(/^(vessels\.)?self\./, '')
            : ''
        if (
          typeof raw === 'string' &&
          raw.trim() !== '' &&
          !HEEL_PATHS.has(own)
        )
          notes.push(`reads navigation.attitude, not ${raw}`)
      }
      return one({ type: 'heel', label: name || 'Heel' })
    case 'widget-autopilot':
      if (!can('autopilot')) return none('the display has no autopilot')
      {
        // the panel steers the server's default pilot over the v2 API
        const ap = isObj(cfg.autopilot) ? cfg.autopilot : {}
        const inst = ap.instanceId
        // A control for another pilot than the one chosen could steer the
        // wrong boat system, so such a widget is left out, not swapped.
        if (typeof inst === 'string' && inst !== '' && inst !== '_default')
          return none(
            `steers only the default autopilot, and this one steers "${inst}"`
          )
        if (ap.apiVersion === 'v1')
          notes.push('uses the v2 autopilot API, where KIP used v1')
      }
      return one({ type: 'autopilot', label: name || 'Autopilot' })
    case 'widget-position': {
      // KIP reads the two fields as numbers; a panel binds the object
      const field = (k: string, f: string): string | null => {
        const raw = slot(k)?.path
        if (typeof raw !== 'string') return null
        const m =
          /^(?:vessels\.self\.|self\.)?(.+)\.(latitude|longitude)$/.exec(
            raw.trim()
          )
        return m && m[2] === f && m[1] && POSITION_PATHS.includes(m[1])
          ? m[1]
          : null
      }
      const bindOf = (p: string): { bind?: string } =>
        p === 'navigation.position' ? {} : { bind: p }
      // SKip 15 and later name the object itself
      const whole = slot('positionPath')
      if (whole) {
        const p = kipPath(whole.path)
        if (!p || !POSITION_PATHS.includes(p))
          return none('its path is no position of this vessel')
        if (!can('position')) return none('the display has no position')
        return one({
          type: 'position',
          label: name || 'Position',
          ...bindOf(p),
          ...tint
        })
      }
      const lat = field('latPath', 'latitude')
      const lon = field('longPath', 'longitude')
      if (!lat || !lon)
        return none('its latitude and longitude are no position of this vessel')
      if (lat !== lon)
        return none('its latitude and longitude come from two positions')
      if (!can('position')) return none('the display has no position')
      const formatOf = (k: string): 'dms' | 'dm' | 'dd' => {
        const unit = String(slot(k)?.convertUnitTo ?? '')
        return /Sec$/.test(unit) ? 'dms' : /Min$/.test(unit) ? 'dm' : 'dd'
      }
      // a panel shows both fields in one format
      const format = formatOf('latPath')
      if (formatOf('longPath') !== format)
        notes.push(`longitude shown as ${format}, like the latitude`)
      return one({
        type: 'position',
        label: name || 'Position',
        ...bindOf(lat),
        format,
        ...tint
      })
    }
    case 'widget-datetime': {
      // a clock here shows the panel's own time, which is what KIP shows
      // for the server's navigation.datetime; another time it cannot show
      const raw = slot('gaugePath')?.path
      const path = kipPath(raw)
      if (
        typeof raw === 'string' &&
        raw !== '' &&
        path !== 'navigation.datetime'
      )
        return none(`it shows the time ${raw} names, a clock here only its own`)
      if (!can('clock')) return none('the display has no clock')
      notes.push(
        "runs on the panel's own clock, which the server's time only sets"
      )
      const given = String(cfg.dateFormat ?? 'dd/MM/yyyy HH:mm:ss')
      // Angular's named formats, as KIP passes them, in its default locale;
      // quoted text is no pattern
      const pattern = own(ANGULAR_FORMATS, given) ?? given
      const fmt = pattern.replace(/'(?:[^']|'')*'/g, ' ')
      // every field of a day: era, year, quarter, month, week, day, weekday
      const date = /[GyYQqMLwWdDEc]/.test(fmt)
      const time = /[HhKkms]/.test(fmt)
      const format =
        date && time ? 'datetime' : date ? 'date' : /s/.test(fmt) ? 'hms' : 'hm'
      // what the panel shows for each; any other pattern reads otherwise
      const ymd = '(?:y|yyyy)-MM-dd'
      const same: Record<typeof format, RegExp> = {
        hm: /^HH:mm$/,
        hms: /^HH:mm:ss$/,
        date: new RegExp(`^${ymd}$`),
        datetime: new RegExp(`^(?:${ymd}[ ,T]*HH:mm|HH:mm[ ,]*${ymd})$`)
      }
      const shownAs: Record<typeof format, string> = {
        hm: '14:05',
        hms: '14:05:09',
        date: '2026-12-23',
        datetime: '14:05 over 2026-12-23'
      }
      // quoted text is shown too, which the panel does not
      if (!same[format].test(pattern.replace(/\s+/g, ' ').trim()))
        notes.push(`"${given}" shown as ${shownAs[format]}`)
      const zone = String(cfg.dateTimezone ?? '')
      const utc = /^(?:Etc\/)?(?:UTC|GMT|Zulu|UCT)$/i.test(zone)
      if (zone !== '' && !utc)
        notes.push(
          `time zone "${zone}" not taken over: the panel shows its own`
        )
      return one({
        type: 'clock',
        label: name,
        format,
        ...(utc ? { utc: true } : {}),
        ...tint
      })
    }
    case 'widget-racer-timer':
    case 'widget-racetimer': {
      if (!can('timer')) return none('the display has no timer')
      notes.push(
        'counts down on the panel from 5 minutes, not from the start time the server holds'
      )
      return one({ type: 'timer', label: name || 'Start', minutes: 5, ...tint })
    }
    case 'widget-freeboardsk':
      if (!can('chart')) return none('the display has no chart')
      return one({ type: 'chart', label: name || 'Chart' })
    case 'widget-data-chart': {
      const ds =
        typeof cfg.datasetUUID === 'string'
          ? datasets.get(cfg.datasetUUID)
          : undefined
      // a file of dashboards alone holds no datasets: the chart's own
      // path and period may not be what KIP draws
      const unresolved =
        typeof cfg.datasetUUID === 'string' && cfg.datasetUUID !== '' && !ds
      // KIP 11 moved a chart's settings into its dataset, which wins; one
      // the panel cannot bind is not traded for the chart's own path
      if (ds && !kipPath(ds.path))
        return none(
          typeof ds.path === 'string' && ds.path !== ''
            ? `its dataset reads ${ds.path}, no path of this vessel`
            : 'its dataset names no path'
        )
      const path = ds ? kipPath(ds.path) : kipPath(cfg.datachartPath)
      if (unresolved && path)
        notes.push(
          `its dataset is not in the file: drew ${path} and its period as the chart names them, check them`
        )
      if (unresolved && !path) return none('its dataset is not in the file')
      const dsSource = ds?.pathSource
      if (
        typeof dsSource === 'string' &&
        dsSource !== '' &&
        dsSource !== 'default'
      )
        notes.push(`source "${dsSource}" of ${String(ds?.path)} not taken over`)
      if (!path) return none('no path set')
      if (!can('trend')) return none('the display has no trend')
      const per: Record<string, number> = {
        second: 1,
        minute: 60,
        hour: 3600,
        day: 86400
      }
      const period = num(ds?.period) ?? num(cfg.period) ?? 10
      const scale = String(ds?.timeScaleFormat ?? cfg.timeScale ?? '')
      // KIP also names fixed windows, such as "Last 30 Minutes"
      const fixed = /^Last (?:(\d+) )?(Minute|Hour|Day)s?$/i.exec(scale)
      const span = fixed
        ? Number(fixed[1] ?? 1) * (per[(fixed[2] ?? '').toLowerCase()] ?? 60)
        : period * (per[scale] ?? 60)
      return one({
        type: 'trend',
        label: name || labelOf(path),
        bind: path,
        display: shown('', cfg.convertUnitTo, false, path).display,
        window_s: Math.max(60, Math.min(86400, Math.round(span)))
      })
    }
    case 'widget-boolean-switch': {
      const list: Obj[] = Array.isArray(paths)
        ? paths.filter(isObj)
        : isObj(paths)
          ? Object.entries(paths).flatMap(([k, v]) =>
              isObj(v) ? [{ pathID: k, ...v }] : []
            )
          : []
      const ctrls = Array.isArray(cfg.multiChildCtrls)
        ? cfg.multiChildCtrls.filter(isObj)
        : []
      const made: Part[] = []
      for (const c of ctrls) {
        const p = list.find((x) => x.pathID === c.pathID)
        const path = p ? kipPath(p.path) : null
        const named =
          typeof c.ctrlLabel === 'string' && c.ctrlLabel ? c.ctrlLabel : ''
        if (!path) {
          notes.push(`${named || 'a switch'}: no path of this vessel`)
          continue
        }
        const label = named || labelOf(path)
        const on = c.isNumeric === true ? 1 : true
        // KIP's control types: 1 a toggle, 2 a push button, 3 a light.
        // With putEnable off KIP sends nothing, so a control shows only.
        let t = String(c.type)
        if (cfg.putEnable === false && t !== '3') {
          t = '3'
          notes.push(`${label}: KIP sends nothing from it, so it shows only`)
        }
        if (t === '3' && can('lamp'))
          made.push({ type: 'lamp', label, bind: path })
        else if (t === '2' && can('button')) {
          // KIP sends the press only, repeated while held, and nothing
          // on release
          made.push({ type: 'button', label, bind: path, press_value: on })
          notes.push(`${label}: sends once per press, not again while held`)
        }
        // a toggle here always PUTs true or false, which a numeric
        // switch may refuse
        else if (
          t !== '2' &&
          t !== '3' &&
          c.isNumeric !== true &&
          can('toggle')
        )
          made.push({ type: 'toggle', label, bind: path })
        else
          notes.push(
            t !== '2' && t !== '3' && c.isNumeric === true
              ? `${label}: a numeric toggle, which a toggle here cannot send`
              : `${label}: the display has no ${t === '3' ? 'lamp' : t === '2' ? 'button' : 'toggle'}`
          )
      }
      if (made.length === 0)
        return none('switch panel with no switch this display takes')
      const w = num(node.w) ?? 1
      const h = num(node.h) ?? 1
      const tall = h >= w
      return {
        name: title,
        notes,
        parts: made.map((part, i) => ({
          part,
          cell: tall
            ? { x: 0, y: i / made.length, w: 1, h: 1 / made.length }
            : { x: i / made.length, y: 0, w: 1 / made.length, h: 1 }
        }))
      }
    }
    case 'widget-bms': {
      const bms = isObj(cfg.bms) ? cfg.bms : {}
      const tracked = Array.isArray(bms.trackedDevices)
        ? bms.trackedDevices.filter(isObj)
        : []
      const all = [
        ...new Set(tracked.map((t) => (typeof t.id === 'string' ? t.id : '')))
      ]
      const ids = all.filter((id) => /^[A-Za-z0-9_-]+$/.test(id))
      // a battery whose id is no path segment cannot be bound; say so
      const dropped = all
        .filter((id) => !ids.includes(id))
        .map((id) =>
          id === ''
            ? 'a battery with no id left out'
            : `battery "${id}" left out: its id is no Signal K path name`
        )
      if (ids.length === 0)
        return none(
          all.length === 0
            ? 'battery monitor with no batteries chosen'
            : 'battery monitor whose batteries have no Signal K path name'
        )
      if (!can('battery')) return none('the display has no battery widget')
      return spread(
        title,
        ids.map((id) => {
          const base = `electrical.batteries.${id}`
          return {
            type: 'battery',
            label: labelOf(id),
            bind: `${base}.capacity.stateOfCharge`,
            voltage_bind: `${base}.voltage`,
            current_bind: `${base}.current`,
            time_bind: `${base}.capacity.timeRemaining`
          }
        }),
        node,
        dropped
      )
    }
    case 'widget-zones-state-panel': {
      // a light per path, lit by the notification its zones raise
      const list = Array.isArray(paths) ? paths.filter(isObj) : []
      const ctrls = Array.isArray(cfg.multiChildCtrls)
        ? cfg.multiChildCtrls.filter(isObj)
        : []
      if (!can('lamp')) return none('the display has no lamp')
      const made: Part[] = []
      for (const c of ctrls) {
        const p = list.find((x) => x.pathID === c.pathID)
        const path = p ? kipPath(p.path) : null
        const named =
          typeof c.ctrlLabel === 'string' && c.ctrlLabel ? c.ctrlLabel : ''
        if (!path) {
          notes.push(`${named || 'a light'}: no path of this vessel`)
          continue
        }
        const label = named || labelOf(path)
        made.push({
          type: 'lamp',
          label,
          bind: path.startsWith('notifications.')
            ? path
            : `notifications.${path}`,
          active: 'alarm'
        })
      }
      return made.length > 0
        ? spread(title, made, node, notes)
        : none('zones panel with no paths')
    }
    default: {
      const known = own(KIP_NAMES, sel)
      return none(
        known ? `${known} has no widget here` : `unknown widget "${sel || '?'}"`
      )
    }
  }
}

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'w'
  )
}

const PAD = 4

export function importKip(
  json: unknown,
  opts: KipImportOptions
): KipImportResult {
  const { source, si, grid, list, datasets } = dashboardsOf(json)
  const can = (k: WidgetKind): boolean => opts.kinds.has(k)
  const screens: Screen[] = []
  const skipped: KipSkip[] = []
  const partial: KipSkip[] = []
  const ids = new Set<string>()
  const pageIds = new Set<string>()
  const fresh = (base: string, taken: Set<string>): string => {
    const b = slug(base)
    let id = b
    for (let n = 2; taken.has(id); n++) id = `${b}_${n}`
    taken.add(id)
    return id
  }
  const W = opts.pageW
  const H = opts.pageH
  for (const d of list) {
    const widgets: Widget[] = []
    for (const leaf of leaves(d.nodes, WHOLE, grid, grid)) {
      const r = convert(leaf.node, si, can, opts.units, datasets)
      if (r.reason !== undefined) {
        skipped.push({ dashboard: d.name, widget: r.name, reason: r.reason })
        continue
      }
      for (const reason of r.notes ?? [])
        partial.push({ dashboard: d.name, widget: r.name, reason })
      for (const { part, cell } of r.parts) {
        const b = leaf.box
        const x0 = (b.x + b.w * cell.x) * W
        const y0 = (b.y + b.h * cell.y) * H
        const x1 = (b.x + b.w * (cell.x + cell.w)) * W
        const y1 = (b.y + b.h * (cell.y + cell.h)) * H
        // A sliver of a box still gets 8 px, moved back onto the page.
        const w = Math.min(
          W,
          Math.max(8, Math.round(x1 - PAD) - Math.round(x0 + PAD))
        )
        const h = Math.min(
          H,
          Math.max(8, Math.round(y1 - PAD) - Math.round(y0 + PAD))
        )
        const x = Math.max(0, Math.min(Math.round(x0 + PAD), W - w))
        const y = Math.max(0, Math.min(Math.round(y0 + PAD), H - h))
        widgets.push({
          ...part,
          id: fresh(part.label ?? part.type, ids),
          x,
          y,
          w,
          h
        } as unknown as Widget)
      }
    }
    if (widgets.length === 0) continue
    screens.push({
      id: fresh(d.name, pageIds),
      title: d.name.slice(0, 24),
      widgets
    })
  }
  return { source, screens, skipped, partial }
}
