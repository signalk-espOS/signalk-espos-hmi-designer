import { describe, it, expect } from 'vitest'
import {
  generateMetaPaths,
  generateScreens,
  words
} from '../webapp/src/generate'
import type { PathInfo } from '../webapp/src/pathSearch'
import type { Widget, WidgetCommon, WidgetKind } from '../webapp/src/schema'

const ALL: ReadonlySet<WidgetKind> = new Set<WidgetKind>([
  'value',
  'toggle',
  'tank',
  'battery',
  'wind',
  'compass',
  'heel',
  'rudder'
])

const p = (path: string, extra: Partial<PathInfo> = {}): PathInfo => ({
  path,
  value: 0,
  ...extra
})

const BOAT: PathInfo[] = [
  p('navigation.speedOverGround', { units: 'm/s' }),
  p('navigation.courseOverGroundTrue', { units: 'rad' }),
  p('navigation.headingMagnetic', { units: 'rad' }),
  p('navigation.attitude'),
  p('environment.wind.angleApparent', { units: 'rad' }),
  p('environment.wind.speedApparent', { units: 'm/s' }),
  p('environment.wind.speedTrue', { units: 'm/s' }),
  p('environment.depth.belowTransducer', { units: 'm' }),
  p('environment.water.temperature', { units: 'K' }),
  p('electrical.batteries.house.capacity.stateOfCharge', { units: 'ratio' }),
  p('electrical.batteries.house.voltage', { units: 'V' }),
  p('electrical.batteries.starter.voltage', { units: 'V' }),
  p('tanks.fuel.0.currentLevel', { units: 'ratio' }),
  p('tanks.fuel.0.capacity', { units: 'm3' }),
  p('tanks.freshWater.1.currentLevel', { units: 'ratio' }),
  p('electrical.switches.anchorLight.state', { writable: true }),
  p('electrical.switches.bilge.state'),
  p('propulsion.port.revolutions', { units: 'Hz' }),
  p('environment.outside.pressure', { units: 'Pa' }),
  p('design.length')
]

const opts = { pageW: 1024, pageH: 516, kinds: ALL }

// every generated kind has the common fields
const all = (screens: { widgets: Widget[] }[]): WidgetCommon[] =>
  screens.flatMap((s) => s.widgets as WidgetCommon[])

