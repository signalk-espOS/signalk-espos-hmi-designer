import type { HelloResponse, Screen, Widget, WidgetKind } from './schema'
import { bindsOf, fixedSourcesOf } from './widgetBinds'

/** How many Signal K subscriptions a panel held before it reported its
 *  own number: espOS's default of 48. */
export const PANEL_SUBSCRIPTIONS = 48
/** The ones the panel takes for itself: notifications.*,
 *  environment.mode and, until its clock is set, navigation.datetime. */
export const PANEL_OWN_SUBSCRIPTIONS = 3
/** What a layout may use on one screen of a panel that does not say. */
export const LAYOUT_SUBSCRIPTIONS =
  PANEL_SUBSCRIPTIONS - PANEL_OWN_SUBSCRIPTIONS

/** The paths a screen of this panel may bind: what its /hello reports,
 *  else what older firmware holds. Without an answer from the panel the
 *  smaller number is the safe one to warn at. */
export function layoutSubscriptions(
  hello: HelloResponse | null | undefined
): number {
  const n = hello?.display?.subscriptions
  return typeof n === 'number' && Number.isInteger(n) && n >= 0
    ? n
    : LAYOUT_SUBSCRIPTIONS
}

// The kinds whose binds the panel subscribes; a button only writes its
// bind, and an alert or a notifications list read the panel's own
// notifications subscription.
const SUBSCRIBING_KINDS = new Set<WidgetKind>([
  'label',
  'value',
  'toggle',
  'arc',
  'bar',
  'bargroup',
  'slider',
  'select',
  'lamp',
  'tank',
  'battery',
  'trend'
])

// The anchor widgets read a fixed family the sailing sources do not list.
const ANCHOR_PATHS: Partial<Record<WidgetKind, readonly string[]>> = {
  anchor: [
    'navigation.anchor.state',
    'navigation.anchor.apparentBearing',
    'navigation.anchor.currentRadius',
    'navigation.anchor.maxRadius'
  ],
  anchor_track: [
    'navigation.anchor.state',
    'navigation.anchor.bearingTrue',
    'navigation.anchor.currentRadius',
    'navigation.anchor.maxRadius'
  ]
}

// The autopilot tile subscribes only what its size has room for, as the
// firmware's pilot_binds() and fit_of() in helm_widgets.cpp decide.
function autopilotSubscriptions(w: Widget): string[] {
  if (w.type !== 'autopilot') return []
  const mag = w.heading_ref !== 'true'
  const width = Math.max(w.w || 320, 200)
  const height = Math.max(w.h || 260, 140)
  const bh = height >= 260 ? 52 : 44
  const readH = Math.max(0, height - 8 - 2 * bh - 6 - 6 - 30)
  const out = [
    'steering.autopilot.state',
    'steering.autopilot.mode',
    'steering.autopilot.target',
    'steering.autopilot.engaged',
    mag ? 'navigation.headingMagnetic' : 'navigation.headingTrue',
    'steering.autopilot.target.headingMagnetic',
    'steering.autopilot.target.headingTrue',
    'navigation.magneticVariation'
  ]
  if (w.tack !== false) out.push('steering.autopilot.availableActions')
  if (readH >= 14 + 72) out.push('steering.rudderAngle')
  if (readH >= 64) out.push('navigation.course.calcValues.distance')
  if (readH >= 72) {
    out.push(
      'environment.wind.angleApparent',
      mag
        ? 'navigation.course.calcValues.bearingMagnetic'
        : 'navigation.course.calcValues.bearingTrue'
    )
  }
  const waypoint =
    (width >= 300 && readH >= 114) ||
    readH >= width / 2 + 59 ||
    (width >= 680 && readH >= 72)
  if (waypoint) {
    out.push(
      'navigation.course.calcValues.crossTrackError',
      'navigation.course.calcValues.timeToGo',
      'navigation.course.activeRoute#pointIndex',
      'navigation.course.activeRoute#pointTotal'
    )
  }
  return out
}

// An @ bind is fed by the panel itself.
const fromServer = (key: string): boolean => !key.startsWith('@')

/** The subscriptions a widget holds while its screen is shown, by the
 *  names the panel keys them with: each field of an object value is one
 *  of its own (navigation.attitude#roll). */
export function subscriptionsOf(w: Widget): string[] {
  const out = [
    ...(SUBSCRIBING_KINDS.has(w.type) ? bindsOf(w) : []),
    ...(w.type === 'autopilot'
      ? autopilotSubscriptions(w)
      : fixedSourcesOf(w).map((s) => s.key)),
    ...(ANCHOR_PATHS[w.type] ?? [])
  ]
  return out.filter(fromServer)
}

/** The paths a widget records, which stay subscribed on every screen. */
export function recordedOf(w: Widget): string[] {
  if (w.type === 'trend') return bindsOf(w).filter(fromServer)
  if (
    (w.type === 'value' || w.type === 'arc' || w.type === 'bar') &&
    (w.history_s ?? 0) > 0 &&
    w.bind
  ) {
    return fromServer(w.bind) ? [w.bind] : []
  }
  return []
}

export interface ScreenBudget {
  index: number
  title: string
  /** Subscriptions this screen needs, the recorded paths of every screen
   *  included. */
  count: number
}

/** The screens that need more subscriptions than a panel has left for
 *  the layout. A path past the limit gets none and shows no reading. */
export function screensOverBudget(
  screens: readonly Screen[],
  limit: number = LAYOUT_SUBSCRIPTIONS
): ScreenBudget[] {
  const recorded = new Set(
    screens.flatMap((s) => s.widgets.flatMap(recordedOf))
  )
  const out: ScreenBudget[] = []
  screens.forEach((s, index) => {
    const keys = new Set(recorded)
    for (const w of s.widgets) for (const k of subscriptionsOf(w)) keys.add(k)
    if (keys.size > limit) out.push({ index, title: s.title, count: keys.size })
  })
  return out
}

/** The warning for screens over the limit, null when none is. */
export function budgetWarning(
  over: readonly ScreenBudget[],
  limit: number = LAYOUT_SUBSCRIPTIONS
): string | null {
  if (over.length === 0) return null
  const list = over
    .map((b) => `${b.title || `screen ${b.index + 1}`} (${b.count})`)
    .join(', ')
  return (
    `Too many values for the panel: it can follow ${limit} Signal K paths ` +
    `per screen, counting the trends and histories of every screen. ` +
    `Values past that show no reading. Over the limit: ${list}.`
  )
}
