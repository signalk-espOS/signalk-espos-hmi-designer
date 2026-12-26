import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type {
  BatteryWidget,
  LampWidget,
  Layout,
  TankWidget,
  TrendWidget,
  Widget
} from '../webapp/src/schema'
import {
  fillBoundDisplay,
  fillDisplay,
  fillRestoredDisplay,
  withDisplay,
  withUnit
} from '../webapp/src/api'
import {
  bindsOf,
  siblingBinds,
  tankHasCapacity
} from '../webapp/src/widgetBinds'

const APP = readFileSync(
  fileURLToPath(new URL('../webapp/src/App.tsx', import.meta.url)),
  'utf8'
)
const KINDS = ['tank', 'battery', 'lamp', 'trend'] as const

const tank: TankWidget = {
  type: 'tank',
  id: 't',
  x: 0,
  y: 0,
  w: 120,
  h: 240,
  bind: 'tanks.freshWater.0.currentLevel',
  style: 'segments',
  capacity_bind: 'tanks.freshWater.0.capacity'
}
const battery: BatteryWidget = {
  type: 'battery',
  id: 'b',
  x: 0,
  y: 0,
  w: 280,
  h: 200,
  bind: 'electrical.batteries.house.capacity.stateOfCharge',
  voltage_bind: 'electrical.batteries.house.voltage',
  time_bind: 'electrical.batteries.house.capacity.timeRemaining'
}
const lamp: LampWidget = {
  type: 'lamp',
  id: 'l',
  x: 0,
  y: 0,
  w: 120,
  h: 120,
  bind: 'notifications.bilge.high'
}
const trend: TrendWidget = {
  type: 'trend',
  id: 'd',
  x: 0,
  y: 0,
  w: 320,
  h: 220,
  bind: 'environment.wind.directionTrue',
  bind2: 'environment.wind.speedTrue',
  window_s: 1800,
  invert: false,
  limit: 3,
  display2: { unit: 'kn', scale: 1.94384, decimals: 1 }
}

describe('level widget kinds', () => {
  it.each(KINDS)('%s has a default and is offered by the palette', (k) => {
    expect(APP).toContain(`case '${k}':`)
    const fallback = APP.slice(
      APP.indexOf('const availableKinds'),
      APP.indexOf('return Object.keys(hello.widgets)')
    )
    expect(fallback).toContain(`'${k}'`)
    const filter = APP.slice(APP.indexOf('return Object.keys(hello.widgets)'))
    expect(filter).toContain(`k === '${k}'`)
  })

  it('round-trips through JSON', () => {
    const layout: Layout = {
      schema: 1,
      name: 'levels',
      screens: [{ id: 's', title: 'S', widgets: [tank, battery, lamp, trend] }]
    }
    const back = JSON.parse(JSON.stringify(layout)) as Layout
    expect(back.screens[0]?.widgets).toEqual([tank, battery, lamp, trend])
  })
})

describe('bindsOf', () => {
  it('lists the second paths of the level widgets', () => {
    expect(bindsOf(tank)).toEqual([
      'tanks.freshWater.0.currentLevel',
      'tanks.freshWater.0.capacity'
    ])
    expect(bindsOf(battery)).toEqual([
      'electrical.batteries.house.capacity.stateOfCharge',
      'electrical.batteries.house.voltage',
      'electrical.batteries.house.capacity.timeRemaining'
    ])
    expect(bindsOf(trend)).toEqual([
      'environment.wind.directionTrue',
      'environment.wind.speedTrue'
    ])
  })

  it('takes no value path for a notification lamp', () => {
    expect(bindsOf(lamp)).toEqual([])
    const valueLamp: Widget = {
      ...lamp,
      bind: 'electrical.switches.bank.1.1.state'
    }
    expect(bindsOf(valueLamp)).toEqual(['electrical.switches.bank.1.1.state'])
  })
})

