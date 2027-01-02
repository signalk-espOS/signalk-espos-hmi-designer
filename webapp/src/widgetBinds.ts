import { resolveBindPath } from './api'
import type { TankWidget, Widget, WidgetKind } from './schema'

/** Every SK path a widget binds. Top-level for most kinds; the
 *  sub-bars inside a bargroup each contribute their own path, and the
 *  level widgets their second paths. A lamp on notifications.* binds no
 *  value path. */
export function bindsOf(w: Widget): string[] {
  const out: string[] = []
  // A position's bind is an object, read as its fields (fixedSourcesOf);
  // an alert's is a notification, which binds no value.
  if ('bind' in w && w.bind && w.type !== 'position' && w.type !== 'alert') {
    if (!(w.type === 'lamp' && w.bind.startsWith('notifications.')))
      out.push(w.bind)
  }
  if (w.type === 'bargroup') {
    for (const b of w.bars) if (b.bind) out.push(b.bind)
  }
  if (w.type === 'tank' && w.capacity_bind) out.push(w.capacity_bind)
  if (w.type === 'battery') {
    for (const b of [w.voltage_bind, w.current_bind, w.time_bind])
      if (b) out.push(b)
  }
  if (w.type === 'trend' && w.bind2) out.push(w.bind2)
  return out
}

export type SideBindField =
  'capacity_bind' | 'voltage_bind' | 'current_bind' | 'time_bind'

/** The side paths that go with a level widget's main bind. */
function derivedSides(
  kind: WidgetKind,
  bind: string
): Partial<Record<SideBindField, string>> {
  if (kind === 'tank') {
    const m = /^(tanks\.[^.]+\.[^.]+)\.currentLevel$/.exec(bind)
    return m ? { capacity_bind: `${m[1]}.capacity` } : {}
  }
  if (kind === 'battery') {
    const m = /^(electrical\.batteries\.[^.]+)\.capacity\.stateOfCharge$/.exec(
      bind
    )
    return m
      ? {
          voltage_bind: `${m[1]}.voltage`,
          current_bind: `${m[1]}.current`,
          time_bind: `${m[1]}.capacity.timeRemaining`
        }
      : {}
  }
  return {}
}

/** The paths that usually sit beside a level widget's main bind, filled
 *  in when it is chosen: a tank's capacity, a battery's voltage, current
 *  and time remaining. Only paths the server has. A field still empty is
 *  filled; one that was filled from the previous main bind follows the
 *  new one, and is cleared when the new one has no such path. A path
 *  picked by hand stays. */
export function siblingBinds(
  w: Widget,
  bind: string,
  known: ReadonlySet<string>
): Partial<Record<SideBindField, string | undefined>> {
  const out: Partial<Record<SideBindField, string | undefined>> = {}
  if (w.type !== 'tank' && w.type !== 'battery') return out
  const before = 'bind' in w ? derivedSides(w.type, w.bind) : {}
  const after = derivedSides(w.type, bind)
  const fields = new Set([
    ...Object.keys(before),
    ...Object.keys(after)
  ]) as Set<SideBindField>
  const rec = w as Partial<Record<SideBindField, string>>
  for (const f of fields) {
    const cur = rec[f]
    const followed = cur !== undefined && cur === before[f] && w.bind !== bind
    if (cur && !followed) continue
    const p = after[f]
    const next = p && known.has(p) ? p : undefined
    if (next !== cur) out[f] = next
  }
  return out
}

/** Kinds that PUT to their own bind when touched, so their path
 *  picker offers paths that take a PUT first. */
export const BIND_WRITING_KINDS = new Set<WidgetKind>([
  'toggle',
  'button',
  'slider',
  'select'
])

/** Kinds that drive the panel itself and never take a SignalK bind. */
export const PANEL_LOCAL_KINDS = new Set<WidgetKind>([
  'voice',
  'speaker',
  'mic',
  'volume',
  'stream'
])

/** Kinds that own a fixed family of SignalK paths instead of a `bind`:
 *  the sailing instruments and the chart. */
export const SAIL_KINDS = new Set<WidgetKind>([
  'wind',
  'compass',
  'heel',
  'performance',
  'rudder',
  'autopilot',
  'heading_tape',
  'chart',
  'horizon'
])

/** Kinds that read nothing from Signal K: the display's own clock and
 *  race timer. */
export const NO_DATA_KINDS = new Set<WidgetKind>(['clock', 'timer'])

/** One path a sailing widget reads. `bind` is what the designer
 *  subscribes to (a field of an object value is written as an extended
 *  bind, navigation.attitude.roll); `key` is the name the panel and the
 *  WASM preview know it by (navigation.attitude#roll). */
export interface FixedSource {
  bind: string
  key: string
  /** Units of a field, which the server's path list cannot give. */
  units?: string
}

const plain = (p: string): FixedSource => ({ bind: p, key: p })

/** The object values the field sources read and the server's path list
 *  (`known`) lacks: the course API sends navigation.course.activeRoute on
 *  the stream only. One inside a known path stays out, or it would hide
 *  the path the server sends. */
export function objectPathsOf(
  sources: readonly FixedSource[],
  known: readonly string[]
): string[] {
  const server = new Set(known)
  const out = new Set<string>()
  for (const { key } of sources) {
    const at = key.indexOf('#')
    if (at < 0) continue
    const path = key.slice(0, at)
    if (server.has(path)) continue
    if (resolveBindPath(path, server).fieldPath.length === 0) out.add(path)
  }
  return [...out]
}

