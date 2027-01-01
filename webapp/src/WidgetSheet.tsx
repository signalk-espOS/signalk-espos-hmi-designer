import React, { useRef } from 'react'
import {
  colorForZoneState,
  isNestedBind,
  withDisplay,
  withUnit,
  type MetaZone
} from './api'
import { NumberField, OptionalNumberField } from './NumberField'
import { PathPicker } from './PathPicker'
import type { PathInfo } from './pathSearch'
import {
  SELECT_MAX_OPTIONS,
  selectOptionProblem,
  TANK_FLUIDS,
  type AutopilotMode,
  type CompassMarker,
  type TapeMarker,
  type FontSizeOption,
  type LampActive,
  type SelectOption,
  type TankFluid,
  type Widget,
  type WidgetKind
} from './schema'
import { UI_ICONS } from './uiIcons'
import {
  bindsOf,
  fixedSourcesOf,
  PANEL_LOCAL_KINDS,
  BIND_WRITING_KINDS,
  NO_DATA_KINDS,
  SAIL_KINDS,
  siblingBinds,
  tankHasCapacity,
  type SideBindField
} from './widgetBinds'
import { KIND_INFO } from './widgetIcons'

export type SheetTab = 'data' | 'display' | 'colors' | 'layout'

const TABS: ReadonlyArray<{ id: SheetTab; label: string }> = [
  { id: 'data', label: 'Data' },
  { id: 'display', label: 'Display' },
  { id: 'colors', label: 'Colors' },
  { id: 'layout', label: 'Position' }
]

/** Whether a kind has anything for the Data tab; the sheet opens there
 *  when it does. */
export function kindHasData(kind: WidgetKind): boolean {
  if (NO_DATA_KINDS.has(kind)) return false
  return !PANEL_LOCAL_KINDS.has(kind) || kind === 'stream'
}

type OptionType = 'text' | 'number' | 'bool'

const optionType = (o: SelectOption): OptionType =>
  typeof o.value === 'number'
    ? 'number'
    : typeof o.value === 'boolean'
      ? 'bool'
      : 'text'

/** The value an option takes when its type changes, kept where it can. */
function retype(o: SelectOption, t: OptionType): SelectOption {
  const v = o.value
  if (t === 'number') {
    const n = typeof v === 'number' ? v : Number(v)
    return { ...o, value: Number.isFinite(n) ? n : 0 }
  }
  if (t === 'bool')
    return { ...o, value: v === true || v === 'true' || v === 1 }
  return { ...o, value: String(v) }
}

const LAMP_STATES: readonly LampActive[] = [
  'normal',
  'alert',
  'warn',
  'alarm',
  'emergency'
]

const KNOTS_PER_MS = 1.943844
/** The heel dial's end, where the panel clamps `warn_heel`. */
const HEEL_SCALE_DEG = 40

const COMPASS_MARKERS: ReadonlyArray<{ id: CompassMarker; label: string }> = [
  { id: 'cog', label: 'COG marker' },
  { id: 'waypoint', label: 'waypoint marker' },
  { id: 'wind', label: 'wind marker' }
]

const TAPE_MARKERS: ReadonlyArray<{ id: TapeMarker; label: string }> = [
  { id: 'cog', label: 'COG marker' },
  { id: 'waypoint', label: 'waypoint marker' },
  { id: 'autopilot', label: 'autopilot target' },
  { id: 'wind', label: 'wind marker' }
]
const TAPE_DEFAULT: readonly TapeMarker[] = ['cog', 'waypoint', 'autopilot']

const AUTOPILOT_MODES: ReadonlyArray<{ id: AutopilotMode; label: string }> = [
  { id: 'auto', label: 'Auto button' },
  { id: 'wind', label: 'Wind button' },
  { id: 'track', label: 'Track button' }
]

/** Choices for history on tap, in seconds; 0 is off. */
const HISTORY_CHOICES: ReadonlyArray<{ s: number; label: string }> = [
  { s: 0, label: 'off' },
  { s: 600, label: '10 minutes' },
  { s: 3600, label: '1 hour' },
  { s: 6 * 3600, label: '6 hours' },
  { s: 24 * 3600, label: '24 hours' }
]

/** A history window the menu does not list, as the panel will clamp it. */
function historyLabel(s: number): string {
  const c = Math.min(Math.max(s, 60), 86400)
  return c % 3600 === 0 ? `${c / 3600} hours` : `${Math.round(c / 60)} minutes`
}

/** A typed position or size as whole device pixels inside the panel. */
function clampPx(n: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(n), min), Math.max(min, max))
}

/** Everything about one widget, in one sheet: docked at the right on a
 *  wide screen, rising from the bottom on a narrow one (app.css). */
