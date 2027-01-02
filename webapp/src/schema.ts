// Mirror of the JLP device-side schema v1 (espos-p4-cockpit
// main/jlp/widgets/widget_factory.cpp). Kept here as the single
// source of truth on the designer side; the runtime /hello response
// from the device adds the authoritative widget catalog.

export const SCHEMA_VERSION = 1 as const

export type WidgetKind =
  | 'label'
  | 'value'
  | 'toggle'
  | 'arc'
  | 'bar'
  | 'bargroup'
  | 'button'
  | 'notifications'
  | 'anchor'
  | 'anchor_track'
  | 'voice'
  | 'speaker'
  | 'mic'
  | 'volume'
  | 'stream'
  | 'slider'
  | 'tank'
  | 'battery'
  | 'lamp'
  | 'trend'
  | 'wind'
  | 'compass'
  | 'heel'
  | 'performance'
  | 'rudder'
  | 'autopilot'
  | 'heading_tape'
  | 'chart'
  | 'position'
  | 'clock'
  | 'horizon'
  | 'select'
  | 'timer'
  | 'alert'

export interface DisplayConfig {
  unit?: string
  scale?: number
  offset?: number
  decimals?: number
  /** Desired pixel font size for the widget's primary text (label
   *  caption, value readout). LVGL can't synthesize fonts at
   *  runtime, so the firmware snaps to the closest compiled size at
   *  or below this value: those in `/hello.display.font_sizes`, or
   *  14, 16, 20, 28 and 36 on firmware that lists none. Omit to use
   *  the widget's default. */
  font_size?: number
}

export interface WidgetCommon {
  type: WidgetKind
  id: string
  x: number
  y: number
  w: number
  h: number
  label?: string
  bind?: string
  display?: DisplayConfig
  /** Optional fixed background color (hex e.g. "#f85149"). When the
   *  widget binds a path and the path's SK zones match the current
   *  value, the zone color wins. Use these for purely action-coloured
   *  widgets (STOP=red, ACK=yellow) that have no SK feedback loop. */
  bg_color?: string
  /** Optional fixed foreground color (value text / arc indicator).
   *  Same zone-wins precedence as bg_color. */
  fg_color?: string
}

export interface LabelWidget extends WidgetCommon {
  type: 'label'
  /** When bound, a label shows the formatted live value by default
   *  (matching `value`). Set true to show the SK meta `description`
   *  instead (e.g. a switch-state bind reads "BMS DnC" rather than
   *  "1.0"). */
  show_description?: boolean
}

/** Big-number readout tile. Always shows the formatted live value
 *  as the dominant glyph; small caption top-left, small unit
 *  bottom-right. Zone state tints the whole tile background by
 *  default — `bg_color`/`fg_color` apply only when no SK zone
 *  matches the current value. Use this whenever the operator needs
 *  to read a number at a glance (SOC %, instantaneous current,
 *  speed over ground, etc). */
/** Seconds of the reading the panel records, shown as a trend in a
 *  window when the tile is tapped (60 to 86400). Omitted: no record. */
export interface HistoryOnTap {
  history_s?: number
}

export interface ValueWidget extends WidgetCommon, HistoryOnTap {
  type: 'value'
  bind: string
  display?: DisplayConfig
}

export interface ToggleWidget extends WidgetCommon {
  type: 'toggle'
  bind: string
  /** Only `font_size` from DisplayConfig is honored — toggle has no
   *  unit/scale/offset/decimals since the value is bool. Lets the
   *  caption text be sized like value/label widgets. */
  display?: DisplayConfig
}

/** Advisory color band on an arc widget. `from` and `to` are in the
 *  arc's display-space (after `display.scale`/`offset`). Painted as
 *  a thin ring behind the live indicator. */
export interface ArcBand {
  from: number
  to: number
  color: string
}

export interface ArcWidget extends WidgetCommon, HistoryOnTap {
  type: 'arc'
  bind: string
  min: number
  max: number
  start_angle?: number
  end_angle?: number
  /** N evenly-spaced major tick marks around the arc; 0/omit = none. */
  ticks?: number
  /** Print min, max, and intermediate tick values around the arc. */
  tick_labels?: boolean
  /** Advisory colored bands painted as a ring behind the indicator. */
  bands?: ArcBand[]
}

export interface BarWidget extends WidgetCommon, HistoryOnTap {
  type: 'bar'
  bind: string
  min: number
  max: number
  vertical?: boolean
}

/** One bar inside a bargroup. Independent bind/range/display so each
 *  bar can pull from a different SK path with its own units. */
export interface BarGroupBar {
  label: string
  bind: string
  min: number
  max: number
  display?: DisplayConfig
}

/** Group of N bars under a single caption. Each bar binds
 *  independently; SK zones tint each bar individually. */
export interface BarGroupWidget extends WidgetCommon {
  type: 'bargroup'
  bars: BarGroupBar[]
}

/** One column in a notifications-list widget. `field` is a dotted
 *  path inside the row object (e.g. `"path"`, `"state"`, `"message"`,
 *  `"createdAt"`). `format` is a tiny printf-style template applied
 *  when the field is rendered. */
export interface ListColumn {
  label: string
  field: string
  width?: number
  /** printf-like template, e.g. "%.2f nm" or "%H:%M" for time
   *  strings (designer implements a minimal strftime subset). */
  format?: string
}