const AUTOPILOT_PATHS = [
  'steering.autopilot.target',
  'steering.autopilot.mode',
  'steering.autopilot.engaged',
  'steering.autopilot.state'
]

// The target under names that say its reference, and the variation that
// turns it into the other one: the firmware reads them to place the target
// in the reference of heading_ref.
const TARGET_REF_PATHS = [
  'steering.autopilot.target.headingMagnetic',
  'steering.autopilot.target.headingTrue',
  'navigation.magneticVariation'
]

const headingPath = (mag: boolean): string =>
  mag ? 'navigation.headingMagnetic' : 'navigation.headingTrue'

/** The paths a sailing or helm widget reads with its options, as the
 *  firmware's sail_widgets.cpp and helm_widgets.cpp pick them. Empty for
 *  every other kind. */
export function fixedSourcesOf(w: Widget): FixedSource[] {
  switch (w.type) {
    case 'autopilot': {
      const mag = w.heading_ref !== 'true'
      return [
        plain('steering.autopilot.state'),
        plain('steering.autopilot.mode'),
        plain('steering.autopilot.target'),
        plain('steering.autopilot.engaged'),
        plain(headingPath(mag)),
        ...(w.tack === false
          ? []
          : [plain('steering.autopilot.availableActions')]),
        plain('steering.rudderAngle'),
        plain('environment.wind.angleApparent'),
        plain(
          mag
            ? 'navigation.course.calcValues.bearingMagnetic'
            : 'navigation.course.calcValues.bearingTrue'
        ),
        plain('navigation.course.calcValues.distance'),
        plain('navigation.course.calcValues.crossTrackError'),
        plain('navigation.course.calcValues.timeToGo'),
        ...['pointIndex', 'pointTotal'].map((f) => ({
          bind: `navigation.course.activeRoute.${f}`,
          key: `navigation.course.activeRoute#${f}`
        })),
        ...TARGET_REF_PATHS.map(plain)
      ]
    }
    case 'heading_tape': {
      const mag = w.heading_ref !== 'true'
      const markers = w.markers ?? ['cog', 'waypoint', 'autopilot']
      const out = [plain(headingPath(mag))]
      if (markers.includes('cog'))
        out.push(
          plain(
            mag
              ? 'navigation.courseOverGroundMagnetic'
              : 'navigation.courseOverGroundTrue'
          )
        )
      if (markers.includes('waypoint'))
        out.push(
          plain(
            mag
              ? 'navigation.course.calcValues.bearingMagnetic'
              : 'navigation.course.calcValues.bearingTrue'
          )
        )
      if (markers.includes('wind'))
        out.push(
          plain(
            mag
              ? 'environment.wind.directionMagnetic'
              : 'environment.wind.directionTrue'
          )
        )
      if (markers.includes('autopilot'))
        out.push(...[...AUTOPILOT_PATHS, ...TARGET_REF_PATHS].map(plain))
      return out
    }
    case 'wind': {
      const trueWind = w.true_wind ?? true
      const target = w.target_angle ?? false
      const out = [
        plain('environment.wind.angleApparent'),
        plain('environment.wind.speedApparent')
      ]
      if (trueWind || target) out.push(plain('environment.wind.angleTrueWater'))
      if (trueWind) out.push(plain('environment.wind.speedTrue'))
      if (target) out.push(plain('performance.targetAngle'))
      return out
    }
    case 'compass': {
      const mag = w.heading_ref !== 'true'
      const markers = w.markers ?? ['cog', 'waypoint']
      const out = [
        plain(mag ? 'navigation.headingMagnetic' : 'navigation.headingTrue')
      ]
      if (markers.includes('cog'))
        out.push(
          plain(
            mag
              ? 'navigation.courseOverGroundMagnetic'
              : 'navigation.courseOverGroundTrue'
          )
        )
      if (markers.includes('waypoint'))
        out.push(
          plain(
            mag
              ? 'navigation.course.calcValues.bearingMagnetic'
              : 'navigation.course.calcValues.bearingTrue'
          )
        )
      if (markers.includes('wind'))
        out.push(
          plain(
            mag
              ? 'environment.wind.directionMagnetic'
              : 'environment.wind.directionTrue'
          )
        )
      return out
    }
    case 'heel':
    case 'horizon':
      return ['roll', 'pitch'].map((f) => ({
        bind: `navigation.attitude.${f}`,
        key: `navigation.attitude#${f}`,
        units: 'rad'
      }))
    case 'position': {
      const p = w.bind || 'navigation.position'
      return ['latitude', 'longitude'].map((f) => ({
        bind: `${p}.${f}`,
        key: `${p}#${f}`,
        units: 'deg'
      }))
    }
    case 'performance':
      return [
        plain('navigation.speedThroughWater'),
        plain('performance.polarSpeed'),
        plain('performance.velocityMadeGood')
      ]
    case 'rudder':
      return [plain('steering.rudderAngle')]
    case 'chart':
      return [
        ...['latitude', 'longitude'].map((f) => ({
          bind: `navigation.position.${f}`,
          key: `navigation.position#${f}`,
          units: 'deg'
        })),
        plain('navigation.courseOverGroundTrue'),
        plain('navigation.speedOverGround'),
        plain('navigation.headingTrue')
      ]
    default:
      return []
  }
}

/** Whether a tank draws a volume line, as the firmware decides: only with
 *  a capacity path or a positive fixed capacity. Its display block formats
 *  that line and nothing else; the percentage needs no setting. */
export function tankHasCapacity(w: TankWidget): boolean {
  return Boolean(w.capacity_bind) || (w.capacity ?? 0) > 0
}