describe('siblingBinds', () => {
  const known = new Set([
    'tanks.fuel.0.capacity',
    'electrical.batteries.house.voltage',
    'electrical.batteries.house.current'
  ])

  it("fills a tank's capacity the server has", () => {
    const t: TankWidget = { ...tank, capacity_bind: undefined }
    expect(siblingBinds(t, 'tanks.fuel.0.currentLevel', known)).toEqual({
      capacity_bind: 'tanks.fuel.0.capacity'
    })
    expect(siblingBinds(t, 'tanks.fuel.1.currentLevel', known)).toEqual({})
  })

  it("fills a battery's empty side paths, only known ones", () => {
    const b: BatteryWidget = {
      ...battery,
      voltage_bind: undefined,
      current_bind: undefined,
      time_bind: undefined
    }
    expect(
      siblingBinds(
        b,
        'electrical.batteries.house.capacity.stateOfCharge',
        known
      )
    ).toEqual({
      voltage_bind: 'electrical.batteries.house.voltage',
      current_bind: 'electrical.batteries.house.current'
    })
  })

  it('keeps paths already set', () => {
    expect(
      siblingBinds(
        battery,
        'electrical.batteries.house.capacity.stateOfCharge',
        known
      )
    ).toEqual({ current_bind: 'electrical.batteries.house.current' })
  })

  it('leaves other kinds alone', () => {
    expect(siblingBinds(trend, 'tanks.fuel.0.currentLevel', known)).toEqual({})
  })
})

describe('siblingBinds on a new main bind', () => {
  const known = new Set([
    'electrical.batteries.start.voltage',
    'electrical.batteries.house.voltage'
  ])
  const filled: BatteryWidget = {
    ...battery,
    voltage_bind: 'electrical.batteries.house.voltage',
    current_bind: undefined,
    time_bind: 'electrical.batteries.house.capacity.timeRemaining'
  }

  it('moves the paths it filled to the new battery', () => {
    const side = siblingBinds(
      filled,
      'electrical.batteries.start.capacity.stateOfCharge',
      known
    )
    expect(side).toHaveProperty(
      'voltage_bind',
      'electrical.batteries.start.voltage'
    )
    expect(side).toHaveProperty('time_bind', undefined)
    expect(side).not.toHaveProperty('current_bind')
  })

  it('keeps a path picked by hand', () => {
    const own: BatteryWidget = {
      ...filled,
      voltage_bind: 'electrical.chargers.main.voltage'
    }
    expect(
      siblingBinds(
        own,
        'electrical.batteries.start.capacity.stateOfCharge',
        known
      )
    ).not.toHaveProperty('voltage_bind')
  })
})

describe('fillDisplay', () => {
  const d = { unit: 'kn', scale: 1.94384, offset: 0, decimals: 1 }
  it('fills a missing display block', () => {
    expect(fillDisplay(undefined, d)).toEqual(d)
  })
  it('keeps the fields the user set', () => {
    expect(fillDisplay({ unit: 'kn', decimals: 2 }, d)).toEqual({
      unit: 'kn',
      scale: 1.94384,
      offset: 0,
      decimals: 2
    })
  })
  it("takes no conversion to the server's unit for a unit of its own", () => {
    expect(fillDisplay({ unit: 'm/s', decimals: 2 }, d)).toEqual({
      unit: 'm/s',
      decimals: 2
    })
    expect(fillDisplay({ unit: 'm/s', scale: 1 }, d)).toEqual({
      unit: 'm/s',
      scale: 1,
      decimals: 1
    })
  })
})

describe('fillBoundDisplay', () => {
  const d = { unit: 'kn', scale: 1.94384, offset: 0, decimals: 2 }
  it('keeps a unit cleared while the metadata was on its way', () => {
    const cleared = withUnit({ scale: 1, offset: 0, decimals: 1 }, '')
    expect(fillBoundDisplay(cleared, d)).toEqual({
      unit: '',
      scale: 1,
      decimals: 2
    })
  })
  it('keeps a cleared unit with an offset of its own', () => {
    const cleared = withUnit({ unit: '°C', scale: 1, offset: -273.15 }, '')
    expect(fillBoundDisplay(cleared, d)).toEqual({
      unit: '',
      scale: 1,
      offset: -273.15,
      decimals: 2
    })
  })
  it("fills a new widget's display", () => {
    expect(fillBoundDisplay({ scale: 1, offset: 0, decimals: 1 }, d)).toEqual(d)
  })
  it("converts a unit typed before the bind when it is the server's", () => {
    expect(
      fillBoundDisplay({ unit: 'kn', scale: 1, offset: 0, decimals: 1 }, d)
    ).toEqual(d)
  })
  it("fills an old widget's '' / 1 / 0 block", () => {
    expect(
      fillBoundDisplay({ unit: '', scale: 1, offset: 0, decimals: 1 }, d)
    ).toEqual(d)
  })
})