/** Tabular notifications viewer.
 *
 *  Renders rows from the device's notifications registry (a flat
 *  array of `{path, state, message, createdAt?, ...}` derived from
 *  every `notifications.*` SK path the device has seen). The
 *  designer mirrors that array client-side by polling SK.
 *
 *  Today's only data source is `notifications`. A future generic
 *  table widget (bind: arbitrary array path, vessels.* iterator,
 *  etc.) would land as a separate kind. */
export interface NotificationsWidget extends WidgetCommon {
  type: 'notifications'
  max_rows?: number
  row_height?: number
  columns: ListColumn[]
  /** Optional field that names a zone state (alert/warn/etc.) used
   *  to tint each row's background per the maritime palette. */
  row_color_field?: string
  /** Include cleared entries (state="normal"/"nominal"). Default
   *  false — a "pending" list shouldn't show what's already
   *  cleared. Set true for an audit-style snapshot of every known
   *  notification path. */
  include_cleared?: boolean
}

/** Momentary / hold-to-act button.
 *
 *  - `bind` (required): the SK path to PUT.
 *  - `press_value`: value sent on press.
 *  - `release_value` (optional): value sent on release. Omit for a
 *    one-shot action like ACK.
 *  - `hold_ms` (optional): when set, the press_value PUT only fires
 *    after the button has been held this long; releasing earlier
 *    cancels with no PUT. Use as a safety latch for STOP, anchor
 *    release, etc.
 */
export interface ButtonWidget extends WidgetCommon {
  type: 'button'
  bind: string
  /** A `null` value PUTs an explicit JSON null — e.g. clearing
   *  navigation.anchor.position to raise the anchor. */
  press_value: boolean | number | string | null
  release_value?: boolean | number | string | null
  hold_ms?: number
}

/** Anchor-watch dial. A compass rose with a needle to the dropped
 *  anchor plus a radius ring showing how close the boat is to the
 *  alarm limit. Takes no `bind` — it owns a fixed navigation.anchor.*
 *  path family published by an anchor-alarm plugin (state,
 *  currentRadius, maxRadius, apparentBearing). The drag alarm itself
 *  rides notifications.navigation.anchor via the alert overlay, not
 *  this widget. `display` scales the centre distance text (metres by
 *  default). */
export interface AnchorWidget extends WidgetCommon {
  type: 'anchor'
}

/** Anchor-swing plot. Distinct from the anchor dial because it uses the
 *  true bearing, not the boat-relative one, so the swing stays fixed to
 *  the ground and reflects real wind/current shifts. The tail is bounded
 *  and load-relative (no SK History dependency), which keeps it cheap to
 *  render live. */
export interface AnchorTrackWidget extends WidgetCommon {
  type: 'anchor_track'
}

/** Push-to-talk. Press and hold to stream the mic; release to send. */
export interface VoiceWidget extends WidgetCommon {
  type: 'voice'
}

/** Panel speaker switch. ON = you hear things, OFF = silent. Defaults ON. */
export interface SpeakerWidget extends WidgetCommon {
  type: 'speaker'
}

/** Mic switch / privacy control. ON = mic live, OFF = never streams. */
export interface MicWidget extends WidgetCommon {
  type: 'mic'
}

/** Speaker volume slider, 0-100, applied at the codec. */
export interface VolumeWidget extends WidgetCommon {
  type: 'volume'
}

/** Live MJPEG remote view: the SignalK box captures a webapp (Freeboard,
 *  KIP, Grafana) with Xvfb + Chromium + ffmpeg (signalk-esp32-stream) and
 *  the panel shows it, forwarding touches back — ACK-paced so at most one
 *  frame is in flight. Streams only while its screen is visible. No
 *  `bind`, no `label`/`display` (the device does not advertise them for
 *  this kind and rejects unadvertised fields). Panel-only: the designer
 *  preview substitutes a placeholder. Size it full-screen on its own
 *  screen — the capture is panel-sized and frames are shown unscaled. */
export interface StreamWidget {
  // Deliberately NOT extending WidgetCommon: the device's /hello field
  // list for stream has no label/bind/display and the firmware rejects
  // unadvertised fields — keeping them type-invalid stops the generic
  // inspector (and future code) from ever writing them onto this kind.
  type: 'stream'
  id: string
  x: number
  y: number
  w: number
  h: number
  /** Letterbox/background color; see WidgetCommon.bg_color. */
  bg_color?: string
  /** Status-caption color; see WidgetCommon.fg_color. */
  fg_color?: string
  /** Stream server; empty/omitted = the SignalK server the panel uses. */
  host?: string
  /** MJPEG TCP port (device default 5004). */
  port?: number
  /** Forward touches to the capture (device default true). */
  touch?: boolean
  /** UDP touch port (device default 5005). */
  touch_port?: number
}

/** Draggable slider bound to a SignalK path, PUT on change — the `volume`
 *  tile's look and feel, but for an arbitrary bound value instead of the
 *  panel's own audio codec. `display.scale`/`offset` cover a path reported
 *  as a 0-1 ratio rather than 0-100 (e.g. set `scale: 100` so the slider's
 *  0-100 UI range maps onto the path's 0-1 range). */