describe('generateScreens', () => {
  it('makes a page per group in a fixed order', () => {
    const { screens, skipped } = generateScreens(BOAT, opts)
    expect(screens.map((s) => s.title)).toEqual([
      'Navigation',
      'Wind',
      'Depth',
      'Engines',
      'Batteries',
      'Tanks',
      'Switches',
      'Environment'
    ])
    expect(skipped).toEqual([])
  })

  it('draws instruments and leaves their paths off the tiles', () => {
    const ws = all(generateScreens(BOAT, opts).screens)
    expect(ws.filter((w) => w.type === 'compass')).toHaveLength(1)
    expect(ws.filter((w) => w.type === 'wind')).toHaveLength(1)
    const binds = ws.map((w) => w.bind)
    expect(binds).not.toContain('navigation.headingMagnetic')
    expect(binds).not.toContain('environment.wind.angleApparent')
    expect(binds).not.toContain('environment.wind.speedApparent')
    expect(binds).toContain('environment.wind.speedTrue')
  })

  it('makes one battery with its voltage and a tile for a battery without charge', () => {
    const ws = all(generateScreens(BOAT, opts).screens)
    const bat = ws.find((w) => w.type === 'battery')
    expect(bat).toMatchObject({
      bind: 'electrical.batteries.house.capacity.stateOfCharge',
      voltage_bind: 'electrical.batteries.house.voltage',
      label: 'House'
    })
    expect(
      ws.find((w) => w.bind === 'electrical.batteries.starter.voltage')
    ).toMatchObject({ type: 'value', label: 'Starter V' })
  })

  it('gives tanks their fluid and capacity', () => {
    const ws = all(generateScreens(BOAT, opts).screens)
    expect(
      ws.find((w) => w.bind === 'tanks.fuel.0.currentLevel')
    ).toMatchObject({
      type: 'tank',
      fluid: 'fuel',
      capacity_bind: 'tanks.fuel.0.capacity',
      label: 'Fuel'
    })
    expect(
      ws.find((w) => w.bind === 'tanks.freshWater.1.currentLevel')
    ).toMatchObject({ type: 'tank', label: 'Water 1' })
  })

  it('names a tank type that is an Object method by its words', () => {
    const ws = all(
      generateScreens(
        [p('tanks.constructor.0.currentLevel', { units: 'ratio' })],
        opts
      ).screens
    )
    expect(
      ws.find((w) => w.bind === 'tanks.constructor.0.currentLevel')
    ).toMatchObject({ label: 'Constructor' })
  })

  it('offers only switches that take a PUT', () => {
    const ws = all(generateScreens(BOAT, opts).screens)
    const toggles = ws.filter((w) => w.type === 'toggle')
    expect(toggles.map((w) => w.bind)).toEqual([
      'electrical.switches.anchorLight.state'
    ])
    expect(toggles[0]?.label).toBe('Anchor light')
  })

  it('offers the switches of NMEA 2000 banks in their order', () => {
    const bank = (n: string, displayName?: string): PathInfo =>
      p(`electrical.switches.bank.${n}.state`, {
        writable: true,
        ...(displayName ? { displayName } : {})
      })
    const { screens } = generateScreens(
      [bank('10.1'), bank('6.1'), bank('6.10'), bank('6.2', 'Deck light')],
      opts
    )
    expect(screens.map((s) => s.title)).toEqual(['Switches'])
    expect(all(screens).map((w) => [w.bind, w.label])).toEqual([
      ['electrical.switches.bank.6.1.state', 'Bank 6 1'],
      ['electrical.switches.bank.6.2.state', 'Deck light'],
      ['electrical.switches.bank.6.10.state', 'Bank 6 10'],
      ['electrical.switches.bank.10.1.state', 'Bank 10 1']
    ])
  })

  it('shows SI readings in boat units without meta', () => {
    const ws = all(generateScreens(BOAT, opts).screens)
    const d = (b: string) => ws.find((w) => w.bind === b)?.display
    expect(d('navigation.speedOverGround')).toMatchObject({
      unit: 'kn',
      decimals: 1
    })
    expect(d('environment.water.temperature')).toMatchObject({
      unit: '°C',
      offset: -273.15
    })
    expect(d('propulsion.port.revolutions')).toMatchObject({
      unit: 'rpm',
      scale: 60
    })
    expect(d('environment.outside.pressure')).toMatchObject({ unit: 'hPa' })
  })

  it('takes the units the server meta names', () => {
    const ws = all(
      generateScreens(BOAT, {
        ...opts,
        meta: (path) =>
          path === 'navigation.speedOverGround'
            ? {
                units: 'm/s',
                displayUnits: {
                  symbol: 'km/h',
                  formula: 'value * 3.6',
                  displayFormat: '0'
                }
              }
            : undefined
      }).screens
    )
    expect(
      ws.find((w) => w.bind === 'navigation.speedOverGround')?.display
    ).toEqual({
      unit: 'km/h',
      scale: 3.6,
      offset: 0,
      decimals: 0
    })
  })

  it('shows a tank in the unit its capacity meta names', () => {
    const ws = all(
      generateScreens(BOAT, {
        ...opts,
        meta: (path) =>
          path === 'tanks.fuel.0.capacity'
            ? {
                units: 'm3',
                displayUnits: {
                  symbol: 'gal',
                  formula: 'value * 264.172',
                  displayFormat: '0'
                }
              }
            : undefined
      }).screens
    )
    expect(
      ws.find((w) => w.bind === 'tanks.fuel.0.currentLevel')?.display
    ).toMatchObject({ unit: 'gal', scale: 264.172 })
    // without its meta a tank keeps its litres
    expect(
      ws.find((w) => w.bind === 'tanks.freshWater.1.currentLevel')?.display
    ).toBeUndefined()
  })

  it('asks for the capacity meta of a tank', () => {
    expect(generateMetaPaths(BOAT)).toContain('tanks.fuel.0.capacity')
  })

  it('falls back to tiles for kinds the display lacks', () => {
    const ws = all(
      generateScreens(BOAT, { ...opts, kinds: new Set<WidgetKind>(['value']) })
        .screens
    )
    expect(new Set(ws.map((w) => w.type))).toEqual(new Set(['value']))
    expect(ws.map((w) => w.bind)).toContain('environment.wind.angleApparent')
  })

  it('keeps every widget on its page, without overlaps and with unique ids', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      p(`environment.inside.room${i}.temperature`, { units: 'K' })
    )
    const { screens } = generateScreens([...BOAT, ...many], {
      ...opts,
      maxPages: 12
    })
    const ids = all(screens).map((w) => w.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(screens.map((s) => s.title)).toContain('Environment 2')
    for (const s of screens) {
      for (const [i, a] of s.widgets.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(0)
        expect(a.y).toBeGreaterThanOrEqual(0)
        expect(a.x + a.w).toBeLessThanOrEqual(opts.pageW)
        expect(a.y + a.h).toBeLessThanOrEqual(opts.pageH)
        for (const b of s.widgets.slice(i + 1)) {
          const apart =
            a.x + a.w <= b.x ||
            b.x + b.w <= a.x ||
            a.y + a.h <= b.y ||
            b.y + b.h <= a.y
          expect(apart).toBe(true)
        }
      }
    }
  })

  it('stops at the page limit and lists what had no room', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      p(`environment.inside.room${i}.temperature`, { units: 'K' })
    )
    const { screens, skipped } = generateScreens([...BOAT, ...many], {
      ...opts,
      maxPages: 9
    })
    expect(screens).toHaveLength(9)
    expect(skipped.length).toBeGreaterThan(0)
    expect(skipped.every((n) => /^Room/.test(n))).toBe(true)
  })

  it('gives every group a page before a group takes a second', () => {
    const switches = Array.from({ length: 40 }, (_, i) =>
      p(`electrical.switches.s${i}.state`, { writable: true })
    )
    const { screens } = generateScreens([...BOAT, ...switches], opts)
    expect(screens).toHaveLength(8)
    expect(screens.map((s) => s.title)).toContain('Environment')
  })

  it('fits a small display', () => {
    const { screens } = generateScreens(BOAT, {
      ...opts,
      pageW: 320,
      pageH: 200
    })
    expect(all(screens).length).toBeGreaterThan(0)
    for (const w of all(screens)) {
      expect(w.x + w.w).toBeLessThanOrEqual(320)
      expect(w.y + w.h).toBeLessThanOrEqual(200)
    }
  })

  it('skips announced paths and lists the paths it wants meta for', () => {
    const info = [
      ...BOAT,
      p('environment.depth.belowKeel', { announced: true })
    ]
    const ws = all(generateScreens(info, opts).screens)
    expect(ws.map((w) => w.bind)).not.toContain('environment.depth.belowKeel')
    const meta = generateMetaPaths(info)
    expect(meta).toContain('navigation.speedOverGround')
    expect(meta).not.toContain('environment.depth.belowKeel')
    expect(meta).not.toContain('design.length')
  })
})

describe('words', () => {
  it('leaves out the zero offset of a unitless tile', () => {
    const ws = all(
      generateScreens([p('navigation.rateOfTurn')], {
        ...opts,
        kinds: new Set<WidgetKind>(['value'])
      }).screens
    )
    const d = ws.find((w) => w.bind === 'navigation.rateOfTurn')?.display
    expect(d).toEqual({ unit: '', scale: 1, decimals: 1 })
  })

  it('splits ids into words', () => {
    expect(words('starboardEngine')).toBe('Starboard engine')
    expect(words('house_bank')).toBe('House bank')
    expect(words(undefined)).toBe('')
  })
})