describe('fillRestoredDisplay', () => {
  const d = { unit: 'kn', scale: 1.94384, offset: 0, decimals: 2 }
  it('keeps a unit and scale written on purpose', () => {
    expect(fillRestoredDisplay({ unit: 'm/s', scale: 1 }, d)).toEqual({
      unit: 'm/s',
      scale: 1,
      decimals: 2
    })
  })
  it("fills a new widget's display, which has no unit", () => {
    expect(
      fillRestoredDisplay({ scale: 1, offset: 0, decimals: 1 }, d)
    ).toEqual(d)
  })
  it("fills an old widget's '' / 1 / 0 block", () => {
    expect(
      fillRestoredDisplay({ unit: '', scale: 1, offset: 0, decimals: 1 }, d)
    ).toEqual(d)
  })
  it('keeps a unit cleared in the inspector through a reload', () => {
    const cleared = withUnit(
      { unit: 'm/s', scale: 1, offset: 0, decimals: 1 },
      ''
    )
    expect(cleared).toEqual({ unit: '', scale: 1, decimals: 1 })
    expect(fillRestoredDisplay(cleared, d)).toEqual(cleared)
    expect(withUnit({ unit: 'm', scale: 3.28, offset: 2 }, '')).toEqual({
      unit: '',
      scale: 3.28,
      offset: 2
    })
  })
  it('leaves an old placeholder block to the server on other edits', () => {
    const old = { unit: '', scale: 1, offset: 0, decimals: 1 }
    const edited = withDisplay(old, { decimals: 2 })
    expect(edited).toEqual({ ...old, decimals: 2 })
    expect(fillRestoredDisplay(edited, d)).toEqual(fillDisplay(edited, d))
  })
  it('keeps a unit cleared on a block without a scale through a reload', () => {
    const cleared = withUnit({ unit: 'm/s' }, '')
    expect(cleared).toEqual({ unit: '', scale: 1 })
    const saved: unknown = JSON.parse(JSON.stringify(cleared))
    expect(fillRestoredDisplay(saved as typeof cleared, d)).toEqual({
      unit: '',
      scale: 1,
      decimals: 2
    })
    expect(withUnit(undefined, '')).toEqual({ unit: '', scale: 1 })
    // a widget that draws knots or litres without a block keeps them
    expect(withUnit(undefined, '', 1.94384)).toEqual({
      unit: '',
      scale: 1.94384
    })
    expect(withUnit({ scale: 2 }, '', 1000)).toEqual({ unit: '', scale: 2 })
  })
  it('keeps a cleared unit when the offset is set back to 0', () => {
    const back = withDisplay({ unit: '', scale: 1, offset: 2 }, { offset: 0 })
    expect(back).toEqual({ unit: '', scale: 1 })
    expect(fillRestoredDisplay(back, d)).toEqual({
      unit: '',
      scale: 1,
      decimals: 2
    })
  })
  it('keeps an empty unit with a scale through reload after reload', () => {
    const once = fillRestoredDisplay({ unit: '', scale: 1 }, d)
    expect(once).toEqual({ unit: '', scale: 1, decimals: 2 })
    expect(fillRestoredDisplay(once, d)).toEqual(once)
  })
  it('fills a block without a scale like fillDisplay', () => {
    expect(fillRestoredDisplay({ unit: 'm/s' }, d)).toEqual({
      unit: 'm/s',
      decimals: 2
    })
    expect(fillRestoredDisplay({ unit: 'kn' }, d)).toEqual(d)
    expect(fillRestoredDisplay(undefined, d)).toEqual(d)
  })
})

describe('tankHasCapacity', () => {
  it('is false without a capacity, so the volume fields stay hidden', () => {
    expect(
      tankHasCapacity({
        ...tank,
        capacity_bind: undefined,
        capacity: undefined
      })
    ).toBe(false)
    expect(
      tankHasCapacity({ ...tank, capacity_bind: undefined, capacity: 0 })
    ).toBe(false)
  })
  it('is true with a capacity path or a positive fixed capacity', () => {
    expect(
      tankHasCapacity({ ...tank, capacity_bind: 'tanks.fuel.0.capacity' })
    ).toBe(true)
    expect(
      tankHasCapacity({ ...tank, capacity_bind: undefined, capacity: 200 })
    ).toBe(true)
  })
})