export interface SliderWidget extends WidgetCommon {
  type: 'slider'
  bind: string
  min: number
  max: number
  display?: DisplayConfig
}

/** Signal K tank types (tanks.<type>.<id>); the tank's fluid colour. */
export type TankFluid =
  | 'fuel'
  | 'freshWater'
  | 'blackWater'
  | 'wasteWater'
  | 'lubrication'
  | 'liveWell'
  | 'baitWell'
  | 'gas'
  | 'ballast'

export const TANK_FLUIDS: readonly TankFluid[] = [
  'fuel',
  'freshWater',
  'blackWater',
  'wasteWater',
  'lubrication',
  'liveWell',
  'baitWell',
  'gas',
  'ballast'
]

/** A tank's level (`currentLevel`, ratio 0..1) as a lit tube, a flat bar
 *  or segments, with the percentage and, given a capacity, the volume.
 *  `display` formats the volume from m³ (litres by default). */
export interface TankWidget extends WidgetCommon {
  type: 'tank'
  bind: string
  style?: 'tube' | 'flat' | 'segments'
  /** Omitted: read from the path (`tanks.fuel.*` is fuel). */
  fluid?: TankFluid
  /** The capacity in m³, `tanks.<type>.<id>.capacity`. */
  capacity_bind?: string
  /** A fixed capacity in display units, for a tank the server does not
   *  know the size of. */
  capacity?: number
}

/** Battery body filled to the state of charge (`bind`, ratio 0..1), with
 *  the voltage, current and time remaining of the binds that are set. */
export interface BatteryWidget extends WidgetCommon {
  type: 'battery'
  bind: string
  voltage_bind?: string
  current_bind?: string
  time_bind?: string
}

/** Lamp states, as Signal K notification states. */
export type LampActive = 'normal' | 'alert' | 'warn' | 'alarm' | 'emergency'

/** Round status light. A value path lights it while non-zero, in the
 *  colour of `active`; a `notifications.*` path follows that
 *  notification. Alarm and emergency blink. */
export interface LampWidget extends WidgetCommon {
  type: 'lamp'
  bind: string
  active?: LampActive
}

/** The reading large and its last `window_s` seconds as a line. */
export interface TrendWidget extends WidgetCommon {
  type: 'trend'
  bind: string
  /** Seconds the line spans, 60..86400 (device default 600). */
  window_s?: number
  /** Larger values lower, scale from 0: a depth trend. */
  invert?: boolean
  /** Fixed scale in display units; omitted, it follows the samples. */
  min?: number
  max?: number
  /** Dashed line at this display value (a shoal depth). */
  limit?: number
  /** A second line on its own scale, in the accent colour. */
  bind2?: string
  display2?: DisplayConfig
  /** Min, mean and max along the bottom (device default true). */
  stats?: boolean
}

/** Wind instrument: apparent wind pointer, hollow true wind marker, AWS
 *  in the centre, close-hauled sectors. No `bind`: it owns
 *  environment.wind.angleApparent / speedApparent / angleTrueWater /
 *  speedTrue and, with `target_angle`, performance.targetAngle.
 *  `display` sets the speed unit (knots by default). */
export interface WindWidget extends WidgetCommon {
  type: 'wind'
  /** `close` spreads ±60° over the dial for upwind work. */
  range?: 'full' | 'close'
  /** The true wind marker and TWS readout (device default true). */
  true_wind?: boolean
  /** A dot at the target TWA for the best VMG, on the current tack. */
  target_angle?: boolean
}

export type CompassMarker = 'cog' | 'waypoint' | 'wind'

/** Compass rose turning under a fixed lubber mark. No `bind`: the
 *  heading, COG, waypoint bearing and wind direction paths follow
 *  `heading_ref`. */
export interface CompassWidget extends WidgetCommon {
  type: 'compass'
  heading_ref?: 'magnetic' | 'true'
  /** Device default: cog and waypoint. */
  markers?: CompassMarker[]
}

/** Heel and trim from navigation.attitude (roll, pitch). */
export interface HeelWidget extends WidgetCommon {
  type: 'heel'
  /** Degrees from which the scale is drawn orange (device default 25). */
  warn_heel?: number
}

/** Speed through water against performance.polarSpeed, with VMG. */
export interface PerformanceWidget extends WidgetCommon {
  type: 'performance'
}

/** Rudder angle from steering.rudderAngle. */
export interface RudderWidget extends WidgetCommon {
  type: 'rudder'
  /** Degrees at the ends of the scale (device default 40). */
  max?: number
}

export type AutopilotMode = 'auto' | 'wind' | 'track'

/** Remote for the default autopilot through the Signal K v2 autopilot
 *  API: ±1/±10, standby, and auto, wind, track and tacking behind a
 *  confirming second tap. With room for it, a half circle shows the set
 *  course against the heading, the rudder and the next waypoint. No
 *  `bind`: it reads steering.autopilot.*, the heading of `heading_ref`,
 *  the rudder, the apparent wind and the active course. */
export interface AutopilotWidget extends WidgetCommon {
  type: 'autopilot'
  /** Mode buttons beside standby (device default: all three). */
  modes?: AutopilotMode[]
  /** Tack buttons while the pilot can tack (device default true). */
  tack?: boolean
  heading_ref?: 'magnetic' | 'true'
}