export function WidgetSheet(props: {
  selected: Widget
  tab: SheetTab
  onTab: (t: SheetTab) => void
  infos: readonly PathInfo[]
  infoByPath: ReadonlyMap<string, PathInfo>
  displayW: number
  /** The choices of the font size list, from the device's /hello. */
  fontSizes: readonly FontSizeOption[]
  /** Height of a page: the display minus the status and tab strips. */
  pageH: number
  recent: readonly string[]
  knownPathSet: ReadonlySet<string>
  liveValue: (bind: string) => string | undefined
  zonesOf: (bind: string) => readonly MetaZone[] | undefined
  updateWidget: (id: string, patch: Partial<Widget>) => void
  applyBind: (id: string, path: string) => void
  applyBarBind: (id: string, i: number, bind: string) => void
  applySideBind: (
    id: string,
    field: SideBindField | 'bind2',
    bind: string | undefined
  ) => void
  onDuplicate: () => void
  onDelete: () => void
  onClose: () => void
}): React.JSX.Element {
  const {
    selected,
    tab,
    infos,
    infoByPath,
    displayW,
    pageH,
    recent,
    knownPathSet,
    liveValue,
    updateWidget,
    applyBind,
    applyBarBind,
    applySideBind
  } = props
  // Editor-only row keys for bargroup bars: an index key would hand an
  // open path search to the next bar when one is removed.
  const barIds = useRef<number[]>([])
  const nextBarId = useRef(0)
  const barCount = selected.type === 'bargroup' ? selected.bars.length : 0
  while (barIds.current.length < barCount)
    barIds.current.push(nextBarId.current++)
  barIds.current.length = barCount
  const info = KIND_INFO[selected.type]
  const bind = 'bind' in selected ? (selected.bind ?? '') : ''
  const zones = bind ? props.zonesOf(bind) : undefined
  return (
    <section
      className="sheet"
      aria-label={`${info?.name ?? selected.type} settings`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="sheet-grab" aria-hidden="true" />
      <div className="sheet-head">
        <span className="sheet-icon">{info?.icon}</span>
        <div className="sheet-title">
          <strong>
            {('label' in selected && selected.label) || selected.id}
          </strong>
          <span>{info?.name ?? selected.type}</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close"
          title="Close"
          onClick={props.onClose}
        >
          {UI_ICONS.close}
        </button>
      </div>
      <div className="sheet-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            type="button"
            role="tab"
            key={t.id}
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : ''}
            onClick={() => props.onTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="sheet-body props" role="tabpanel">
        {tab === 'data' && (
          <>
            {!kindHasData(selected.type) && (
              <p className="muted">
                {NO_DATA_KINDS.has(selected.type)
                  ? 'This widget runs on the display alone and reads no Signal K data.'
                  : 'This widget drives the panel itself and reads no Signal K data.'}
              </p>
            )}
            {/* The voice widgets are panel-local: the device ignores a
                bind on them, so offering the field would only invite a
                path that silently does nothing. */}
            {selected.type !== 'stream' &&
              !PANEL_LOCAL_KINDS.has(selected.type) &&
              !NO_DATA_KINDS.has(selected.type) &&
              !SAIL_KINDS.has(selected.type) &&
              selected.type !== 'bargroup' && (
                <div className="field">
                  <span className="field-label">Signal K path</span>
                  <PathPicker
                    value={bind}
                    infos={infos}
                    infoByPath={infoByPath}
                    recent={recent}
                    liveValue={liveValue(bind)}
                    writes={BIND_WRITING_KINDS.has(selected.type)}
                    onChange={(p) => {
                      applyBind(selected.id, p)
                      const side = siblingBinds(selected, p, knownPathSet)
                      for (const [f, sp] of Object.entries(side))
                        applySideBind(selected.id, f as SideBindField, sp)
                    }}
                  />
                </div>
              )}
            {(() => {
              const sidePath = (
                label: string,
                value: string | undefined,
                onPick: (p: string) => void
              ): React.JSX.Element => (
                <div className="field" key={label}>
                  <span className="field-label">{label}</span>
                  <PathPicker
                    value={value ?? ''}
                    label={label}
                    placeholder="optional"
                    infos={infos}
                    infoByPath={infoByPath}
                    recent={recent}
                    liveValue={value ? liveValue(value) : undefined}
                    onChange={onPick}
                  />
                </div>
              )
              if (selected.type === 'tank')
                return (
                  <>
                    <p className="muted small">
                      The level as a ratio,
                      tanks.&lt;type&gt;.&lt;id&gt;.currentLevel.
                    </p>
                    <label>
                      fluid
                      <select
                        value={selected.fluid ?? ''}
                        onChange={(e) =>
                          updateWidget(selected.id, {
                            fluid: (e.target.value || undefined) as
                              TankFluid | undefined
                          })
                        }
                      >
                        <option value="">from the path</option>
                        {TANK_FLUIDS.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </label>
                    {sidePath(
                      'Capacity path (m³)',
                      selected.capacity_bind,
                      (p) => applySideBind(selected.id, 'capacity_bind', p)
                    )}
                    <label>
                      fixed capacity
                      <OptionalNumberField
                        value={selected.capacity}
                        placeholder="none"
                        onChange={(v) =>
                          updateWidget(selected.id, { capacity: v })
                        }
                      />
                    </label>
                    <p className="muted small">
                      In the volume unit (Display tab, litres by default), for a
                      tank the server has no capacity for.
                    </p>
                  </>
                )
              if (selected.type === 'battery')
                return (
                  <>
                    <p className="muted small">
                      State of charge as a ratio,
                      electrical.batteries.&lt;id&gt;.capacity.stateOfCharge.
                      Picking it fills in the paths below that the server has.
                    </p>
                    {sidePath('Voltage path', selected.voltage_bind, (p) =>
                      applySideBind(selected.id, 'voltage_bind', p)
                    )}
                    {sidePath('Current path', selected.current_bind, (p) =>
                      applySideBind(selected.id, 'current_bind', p)
                    )}
                    {sidePath('Time remaining path', selected.time_bind, (p) =>
                      applySideBind(selected.id, 'time_bind', p)
                    )}
                  </>
                )
              if (selected.type === 'lamp')
                return (
                  <>
                    <label>
                      lit as
                      <select
                        value={selected.active ?? 'normal'}
                        onChange={(e) => {
                          const v = e.target.value as LampActive
                          updateWidget(selected.id, {
                            active: v === 'normal' ? undefined : v
                          })
                        }}
                      >
                        {LAMP_STATES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="muted small">
                      A value path lights the lamp while it is not 0, in this
                      state's colour; alarm and emergency blink. A
                      notifications.* path follows that notification's own state
                      instead.
                    </p>
                  </>
                )
              if (selected.type === 'trend')
                return (
                  <>
                    <label>
                      window (minutes)
                      <NumberField
                        value={(selected.window_s ?? 600) / 60}
                        min={1}
                        onChange={(m) =>
                          updateWidget(selected.id, {
                            window_s: Math.round(Math.min(1440, m) * 60)
                          })
                        }
                      />
                    </label>
                    <label>
                      invert (depth)
                      <input
                        type="checkbox"
                        checked={selected.invert === true}
                        onChange={(e) =>
                          updateWidget(selected.id, {
                            invert: e.target.checked || undefined
                          })
                        }
                      />
                    </label>
                    <label>
                      min, mean, max
                      <input
                        type="checkbox"
                        checked={selected.stats ?? true}
                        onChange={(e) =>
                          updateWidget(selected.id, {
                            stats: e.target.checked ? undefined : false
                          })
                        }
                      />
                    </label>
                    {sidePath('Second line path', selected.bind2, (p) =>
                      applySideBind(selected.id, 'bind2', p)
                    )}
                    <p className="muted small">
                      The line starts when the panel shows the widget; it does
                      not read the server's history.
                    </p>
                  </>
                )
              return null
            })()}
            {selected.type === 'position' && (
              <p className="muted small">
                A position path, an object of latitude and longitude. Empty is
                the boat&apos;s own, navigation.position;
                navigation.course.nextPoint.position shows the waypoint.
              </p>
            )}
            {selected.type === 'alert' && (
              <p className="muted small">
                A notifications.* path, such as notifications.bilge. The tile
                shows its state and message; the alert overlay still raises it.
              </p>
            )}
            {selected.type === 'select' && (
              <div className="field">
                <span className="field-label">Options</span>
                <p className="muted small">
                  One button per value; the button matching the path&apos;s
                  value lights, a tap PUTs its value with its type.
                </p>
                {selected.options.map((o, i) => {
                  const set = (next: SelectOption): void => {
                    const options = selected.options.slice()
                    options[i] = next
                    updateWidget(selected.id, { options })
                  }
                  const t = optionType(o)
                  const problem = selectOptionProblem(o)
                  return (
                    <React.Fragment key={i}>
                      <div className="option-row">
                        <input
                          aria-label={`option ${i + 1} label`}
                          value={o.label ?? ''}
                          placeholder={String(o.value)}
                          onChange={(e) =>
                            set({ ...o, label: e.target.value || undefined })
                          }
                        />
                        {t === 'bool' ? (
                          <select
                            aria-label={`option ${i + 1} value`}
                            value={o.value === true ? 'true' : 'false'}
                            onChange={(e) =>
                              set({ ...o, value: e.target.value === 'true' })
                            }
                          >
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        ) : t === 'number' ? (
                          <NumberField
                            aria-label={`option ${i + 1} value`}
                            value={typeof o.value === 'number' ? o.value : 0}
                            onChange={(n) => set({ ...o, value: n })}
                          />
                        ) : (
                          <input
                            aria-label={`option ${i + 1} value`}
                            value={String(o.value)}
                            onChange={(e) =>
                              set({ ...o, value: e.target.value })
                            }
                          />
                        )}
                        <select
                          aria-label={`option ${i + 1} type`}
                          value={t}
                          onChange={(e) =>
                            set(retype(o, e.target.value as OptionType))
                          }
                        >
                          <option value="text">text</option>
                          <option value="number">number</option>
                          <option value="bool">on/off</option>
                        </select>
                        <button
                          type="button"
                          disabled={selected.options.length <= 2}
                          title="Remove this option"
                          onClick={() =>
                            updateWidget(selected.id, {
                              options: selected.options.filter(
                                (_, j) => j !== i
                              )
                            })
                          }
                        >
                          ×
                        </button>
                      </div>
                      {problem && (
                        <p className="err">
                          The panel refuses this option: {problem}.
                        </p>
                      )}
                    </React.Fragment>
                  )
                })}
                <button
                  type="button"
                  disabled={selected.options.length >= SELECT_MAX_OPTIONS}
                  onClick={() => {
                    const last = selected.options[selected.options.length - 1]
                    // the panel refuses an empty text, so start with a name
                    const value: SelectOption['value'] =
                      last && typeof last.value === 'number'
                        ? last.value + 1
                        : `option ${selected.options.length + 1}`
                    updateWidget(selected.id, {
                      options: [...selected.options, { value }]
                    })
                  }}
                >
                  add option
                </button>
              </div>
            )}
            {SAIL_KINDS.has(selected.type) && (
              <div className="field">
                <span className="field-label">Signal K paths</span>
                <p className="muted small">
                  This instrument reads its own paths; the Display tab picks
                  which ones.
                </p>
                <ul className="zones">
                  {fixedSourcesOf(selected).map((s) => (
                    <li key={s.key}>
                      <span>{s.bind}</span>
                      <span className="muted">{liveValue(s.bind) ?? '—'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {selected.type === 'slider' && selected.bind === '@brightness' && (
              <p className="muted">
                panel backlight, 5 to 100 %: the same setting as the brightness
                slider under the panel connection. min, max and display are
                ignored.
              </p>
            )}
            {/* Covers bargroup sub-bar binds too, which have their own
                  inputs further down. */}
            {(() => {
              const nested = bindsOf(selected).filter((b) =>
                isNestedBind(b, knownPathSet)
              )
              return nested.length > 0 ? (
                <p className="muted">
                  {nested.join(', ')}: reaches into an object value, shown in
                  the preview only. The panel cannot resolve it, and Push will
                  refuse the layout.
                </p>
              ) : null
            })()}
            {selected.type === 'label' && (
              <label>
                show description
                <input
                  type="checkbox"
                  checked={Boolean(selected.show_description)}
                  onChange={(e) =>
                    updateWidget(selected.id, {
                      show_description: e.target.checked || undefined
                    })
                  }
                />
              </label>
            )}
            {selected.type === 'bargroup' && (
              <>
                <fieldset className="bands">
                  <legend>bars</legend>
                  {selected.bars.map((b, i) => (
                    <div className="bar-card" key={barIds.current[i] ?? i}>
                      <input
                        value={b.label}
                        title="label"
                        onChange={(e) => {
                          const next = [...selected.bars]
                          next[i] = { ...b, label: e.target.value }
                          updateWidget(selected.id, { bars: next })
                        }}
                      />
                      <PathPicker
                        value={b.bind}
                        label={`path of bar ${i + 1}`}
                        placeholder="choose a path"
                        infos={infos}
                        infoByPath={infoByPath}
                        recent={recent}
                        liveValue={liveValue(b.bind)}
                        onChange={(p) => applyBarBind(selected.id, i, p)}
                      />
                      <NumberField
                        value={b.min}
                        title="min (negatives + decimals allowed)"
                        onChange={(n) => {
                          const next = [...selected.bars]
                          next[i] = { ...b, min: n }
                          updateWidget(selected.id, { bars: next })
                        }}
                      />
                      <NumberField
                        value={b.max}
                        title="max (negatives + decimals allowed)"
                        onChange={(n) => {
                          const next = [...selected.bars]
                          next[i] = { ...b, max: n }
                          updateWidget(selected.id, { bars: next })
                        }}
                      />
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => {
                          const next = selected.bars.filter((_, j) => j !== i)
                          // Keep at least one bar; refuse to drop the last.
                          if (next.length === 0) return
                          barIds.current.splice(i, 1)
                          updateWidget(selected.id, { bars: next })
                        }}
                        title="Remove bar"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="ghost"
                    onClick={(e) => {
                      const next = [
                        ...selected.bars,
                        { label: '', bind: '', min: 0, max: 100 }
                      ]
                      updateWidget(selected.id, { bars: next })
                      // Bring the freshly-added row into view —
                      // without this the inspector's overflow-y
                      // hides the new bar at the bottom and the
                      // click feels like a no-op.
                      requestAnimationFrame(() => {
                        const btn = e.currentTarget as HTMLButtonElement | null
                        btn?.scrollIntoView({
                          block: 'nearest',
                          behavior: 'smooth'
                        })
                      })
                    }}
                  >
                    + add bar
                  </button>
                </fieldset>
              </>
            )}
            {selected.type === 'notifications' && (
              <>
                <label>
                  max rows
                  <input
                    type="number"
                    min={1}
                    value={selected.max_rows ?? 8}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        max_rows: Math.max(1, Number(e.target.value))
                      })
                    }
                  />
                </label>
                <label>
                  row height
                  <input
                    type="number"
                    min={16}
                    value={selected.row_height ?? 28}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        row_height: Math.max(16, Number(e.target.value))
                      })
                    }
                  />
                </label>
                <label>
                  row color field
                  <input
                    value={selected.row_color_field ?? ''}
                    placeholder="state"
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        row_color_field: e.target.value || undefined
                      })
                    }
                  />
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={selected.include_cleared === true}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        include_cleared: e.target.checked || undefined
                      })
                    }
                  />
                  include cleared (normal / nominal)
                </label>
                <fieldset className="bands">
                  <legend>columns</legend>
                  {selected.columns.map((c, i) => (
                    <div className="band-row" key={i}>
                      <input
                        value={c.label}
                        title="header"
                        onChange={(e) => {
                          const next = [...selected.columns]
                          next[i] = { ...c, label: e.target.value }
                          updateWidget(selected.id, { columns: next })
                        }}
                      />
                      <input
                        value={c.field}
                        title="field (dotted path)"
                        placeholder="path"
                        onChange={(e) => {
                          const next = [...selected.columns]
                          next[i] = { ...c, field: e.target.value }
                          updateWidget(selected.id, { columns: next })
                        }}
                      />
                      <input
                        type="number"
                        value={c.width ?? 100}
                        title="width px"
                        onChange={(e) => {
                          const next = [...selected.columns]
                          next[i] = { ...c, width: Number(e.target.value) }
                          updateWidget(selected.id, { columns: next })
                        }}
                      />
                      <input
                        value={c.format ?? ''}
                        title="format"
                        placeholder="%s"
                        onChange={(e) => {
                          const next = [...selected.columns]
                          next[i] = {
                            ...c,
                            format: e.target.value || undefined
                          }
                          updateWidget(selected.id, { columns: next })
                        }}
                      />
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => {
                          const next = selected.columns.filter(
                            (_, j) => j !== i
                          )
                          if (next.length === 0) return
                          updateWidget(selected.id, { columns: next })
                        }}
                        title="Remove column"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      const next = [
                        ...selected.columns,
                        { label: '', field: '', width: 100 }
                      ]
                      updateWidget(selected.id, { columns: next })
                    }}
                  >
                    + add column
                  </button>
                </fieldset>
              </>
            )}
            {selected.type === 'button' && (
              <>
                <label>
                  press value
                  <input
                    value={
                      selected.press_value === null
                        ? 'null'
                        : String(selected.press_value ?? '')
                    }
                    placeholder='value, or "null" to raise anchor'
                    onChange={(e) => {
                      const t = e.target.value
                      const n = Number(t)
                      const v: boolean | number | string | null =
                        t === 'null'
                          ? null
                          : t === 'true'
                            ? true
                            : t === 'false'
                              ? false
                              : !isNaN(n) && t !== ''
                                ? n
                                : t
                      updateWidget(selected.id, { press_value: v })
                    }}
                  />
                </label>
                <label>
                  release value
                  <input
                    value={
                      selected.release_value === undefined
                        ? ''
                        : selected.release_value === null
                          ? 'null'
                          : String(selected.release_value)
                    }
                    placeholder="(no release PUT)"
                    onChange={(e) => {
                      const t = e.target.value
                      if (t === '') {
                        updateWidget(selected.id, {
                          release_value: undefined
                        })
                        return
                      }
                      const n = Number(t)
                      const v: boolean | number | string | null =
                        t === 'null'
                          ? null
                          : t === 'true'
                            ? true
                            : t === 'false'
                              ? false
                              : !isNaN(n)
                                ? n
                                : t
                      updateWidget(selected.id, { release_value: v })
                    }}
                  />
                </label>
                <label>
                  hold ms
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={selected.hold_ms ?? 0}
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      updateWidget(selected.id, {
                        hold_ms: n > 0 ? n : undefined
                      })
                    }}
                  />
                </label>
                <div className="muted small">
                  With release_value set, this is a momentary button (PUT on
                  press, PUT on release). Without, it's a one-shot action.
                  hold_ms requires sustained press before any PUT fires — safety
                  latch for STOP, etc.
                </div>
              </>
            )}
            {selected.type === 'stream' && (
              <>
                <label>
                  host
                  <input
                    type="text"
                    value={selected.host ?? ''}
                    placeholder="(SignalK server)"
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        host: e.target.value || undefined
                      })
                    }
                  />
                </label>
                <label>
                  port
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={selected.port ?? 5004}
                    onChange={(e) => {
                      // max= only marks the input invalid; enforce the
                      // range here so an out-of-range or fractional port
                      // never reaches the serialized layout.
                      const n = Number(e.target.value)
                      if (!Number.isInteger(n) || n < 1 || n > 65535) return
                      updateWidget(selected.id, {
                        port: n !== 5004 ? n : undefined
                      })
                    }}
                  />
                </label>
                <label>
                  forward touches
                  <input
                    type="checkbox"
                    checked={selected.touch ?? true}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        touch: e.target.checked ? undefined : false
                      })
                    }
                  />
                </label>
                <label>
                  touch port
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={selected.touch_port ?? 5005}
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      if (!Number.isInteger(n) || n < 1 || n > 65535) return
                      updateWidget(selected.id, {
                        touch_port: n !== 5005 ? n : undefined
                      })
                    }}
                  />
                </label>
                <div className="muted small">
                  Live MJPEG remote view captured on the SignalK box
                  (signalk-esp32-stream); taps on the panel drive the captured
                  page. Streams only while its screen is visible. Empty host
                  follows the panel's SignalK server. Renders on the panel only
                  — the preview shows a placeholder.
                </div>
              </>
            )}
          </>
        )}
        {tab === 'display' && (
          <>
            {/* stream carries no label at all — the device's /hello field
                  list doesn't advertise it, the firmware rejects it, and
                  StreamWidget keeps it type-invalid. The !== check (not the
                  Set) is what narrows the union for TypeScript. */}
            {selected.type !== 'stream' && (
              <label>
                label
                <input
                  value={selected.label ?? ''}
                  onChange={(e) =>
                    updateWidget(selected.id, { label: e.target.value })
                  }
                />
              </label>
            )}
            {(selected.type === 'arc' ||
              selected.type === 'bar' ||
              selected.type === 'slider') && (
              <>
                <label>
                  min
                  <NumberField
                    value={selected.min}
                    onChange={(n) => updateWidget(selected.id, { min: n })}
                  />
                </label>
                <label>
                  max
                  <NumberField
                    value={selected.max}
                    onChange={(n) => updateWidget(selected.id, { max: n })}
                  />
                </label>
              </>
            )}
            {selected.type === 'bar' && (
              <label>
                vertical
                <input
                  type="checkbox"
                  checked={Boolean(selected.vertical)}
                  onChange={(e) =>
                    updateWidget(selected.id, {
                      vertical: e.target.checked || undefined
                    })
                  }
                />
              </label>
            )}
            {selected.type === 'arc' && (
              <>
                <label>
                  ticks
                  <input
                    type="number"
                    min={0}
                    value={selected.ticks ?? 0}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        ticks: Number(e.target.value) || undefined
                      })
                    }
                  />
                </label>
                <label>
                  tick labels
                  <input
                    type="checkbox"
                    checked={Boolean(selected.tick_labels)}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        tick_labels: e.target.checked || undefined
                      })
                    }
                  />
                </label>
              </>
            )}
            {selected.type === 'tank' && (
              <p className="muted small">
                The tank shows its level in % by itself.{' '}
                {selected.capacity_bind
                  ? 'The fields below format only the volume line from the capacity path in m³: scale 1000 and unit l for litres, scale 264.172 and unit gal for US gallons.'
                  : tankHasCapacity(selected)
                    ? 'The fields below format only the volume line. The fixed capacity is already in its unit, so only unit and decimals apply.'
                    : 'A volume line needs a capacity path or a fixed capacity (Data tab).'}
              </p>
            )}
            {(selected.type === 'label' ||
              selected.type === 'value' ||
              selected.type === 'arc' ||
              selected.type === 'bar' ||
              selected.type === 'slider' ||
              (selected.type === 'tank' && tankHasCapacity(selected)) ||
              selected.type === 'trend') && (
              <>
                <label>
                  unit
                  <input
                    value={selected.display?.unit ?? ''}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        display: withUnit(
                          selected.display,
                          e.target.value,
                          // a tank's capacity path is in m³, drawn in litres
                          selected.type === 'tank' && selected.capacity_bind
                            ? 1000
                            : 1
                        )
                      })
                    }
                  />
                </label>
                <label>
                  scale
                  <NumberField
                    value={selected.display?.scale ?? 1}
                    onChange={(n) =>
                      updateWidget(selected.id, {
                        display: withDisplay(selected.display, { scale: n })
                      })
                    }
                  />
                </label>
                <label>
                  offset
                  <NumberField
                    value={selected.display?.offset ?? 0}
                    onChange={(n) =>
                      updateWidget(selected.id, {
                        display: withDisplay(
                          selected.display,
                          { offset: n },
                          selected.type === 'tank' && selected.capacity_bind
                            ? 1000
                            : 1
                        )
                      })
                    }
                  />
                </label>
                <label>
                  decimals
                  <input
                    type="number"
                    value={selected.display?.decimals ?? 1}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        display: withDisplay(selected.display, {
                          decimals: Number(e.target.value)
                        })
                      })
                    }
                  />
                </label>
              </>
            )}
            {selected.type === 'wind' && (
              <>
                <label>
                  range
                  <select
                    value={selected.range ?? 'full'}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        range: e.target.value === 'close' ? 'close' : undefined
                      })
                    }
                  >
                    <option value="full">full circle</option>
                    <option value="close">close-hauled (±60°)</option>
                  </select>
                </label>
                <label>
                  true wind
                  <input
                    type="checkbox"
                    checked={selected.true_wind ?? true}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        true_wind: e.target.checked ? undefined : false
                      })
                    }
                  />
                </label>
                <label>
                  target angle
                  <input
                    type="checkbox"
                    checked={Boolean(selected.target_angle)}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        target_angle: e.target.checked || undefined
                      })
                    }
                  />
                </label>
              </>
            )}
            {selected.type === 'compass' && (
              <>
                <label>
                  heading
                  <select
                    value={selected.heading_ref ?? 'magnetic'}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        heading_ref:
                          e.target.value === 'true' ? 'true' : undefined
                      })
                    }
                  >
                    <option value="magnetic">magnetic</option>
                    <option value="true">true</option>
                  </select>
                </label>
                {COMPASS_MARKERS.map((m) => {
                  const markers = selected.markers ?? ['cog', 'waypoint']
                  return (
                    <label key={m.id}>
                      {m.label}
                      <input
                        type="checkbox"
                        checked={markers.includes(m.id)}
                        onChange={(e) => {
                          const next = COMPASS_MARKERS.map((c) => c.id).filter(
                            (id) =>
                              id === m.id
                                ? e.target.checked
                                : markers.includes(id)
                          )
                          const isDefault =
                            next.length === 2 &&
                            next.includes('cog') &&
                            next.includes('waypoint')
                          updateWidget(selected.id, {
                            markers: isDefault ? undefined : next
                          })
                        }}
                      />
                    </label>
                  )
                })}
              </>
            )}
            {(selected.type === 'value' ||
              selected.type === 'arc' ||
              selected.type === 'bar') && (
              <>
                <label>
                  history on tap
                  <select
                    value={String(selected.history_s ?? 0)}
                    onChange={(e) => {
                      const s = Number(e.target.value)
                      updateWidget(selected.id, {
                        history_s: s > 0 ? s : undefined
                      })
                    }}
                  >
                    {HISTORY_CHOICES.some(
                      (c) => c.s === (selected.history_s ?? 0)
                    ) ? null : (
                      <option value={String(selected.history_s)}>
                        {historyLabel(selected.history_s ?? 0)}
                      </option>
                    )}
                    {HISTORY_CHOICES.map((c) => (
                      <option key={c.s} value={String(c.s)}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted small">
                  The panel records the reading and shows it as a trend when the
                  tile is tapped. The record starts with the layout.
                </p>
              </>
            )}
            {selected.type === 'heading_tape' && (
              <>
                <label>
                  heading
                  <select
                    value={selected.heading_ref ?? 'magnetic'}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        heading_ref:
                          e.target.value === 'true' ? 'true' : undefined
                      })
                    }
                  >
                    <option value="magnetic">magnetic</option>
                    <option value="true">true</option>
                  </select>
                </label>
                <label>
                  span (°)
                  <NumberField
                    value={selected.span ?? 90}
                    min={20}
                    onChange={(n) => {
                      const deg = Math.min(Math.max(Math.round(n), 20), 180)
                      updateWidget(selected.id, {
                        span: deg === 90 ? undefined : deg
                      })
                    }}
                  />
                </label>
                {TAPE_MARKERS.map((m) => {
                  const markers = selected.markers ?? TAPE_DEFAULT
                  return (
                    <label key={m.id}>
                      {m.label}
                      <input
                        type="checkbox"
                        checked={markers.includes(m.id)}
                        onChange={(e) => {
                          const next = TAPE_MARKERS.map((c) => c.id).filter(
                            (id) =>
                              id === m.id
                                ? e.target.checked
                                : markers.includes(id)
                          )
                          const isDefault =
                            next.length === TAPE_DEFAULT.length &&
                            TAPE_DEFAULT.every((d) => next.includes(d))
                          updateWidget(selected.id, {
                            markers: isDefault ? undefined : next
                          })
                        }}
                      />
                    </label>
                  )
                })}
              </>
            )}
            {selected.type === 'autopilot' && (
              <>
                <label>
                  heading
                  <select
                    value={selected.heading_ref ?? 'magnetic'}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        heading_ref:
                          e.target.value === 'true' ? 'true' : undefined
                      })
                    }
                  >
                    <option value="magnetic">magnetic</option>
                    <option value="true">true</option>
                  </select>
                </label>
                {AUTOPILOT_MODES.map((m) => {
                  const modes =
                    selected.modes ?? AUTOPILOT_MODES.map((c) => c.id)
                  return (
                    <label key={m.id}>
                      {m.label}
                      <input
                        type="checkbox"
                        checked={modes.includes(m.id)}
                        onChange={(e) => {
                          const next = AUTOPILOT_MODES.map((c) => c.id).filter(
                            (id) =>
                              id === m.id
                                ? e.target.checked
                                : modes.includes(id)
                          )
                          updateWidget(selected.id, {
                            modes:
                              next.length === AUTOPILOT_MODES.length
                                ? undefined
                                : next
                          })
                        }}
                      />
                    </label>
                  )
                })}
                <label>
                  Tack buttons
                  <input
                    type="checkbox"
                    checked={selected.tack ?? true}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        tack: e.target.checked ? undefined : false
                      })
                    }
                  />
                </label>
                <p className="muted small">
                  Drives the server&apos;s default autopilot through the Signal
                  K autopilot API. Standby acts at once; Auto, Wind, Track and
                  tacking need a second tap to confirm. The tack buttons show
                  only while the pilot can tack, on a tile at least 216 px high.
                  The preview shows the buttons but sends nothing.
                </p>
              </>
            )}
            {selected.type === 'heel' && (
              <label>
                warn from (°)
                <NumberField
                  value={selected.warn_heel ?? 25}
                  min={1}
                  onChange={(n) => {
                    const deg = Math.min(n, HEEL_SCALE_DEG)
                    updateWidget(selected.id, {
                      warn_heel: deg === 25 ? undefined : deg
                    })
                  }}
                />
              </label>
            )}
            {selected.type === 'position' && (
              <label>
                format
                <select
                  value={selected.format ?? 'dm'}
                  onChange={(e) => {
                    const f = e.target.value as 'dm' | 'dms' | 'dd'
                    updateWidget(selected.id, {
                      format: f === 'dm' ? undefined : f
                    })
                  }}
                >
                  <option value="dm">54°19.123&apos;N</option>
                  <option value="dms">54°19&apos;07.4&quot;N</option>
                  <option value="dd">54.31872°N</option>
                </select>
              </label>
            )}
            {selected.type === 'clock' && (
              <>
                <label>
                  format
                  <select
                    value={selected.format ?? 'hm'}
                    onChange={(e) => {
                      const f = e.target.value as
                        'hm' | 'hms' | 'date' | 'datetime'
                      updateWidget(selected.id, {
                        format: f === 'hm' ? undefined : f
                      })
                    }}
                  >
                    <option value="hm">14:05</option>
                    <option value="hms">14:05:09</option>
                    <option value="date">2026-12-23</option>
                    <option value="datetime">time and date</option>
                  </select>
                </label>
                <label>
                  UTC
                  <input
                    type="checkbox"
                    checked={selected.utc === true}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        utc: e.target.checked || undefined
                      })
                    }
                  />
                </label>
                <p className="muted small">
                  Local time is the display&apos;s own time zone: the
                  panel&apos;s setting, or the browser&apos;s.
                </p>
              </>
            )}
            {selected.type === 'horizon' && (
              <label>
                pitch to the edge (°)
                <NumberField
                  value={selected.pitch_range ?? 20}
                  min={5}
                  onChange={(n) => {
                    const deg = Math.min(Math.max(Math.round(n), 5), 45)
                    updateWidget(selected.id, {
                      pitch_range: deg === 20 ? undefined : deg
                    })
                  }}
                />
              </label>
            )}
            {selected.type === 'timer' && (
              <>
                <label>
                  minutes
                  <NumberField
                    value={selected.minutes ?? 5}
                    min={1}
                    onChange={(n) => {
                      const m = Math.min(Math.max(Math.round(n), 1), 60)
                      updateWidget(selected.id, {
                        minutes: m === 5 ? undefined : m
                      })
                    }}
                  />
                </label>
                <p className="muted small">
                  Start, Pause, Sync to the nearest minute and Reset. The count
                  runs on the display and counts up after zero.
                </p>
              </>
            )}
            {selected.type === 'rudder' && (
              <label>
                max (°)
                <NumberField
                  value={selected.max ?? 40}
                  min={5}
                  onChange={(n) => {
                    const deg = Math.min(n, 90)
                    updateWidget(selected.id, {
                      max: deg === 40 ? undefined : deg
                    })
                  }}
                />
              </label>
            )}
            {selected.type === 'chart' && (
              <>
                <label>
                  chart
                  {/* Empty means the device default, auto: shown as the
                      placeholder so typing replaces it. */}
                  <input
                    value={selected.chart ?? ''}
                    placeholder="auto"
                    onChange={(e) => {
                      const id = e.target.value.replace(/[^A-Za-z0-9._-]/g, '')
                      updateWidget(selected.id, { chart: id || undefined })
                    }}
                  />
                </label>
                <label>
                  zoom
                  <NumberField
                    value={selected.zoom ?? 14}
                    min={3}
                    onChange={(n) => {
                      const z = Math.min(Math.max(Math.round(n), 3), 18)
                      updateWidget(selected.id, {
                        zoom: z === 14 ? undefined : z
                      })
                    }}
                  />
                </label>
                <label>
                  AIS targets
                  <input
                    type="checkbox"
                    checked={selected.ais ?? true}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        ais: e.target.checked ? undefined : false
                      })
                    }
                  />
                </label>
                <label>
                  AIS range (nm)
                  <NumberField
                    value={selected.ais_range ?? 6}
                    min={0.5}
                    onChange={(n) => {
                      const nm = Math.min(Math.max(n, 0.5), 50)
                      updateWidget(selected.id, {
                        ais_range: nm === 6 ? undefined : nm
                      })
                    }}
                  />
                </label>
                <p className="muted small">
                  Tiles and targets come from the signalk-espos-charts plugin.
                </p>
              </>
            )}
            {(selected.type === 'wind' || selected.type === 'performance') && (
              <>
                <label>
                  speed unit
                  <input
                    value={selected.display?.unit ?? 'kn'}
                    onChange={(e) =>
                      updateWidget(selected.id, {
                        display: withUnit(
                          selected.display,
                          e.target.value,
                          KNOTS_PER_MS
                        )
                      })
                    }
                  />
                </label>
                <label>
                  scale
                  <NumberField
                    value={selected.display?.scale ?? KNOTS_PER_MS}
                    onChange={(n) =>
                      updateWidget(selected.id, {
                        display: withDisplay(selected.display, { scale: n })
                      })
                    }
                  />
                </label>
                <label>
                  decimals
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={selected.display?.decimals ?? 1}
                    onChange={(e) => {
                      // The panel takes 0 to 3; an empty box while typing
                      // must not round the speeds to whole knots.
                      const n = e.target.valueAsNumber
                      if (!Number.isInteger(n) || n < 0 || n > 3) return
                      updateWidget(selected.id, {
                        display: withDisplay(selected.display, { decimals: n })
                      })
                    }}
                  />
                </label>
              </>
            )}
            {/* Font size — applies to widgets whose primary text
                  is configurable (label, value, toggle caption).
                  Stand-alone so it works even for toggle, which
                  has no unit/scale/offset/decimals block above. */}
            {(selected.type === 'label' ||
              selected.type === 'value' ||
              selected.type === 'toggle') && (
              <label>
                font size
                <select
                  value={selected.display?.font_size ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    updateWidget(selected.id, {
                      display: withDisplay(selected.display, {
                        font_size: v > 0 ? v : undefined
                      })
                    })
                  }}
                  title="LVGL renders fixed bitmap fonts; firmware snaps to the closest compiled size at or below this value."
                >
                  <option value={0}>auto (default)</option>
                  {props.fontSizes.map((o) => (
                    <option key={o.px} value={o.px}>
                      {o.px} px{o.digits ? ' (numbers)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selected.type === 'tank' && (
              <label>
                style
                <select
                  value={selected.style ?? 'tube'}
                  onChange={(e) => {
                    const v = e.target.value as 'tube' | 'flat' | 'segments'
                    updateWidget(selected.id, {
                      style: v === 'tube' ? undefined : v
                    })
                  }}
                >
                  <option value="tube">tube</option>
                  <option value="flat">flat</option>
                  <option value="segments">segments</option>
                </select>
              </label>
            )}
            {selected.type === 'trend' && (
              <>
                <label>
                  min
                  <OptionalNumberField
                    value={selected.min}
                    onChange={(v) => updateWidget(selected.id, { min: v })}
                  />
                </label>
                <label>
                  max
                  <OptionalNumberField
                    value={selected.max}
                    onChange={(v) => updateWidget(selected.id, { max: v })}
                  />
                </label>
                <label>
                  limit line
                  <OptionalNumberField
                    value={selected.limit}
                    placeholder="none"
                    onChange={(v) => updateWidget(selected.id, { limit: v })}
                  />
                </label>
                {selected.bind2 && (
                  <>
                    <label>
                      second line unit
                      <input
                        type="text"
                        value={selected.display2?.unit ?? ''}
                        onChange={(e) =>
                          updateWidget(selected.id, {
                            display2: withUnit(
                              selected.display2,
                              e.target.value
                            )
                          })
                        }
                      />
                    </label>
                    {(['scale', 'offset', 'decimals'] as const).map((k) => (
                      <label key={k}>
                        second line {k}
                        <NumberField
                          value={
                            selected.display2?.[k] ??
                            (k === 'scale' ? 1 : k === 'offset' ? 0 : 1)
                          }
                          min={k === 'decimals' ? 0 : undefined}
                          onChange={(v) =>
                            updateWidget(selected.id, {
                              display2: withDisplay(selected.display2, {
                                [k]: k === 'decimals' ? Math.round(v) : v
                              })
                            })
                          }
                        />
                      </label>
                    ))}
                  </>
                )}
              </>
            )}
            {selected.type !== 'label' &&
              selected.type !== 'value' &&
              selected.type !== 'arc' &&
              selected.type !== 'bar' &&
              selected.type !== 'slider' &&
              selected.type !== 'toggle' &&
              selected.type !== 'tank' &&
              selected.type !== 'trend' &&
              selected.type !== 'stream' &&
              selected.type !== 'wind' &&
              selected.type !== 'compass' &&
              selected.type !== 'heel' &&
              selected.type !== 'rudder' &&
              selected.type !== 'chart' &&
              selected.type !== 'performance' && (
                <p className="muted small">
                  Nothing else to set for this widget here.
                </p>
              )}
          </>
        )}
        {tab === 'colors' && (
          <>
            {zones && zones.length > 0 && (
              <div className="field">
                <span className="field-label">Zones from the server</span>
                <ul className="zones">
                  {zones.map((z, i) => (
                    <li key={i}>
                      <i style={{ background: colorForZoneState(z.state) }} />
                      <span>{z.state}</span>
                      <span className="muted">
                        {z.lower} – {z.upper}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {selected.type === 'arc' && (
              <fieldset className="bands">
                <legend>bands</legend>
                {(selected.bands ?? []).map((b, i) => (
                  <div className="band-row" key={i}>
                    <NumberField
                      value={b.from}
                      title="from"
                      onChange={(n) => {
                        const next = [...(selected.bands ?? [])]
                        next[i] = { ...b, from: n }
                        updateWidget(selected.id, { bands: next })
                      }}
                    />
                    <NumberField
                      value={b.to}
                      title="to"
                      onChange={(n) => {
                        const next = [...(selected.bands ?? [])]
                        next[i] = { ...b, to: n }
                        updateWidget(selected.id, { bands: next })
                      }}
                    />
                    <input
                      type="color"
                      value={b.color}
                      onChange={(e) => {
                        const next = [...(selected.bands ?? [])]
                        next[i] = { ...b, color: e.target.value }
                        updateWidget(selected.id, { bands: next })
                      }}
                    />
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        const next = (selected.bands ?? []).filter(
                          (_, j) => j !== i
                        )
                        updateWidget(selected.id, {
                          bands: next.length ? next : undefined
                        })
                      }}
                      title="Remove band"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    const cur = selected.bands ?? []
                    // Suggest a band spanning the upper third of
                    // the range — useful "warn zone" default.
                    const span = selected.max - selected.min
                    const next = [
                      ...cur,
                      {
                        from: selected.min + span * 0.7,
                        to: selected.max,
                        color: '#d29922'
                      }
                    ]
                    updateWidget(selected.id, { bands: next })
                  }}
                >
                  + add band
                </button>
              </fieldset>
            )}
            <label>
              bg color
              <input
                type="color"
                value={selected.bg_color ?? '#161b22'}
                onChange={(e) =>
                  updateWidget(selected.id, { bg_color: e.target.value })
                }
              />
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  updateWidget(selected.id, { bg_color: undefined })
                }
                title="Clear bg color override (use theme default)"
              >
                clear
              </button>
            </label>
            <label>
              fg color
              <input
                type="color"
                value={selected.fg_color ?? '#e6edf3'}
                onChange={(e) =>
                  updateWidget(selected.id, { fg_color: e.target.value })
                }
              />
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  updateWidget(selected.id, { fg_color: undefined })
                }
                title="Clear fg color override (use theme default)"
              >
                clear
              </button>
            </label>
            <div className="muted small">
              Zone state colors always win when the bound path has a matching
              zone — these are fallbacks.
            </div>
          </>
        )}
        {tab === 'layout' && (
          <>
            <div className="grid-2">
              <label>
                x
                <NumberField
                  value={selected.x}
                  min={0}
                  onChange={(n) =>
                    updateWidget(selected.id, {
                      x: clampPx(n, 0, displayW - selected.w)
                    })
                  }
                />
              </label>
              <label>
                y
                <NumberField
                  value={selected.y}
                  min={0}
                  onChange={(n) =>
                    updateWidget(selected.id, {
                      y: clampPx(n, 0, pageH - selected.h)
                    })
                  }
                />
              </label>
              <label>
                width
                <NumberField
                  value={selected.w}
                  min={1}
                  onChange={(n) =>
                    updateWidget(selected.id, {
                      w: clampPx(n, 1, displayW - selected.x)
                    })
                  }
                />
              </label>
              <label>
                height
                <NumberField
                  value={selected.h}
                  min={1}
                  onChange={(n) =>
                    updateWidget(selected.id, {
                      h: clampPx(n, 1, pageH - selected.y)
                    })
                  }
                />
              </label>
            </div>
            <p className="muted small">Device pixels.</p>
            <label>
              id
              <input value={selected.id} readOnly />
            </label>
          </>
        )}
      </div>
      <div className="sheet-foot">
        <button type="button" onClick={props.onDuplicate}>
          {UI_ICONS.copy}
          duplicate
        </button>
        <button type="button" className="danger" onClick={props.onDelete}>
          {UI_ICONS.trash}
          delete
        </button>
      </div>
    </section>
  )
}
