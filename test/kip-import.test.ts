import { describe, it, expect } from 'vitest'
import { importKip, isKipConfig, kipPath, KipError } from '../webapp/src/kip'
import type { WidgetCommon, WidgetKind } from '../webapp/src/schema'

const KINDS: ReadonlySet<WidgetKind> = new Set<WidgetKind>([
  'value',
  'label',
  'toggle',
  'arc',
  'bar',
  'slider',
  'button',
  'lamp',
  'wind',
  'compass',
  'heel',
  'battery',
  'trend',
  'chart',
  'position',
  'clock',
  'timer'
])

const opts = { pageW: 1000, pageH: 480, kinds: KINDS }

// A KIP widget node: a place on the 24 × 24 grid and its config, hosted
// the way KIP 12 saves it (the kind in widgetProperties.type).
const node = (
  type: string,
  config: Record<string, unknown>,
  at: { x: number; y: number; w: number; h: number } = {
    x: 0,
    y: 0,
    w: 12,
    h: 12
  }
) => ({
  ...at,
  selector: 'widget-host2',
  input: { widgetProperties: { type, uuid: 'u', config } }
})

const numeric = (path: string, convertUnitTo: string, extra = {}) =>
  node('widget-numeric', {
    displayName: '',
    paths: { numericPath: { path, convertUnitTo } },
    numDecimal: 1,
    ...extra
  })

const kip = (configVersion: number, configuration: unknown[]) => ({
  app: { configVersion },
  dashboards: [{ name: 'Helm', configuration }]
})

type W = WidgetCommon & Record<string, unknown>
const widgets = (r: ReturnType<typeof importKip>): W[] =>
  r.screens.flatMap((s) => s.widgets as W[])

describe('isKipConfig', () => {
  it('tells a KIP file from a layout', () => {
    expect(isKipConfig(kip(12, []))).toBe(true)
    expect(isKipConfig({ name: 'x', configuration: [] })).toBe(true)
    expect(isKipConfig([{ selector: 'widget-numeric' }])).toBe(true)
    expect(isKipConfig({ schema: 1, name: 'x', screens: [] })).toBe(false)
    expect(isKipConfig(null)).toBe(false)
  })
})

describe('kipPath', () => {
  it('keeps the vessel’s own paths only', () => {
    expect(kipPath('self.navigation.speedOverGround')).toBe(
      'navigation.speedOverGround'
    )
    expect(kipPath('vessels.self.environment.depth.belowKeel')).toBe(
      'environment.depth.belowKeel'
    )
    expect(kipPath('navigation.attitude#/roll')).toBeNull()
    expect(kipPath('self.navigation.attitude.roll')).toBeNull()
    expect(kipPath('vessels.urn:mrn:imo:mmsi:1.navigation.position')).toBeNull()
    expect(kipPath('')).toBeNull()
    expect(kipPath(7)).toBeNull()
  })
})