export type TapeMarker = 'cog' | 'waypoint' | 'autopilot' | 'wind'

/** Horizontal compass tape under a fixed lubber line. No `bind`: the
 *  heading and marker paths follow `heading_ref`; the autopilot marker
 *  reads steering.autopilot.*. */
export interface HeadingTapeWidget extends WidgetCommon {
  type: 'heading_tape'
  heading_ref?: 'magnetic' | 'true'
  /** Device default: cog, waypoint and autopilot. */
  markers?: TapeMarker[]
  /** Degrees across the tape, 20 to 180 (device default 90). */
  span?: number
}

/** A north-up chart around the own vessel with its AIS targets, drawn
 *  from tiles of the signalk-espos-charts plugin. Reads
 *  navigation.position, courseOverGroundTrue, speedOverGround and
 *  headingTrue. */
export interface ChartWidget extends WidgetCommon {
  type: 'chart'
  /** A chart id from the plugin's /charts, or "auto" (device default)
   *  for every vector chart. Letters, digits, - _ and . only. */
  chart?: string
  /** Starting zoom level, 3 to 18 (device default 14). */
  zoom?: number
  /** Draw AIS targets (device default true). */
  ais?: boolean
  /** Nautical miles around the boat to fetch targets for, 0.5 to 50
   *  (device default 6). */
  ais_range?: number
}

/** Latitude over longitude of a position path (an object
 *  {latitude, longitude}); `bind` defaults to navigation.position. */
export interface PositionWidget extends WidgetCommon {
  type: 'position'
  /** Device default `dm` (54°19.123'N). */
  format?: 'dm' | 'dms' | 'dd'
}

/** The display's own clock, local time unless `utc`. */
export interface ClockWidget extends WidgetCommon {
  type: 'clock'
  /** Device default `hm`. */
  format?: 'hm' | 'hms' | 'date' | 'datetime'
  utc?: boolean
}

/** An artificial horizon from navigation.attitude (roll, pitch). */
export interface HorizonWidget extends WidgetCommon {
  type: 'horizon'
  /** Degrees of pitch from the middle to the top edge, 5 to 45 (device
   *  default 20). */
  pitch_range?: number
}

/** One button of a select: the value it PUTs, with its JSON type. */
export interface SelectOption {
  label?: string
  value: string | number | boolean
}

/** A row of 2 to 6 buttons, one per value of `bind`; the one matching
 *  the path's value is lit, a tap PUTs its value. */
export interface SelectWidget extends WidgetCommon {
  type: 'select'
  bind: string
  options: SelectOption[]
}

/** A race start countdown run on the display itself. */
export interface TimerWidget extends WidgetCommon {
  type: 'timer'
  /** Where the count starts, 1 to 60 (device default 5). */
  minutes?: number
}

/** One notification as a tile, `bind` a notifications.* path. */
export interface AlertWidget extends WidgetCommon {
  type: 'alert'
  bind: string
}

export const SELECT_MAX_OPTIONS = 6

/** Why the panel would refuse an option, or null. It sends a value as
 *  written, so it takes whole numbers that fit 32 bits and numbers of at
 *  most 6 significant digits; "" and "null" read as no value on the
 *  path, so no button could light for them. */
export function selectOptionProblem(o: SelectOption): string | null {
  const v = o.value
  if (typeof v === 'string')
    return v === '' || v === 'null'
      ? 'a text value is neither empty nor "null"'
      : null
  if (typeof v !== 'number') return null
  if (!Number.isFinite(v)) return 'not a number'
  if (Number.isInteger(v))
    return v < -2147483648 || v > 2147483647
      ? 'whole numbers fit 32 bits (±2147483647)'
      : null
  return Number(Math.fround(v).toPrecision(6)) === v
    ? null
    : 'at most 6 significant digits'
}

export type Widget =
  | LabelWidget
  | ValueWidget
  | ToggleWidget
  | ArcWidget
  | BarWidget
  | BarGroupWidget
  | ButtonWidget
  | NotificationsWidget
  | AnchorWidget
  | AnchorTrackWidget
  | VoiceWidget
  | SpeakerWidget
  | MicWidget
  | VolumeWidget
  | StreamWidget
  | SliderWidget
  | TankWidget
  | BatteryWidget
  | LampWidget
  | TrendWidget
  | WindWidget
  | CompassWidget
  | HeelWidget
  | PerformanceWidget
  | RudderWidget
  | AutopilotWidget
  | HeadingTapeWidget
  | ChartWidget
  | PositionWidget
  | ClockWidget
  | HorizonWidget
  | SelectWidget
  | TimerWidget
  | AlertWidget

export interface Screen {
  id: string
  title: string
  /** Tab icon, one of the device's `/hello.display.tab_icons`. Left out,
   *  the tab shows the title alone. */
  icon?: string
  widgets: Widget[]
}

/** Notification states ordered by ascending severity. Matches the
 *  SignalK convention. */
export type NotificationState = 'alert' | 'warn' | 'alarm' | 'emergency'

/** Layout-level alert-overlay config. The overlay is a runtime
 *  artifact (modal that pops above the active screen when SK
 *  delivers a qualifying notification); the designer doesn't
 *  preview it on the canvas. */
