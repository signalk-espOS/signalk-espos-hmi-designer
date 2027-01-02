import type { Screen, Widget, WidgetKind } from './schema'
import { bindsOf, fixedSourcesOf } from './widgetBinds'

/** How many Signal K subscriptions an espOS panel holds (espOS's
 *  ESPOS_SK_MAX_SUBS). Change it here when espOS raises it. */
export const PANEL_SUBSCRIPTIONS = 48
/** The ones the panel takes for itself: notifications.*,
 *  environment.mode and, until its clock is set, navigation.datetime. */
export const PANEL_OWN_SUBSCRIPTIONS = 3
/** What a layout may use on one screen. */
export const LAYOUT_SUBSCRIPTIONS =
  PANEL_SUBSCRIPTIONS - PANEL_OWN_SUBSCRIPTIONS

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

// An @ bind is fed by the panel itself.
const fromServer = (key: string): boolean => !key.startsWith('@')

/** The subscriptions a widget holds while its screen is shown, by the
 *  names the panel keys them with: each field of an object value is one
 *  of its own (navigation.attitude#roll). */
export function subscriptionsOf(w: Widget): string[] {
  const out = [
    ...(SUBSCRIBING_KINDS.has(w.type) ? bindsOf(w) : []),
    ...fixedSourcesOf(w).map((s) => s.key),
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