describe('importKip', () => {
  it('makes a screen per dashboard and places widgets as KIP had them', () => {
    const r = importKip(
      {
        app: { configVersion: 12 },
        dashboards: [
          {
            name: 'Sailing',
            configuration: [numeric('self.navigation.speedOverGround', 'knots')]
          },
          { name: 'Empty', configuration: [] },
          {
            name: 'Boat',
            configuration: [
              {
                ...numeric('self.environment.depth.belowKeel', 'm'),
                x: 12,
                y: 12,
                w: 12,
                h: 12
              }
            ]
          }
        ]
      },
      opts
    )
    expect(r.source).toBe('KIP')
    expect(r.screens.map((s) => s.title)).toEqual(['Sailing', 'Boat'])
    const [a] = r.screens[0]?.widgets ?? []
    expect(a).toMatchObject({ x: 4, y: 4, w: 492, h: 232 })
    const [b] = r.screens[1]?.widgets ?? []
    expect(b).toMatchObject({ x: 504, y: 244, w: 492, h: 232 })
  })

  it('shows a reading in the unit KIP showed it in', () => {
    const ws = widgets(
      importKip(
        kip(12, [
          numeric('self.navigation.speedOverGround', 'knots'),
          numeric('self.environment.outside.temperature', 'celsius', {
            numDecimal: 0
          })
        ]),
        opts
      )
    )
    expect(ws[0]).toMatchObject({
      type: 'value',
      label: 'Speed over ground',
      bind: 'navigation.speedOverGround',
      display: { unit: 'kn', scale: 1.943844494, offset: 0, decimals: 1 }
    })
    expect(ws[1]?.display).toEqual({
      unit: '°C',
      scale: 1,
      offset: -273.15,
      decimals: 0
    })
  })

  it('reads a gauge scale as shown in KIP and as SI in SKip 22', () => {
    const gauge = node('widget-gauge-ng-radial', {
      displayName: 'Boost',
      paths: {
        gaugePath: {
          path: 'self.propulsion.main.boostPressure',
          convertUnitTo: 'bar'
        }
      },
      displayScale: { lower: 0, upper: 2 }
    })
    const kipArc = widgets(importKip(kip(12, [gauge]), opts))[0]
    expect(kipArc).toMatchObject({
      type: 'arc',
      min: 0,
      max: 2,
      label: 'Boost'
    })
    const skipGauge = node('widget-gauge-ng-radial', {
      displayName: 'Boost',
      paths: {
        gaugePath: {
          path: 'self.propulsion.main.boostPressure',
          convertUnitTo: 'bar'
        }
      },
      displayScale: { lower: 0, upper: 200000 }
    })
    const r = importKip(kip(22, [skipGauge]), opts)
    expect(r.source).toBe('SKip')
    expect(widgets(r)[0]).toMatchObject({ type: 'arc', min: 0, max: 2 })
  })

  it('says a range may be off when the file names no version', () => {
    const gauge = node('widget-gauge-ng-radial', {
      displayName: 'Boost',
      paths: {
        gaugePath: {
          path: 'self.propulsion.main.boostPressure',
          convertUnitTo: 'bar'
        }
      },
      displayScale: { lower: 0, upper: 2 }
    })
    const r = importKip([gauge], opts)
    expect(widgets(r)[0]).toMatchObject({ type: 'arc', min: 0, max: 2 })
    expect(r.partial.map((k) => k.reason)).toContain(
      'range read in bar, as the file names no version: check it'
    )
    // with a version the reading is known
    expect(importKip(kip(12, [gauge]), opts).partial).toEqual([])
  })

  it('leaves out a slider whose range a file with no version leaves open', () => {
    const slider = node('widget-slider', {
      displayName: 'Setpoint',
      paths: {
        gaugePath: {
          path: 'self.environment.inside.temperature',
          convertUnitTo: 'celsius'
        }
      },
      displayScale: { lower: 15, upper: 25 }
    })
    const r = importKip([slider], opts)
    expect(widgets(r)).toEqual([])
    expect(r.skipped.map((k) => k.reason)).toEqual([
      'its range may be in SI or in its unit, as the file names no version'
    ])
    expect(r.partial).toEqual([])
    expect(widgets(importKip(kip(12, [slider]), opts))[0]).toMatchObject({
      type: 'slider'
    })
  })

  it('names a gauge it draws as a value tile', () => {
    const gauge = node('widget-gauge-ng-radial', {
      displayName: 'Boost',
      paths: {
        gaugePath: {
          path: 'self.propulsion.main.boostPressure',
          convertUnitTo: 'bar'
        }
      },
      displayScale: { lower: 0, upper: 2 }
    })
    const noArc = new Set([...KINDS].filter((k) => k !== 'arc'))
    const r = importKip(kip(12, [gauge]), { ...opts, kinds: noArc })
    expect(widgets(r)[0]).toMatchObject({ type: 'value' })
    expect(r.partial).toEqual([
      expect.objectContaining({
        reason: 'a value tile, as the display has no arc'
      })
    ])
  })

  it('keeps a small gauge range apart', () => {
    const tiny = node('widget-gauge-ng-radial', {
      paths: {
        gaugePath: {
          path: 'self.propulsion.main.boostPressure',
          convertUnitTo: 'bar'
        }
      },
      displayScale: { lower: 0, upper: 40 }
    })
    expect(widgets(importKip(kip(22, [tiny]), opts))[0]).toMatchObject({
      type: 'arc',
      min: 0,
      max: 0.0004
    })
  })

  it('shows a gauge without a scale as a number', () => {
    const ws = widgets(
      importKip(
        kip(12, [
          node('widget-simple-linear', {
            paths: {
              gaugePath: {
                path: 'self.tanks.fuel.0.currentLevel',
                convertUnitTo: 'percent'
              }
            }
          })
        ]),
        opts
      )
    )
    expect(ws[0]).toMatchObject({
      type: 'value',
      display: { unit: '%', scale: 100 }
    })
  })

  it('splits a switch panel into toggles, buttons and lights', () => {
    const panel = node(
      'widget-boolean-switch',
      {
        paths: [
          { pathID: 'a', path: 'self.electrical.switches.nav.state' },
          { pathID: 'b', path: 'self.electrical.switches.horn.state' },
          { pathID: 'c', path: 'self.electrical.switches.bilge.state' }
        ],
        multiChildCtrls: [
          { pathID: 'a', ctrlLabel: 'Nav', type: '1' },
          { pathID: 'b', ctrlLabel: 'Horn', type: '2', isNumeric: true },
          { pathID: 'c', ctrlLabel: 'Bilge', type: '3' }
        ]
      },
      { x: 0, y: 0, w: 6, h: 12 }
    )
    const ws = widgets(importKip(kip(12, [panel]), opts))
    expect(ws.map((w) => [w.type, w.label])).toEqual([
      ['toggle', 'Nav'],
      ['button', 'Horn'],
      ['lamp', 'Bilge']
    ])
    expect(ws[1]).toMatchObject({ press_value: 1 })
    expect(ws[1]).not.toHaveProperty('release_value')
    // stacked in the panel's own box
    expect(ws[0]?.y).toBeLessThan(ws[1]?.y ?? 0)
    expect(ws.every((w) => w.x === 4)).toBe(true)
  })

  it('maps instruments and names what it leaves out', () => {
    const r = importKip(
      kip(12, [
        node('widget-wind-steer', {
          paths: {
            appWindAngle: { path: 'self.environment.wind.angleApparent' }
          }
        }),
        node('widget-gauge-ng-compass', {
          paths: {
            gaugePath: {
              path: 'self.navigation.headingTrue',
              convertUnitTo: 'deg'
            }
          }
        }),
        node('widget-ais-radar', { displayName: 'AIS' }),
        node('widget-numeric', {
          paths: { numericPath: { path: 'vessels.urn:x.navigation.log' } }
        }),
        node('widget-mystery', {})
      ]),
      opts
    )
    expect(widgets(r).map((w) => w.type)).toEqual(['wind', 'compass'])
    expect(widgets(r)[1]).toMatchObject({ heading_ref: 'true' })
    expect(r.skipped).toEqual([
      {
        dashboard: 'Helm',
        widget: 'AIS',
        reason: 'an AIS radar has no widget here'
      },
      {
        dashboard: 'Helm',
        widget: 'widget-numeric',
        reason: 'path "vessels.urn:x.navigation.log" is not this vessel\'s'
      },
      {
        dashboard: 'Helm',
        widget: 'widget-mystery',
        reason: 'unknown widget "widget-mystery"'
      }
    ])
  })

  it('shows the controls of a panel that sends nothing', () => {
    const r = importKip(
      kip(12, [
        node('widget-boolean-switch', {
          putEnable: false,
          paths: [{ pathID: 'a', path: 'self.electrical.switches.nav.state' }],
          multiChildCtrls: [{ pathID: 'a', ctrlLabel: 'Nav', type: '1' }]
        })
      ]),
      opts
    )
    expect(widgets(r).map((w) => w.type)).toEqual(['lamp'])
    expect(r.partial[0]?.reason).toBe(
      'Nav: KIP sends nothing from it, so it shows only'
    )
  })

  it('names a heel source the gauge does not read', () => {
    const r = importKip(
      kip(12, [
        node('widget-heel-gauge', {
          paths: { angle: { path: 'self.navigation.attitude.pitch' } }
        }),
        node('widget-heel-gauge', {
          paths: { angle: { path: 'self.environment.heel' } }
        }),
        node('widget-heel-gauge', {
          paths: { angle: { path: 'self.navigation.attitude.yaw' } }
        })
      ]),
      opts
    )
    expect(widgets(r).map((w) => w.type)).toEqual(['heel', 'heel', 'heel'])
    expect(r.partial.map((k) => k.reason)).toEqual([
      'reads navigation.attitude, not self.environment.heel',
      'reads navigation.attitude, not self.navigation.attitude.yaw'
    ])
  })

  it('names a source it cannot keep', () => {
    const r = importKip(
      kip(12, [
        node('widget-numeric', {
          paths: {
            numericPath: {
              path: 'self.navigation.speedOverGround',
              source: 'gps.secondary'
            }
          }
        }),
        node('widget-numeric', {
          paths: {
            numericPath: {
              path: 'self.navigation.speedOverGround',
              source: 'default'
            }
          }
        })
      ]),
      opts
    )
    expect(r.partial.map((k) => k.reason)).toEqual([
      'source "gps.secondary" of self.navigation.speedOverGround not taken over'
    ])
  })

  it('names a wind source the dial does not read', () => {
    const r = importKip(
      kip(12, [
        node('widget-wind-steer', {
          paths: {
            appWindAngle: { path: 'self.environment.wind.angleApparent' },
            trueWindAngle: { path: 'self.environment.wind.angleTrueGround' }
          }
        })
      ]),
      opts
    )
    expect(widgets(r).map((w) => w.type)).toEqual(['wind'])
    expect(r.partial).toEqual([
      {
        dashboard: 'Helm',
        widget: 'widget-wind-steer',
        reason:
          'reads environment.wind.angleTrueWater, not self.environment.wind.angleTrueGround'
      }
    ])
  })

  it('says when the two wind speeds were shown in different units', () => {
    const wind = (app: string, tru: string) =>
      importKip(
        kip(12, [
          node('widget-wind-steer', {
            paths: {
              appWindSpeed: {
                path: 'self.environment.wind.speedApparent',
                convertUnitTo: app
              },
              trueWindSpeed: {
                path: 'self.environment.wind.speedTrue',
                convertUnitTo: tru
              }
            }
          })
        ]),
        opts
      )
    expect(wind('knots', 'knots').partial).toEqual([])
    expect(wind('knots', '').partial.map((p) => p.reason)).toEqual([
      "true wind speed shown in kn, not Signal K's unit"
    ])
    expect(wind('', 'furlongs').partial.map((p) => p.reason)).toEqual([
      'unit "furlongs" shown in Signal K\'s unit'
    ])
    expect(wind('knots', 'm/s').partial.map((p) => p.reason)).toEqual([
      'true wind speed shown in kn, not m/s'
    ])
    expect(wind('knots', 'furlongs').partial.map((p) => p.reason)).toEqual([
      'true wind speed shown in kn, not furlongs'
    ])
    const onlyTrue = (convertUnitTo?: string) =>
      importKip(
        kip(12, [
          node('widget-wind-steer', {
            paths: {
              trueWindSpeed: {
                path: 'self.environment.wind.speedTrue',
                ...(convertUnitTo ? { convertUnitTo } : {})
              }
            }
          })
        ]),
        opts
      )
    const said = (r: ReturnType<typeof importKip>) =>
      r.partial.map((p) => p.reason)
    // without an apparent speed the dial takes the true wind's format
    const shownIn = (r: ReturnType<typeof importKip>) =>
      (widgets(r)[0] as { display?: { unit?: string } }).display?.unit
    expect(said(onlyTrue('knots'))).toEqual([])
    expect(shownIn(onlyTrue('knots'))).toBe('kn')
    expect(said(onlyTrue('furlongs'))).toEqual([
      'unit "furlongs" shown in Signal K\'s unit'
    ])
    expect(said(onlyTrue())).toEqual([])
    expect(said(onlyTrue('m/s'))).toEqual([])
    expect(shownIn(onlyTrue('m/s'))).toBe('m/s')
  })

  it('finds a chart path in the dataset it names', () => {
    const r = importKip(
      {
        app: {
          configVersion: 11,
          dataSets: [
            {
              uuid: 'ds1',
              path: 'self.environment.wind.speedApparent',
              period: 1,
              timeScaleFormat: 'day'
            },
            { uuid: 'ds4' },
            {
              uuid: 'ds3',
              path: 'vessels.urn:mrn:imo:mmsi:123.navigation.speedOverGround'
            },
            {
              uuid: 'ds2',
              path: 'self.environment.depth.belowKeel',
              period: 60,
              timeScaleFormat: 'Last 30 Minutes'
            }
          ]
        },
        dashboards: [
          {
            name: 'Helm',
            configuration: [
              // KIP 11 keeps the dataset's window, whatever the widget says
              node('widget-data-chart', {
                datasetUUID: 'ds1',
                period: 10,
                timeScale: 'minute'
              }),
              node('widget-data-chart', { datasetUUID: 'gone' }),
              node('widget-data-chart', { datasetUUID: 'ds2' }),
              node('widget-data-chart', {
                datasetUUID: 'ds4',
                datachartPath: 'self.environment.wind.speedTrue'
              }),
              node('widget-data-chart', {
                datasetUUID: 'ds3',
                datachartPath: 'self.environment.wind.speedTrue'
              }),
              node('widget-data-chart', {
                datasetUUID: 'lost',
                datachartPath: 'self.environment.water.temperature'
              })
            ]
          }
        ]
      },
      opts
    )
    expect(widgets(r)).toMatchObject([
      {
        type: 'trend',
        bind: 'environment.wind.speedApparent',
        window_s: 86400
      },
      { type: 'trend', bind: 'environment.depth.belowKeel', window_s: 1800 },
      { type: 'trend', bind: 'environment.water.temperature' }
    ])
    expect(r.skipped.map((s) => s.reason)).toEqual([
      'its dataset is not in the file',
      'its dataset names no path',
      'its dataset reads vessels.urn:mrn:imo:mmsi:123.navigation.speedOverGround, no path of this vessel'
    ])
    expect(r.partial.map((p) => p.reason)).toEqual([
      'its dataset is not in the file: drew environment.water.temperature and its period as the chart names them, check them'
    ])
  })

  it('takes over a position, a clock and a race timer', () => {
    const pos = (lat: string, lon: string, unit = 'latitudeMin') =>
      node('widget-position', {
        displayName: '',
        paths: {
          latPath: { path: lat, convertUnitTo: unit },
          longPath: { path: lon, convertUnitTo: 'longitudeMin' }
        }
      })
    const r = importKip(
      kip(12, [
        pos(
          'self.navigation.position.latitude',
          'self.navigation.position.longitude'
        ),
        pos(
          'self.navigation.courseGreatCircle.nextPoint.position.latitude',
          'self.navigation.courseGreatCircle.nextPoint.position.longitude',
          'latitudeSec'
        ),
        pos(
          'self.navigation.position.latitude',
          'self.navigation.courseGreatCircle.nextPoint.position.longitude'
        ),
        pos(
          'self.environment.depth.belowKeel',
          'self.navigation.position.longitude'
        ),
        node('widget-datetime', {
          displayName: 'UTC',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'HH:mm',
          dateTimezone: 'UTC'
        }),
        node('widget-datetime', {
          displayName: '',
          paths: { gaugePath: { path: null } },
          dateFormat: 'dd/MM/yyyy hh:mm a',
          dateTimezone: 'Europe/Berlin'
        }),
        node('widget-datetime', {
          displayName: 'Sunrise',
          paths: {
            gaugePath: { path: 'self.environment.sunlight.times.sunrise' }
          }
        }),
        node('widget-datetime', {
          displayName: 'Day',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'shortDate',
          dateTimezone: 'UTC'
        }),
        node('widget-datetime', {
          displayName: 'Watch',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'mediumTime',
          dateTimezone: 'Etc/UTC'
        }),
        node('widget-datetime', {
          displayName: 'Log',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: "yyyy-MM-dd'T'HH:mm:ss",
          dateTimezone: 'UTC'
        }),
        node('widget-datetime', {
          displayName: 'Weekday',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'cccc HH:mm',
          dateTimezone: 'UTC'
        }),
        node('widget-datetime', {
          displayName: 'Date',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'yyyy-MM-dd EEEE',
          dateTimezone: 'UTC'
        }),
        node('widget-datetime', {
          displayName: 'ISO',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'yyyy-MM-dd',
          dateTimezone: 'UTC'
        }),
        node('widget-datetime', {
          displayName: 'Month',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: 'yyyy-MMM-dd',
          dateTimezone: 'UTC'
        }),
        node('widget-position', {
          displayName: 'SKip',
          paths: { positionPath: { path: 'self.navigation.position' } }
        }),
        node('widget-position', {
          displayName: 'Other',
          paths: { positionPath: { path: 'self.navigation.attitude' } }
        }),
        node('widget-datetime', {
          displayName: 'Zulu',
          paths: { gaugePath: { path: 'self.navigation.datetime' } },
          dateFormat: "HH:mm 'UTC'",
          dateTimezone: 'UTC'
        }),
        node('widget-racer-timer', { displayName: 'TTS' })
      ]),
      opts
    )
    expect(widgets(r)).toMatchObject([
      { type: 'position', label: 'Position', format: 'dm' },
      {
        type: 'position',
        bind: 'navigation.courseGreatCircle.nextPoint.position',
        format: 'dms'
      },
      { type: 'clock', label: 'UTC', format: 'hm', utc: true },
      { type: 'clock', format: 'datetime' },
      { type: 'clock', label: 'Day', format: 'date', utc: true },
      { type: 'clock', label: 'Watch', format: 'hms', utc: true },
      { type: 'clock', label: 'Log', format: 'datetime', utc: true },
      { type: 'clock', label: 'Weekday', format: 'datetime', utc: true },
      { type: 'clock', label: 'Date', format: 'date', utc: true },
      { type: 'clock', label: 'ISO', format: 'date', utc: true },
      { type: 'clock', label: 'Month', format: 'date', utc: true },
      { type: 'position', label: 'SKip' },
      { type: 'clock', label: 'Zulu', format: 'hm', utc: true },
      { type: 'timer', label: 'TTS', minutes: 5 }
    ])
    expect(widgets(r)[0]).not.toHaveProperty('bind')
    expect(widgets(r)[3]).not.toHaveProperty('utc')
    expect(r.skipped.map((k) => k.reason)).toEqual([
      'its latitude and longitude come from two positions',
      'its latitude and longitude are no position of this vessel',
      'it shows the time self.environment.sunlight.times.sunrise names, a clock here only its own',
      'its path is no position of this vessel'
    ])
    const own =
      "runs on the panel's own clock, which the server's time only sets"
    expect(r.partial.map((k) => [k.widget, k.reason])).toEqual([
      ['a position', 'longitude shown as dms, like the latitude'],
      ['UTC', own],
      ['a date and time', own],
      [
        'a date and time',
        '"dd/MM/yyyy hh:mm a" shown as 14:05 over 2026-12-23'
      ],
      [
        'a date and time',
        'time zone "Europe/Berlin" not taken over: the panel shows its own'
      ],
      ['Day', own],
      ['Day', '"shortDate" shown as 2026-12-23'],
      ['Watch', own],
      ['Watch', '"mediumTime" shown as 14:05:09'],
      ['Log', own],
      ['Log', `"yyyy-MM-dd'T'HH:mm:ss" shown as 14:05 over 2026-12-23`],
      ['Weekday', own],
      ['Weekday', '"cccc HH:mm" shown as 14:05 over 2026-12-23'],
      ['Date', own],
      ['Date', '"yyyy-MM-dd EEEE" shown as 2026-12-23'],
      ['ISO', own],
      ['Month', own],
      ['Month', '"yyyy-MMM-dd" shown as 2026-12-23'],
      ['Zulu', own],
      ['Zulu', `"HH:mm 'UTC'" shown as 14:05`],
      [
        'TTS',
        'counts down on the panel from 5 minutes, not from the start time the server holds'
      ]
    ])
  })

  it('leaves out kinds the display lacks', () => {
    const r = importKip(
      kip(12, [
        node('widget-wind-steer', {}),
        numeric('self.navigation.speedOverGround', 'knots')
      ]),
      { ...opts, kinds: new Set<WidgetKind>(['value']) }
    )
    expect(widgets(r).map((w) => w.type)).toEqual(['value'])
    expect(r.skipped[0]?.reason).toBe('the display has no wind instrument')
  })

  it('opens groups and gives battery monitors one battery each', () => {
    const group = {
      x: 0,
      y: 0,
      w: 24,
      h: 12,
      subGridOpts: {
        children: [
          {
            ...node('widget-bms', {
              displayName: 'Bank',
              bms: {
                trackedDevices: [
                  { id: 'house' },
                  { id: 'starter' },
                  { id: 'bad id' }
                ]
              }
            }),
            x: 0,
            y: 0,
            w: 12,
            h: 12
          },
          { ...numeric('self.navigation.log', 'nm'), x: 12, y: 0, w: 12, h: 12 }
        ]
      }
    }
    const ws = widgets(importKip(kip(12, [group]), opts))
    expect(ws.map((w) => w.type)).toEqual(['battery', 'battery', 'value'])
    expect(ws[0]).toMatchObject({
      bind: 'electrical.batteries.house.capacity.stateOfCharge',
      voltage_bind: 'electrical.batteries.house.voltage'
    })
    expect(ws[2]?.x).toBe(504)
    expect(importKip(kip(12, [group]), opts).partial).toEqual([
      expect.objectContaining({
        reason: 'battery "bad id" left out: its id is no Signal K path name'
      })
    ])
  })

  it('reads no inherited name as a unit or a colour', () => {
    const r = importKip(
      kip(12, [
        {
          ...numeric('self.navigation.log', 'constructor'),
          x: 0,
          y: 0,
          w: 12,
          h: 12
        }
      ]),
      opts
    )
    const w = widgets(r)[0]
    expect(w?.type).toBe('value')
    expect(Number.isNaN(w && 'display' in w ? w.display?.scale : 0)).toBe(false)
  })

  it('keeps a sliver of a box on a small page', () => {
    const r = importKip(
      kip(12, [
        { ...numeric('self.navigation.log', 'nm'), x: 23, y: 23, w: 1, h: 1 }
      ]),
      { ...opts, pageW: 320, pageH: 200 }
    )
    const w = widgets(r)[0]
    expect(w?.x).toBeGreaterThanOrEqual(0)
    expect((w?.x ?? 0) + (w?.w ?? 0)).toBeLessThanOrEqual(320)
    expect((w?.y ?? 0) + (w?.h ?? 0)).toBeLessThanOrEqual(200)
  })

  it('leaves out labels and numeric toggles the display cannot take', () => {
    const panel = node('widget-boolean-switch', {
      paths: [{ pathID: 'a', path: 'self.electrical.switches.nav.state' }],
      multiChildCtrls: [
        { pathID: 'a', ctrlLabel: 'Nav', type: '1', isNumeric: true }
      ]
    })
    const r = importKip(
      kip(12, [panel, node('widget-label', { displayName: 'Hi' })]),
      {
        ...opts,
        kinds: new Set<WidgetKind>(['value', 'toggle'])
      }
    )
    expect(r.screens).toEqual([])
    expect(r.skipped.map((k) => k.reason)).toEqual([
      'switch panel with no switch this display takes',
      'the display has no label'
    ])
  })

  it('gives every widget its own id', () => {
    const ws = widgets(
      importKip(
        kip(12, [
          numeric('self.navigation.speedOverGround', 'knots'),
          numeric('self.navigation.speedOverGround', 'knots')
        ]),
        opts
      )
    )
    expect(new Set(ws.map((w) => w.id)).size).toBe(2)
  })

  it('reads the kind from the selector in files that put it there', () => {
    const n = numeric('self.navigation.speedOverGround', 'knots')
    const ws = widgets(
      importKip(
        kip(12, [
          {
            ...n,
            selector: 'widget-numeric',
            input: {
              widgetProperties: { config: n.input.widgetProperties.config }
            }
          }
        ]),
        opts
      )
    )
    expect(ws.map((w) => w.type)).toEqual(['value'])
  })

  it('places version 11 widgets on its 12 × 12 grid', () => {
    const n = {
      ...numeric('self.navigation.speedOverGround', 'knots'),
      x: 6,
      y: 0,
      w: 6,
      h: 6
    }
    const [w] = widgets(importKip(kip(11, [n]), opts))
    expect(w).toMatchObject({ x: 504, y: 4, w: 492 })
  })

  it('converts every fixed KIP unit and says which it cannot', () => {
    const ws = widgets(
      importKip(
        kip(12, [
          numeric('self.propulsion.main.fuel.rate', 'l/min'),
          numeric('self.environment.outside.pressure', 'inHg')
        ]),
        opts
      )
    )
    expect(ws[0]?.display).toMatchObject({ unit: 'L/min', scale: 60000 })
    expect(ws[1]?.display).toMatchObject({ unit: 'inHg' })
    const r = importKip(
      kip(12, [numeric('self.navigation.anchor.latitude', 'latitudeMin')]),
      opts
    )
    expect(widgets(r)[0]?.display).toMatchObject({ unit: '', scale: 1 })
    expect(widgets(r)[0]?.display).not.toHaveProperty('offset')
    expect(r.partial.map((k) => k.reason)).toEqual([
      'unit "latitudeMin" shown in Signal K\'s unit'
    ])
    const member = importKip(
      kip(12, [numeric('self.navigation.position.latitude', 'deg')]),
      opts
    )
    expect(member.skipped[0]?.reason).toBe(
      'path "self.navigation.position.latitude" is a member of an object, which a panel cannot bind'
    )
  })

  it('says what a switch panel and a multi-state switch leave behind', () => {
    const panel = node('widget-boolean-switch', {
      paths: [
        { pathID: 'a', path: 'self.electrical.switches.nav.state' },
        { pathID: 'b', path: 'self.electrical.switches.deck.state' },
        { pathID: 'c', path: 'vessels.other.electrical.switches.x.state' }
      ],
      multiChildCtrls: [
        { pathID: 'a', ctrlLabel: 'Nav', type: '1' },
        { pathID: 'b', ctrlLabel: 'Deck', type: '1', isNumeric: true },
        { pathID: 'c', ctrlLabel: 'Other', type: '1' }
      ]
    })
    const multi = node('widget-multi-state-switch', {
      displayName: 'Mode',
      paths: { controlPath: { path: 'self.steering.autopilot.state' } }
    })
    const text = node('widget-text', {
      paths: { stringPath: { path: 'self.navigation.state' } }
    })
    const ap = node('widget-autopilot', {
      autopilot: { instanceId: 'pypilot-2', apiVersion: 'v2' }
    })
    const r = importKip(kip(12, [panel, multi, text, ap]), {
      ...opts,
      kinds: new Set<WidgetKind>([...KINDS, 'autopilot'])
    })
    expect(widgets(r).map((w) => w.type)).toEqual(['toggle'])
    expect(r.partial.map((k) => k.reason)).toEqual([
      'Deck: a numeric toggle, which a toggle here cannot send',
      'Other: no path of this vessel'
    ])
    expect(r.skipped.map((k) => k.reason)).toEqual([
      'a multi-state switch has no widget here',
      'a text reading has no widget here',
      'steers only the default autopilot, and this one steers "pypilot-2"'
    ])
    const def = importKip(
      kip(12, [
        node('widget-autopilot', {
          autopilot: { instanceId: '_default', apiVersion: 'v2' }
        })
      ]),
      { ...opts, kinds: new Set<WidgetKind>([...KINDS, 'autopilot']) }
    )
    expect(widgets(def).map((w) => w.type)).toEqual(['autopilot'])
  })

  it('shows SKip readings and scales in the server unit', () => {
    const skip = {
      app: { configVersion: 22 },
      dashboards: [
        {
          name: 'Helm',
          configuration: [
            numeric('self.navigation.speedOverGround', 'knots'),
            node('widget-gauge-ng-radial', {
              paths: {
                gaugePath: {
                  path: 'self.navigation.speedThroughWater',
                  convertUnitTo: 'knots'
                }
              },
              displayScale: { lower: 0, upper: 5 }
            })
          ]
        }
      ]
    }
    const ws = widgets(
      importKip(skip, {
        ...opts,
        units: () => ({ unit: 'km/h', scale: 3.6, offset: 0 })
      })
    )
    expect(ws[0]?.display).toMatchObject({ unit: 'km/h', scale: 3.6 })
    expect(ws[1]).toMatchObject({ type: 'arc', min: 0, max: 18 })
  })

  it('refuses files that are not KIP dashboards', () => {
    expect(() => importKip({ foo: 1 }, opts)).toThrow(KipError)
    expect(() => importKip({ widget: {}, layout: {} }, opts)).toThrow(
      /older than version 11/
    )
  })
})