/** When a level chimes: never, when the notification's SK `method`
 *  asks for "sound", or always. */
export type NotificationSound = 'off' | 'source' | 'always'

/** One state's alert settings. A field left out keeps what min_state
 *  implies (shown and sounding as the source asks from min_state up). */
export interface NotificationLevel {
  /** The modal pops for this state. */
  show?: boolean
  sound?: NotificationSound
  /** Chime again every so many seconds until acknowledged; 0 = once. */
  repeat_s?: number
}

export interface NotificationsConfig {
  enabled: boolean
  /** Only notifications with state >= min_state trigger the modal.
   *  With `levels`, the lowest shown state, for firmware that predates
   *  `levels`. */
  min_state: NotificationState
  /** v1: always "modal" (locked in the designer). */
  ack_method?: 'modal'
  /** Per-state show / sound / repeat. Optional and additive: firmware
   *  without it applies min_state. */
  levels?: Partial<Record<NotificationState, NotificationLevel>>
}

export interface Layout {
  schema: 1
  name: string
  /** Show the device's status strip (hostname, wifi, sk, n2k, heap)
   *  at the top of the screen. Default true (matches firmware
   *  behavior since v0.1). Set false for a clean operational helm. */
  status_overlay?: boolean
  /** Height in device pixels of the bottom tab strip used to switch
   *  between screens. Only relevant when `screens.length > 1`;
   *  ignored otherwise. Default 56 px. */
  tab_strip_height?: number
  /** Where that tab strip sits. Default `fixed`. Push a value only to a
   *  device that lists it in `/hello.display.tab_strip`. */
  tab_strip?: TabStripMode
  /** What a tab with an icon shows besides it. Default `below`. Push
   *  `none` only to a device that lists it in
   *  `/hello.display.tab_strip_labels`. */
  tab_strip_labels?: TabStripLabels
  /** Layout-wide color defaults, applied to the whole screen. `bg`
   *  fills the screen background (omit for the firmware's default
   *  dark theme). `fg` and `accent` are the fallback text/indicator
   *  and active-fill colors for bars, arcs and buttons when a widget
   *  has no matching SK zone and no `bg_color`/`fg_color` override —
   *  the same zone > per-widget override > this > firmware-hardcoded-
   *  default precedence used everywhere else. Omit any field to keep
   *  the firmware default for it. */
  theme?: LayoutTheme
  /** Layout-level alert-overlay configuration. Default behaviour
   *  when omitted: enabled, min_state="alarm", modal ack. */
  notifications?: NotificationsConfig
  /** Backlight power-save settings. */
  display?: LayoutDisplayConfig
  /** The panel's voice satellite. Push only to a device that reports
   *  `/hello.voice_config`. */
  voice?: LayoutVoiceConfig
  /** Seconds without an update after which a number on screen shows a
   *  dash, for paths whose Signal K meta sets no limit of its own. Omit
   *  to leave it to the server. Push only to a device that reports
   *  `/hello.display.stale_s`. */
  stale_s?: number
  screens: Screen[]
}

/** Whether the panel runs its voice satellite, and with the wake word. */
export interface LayoutVoiceConfig {
  /** Run the satellite: a voice orchestrator can connect, speak through
   *  the panel and take push-to-talk. Off, nothing listens. Omitted, the
   *  panel turns it on when the layout has one of `MIC_KINDS`. */
  enabled?: boolean
  /** Listen for the wake word as well. Default true; false leaves
   *  push-to-talk only. */
  wake?: boolean
}

/** The kinds that need the satellite: a talk button and a mic switch
 *  (`mute_mic` is the firmware's old name for `mic`). */
export const MIC_KINDS: readonly string[] = ['voice', 'mic', 'mute_mic']

/** What the panel makes of a layout's `voice` object, defaults included.
 *  The firmware applies the same rule (layout_manager.cpp). */
export function effectiveVoice(layout: Pick<Layout, 'voice' | 'screens'>): {
  enabled: boolean
  wake: boolean
} {
  const v = layout.voice
  const enabled =
    typeof v?.enabled === 'boolean'
      ? v.enabled
      : layout.screens.some((s) =>
          s.widgets.some((w) => MIC_KINDS.includes(w.type))
        )
  return { enabled, wake: typeof v?.wake === 'boolean' ? v.wake : true }
}

/** Layout-level display chrome. Distinct from the per-widget
 *  DisplayConfig (which controls value formatting). */
export interface LayoutDisplayConfig {
  /** Seconds of user inactivity before the backlight dims down.
   *  0 (or omitted) disables the dimmer — backlight stays on. Touch,
   *  any incoming notification, and a fresh layout push all re-arm
   *  the timer back to the full window. */
  idle_timeout_sec?: number
  /** Backlight brightness percentage (0-100) when idle. Default 0
   *  (fully off). The device shows a "TAP TO WAKE" overlay while
   *  dimmed so the first tap can't accidentally hit any widget
   *  underneath; tap-wake works at every level. Higher values keep
   *  the dimmed layout faintly visible. */
  idle_dim_pct?: number
}

/** Preset idle-timeout values surfaced in the designer's Display
 *  modal. 0 = never (always on). */
export const IDLE_TIMEOUT_PRESETS: ReadonlyArray<{
  value: number
  label: string
}> = [
  { value: 0, label: 'Never (always on)' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
  { value: 900, label: '15 min' },
  { value: 1800, label: '30 min' },
  { value: 3600, label: '60 min' }
]

/** Idle-brightness presets surfaced in the designer's Display modal.
 *
 *  0 % is the firmware default — fully off, true power-save. The
 *  device shows a "TAP TO WAKE" overlay while dimmed so the first
 *  wake-tap is consumed by the overlay instead of falling through
 *  to a toggle or button underneath. Higher values are useful when
 *  you want the layout content faintly visible while idle. */
export const IDLE_DIM_PRESETS: ReadonlyArray<{
  value: number
  label: string
}> = [
  { value: 0, label: 'Off (default, tap to wake)' },
  { value: 10, label: '10% (very dim)' },
  { value: 25, label: '25% (dim)' },
  { value: 50, label: '50% (medium)' },
  { value: 75, label: '75% (slight dim)' }
]

/** The layout's `stale_s` choices; 0 leaves it to the server. */
export const STALE_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'As the server says (default)' },
  { value: 10, label: '10 s' },
  { value: 30, label: '30 s' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' }
]

/** Height in device pixels of the status overlay strip (matches the
 *  firmware constant kStripHeight in status_overlay.cpp). */
export const STATUS_OVERLAY_HEIGHT = 28

/** Default bottom tab-strip height when not set on the layout. */
export const DEFAULT_TAB_STRIP_HEIGHT = 56

/** Lowest device firmware version this designer build is willing to
 *  push to. Older firmware predates fixes that affect the boot
 *  recovery path and the touch / backlight pipeline; pushing a
 *  newer layout to it tends to leave the screen black under the
 *  status overlay. Bump alongside the firmware repo's git tag. */
export const MIN_DEVICE_FIRMWARE = '0.1.0'

/** Parse a firmware string like "p4-cockpit-jlp-0.1.0" into a
 *  semver-shape `{major, minor, patch}`. A pre-release/build suffix
 *  ("2.0.0-dev", "1.2.3+g1a2b3c4") is accepted and ignored — the
 *  numbers are what the gate compares, and treating a suffixed build
 *  as "unknown version" makes the designer refuse to push to firmware
 *  that is in fact newer than the minimum. Returns null only when
 *  there is no `M.m.p` at all. */
export function parseFirmwareVersion(
  s: string | undefined
): { major: number; minor: number; patch: number } | null {
  if (!s) return null
  const m = /(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]*)?\s*$/.exec(s)
  if (!m) return null
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  if (
    !Number.isFinite(major) ||
    !Number.isFinite(minor) ||
    !Number.isFinite(patch)
  ) {
    return null
  }
  return { major, minor, patch }
}

/** Return true when `actual` (from `/hello.firmware`) is at least
 *  the version `min`. Null actual means we can't tell — treat as
 *  too-old so the user gets a clear error rather than a silent
 *  half-broken push. */
export function firmwareMeets(
  actual: string | undefined,
  min: string
): boolean {
  const a = parseFirmwareVersion(actual)
  const b = parseFirmwareVersion(min)
  if (!a || !b) return false
  if (a.major !== b.major) return a.major > b.major
  if (a.minor !== b.minor) return a.minor > b.minor
  return a.patch >= b.patch
}

/** Returned by the device's GET /hello — capability descriptor. */
export interface HelloResponse {
  schema: number
  name?: string
  hostname?: string
  firmware?: string
  display?: {
    w: number
    h: number
    idle_timeout?: boolean
    idle_dim_pct?: boolean
    /** The `tab_strip` values the device draws. Absent on older
     *  firmware, which draws every layout fixed. */
    tab_strip?: string[]
    /** The names a screen's `icon` may take. Absent on firmware without
     *  tab icons. */
    tab_icons?: string[]
    /** The `tab_strip_labels` values the device draws. */
    tab_strip_labels?: string[]
    /** The `theme.mode` values the device accepts. Absent on firmware
     *  without panel themes. */
    themes?: string[]
    /** The theme on screen now. */
    theme?: string
    /** The `display.font_size` values with a compiled font of their
     *  own, smallest first. Absent on firmware that has only
     *  `DEFAULT_FONT_SIZES`. */
    font_sizes?: number[]
    /** Larger sizes whose fonts hold digits only, for a widget whose
     *  text is a number (`value`). */
    digit_font_sizes?: number[]
    /** The device takes the layout's `stale_s`. */
    stale_s?: boolean
    /** How many paths a screen may bind, counted with every screen's
     *  histories; absent on firmware that holds 45. */
    subscriptions?: number
  }
  widgets: Record<string, { fields: string[] }>
  active_layout_name?: string
  layout_source?: string
  /** What the panel's active layout made of `voice`, defaults included.
   *  Absent on firmware that does not take the object. */
  voice_config?: { enabled: boolean; wake: boolean }
}

/** The panel's color themes. `auto` follows SignalK `environment.mode`:
 *  night after sunset, `day_base` by day. */
export type PanelThemeMode = 'auto' | 'day' | 'dark' | 'night'
export const PANEL_THEME_MODES: readonly PanelThemeMode[] = [
  'auto',
  'day',
  'dark',
  'night'
]
/** A resolved theme, the one actually on screen. */
export type PanelTheme = Exclude<PanelThemeMode, 'auto'>

export interface LayoutTheme {
  bg?: string
  fg?: string
  accent?: string
  /** Push only to a device that lists the mode in `/hello.display.themes`. */
  mode?: PanelThemeMode
  /** What `auto` shows by day. */
  day_base?: 'day' | 'dark'
}

/** What `auto` shows by day: `day_base`, or dark when the layout sets its
 *  own colors, since those were picked for the dark panel. Mirrors the
 *  firmware's default. */
export function dayBase(theme: LayoutTheme | undefined): 'day' | 'dark' {
  if (theme?.day_base) return theme.day_base
  return theme?.bg || theme?.fg || theme?.accent ? 'dark' : 'day'
}

/** The theme a preview shows: the preview pick when it is not `auto`,
 *  else the layout's mode, else its day base (the preview has no sun). */
export function resolvePanelTheme(
  theme: LayoutTheme | undefined,
  preview: PanelThemeMode = 'auto'
): PanelTheme {
  if (preview !== 'auto') return preview
  const mode = theme?.mode
  if (mode && mode !== 'auto') return mode
  return dayBase(theme)
}

/** Screen background per theme, from the firmware's palettes. */
export const PANEL_SCREEN: Record<PanelTheme, string> = {
  day: '#eef1f6',
  dark: '#0a1022',
  night: '#000000'
}

/** The theme modes a device accepts in `theme.mode`; empty on firmware
 *  without panel themes. */
export function panelThemeModes(
  hello: HelloResponse | null | undefined
): PanelThemeMode[] {
  // Checked as an array: a string would match by substring.
  const listed = hello?.display?.themes
  if (!Array.isArray(listed)) return []
  return PANEL_THEME_MODES.filter((m) => listed.includes(m))
}

/** Apply a patch to a layout's theme block and drop the block once no
 *  field is left set, so clearing the last colour does not leave a
 *  stray `{}` in the exported layout. */
export function mergeTheme(
  prev: Layout['theme'],
  patch: Partial<NonNullable<Layout['theme']>>
): Layout['theme'] {
  const next = { ...prev, ...patch }
  const defined = Object.fromEntries(
    Object.entries(next).filter(([, v]) => v !== undefined)
  )
  return Object.keys(defined).length > 0
    ? (defined as Layout['theme'])
    : undefined
}

/** Where a multi-screen layout's tab strip sits. `fixed`: below the
 *  pages, which share the height with it. `overlay-bottom`: the pages
 *  take the full height and the strip shows above their bottom after a
 *  swipe up from the bottom edge, or a page swipe. */
export type TabStripMode = 'fixed' | 'overlay-bottom'

/** The tab strip modes a device draws; `fixed` is always among them. */
export function tabStripModes(
  hello: HelloResponse | null | undefined
): TabStripMode[] {
  const modes: TabStripMode[] = ['fixed']
  // Checked as an array: a string would match by substring.
  const listed = hello?.display?.tab_strip
  if (Array.isArray(listed) && listed.includes('overlay-bottom')) {
    modes.push('overlay-bottom')
  }
  return modes
}

/** What a tab with an icon shows besides it. `below`: the title, small,
 *  under the icon. `none`: the icon alone, larger. */
export type TabStripLabels = 'below' | 'none'

/** The icon names a device lists for its tabs, each once. Empty for
 *  firmware without tab icons. */
export function tabIconNames(
  hello: HelloResponse | null | undefined
): string[] {
  // Checked as an array: a string would match by substring.
  const listed = hello?.display?.tab_icons
  if (!Array.isArray(listed)) return []
  const names = listed.filter(
    (n): n is string => typeof n === 'string' && n !== ''
  )
  return [...new Set(names)]
}

/** The `tab_strip_labels` values a device draws: `below` wherever it has
 *  tab icons, `none` when it lists it. Empty without tab icons. */
export function tabStripLabelModes(
  hello: HelloResponse | null | undefined
): TabStripLabels[] {
  if (tabIconNames(hello).length === 0) return []
  const modes: TabStripLabels[] = ['below']
  const listed = hello?.display?.tab_strip_labels
  if (Array.isArray(listed) && listed.includes('none')) modes.push('none')
  return modes
}

/** The pixel sizes the panel compiles its tab icon font in. */
export const TAB_ICON_SIZES: readonly number[] = [20, 28, 36]
// Montserrat 14's line height, the title under an icon.
const TAB_TITLE_LINE = 16
const TAB_STRIP_PAD = 4

/** How the panel draws a tab with an icon in a strip `stripH` high, as
 *  layout_player.cpp works it out: the icon size, whether the title
 *  shows under it, and whether the icon fits at all (else the tab shows
 *  its title as without one). */
export function tabIconFace(
  stripH: number,
  labels: TabStripLabels
): { iconPx: number; titles: boolean; fits: boolean } {
  const iconFont = (want: number): number => {
    let best = TAB_ICON_SIZES[0] ?? 20
    for (const px of TAB_ICON_SIZES) if (px <= want) best = px
    return best
  }
  const btnH = stripH - 2 * TAB_STRIP_PAD
  const titled = iconFont(Math.trunc(stripH / 2))
  const titles = labels !== 'none' && titled + 1 + TAB_TITLE_LINE <= btnH
  const iconPx = titles ? titled : iconFont(Math.trunc((stripH * 9) / 14))
  return { iconPx, titles, fits: iconPx <= btnH }
}

/** One tab icon's artwork, as the renderer bundle carries it: one SVG
 *  path, filled nonzero. */
export interface TabIconArt {
  name: string
  viewBox: string
  d: string
}

/** The icon artwork from the bundle's `jlp_icons()` JSON, by name. Empty
 *  for a bundle built without icons or anything malformed. */
export function parseTabIconArt(json: string): Map<string, TabIconArt> {
  const out = new Map<string, TabIconArt>()
  if (json === '') return out
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return out
  }
  const list: unknown =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as { icons?: unknown }).icons
      : parsed
  if (!Array.isArray(list)) return out
  for (const e of list as unknown[]) {
    if (!e || typeof e !== 'object') continue
    const { name, viewBox, d } = e as Record<string, unknown>
    if (
      typeof name === 'string' &&
      name !== '' &&
      typeof viewBox === 'string' &&
      typeof d === 'string' &&
      d !== ''
    ) {
      out.set(name, { name, viewBox, d })
    }
  }
  return out
}

/** The font sizes of firmware that does not list its own. */
export const DEFAULT_FONT_SIZES: readonly number[] = [14, 16, 20, 28, 36]

/** One choice in the widget sheet's font size list. */
export interface FontSizeOption {
  px: number
  /** A font with digits only. */
  digits: boolean
}

/** Positive whole numbers from a /hello list, ascending, each once.
 *  Anything else yields an empty list. */
function sizeList(v: unknown): number[] {
  // Checked as an array: a string would pass a length test.
  if (!Array.isArray(v)) return []
  const ok = v.filter(
    (n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0
  )
  return [...new Set(ok)].sort((a, b) => a - b)
}

/** The font sizes to offer for a widget of `kind`: the device's
 *  `/hello.display.font_sizes`, or `DEFAULT_FONT_SIZES` when it lists
 *  none, plus its `digit_font_sizes` for a `value`. `current`, the
 *  widget's own font_size, stays in the list even when the device lacks
 *  it, so a layout made for another panel shows what it asks for. */
export function fontSizeOptions(
  hello: HelloResponse | null | undefined,
  kind: WidgetKind,
  current?: number
): FontSizeOption[] {
  const listed = sizeList(hello?.display?.font_sizes)
  const text = listed.length > 0 ? listed : [...DEFAULT_FONT_SIZES]
  const digits =
    kind === 'value'
      ? sizeList(hello?.display?.digit_font_sizes).filter(
          (px) => !text.includes(px)
        )
      : []
  const options: FontSizeOption[] = [
    ...text.map((px) => ({ px, digits: false })),
    ...digits.map((px) => ({ px, digits: true }))
  ]
  if (
    typeof current === 'number' &&
    current > 0 &&
    !options.some((o) => o.px === current)
  ) {
    options.push({ px: current, digits: false })
    options.sort((a, b) => a.px - b.px)
  }
  return options
}

/** Narrowing helper — verifies an unknown value matches HelloResponse. */
export function isHelloResponse(v: unknown): v is HelloResponse {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  if (typeof o.schema !== 'number') return false
  if (typeof o.widgets !== 'object' || o.widgets === null) return false
  return true
}

/** The widget without `history_s` or `tack` when the panel does not list
 *  that field for its kind: a panel refuses fields it does not advertise. */
export function withoutUnadvertisedFields(
  w: Widget,
  hello: HelloResponse | null | undefined
): Widget {
  if (!hello) return w
  const listed = (field: string): boolean =>
    hello.widgets[w.type]?.fields.includes(field) ?? false
  if (w.type === 'autopilot') {
    if (w.tack === undefined || listed('tack')) return w
    const { tack: _dropped, ...rest } = w
    return rest
  }
  if (w.type !== 'value' && w.type !== 'arc' && w.type !== 'bar') return w
  if (w.history_s === undefined || listed('history_s')) return w
  const { history_s: _dropped, ...rest } = w
  return rest
}

/** The layout with each widget as the panel can take it. */
export function layoutWithoutUnadvertisedFields(
  layout: Layout,
  hello: HelloResponse | null | undefined
): Layout {
  return {
    ...layout,
    screens: layout.screens.map((s) => ({
      ...s,
      widgets: s.widgets.map((w) => withoutUnadvertisedFields(w, hello))
    }))
  }
}

/** The layout without tab icons and a label mode the panel does not
 *  list. The push refuses them where a strip would show them, so what
 *  is left out here is what no tab draws. */
export function layoutWithoutUnadvertisedTabFaces(
  layout: Layout,
  hello: HelloResponse | null | undefined
): Layout {
  const names = tabIconNames(hello)
  const modes = tabStripLabelModes(hello)
  const out: Layout = {
    ...layout,
    screens: layout.screens.map((s) => {
      if (s.icon === undefined || names.includes(s.icon)) return s
      const next = { ...s }
      delete next.icon
      return next
    })
  }
  if (
    out.tab_strip_labels !== undefined &&
    !modes.includes(out.tab_strip_labels)
  ) {
    delete out.tab_strip_labels
  }
  return out
}
